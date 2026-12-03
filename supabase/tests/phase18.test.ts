import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  as,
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
  await createStore(db, otherOwner, { name: 'Other Kitchen' });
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

// Deals on a whole menu were replaced by combo deals and item discounts (migration 038). These
// tests keep them retired: they cannot be started, and an old row no longer changes any price.
describe('deals on a whole menu are retired', () => {
  it('cannot be started or changed any more', async () => {
    await expect(saveDeal(owner, { percent: 2000 })).rejects.toThrow(/no longer offered/);
    await expect(saveDeal(staff)).rejects.toThrow(/no longer offered/);
  });

  it('an old deal row does not change the price', async () => {
    await db.query(
      `insert into public.store_deals (store_id, percent_bps, is_active) values ($1, 2000, true)
       on conflict (store_id) do update set percent_bps = 2000, is_active = true`,
      [store],
    );
    const q = await quote(2); // 2 × 1000
    expect(q.ok).toBe(true);
    expect(q.discount).toBe(0);
    expect(q.deal).toBeUndefined();
    expect(q.total).toBe(2000 + q.delivery_fee + q.service_fee + q.tax);
  });

  it('a promo code still works on its own', async () => {
    const q = await quote(1, 'SMALL');
    expect(q.discount).toBe(100);
    const order = await place('SMALL');
    const row = await queryAs<{ deal_discount: string; discount_total: string }>(
      db,
      admin,
      `select deal_discount, discount_total from public.orders where id = $1`,
      [order],
    );
    expect(Number(row[0]!.deal_discount)).toBe(0);
    expect(Number(row[0]!.discount_total)).toBe(100);
  });
});
