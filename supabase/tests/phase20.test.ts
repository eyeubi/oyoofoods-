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
let outsider: string;
let customer: string;
let store: string;
let dish: string;

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  owner = await createUser(db, { role: 'merchant' });
  staff = await createUser(db, { role: 'merchant' });
  outsider = await createUser(db, { role: 'merchant' });
  customer = await createUser(db);
  store = await createStore(db, owner);
  await createStore(db, outsider, { name: 'Elsewhere' });
  await db.query(
    `insert into public.store_members (store_id, user_id, role) values ($1, $2, 'staff')`,
    [store, staff],
  );
  await db.query(`update public.stores set timezone = 'Asia/Karachi' where id = $1`, [store]);
  dish = await createProduct(db, store, 1000);
});
afterAll(async () => {
  await db?.close();
});

const nextOpening = async (after: string) =>
  new Date(
    (
      await db.query<{ t: Date }>(`select private.next_opening($1, $2::timestamptz) as t`, [
        store,
        after,
      ])
    ).rows[0]!.t,
  ).toISOString();

const setAvailability = (user: string, available: boolean, backNextOpening = true) =>
  as(db, user, (tx) =>
    tx.query(`select public.merchant_set_product_availability($1, $2, $3)`, [
      dish,
      available,
      backNextOpening,
    ]),
  );

const dishRow = async () =>
  (
    await db.query<{ is_available: boolean; available_again_at: Date | null }>(
      `select is_available, available_again_at from public.products where id = $1`,
      [dish],
    )
  ).rows[0]!;

describe('next opening time', () => {
  it('is 06:00 local tomorrow for a restaurant without opening hours', async () => {
    // Wednesday 2026-11-11 22:30 in Karachi (UTC+5).
    expect(await nextOpening('2026-11-11T17:30:00Z')).toBe('2026-11-12T01:00:00.000Z');
  });

  it('is the first opening time on the next day the restaurant opens', async () => {
    // Open Thursday (4) 11:00 and 18:00, closed Friday, open Saturday (6) 12:00.
    await db.query(
      `insert into public.store_hours (store_id, day_of_week, opens_at, closes_at) values
         ($1, 4, '18:00', '23:00'), ($1, 4, '11:00', '15:00'), ($1, 6, '12:00', '22:00')`,
      [store],
    );
    // Wednesday night → Thursday 11:00 Karachi = 06:00 UTC.
    expect(await nextOpening('2026-11-11T17:30:00Z')).toBe('2026-11-12T06:00:00.000Z');
    // Thursday afternoon → skips the rest of Thursday and closed Friday → Saturday 12:00.
    expect(await nextOpening('2026-11-12T10:00:00Z')).toBe('2026-11-14T07:00:00.000Z');
  });
});

describe('sold out for today', () => {
  it('lets staff mark a dish sold out until the next opening, but not outsiders or customers', async () => {
    await expect(setAvailability(outsider, false)).rejects.toThrow(/Not allowed/);
    await expect(setAvailability(customer, false)).rejects.toThrow(/Not allowed/);
    await setAvailability(staff, false);
    const row = await dishRow();
    expect(row.is_available).toBe(false);
    expect(row.available_again_at).not.toBeNull();
    expect(new Date(row.available_again_at!).getTime()).toBeGreaterThan(Date.now());
    // Staff still cannot edit anything else about the dish.
    await expect(
      as(db, staff, (tx) =>
        tx.query(`update public.products set price = 1 where id = $1 returning id`, [dish]),
      ),
    ).resolves.toMatchObject({ rows: [] });
  });

  it('shows the return time to customers', async () => {
    const seen = await queryAs<{ available_again_at: string | null }>(
      db,
      null,
      `select available_again_at from public.products where id = $1`,
      [dish],
    );
    expect(seen[0]!.available_again_at).not.toBeNull();
  });

  it('puts the dish back on sale when the time comes, and only then', async () => {
    await db.query(`select private.restock_sold_out_products()`);
    expect((await dishRow()).is_available).toBe(false);
    await db.query(
      `update public.products set available_again_at = now() - interval '1 minute' where id = $1`,
      [dish],
    );
    await db.query(`select private.restock_sold_out_products()`);
    expect(await dishRow()).toEqual({ is_available: true, available_again_at: null });
  });

  it('keeps a dish off "until switched on", and clears the return time when switched on early', async () => {
    await setAvailability(owner, false, false);
    expect(await dishRow()).toEqual({ is_available: false, available_again_at: null });
    await setAvailability(staff, false, true);
    await setAvailability(staff, true);
    expect(await dishRow()).toEqual({ is_available: true, available_again_at: null });
  });
});
