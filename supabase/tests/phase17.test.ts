import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  as,
  approveRider,
  assignRider,
  createOrder,
  createProduct,
  createServiceArea,
  createStore,
  createTestDb,
  createUser,
} from './harness';

let db: PGlite;
let owner: string;
let customer: string;
let rider: string;
let store: string;
let burger: string;
let address: string;

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  owner = await createUser(db, { role: 'merchant' });
  store = await createStore(db, owner);
  burger = await createProduct(db, store, 1000);
  customer = await createUser(db);
  rider = await createUser(db, { role: 'rider' });
  await approveRider(db, rider);
  address = (
    await db.query<{ id: string }>(
      `insert into public.customer_addresses (user_id, label, line1, city, latitude, longitude, is_default)
       values ($1, 'Home', '2 Customer Road', 'Testville', 24.87, 67.01, false) returning id`,
      [customer],
    )
  ).rows[0]!.id;
});
afterAll(async () => {
  await db?.close();
});

const items = () => JSON.stringify([{ product_id: burger, quantity: 1 }]);

const quote = (tip: number | null) =>
  as(
    db,
    customer,
    async (tx) =>
      (
        await tx.query<{ q: { total: number; tip: number } }>(
          `select public.quote_order($1, $2, $3::jsonb, null, null, $4) as q`,
          [store, address, items(), tip],
        )
      ).rows[0]!.q,
  );

const place = (tip: number) =>
  as(
    db,
    customer,
    async (tx) =>
      (
        await tx.query<{ r: { order_id: string; total: number } }>(
          `select public.place_order($1, $2, $3::jsonb, 'cash', gen_random_uuid(), null, null, null, $4) as r`,
          [store, address, items(), tip],
        )
      ).rows[0]!.r,
  );

/** A delivered cash order with a tip, settled the way the delivery flow does it. */
async function deliveredWithTip(tip: number, withRider = true) {
  const order = await createOrder(db, customer, store, 'on_the_way');
  await db.query(`update public.orders set tip_amount = $2, total = total + $2 where id = $1`, [
    order,
    tip,
  ]);
  if (withRider) {
    const a = await assignRider(db, order, rider, 'delivered');
    await db.query(`update public.delivery_assignments set rider_fee = 200 where id = $1`, [a]);
  }
  await db.query(`update public.orders set status = 'delivered' where id = $1`, [order]);
  await db.query(`select private.settle_delivered_order($1)`, [order]);
  const ledger = await db.query<{ account_type: string; entry_type: string; amount: string }>(
    `select account_type, entry_type, amount from public.financial_ledger_entries where order_id = $1`,
    [order],
  );
  return { order, lines: ledger.rows.map((l) => ({ ...l, amount: Number(l.amount) })) };
}

describe('tips at checkout', () => {
  it('adds the tip to the quote and to the placed order', async () => {
    const plain = await quote(null);
    const tipped = await quote(10000);
    expect(plain.tip).toBe(0);
    expect(tipped.tip).toBe(10000);
    expect(Number(tipped.total)).toBe(Number(plain.total) + 10000);

    const placed = await place(10000);
    const row = await db.query<{ tip_amount: string; total: string }>(
      `select tip_amount, total from public.orders where id = $1`,
      [placed.order_id],
    );
    expect(Number(row.rows[0]!.tip_amount)).toBe(10000);
    expect(Number(row.rows[0]!.total)).toBe(Number(tipped.total));
    // Cash orders collect the tip with the rest of the total.
    const pay = await db.query<{ amount: string }>(
      `select amount from public.payments where order_id = $1`,
      [placed.order_id],
    );
    expect(Number(pay.rows[0]!.amount)).toBe(Number(tipped.total));
  });

  it('accepts only whole rupees up to Rs 1,000', async () => {
    await expect(quote(-100)).rejects.toThrow(/whole rupees, up to Rs 1,000/);
    await expect(quote(100100)).rejects.toThrow(/whole rupees/);
    await expect(quote(1050)).rejects.toThrow(/whole rupees/);
    await expect(place(150)).rejects.toThrow(/whole rupees/);
    expect((await quote(100000)).tip).toBe(100000);
  });

  it('keeps the order total consistent with the tip', async () => {
    const order = await createOrder(db, customer, store);
    await expect(
      db.query(`update public.orders set tip_amount = 500 where id = $1`, [order]),
    ).rejects.toThrow(/orders_total_matches_parts/);
  });
});

describe('tips on delivery', () => {
  it('pays the whole tip to the rider, apart from the delivery fee, and tells them', async () => {
    const { order, lines } = await deliveredWithTip(15000);
    const sum = (account: string, entry?: string) =>
      lines
        .filter((l) => l.account_type === account && (!entry || l.entry_type === entry))
        .reduce((s, l) => s + l.amount, 0);
    expect(sum('rider', 'tip')).toBe(15000);
    expect(sum('rider', 'delivery_fee')).toBe(200);
    expect(sum('cash_clearing')).toBe(-(1000 + 15000));
    // The merchant's share and the platform's are the same as without a tip.
    expect(sum('merchant')).toBe(850);
    expect(sum('platform')).toBe(1000 - 850 - 200);

    const note = await db.query<{ title: string; data: { order_id: string } }>(
      `select title, data from public.notifications where user_id = $1 and type = 'rider.tip'`,
      [rider],
    );
    expect(note.rows).toHaveLength(1);
    expect(note.rows[0]!.title).toMatch(/^You got a tip · OY/);
    expect(note.rows[0]!.data.order_id).toBe(order);
  });

  it('shows tips in the rider earnings and splits them on the payout', async () => {
    const summary = await as(
      db,
      rider,
      async (tx) =>
        (
          await tx.query<{ r: Record<string, number> }>(
            `select public.rider_earnings_summary(now() - interval '1 day', now() + interval '1 minute') as r`,
          )
        ).rows[0]!.r,
    );
    expect(Number(summary.tips)).toBe(15000);
    expect(Number(summary.earnings)).toBe(15000 + 200);

    // Payouts cover finished days: move the ledger lines to yesterday (the ledger is append-only).
    await db.query(
      `alter table public.financial_ledger_entries disable trigger ledger_append_only`,
    );
    await db.query(
      `update public.financial_ledger_entries set created_at = now() - interval '1 day' where account_id = $1`,
      [rider],
    );
    await db.query(`alter table public.financial_ledger_entries enable trigger ledger_append_only`);
    const admin = await createUser(db, { role: 'admin' });
    const id = await as(
      db,
      admin,
      async (tx) =>
        (
          await tx.query<{ id: string }>(
            `select public.admin_create_rider_payout($1, current_date - 1, current_date - 1) as id`,
            [rider],
          )
        ).rows[0]!.id,
    );
    const payout = await db.query<{ delivery_earnings: string; tips: string; net_amount: string }>(
      `select delivery_earnings, tips, net_amount from public.rider_payouts where id = $1`,
      [id],
    );
    const p = payout.rows[0]!;
    expect([p.delivery_earnings, p.tips, p.net_amount].map(Number)).toEqual([200, 15000, 15200]);
  });

  it('keeps the tip with the platform when no rider delivered, and tells Urdu riders in Urdu', async () => {
    const { lines } = await deliveredWithTip(5000, false);
    expect(lines.filter((l) => l.account_type === 'rider')).toHaveLength(0);
    expect(lines.find((l) => l.account_type === 'platform')!.amount).toBe(1000 - 850 + 5000);

    await db.query(`update public.profiles set locale = 'ur' where id = $1`, [rider]);
    await deliveredWithTip(5000);
    const ur = await db.query<{ title: string; body: string }>(
      `select title, body from public.notifications where user_id = $1 and type = 'rider.tip'
       order by created_at desc limit 1`,
      [rider],
    );
    expect(ur.rows[0]!.title).toMatch(/^آپ کو ٹپ ملی · OY/);
    expect(ur.rows[0]!.body).toBe(
      'کسٹمر نے اس ڈیلیوری پر آپ کو ٹپ دی ہے۔ یہ آپ کی کمائی میں شامل کر دی گئی ہے۔',
    );
  });
});
