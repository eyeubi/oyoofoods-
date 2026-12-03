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

let db: PGlite;
let owner: string;
let staff: string;
let admin: string;
let customer: string;
let store: string;
let otherStore: string;
let burger: string;
let fries: string;
let drink: string;
let sized: string;
let foreign: string;
let address: string;

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  owner = await createUser(db, { role: 'merchant' });
  staff = await createUser(db, { role: 'merchant' });
  const otherOwner = await createUser(db, { role: 'merchant' });
  admin = await createUser(db, { role: 'admin' });
  customer = await createUser(db);
  store = await createStore(db, owner, { name: 'Combo Kitchen' });
  otherStore = await createStore(db, otherOwner, { name: 'Other Kitchen' });
  await db.query(
    `insert into public.store_members (store_id, user_id, role) values ($1, $2, 'staff')`,
    [store, staff],
  );
  burger = await createProduct(db, store, 60000);
  fries = await createProduct(db, store, 25000);
  drink = await createProduct(db, store, 15000);
  sized = await createProduct(db, store, 50000);
  await db.query(
    `insert into public.product_variants (product_id, name, price) values ($1, 'Large', 70000)`,
    [sized],
  );
  foreign = await createProduct(db, otherStore, 10000);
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

const combo = (items: Array<[string, number]>, price = 85000, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    name: 'Burger Combo',
    price,
    items: items.map(([product_id, quantity]) => ({ product_id, quantity })),
    ...extra,
  });

const save = (user: string, body: string, storeId = store) =>
  as(
    db,
    user,
    async (tx) =>
      (await tx.query<{ id: string }>(`select public.save_combo($1, $2::jsonb) as id`, [storeId, body]))
        .rows[0]!.id,
  );

const all: Array<[string, number]> = [];

describe('combo deals', () => {
  it('the owner or an admin makes a deal; staff and customers cannot', async () => {
    all.push([burger, 1], [fries, 1], [drink, 1]);
    await expect(save(staff, combo(all))).rejects.toThrow(/owner or a manager/);
    await expect(save(customer, combo(all))).rejects.toThrow(/owner or a manager/);
    const id = await save(owner, combo(all));
    const byAdmin = await save(admin, combo(all, 90000, { name: 'Admin Combo' }));
    const rows = await queryAs<{ name: string; price: string; is_combo: boolean }>(
      db,
      null,
      `select name, price, is_combo from public.products where id = any ($1) order by name`,
      [[id, byAdmin]],
    );
    expect(rows.map((r) => [r.name, Number(r.price), r.is_combo])).toEqual([
      ['Admin Combo', 90000, true],
      ['Burger Combo', 85000, true],
    ]);
    const items = await queryAs<{ quantity: number }>(
      db,
      null,
      `select quantity from public.product_combo_items where combo_id = $1`,
      [id],
    );
    expect(items).toHaveLength(3);
  });

  it('checks the items and the price', async () => {
    await expect(save(owner, combo([[burger, 1]]))).rejects.toThrow(/at least two items/);
    await expect(save(owner, combo([[burger, 1], [foreign, 1]]))).rejects.toThrow(/own menu items/);
    await expect(save(owner, combo([[burger, 1], [sized, 1]]))).rejects.toThrow(/sizes or required extras/);
    await expect(save(owner, combo([[burger, 1], [burger, 1]]))).rejects.toThrow(/once/);
    // 60000 + 25000 + 15000 = 100000: the deal must be cheaper.
    await expect(save(owner, combo(all, 100000))).rejects.toThrow(/cost less/);
    await expect(save(owner, combo(all, 0))).rejects.toThrow(/price/);
    // Two of the same item is a deal too.
    expect(await save(owner, combo([[burger, 2]], 100000, { name: 'Double Burger' }))).toBeTruthy();
  });

  it('the customer pays the deal price at checkout', async () => {
    const id = await save(owner, combo(all, 85000, { name: 'Checkout Combo' }));
    const q = await as(
      db,
      customer,
      async (tx) =>
        (
          await tx.query<{ q: { ok: boolean; subtotal: number } }>(
            `select public.quote_order($1, $2, $3::jsonb, null) as q`,
            [store, address, JSON.stringify([{ product_id: id, quantity: 2 }])],
          )
        ).rows[0]!.q,
    );
    expect(q.ok).toBe(true);
    expect(q.subtotal).toBe(170000);
  });

  it('a combo cannot take an item discount on top', async () => {
    const id = await save(owner, combo(all, 85000, { name: 'No Stack Combo' }));
    await expect(
      as(db, owner, (tx) => tx.query(`select public.merchant_set_item_deal($1, 2000, null)`, [id])),
    ).rejects.toThrow(/own price/);
  });

  it('editing replaces the items; deleting takes it off the menu', async () => {
    const id = await save(owner, combo(all, 85000, { name: 'Edit Combo' }));
    await save(owner, combo([[burger, 1], [drink, 2]], 80000, { id, name: 'Edited Combo' }));
    const items = await queryAs<{ quantity: number }>(
      db,
      null,
      `select quantity from public.product_combo_items where combo_id = $1 order by sort_order`,
      [id],
    );
    expect(items.map((i) => i.quantity)).toEqual([1, 2]);
    await expect(
      as(db, staff, (tx) => tx.query(`select public.delete_combo($1)`, [id])),
    ).rejects.toThrow(/owner or a manager/);
    await as(db, admin, (tx) => tx.query(`select public.delete_combo($1)`, [id]));
    const seen = await queryAs(db, null, `select id from public.products where id = $1`, [id]);
    expect(seen).toHaveLength(0);
  });
});
