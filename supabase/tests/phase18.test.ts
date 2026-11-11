import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  as,
  approveRider,
  assignRider,
  createProduct,
  createServiceArea,
  createStore,
  createTestDb,
  createUser,
  queryAs,
} from './harness';

interface Quote {
  ok: boolean;
  subtotal: number;
  discount: number;
  delivery_fee: number;
  service_fee: number;
  tax: number;
  total: number;
  deal?: { percent_bps: number; applied: boolean; amount: number; promo_replaced?: boolean };
}

let db: PGlite;
let owner: string;
let staff: string;
let otherOwner: string;
let admin: string;
let customer: string;
let store: string;
let otherStore: string;
let dish: string;
let address: string;

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  await db.query(`update public.platform_settings set tax_bps = 1000`);
  owner = await createUser(db, { role: 'merchant' });
  staff = await createUser(db, { role: 'merchant' });
  otherOwner = await createUser(db, { role: 'merchant' });
  admin = await createUser(db, { role: 'admin' });
  customer = await createUser(db);
  store = await createStore(db, owner, { name: 'Deal Kitchen' });
  otherStore = await createStore(db, otherOwner, { name: 'Other Kitchen' });
  await db.query(
    `insert into public.store_members (store_id, user_id, role) values ($1, $2, 'staff')`,
    [store, staff],
  );
  dish = await createProduct(db, store, 1000);
  address = (
    await db.query<{ id: string }>(
      `insert into public.customer_addresses (user_id, label, line1, city, latitude, longitude, is_default)
       values ($1, 'Home', '2 Customer Road', 'Testville', 24.87, 67.01, false) returning id`,
      [customer],
    )
  ).rows[0]!.id;
  await db.query(
    `insert into public.promo_codes (code, discount_type, value, funded_by) values
       ('SMALL', 'fixed', 100, 'platform'), ('BIG', 'fixed', 500, 'platform')`,
  );
});
afterAll(async () => {
  await db?.close();
});

const saveDeal = (
  user: string,
  opts: {
    store?: string;
    percent?: number;
    min?: number;
    max?: number | null;
    ends?: string | null;
    active?: boolean;
  } = {},
) =>
  as(db, user, (tx) =>
    tx.query(`select public.merchant_save_deal($1, $2, $3, $4, $5::timestamptz, $6)`, [
      opts.store ?? store,
      opts.percent ?? 2000,
      opts.min ?? 0,
      opts.max ?? null,
      opts.ends ?? null,
      opts.active ?? true,
    ]),
  );

const items = (qty = 1) => JSON.stringify([{ product_id: dish, quantity: qty }]);

const quote = (qty = 1, promo: string | null = null) =>
  as(
    db,
    customer,
    async (tx) =>
      (
        await tx.query<{ q: Quote }>(`select public.quote_order($1, $2, $3::jsonb, $4) as q`, [
          store,
          address,
          items(qty),
          promo,
        ])
      ).rows[0]!.q,
  );

const place = (promo: string | null = null) =>
  as(
    db,
    customer,
    async (tx) =>
      (
        await tx.query<{ r: { order_id: string } }>(
          `select public.place_order($1, $2, $3::jsonb, 'cash', gen_random_uuid(), $4) as r`,
          [store, address, items(), promo],
        )
      ).rows[0]!.r.order_id,
  );

describe('saving a deal', () => {
  it('lets owners save a deal and refuses staff and other restaurants', async () => {
    await expect(saveDeal(staff)).rejects.toThrow(/owner or a manager/);
    await expect(saveDeal(otherOwner)).rejects.toThrow(/owner or a manager/);
    await expect(saveDeal(customer)).rejects.toThrow(/owner or a manager/);
    await saveDeal(owner, { percent: 2000 });
    const row = await db.query<{ percent_bps: number; is_active: boolean }>(
      `select percent_bps, is_active from public.store_deals where store_id = $1`,
      [store],
    );
    expect(row.rows[0]).toEqual({ percent_bps: 2000, is_active: true });
  });

  it('checks the percentage and the end time', async () => {
    await expect(saveDeal(owner, { percent: 400 })).rejects.toThrow(/5 to 50 percent/);
    await expect(saveDeal(owner, { percent: 5100 })).rejects.toThrow(/5 to 50 percent/);
    await expect(saveDeal(owner, { percent: 1250 })).rejects.toThrow(/whole percent/);
    await expect(
      saveDeal(owner, { ends: new Date(Date.now() - 60_000).toISOString() }),
    ).rejects.toThrow(/end time in the future/);
  });

  it('shows only live deals of approved restaurants to customers', async () => {
    await saveDeal(otherOwner, { store: otherStore, percent: 1000, active: false });
    const seen = await queryAs<{ store_id: string }>(
      db,
      null,
      `select store_id from public.store_deals`,
    );
    expect(seen.map((r) => r.store_id)).toEqual([store]);
    // The other restaurant's team still sees its own switched-off deal.
    const mine = await queryAs<{ store_id: string }>(
      db,
      otherOwner,
      `select store_id from public.store_deals where store_id = $1`,
      [otherStore],
    );
    expect(mine).toHaveLength(1);
    await expect(
      as(db, owner, (tx) => tx.query(`update public.store_deals set percent_bps = 5000`)),
    ).rejects.toThrow();
  });
});

describe('deals at checkout', () => {
  it('takes the deal off the food and recalculates tax and total', async () => {
    await saveDeal(owner, { percent: 2000 });
    const q = await quote(2); // 2 × 1000
    expect(q.ok).toBe(true);
    expect(q.discount).toBe(400);
    expect(q.tax).toBe(160); // 10 % of 1600
    expect(q.total).toBe(2000 - 400 + q.delivery_fee + q.service_fee + 160);
    expect(q.deal).toMatchObject({ percent_bps: 2000, applied: true, amount: 400 });
  });

  it('respects the minimum order and the cap', async () => {
    await saveDeal(owner, { percent: 2000, min: 1500 });
    const small = await quote(1);
    expect(small.discount).toBe(0);
    expect(small.deal).toMatchObject({ applied: false, amount: 0 });
    await saveDeal(owner, { percent: 5000, max: 300 });
    expect((await quote(2)).discount).toBe(300);
  });

  it('uses whichever is bigger of the deal and a promo code, never both', async () => {
    await saveDeal(owner, { percent: 2000 }); // 200 on one dish
    const dealWins = await quote(1, 'SMALL');
    expect(dealWins.discount).toBe(200);
    expect(dealWins.deal).toMatchObject({ applied: true, promo_replaced: true });
    const promoWins = await quote(1, 'BIG');
    expect(promoWins.discount).toBe(500);
    expect(promoWins.deal).toMatchObject({ applied: false, amount: 200 });
  });

  it('records the deal on the order without using up the promo code', async () => {
    const order = await place('SMALL');
    const row = await db.query<{
      discount_total: string;
      deal_discount: string;
      promo_code_id: string | null;
    }>(`select discount_total, deal_discount, promo_code_id from public.orders where id = $1`, [
      order,
    ]);
    expect(Number(row.rows[0]!.discount_total)).toBe(200);
    expect(Number(row.rows[0]!.deal_discount)).toBe(200);
    expect(row.rows[0]!.promo_code_id).toBeNull();
    const used = await db.query<{ times_redeemed: number }>(
      `select times_redeemed from public.promo_codes where code = 'SMALL'`,
    );
    expect(used.rows[0]!.times_redeemed).toBe(0);
  });

  it('charges the restaurant for the deal when the order is settled', async () => {
    const order = await place();
    const rider = await createUser(db, { role: 'rider' });
    await approveRider(db, rider);
    await assignRider(db, order, rider, 'delivered');
    for (const status of [
      'accepted',
      'preparing',
      'ready_for_pickup',
      'picked_up',
      'on_the_way',
      'delivered',
    ]) {
      await db.query(`update public.orders set status = $2::public.order_status where id = $1`, [
        order,
        status,
      ]);
    }
    await db.query(`select private.settle_delivered_order($1)`, [order]);
    const o = await db.query<{ commission_bps: number }>(
      `select commission_bps from public.orders where id = $1`,
      [order],
    );
    const commission = Math.round((800 * o.rows[0]!.commission_bps) / 10000);
    const lines = await db.query<{ entry_type: string; amount: string }>(
      `select entry_type, amount from public.financial_ledger_entries
       where order_id = $1 and account_type = 'merchant'`,
      [order],
    );
    expect(lines.rows.map((l) => [l.entry_type, Number(l.amount)])).toEqual([
      ['order_sale', 800 - commission],
    ]);
  });
});

describe('admin control', () => {
  it('blocks a deal, tells the owner why, and stops the owner switching it back on', async () => {
    await expect(
      as(db, admin, (tx) =>
        tx.query(`select public.admin_set_deal_blocked($1, true, null)`, [store]),
      ),
    ).rejects.toThrow(/reason is required/);
    await as(db, admin, (tx) =>
      tx.query(`select public.admin_set_deal_blocked($1, true, 'Misleading prices')`, [store]),
    );
    expect((await quote(2)).deal).toBeUndefined();
    await expect(saveDeal(owner)).rejects.toThrow(/turned off deals/);
    const note = await db.query<{ title: string; body: string }>(
      `select title, body from public.notifications where user_id = $1 and type = 'store.deal'`,
      [owner],
    );
    expect(note.rows[0]).toEqual({
      title: 'Your deal was turned off',
      body: 'Oyoo Foods turned off your restaurant deal. Reason: Misleading prices',
    });
    await expect(
      as(db, owner, (tx) => tx.query(`select public.admin_set_deal_blocked($1, false)`, [store])),
    ).rejects.toThrow();

    await as(db, admin, (tx) =>
      tx.query(`select public.admin_set_deal_blocked($1, false)`, [store]),
    );
    await saveDeal(owner, { percent: 1000 });
    expect((await quote(2)).deal).toMatchObject({ applied: true, amount: 200 });
  });

  it('tells Urdu owners in Urdu', async () => {
    await db.query(`update public.profiles set locale = 'ur' where id = $1`, [otherOwner]);
    await as(db, admin, (tx) =>
      tx.query(`select public.admin_set_deal_blocked($1, true, 'Test')`, [otherStore]),
    );
    const note = await db.query<{ title: string; body: string }>(
      `select title, body from public.notifications where user_id = $1 and type = 'store.deal'`,
      [otherOwner],
    );
    expect(note.rows[0]!.title).toBe('آپ کی ڈیل بند کر دی گئی');
    expect(note.rows[0]!.body).toMatch(/^Oyoo Foods نے آپ کے ریسٹورنٹ کی ڈیل بند کر دی ہے۔/);
  });
});
