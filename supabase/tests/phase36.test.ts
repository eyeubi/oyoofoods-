import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  as,
  createProduct,
  createServiceArea,
  createStore,
  createTestDb,
  createUser,
} from './harness';

interface Line {
  product_id: string;
  unit_price: number;
  list_unit_price: number;
  line_total: number;
}
interface Quote {
  ok: boolean;
  subtotal: number;
  items: Line[];
}

let db: PGlite;
let owner: string;
let staff: string;
let otherOwner: string;
let customer: string;
let store: string;
let dish: string;
let plain: string;
let address: string;

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  owner = await createUser(db, { role: 'merchant' });
  staff = await createUser(db, { role: 'merchant' });
  otherOwner = await createUser(db, { role: 'merchant' });
  customer = await createUser(db);
  store = await createStore(db, owner, { name: 'Item Deal Kitchen' });
  await createStore(db, otherOwner, { name: 'Other Kitchen' });
  await db.query(
    `insert into public.store_members (store_id, user_id, role) values ($1, $2, 'staff')`,
    [store, staff],
  );
  dish = await createProduct(db, store, 1000);
  plain = await createProduct(db, store, 500);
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

const setDeal = (user: string, product: string, percent: number | null, ends: string | null = null) =>
  as(db, user, (tx) =>
    tx.query(`select public.merchant_set_item_deal($1, $2, $3::timestamptz)`, [product, percent, ends]),
  );

const quote = () =>
  as(
    db,
    customer,
    async (tx) =>
      (
        await tx.query<{ q: Quote }>(`select public.quote_order($1, $2, $3::jsonb, null) as q`, [
          store,
          address,
          JSON.stringify([
            { product_id: dish, quantity: 2 },
            { product_id: plain, quantity: 1 },
          ]),
        ])
      ).rows[0]!.q,
  );

describe('item deals', () => {
  it('only the owner or a manager can put a discount on an item', async () => {
    await expect(setDeal(staff, dish, 2000)).rejects.toThrow(/owner or a manager/);
    await expect(setDeal(otherOwner, dish, 2000)).rejects.toThrow(/owner or a manager/);
    await expect(setDeal(customer, dish, 2000)).rejects.toThrow(/owner or a manager/);
  });

  it('rejects discounts outside 5–90 % in whole percent', async () => {
    await expect(setDeal(owner, dish, 400)).rejects.toThrow(/5 to 90 percent/);
    await expect(setDeal(owner, dish, 9500)).rejects.toThrow(/5 to 90 percent/);
    await expect(setDeal(owner, dish, 2050)).rejects.toThrow(/5 to 90 percent/);
    await expect(
      setDeal(owner, dish, 2000, new Date(Date.now() - 60_000).toISOString()),
    ).rejects.toThrow(/future/);
  });

  it('the quote charges the discounted price for that item only', async () => {
    await setDeal(owner, dish, 2000);
    const q = await quote();
    expect(q.ok).toBe(true);
    const d = q.items.find((l) => l.product_id === dish)!;
    const p = q.items.find((l) => l.product_id === plain)!;
    expect(d).toMatchObject({ unit_price: 800, list_unit_price: 1000, line_total: 1600 });
    expect(p).toMatchObject({ unit_price: 500, list_unit_price: 500, line_total: 500 });
    expect(q.subtotal).toBe(2100);
  });

  it('an ended discount no longer applies', async () => {
    await db.query(`update public.products set deal_ends_at = now() - interval '1 minute' where id = $1`, [dish]);
    const q = await quote();
    expect(q.items.find((l) => l.product_id === dish)!.unit_price).toBe(1000);
  });

  it('taking the discount off restores the menu price', async () => {
    await setDeal(owner, dish, 3000, new Date(Date.now() + 86_400_000).toISOString());
    expect((await quote()).items.find((l) => l.product_id === dish)!.unit_price).toBe(700);
    await setDeal(owner, dish, null);
    const row = (
      await db.query<{ deal_percent_bps: number | null; deal_ends_at: string | null }>(
        `select deal_percent_bps, deal_ends_at from public.products where id = $1`,
        [dish],
      )
    ).rows[0]!;
    expect(row).toEqual({ deal_percent_bps: null, deal_ends_at: null });
    expect((await quote()).items.find((l) => l.product_id === dish)!.unit_price).toBe(1000);
  });

  it('the placed order stores the discounted price', async () => {
    await setDeal(owner, dish, 2500);
    const placed = await as(
      db,
      customer,
      async (tx) =>
        (
          await tx.query<{ o: { order_id: string } }>(
            `select public.place_order($1, $2, $3::jsonb, 'cash', gen_random_uuid()) as o`,
            [store, address, JSON.stringify([{ product_id: dish, quantity: 1 }])],
          )
        ).rows[0]!.o,
    );
    const item = (
      await db.query<{ unit_price: string; line_total: string }>(
        `select unit_price, line_total from public.order_items where order_id = $1`,
        [placed.order_id],
      )
    ).rows[0]!;
    // 25 % off 1000 paisa is 750, rounded to whole rupees: 800.
    expect(Number(item.unit_price)).toBe(800);
    expect(Number(item.line_total)).toBe(800);
  });
});
