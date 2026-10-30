import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  approveRider,
  as,
  assignRider,
  createOrder,
  createServiceArea,
  createStore,
  createTestDb,
  createUser,
  queryAs,
} from './harness';

let db: PGlite;
let admin: string;
let owner: string;
let customer: string;
let rider: string;
let store: string;

const rpc = async <T>(user: string, sql: string, params: unknown[] = []): Promise<T> =>
  as(db, user, async (tx) => (await tx.query<{ r: T }>(`select ${sql} as r`, params)).rows[0]!.r);

/** A cash order delivered by `rider` (settled through the normal order trigger). */
async function deliveredOrder(): Promise<string> {
  const order = await createOrder(db, customer, store, 'on_the_way');
  await assignRider(db, order, rider, 'picked_up');
  await db.query(`update public.delivery_assignments set rider_fee = 200 where order_id = $1`, [
    order,
  ]);
  await rpc(admin, `public.admin_update_order_status($1, 'delivered', 'Delivered (test)')`, [
    order,
  ]);
  return order;
}

const isoDate = (d: Date) => d.toISOString().slice(0, 10);
const daysAgo = (n: number) => isoDate(new Date(Date.now() - n * 86_400_000));

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  admin = await createUser(db, { role: 'admin' });
  owner = await createUser(db, { role: 'merchant' });
  customer = await createUser(db, { role: 'customer' });
  rider = await createUser(db, { role: 'rider' });
  await approveRider(db, rider);
  store = await createStore(db, owner);
  // Two delivered orders "yesterday" so payouts can cover a finished period.
  for (let i = 0; i < 2; i += 1) {
    const order = await deliveredOrder();
    await db.query(
      `update public.commission_records set created_at = now() - interval '1 day' where order_id = $1`,
      [order],
    );
    await db.query(
      `alter table public.financial_ledger_entries disable trigger ledger_append_only`,
    );
    await db.query(
      `update public.financial_ledger_entries set created_at = now() - interval '1 day' where order_id = $1`,
      [order],
    );
    await db.query(`alter table public.financial_ledger_entries enable trigger ledger_append_only`);
  }
});
afterAll(async () => {
  await db?.close();
});

describe('dashboard metrics', () => {
  it('summarises delivered orders, fees, commission and live queues for admins only', async () => {
    await createOrder(db, customer, store, 'placed');
    const m = await rpc<Record<string, unknown> & { live: Record<string, number> }>(
      admin,
      `public.admin_dashboard_metrics(now() - interval '7 days', now() + interval '1 minute', 'Asia/Karachi')`,
    );
    expect(m).toMatchObject({ delivered: 2, gov: 2000, commission: 300, rider_pay: 400 });
    expect(m.orders).toBe(3);
    expect(m.live.awaiting_merchant).toBe(1);
    expect(m.live.rider_cash_outstanding).toBe(2000);
    expect((m.daily as unknown[]).length).toBeGreaterThan(0);
    expect((m.top_stores as Array<{ gov: number }>)[0]!.gov).toBe(2000);

    await expect(
      rpc(owner, `public.admin_dashboard_metrics(now() - interval '1 day', now())`),
    ).rejects.toThrow();
    await expect(
      rpc(admin, `public.admin_dashboard_metrics(now() - interval '2 years', now())`),
    ).rejects.toThrow(/one year/);
  });
});

describe('rider cash deposits', () => {
  it('reduces cash in hand, never below zero, with an audit entry', async () => {
    const balance = async () =>
      (
        await rpc<Array<{ cash_in_hand: number }>>(
          admin,
          `array(select row_to_json(b) from public.admin_rider_balances(array[$1]::uuid[]) b)`,
          [rider],
        )
      )[0]!.cash_in_hand;
    expect(Number(await balance())).toBe(2000);
    await expect(
      rpc(admin, `public.admin_record_cash_deposit($1, 2001, 'R-1')`, [rider]),
    ).rejects.toThrow(/only holds/);
    await expect(
      rpc(admin, `public.admin_record_cash_deposit($1, 500, ' ')`, [rider]),
    ).rejects.toThrow(/reference/);
    await expect(
      rpc(owner, `public.admin_record_cash_deposit($1, 500, 'R-1')`, [rider]),
    ).rejects.toThrow();
    await rpc(admin, `public.admin_record_cash_deposit($1, 1500, 'Receipt 17')`, [rider]);
    expect(Number(await balance())).toBe(500);

    const summary = await rpc<{ cash_in_hand: number; cash_collected: number }>(
      rider,
      `public.rider_earnings_summary(now() - interval '7 days', now() + interval '1 minute')`,
    );
    expect(summary.cash_in_hand).toBe(500);
    const audit = await db.query(
      `select 1 from public.audit_logs where action = 'rider.cash_deposit'`,
    );
    expect(audit.rows).toHaveLength(1);
  });
});

describe('payouts', () => {
  it('creates a merchant payout from delivered orders and blocks overlapping periods', async () => {
    const id = await rpc<string>(admin, `public.admin_create_merchant_payout($1, $2, $3)`, [
      store,
      daysAgo(3),
      daysAgo(1),
    ]);
    const p = await db.query<Record<string, number>>(
      `select gross_amount, commission_amount, net_amount from public.merchant_payouts where id = $1`,
      [id],
    );
    expect(Object.fromEntries(Object.entries(p.rows[0]!).map(([k, v]) => [k, Number(v)]))).toEqual({
      gross_amount: 2000,
      commission_amount: 300,
      net_amount: 1700,
    });
    await expect(
      rpc(admin, `public.admin_create_merchant_payout($1, $2, $3)`, [
        store,
        daysAgo(2),
        daysAgo(1),
      ]),
    ).rejects.toThrow(/already covers/);
    await expect(
      rpc(admin, `public.admin_create_merchant_payout($1, $2, $3)`, [
        store,
        daysAgo(1),
        isoDate(new Date()),
      ]),
    ).rejects.toThrow(/finished period/);
    await expect(
      rpc(admin, `public.admin_create_merchant_payout($1, $2, $3)`, [
        store,
        daysAgo(30),
        daysAgo(20),
      ]),
    ).rejects.toThrow(/No delivered orders/);
  });

  it('follows the payout status rules and needs a reference to mark paid', async () => {
    const id = await rpc<string>(admin, `public.admin_create_rider_payout($1, $2, $3)`, [
      rider,
      daysAgo(3),
      daysAgo(1),
    ]);
    const update = (status: string, ref: string | null = null) =>
      rpc(admin, `public.admin_update_payout('rider', $1, $2::public.payout_status, $3)`, [
        id,
        status,
        ref,
      ]);
    await expect(update('failed')).rejects.toThrow(/cannot become/);
    await expect(update('paid')).rejects.toThrow(/reference/);
    await update('processing');
    await update('paid', 'BANK-991');
    await expect(update('cancelled')).rejects.toThrow(/cannot become/);

    const s = await rpc<{ unpaid_earnings: number }>(
      rider,
      `public.rider_earnings_summary(now() - interval '7 days', now() + interval '1 minute')`,
    );
    expect(s.unpaid_earnings).toBe(0);
    expect(
      await queryAs(db, rider, `select id from public.rider_payouts where status = 'paid'`),
    ).toHaveLength(1);
    await expect(
      rpc(owner, `public.admin_update_payout('rider', $1, 'pending')`, [id]),
    ).rejects.toThrow();
  });
});

describe('delivery areas', () => {
  it('moves existing stores into a newly created or changed area', async () => {
    const far = await createStore(db, owner, { name: 'Far Kitchen' });
    await db.query(`update public.stores set latitude = 31.52, longitude = 74.35 where id = $1`, [
      far,
    ]);
    const before = await db.query<{ service_area_id: string | null }>(
      `select service_area_id from public.stores where id = $1`,
      [far],
    );
    expect(before.rows[0]!.service_area_id).toBeNull();
    const area = await queryAs<{ id: string }>(
      db,
      admin,
      `insert into public.service_areas (name, city, center_lat, center_lng, radius_meters, max_distance_meters)
       values ('Lahore Central', 'Lahore', 31.52, 74.35, 10000, 8000) returning id`,
    );
    const after = await db.query<{ service_area_id: string | null }>(
      `select service_area_id from public.stores where id = $1`,
      [far],
    );
    expect(after.rows[0]!.service_area_id).toBe(area[0]!.id);
    await queryAs(db, admin, `update public.service_areas set is_active = false where id = $1`, [
      area[0]!.id,
    ]);
    const off = await db.query<{ service_area_id: string | null }>(
      `select service_area_id from public.stores where id = $1`,
      [far],
    );
    expect(off.rows[0]!.service_area_id).toBeNull();
  });
});

describe('support and moderation', () => {
  it('notifies the customer about admin replies but not internal notes', async () => {
    const t = await queryAs<{ id: string }>(
      db,
      customer,
      `insert into public.support_tickets (user_id, category, subject) values ($1, 'order_issue', 'Cold food') returning id`,
      [customer],
    );
    const ticket = t[0]!.id;
    const reply = (body: string, internal: boolean) =>
      queryAs(
        db,
        admin,
        `insert into public.support_ticket_messages (ticket_id, author_id, body, is_internal) values ($1, $2, $3, $4)`,
        [ticket, admin, body, internal],
      );
    await reply('Check with the store first', true);
    await reply('Sorry about that, we have issued a voucher.', false);
    const notes = await queryAs<{ body: string }>(
      db,
      customer,
      `select body from public.notifications where type = 'support.reply'`,
    );
    expect(notes.map((n) => n.body)).toEqual(['Sorry about that, we have issued a voucher.']);
    const status = await db.query<{ status: string }>(
      `select status from public.support_tickets where id = $1`,
      [ticket],
    );
    expect(status.rows[0]!.status).toBe('in_progress');
    expect(
      await queryAs(
        db,
        customer,
        `select body from public.support_ticket_messages where is_internal`,
      ),
    ).toHaveLength(0);
  });

  it('lets only admins hide reviews, refreshing the store rating and auditing the change', async () => {
    const order = await createOrder(db, customer, store, 'delivered');
    const r = await db.query<{ id: string }>(
      `insert into public.reviews (order_id, customer_id, store_id, rating) values ($1, $2, $3, 1) returning id`,
      [order, customer, store],
    );
    const review = r.rows[0]!.id;
    await queryAs(db, owner, `update public.reviews set is_hidden = true where id = $1`, [review]);
    let s = await db.query<{ rating_count: number }>(
      `select rating_count from public.stores where id = $1`,
      [store],
    );
    expect(s.rows[0]!.rating_count).toBe(1);
    await queryAs(db, admin, `update public.reviews set is_hidden = true where id = $1`, [review]);
    s = await db.query(`select rating_count from public.stores where id = $1`, [store]);
    expect(s.rows[0]!.rating_count).toBe(0);
    const audit = await db.query(`select 1 from public.audit_logs where action = 'reviews.update'`);
    expect(audit.rows).toHaveLength(1);
  });
});
