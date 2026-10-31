import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  approveRider,
  as,
  createServiceArea,
  createStore,
  createTestDb,
  createUser,
  queryAs,
} from './harness';

let db: PGlite;
let admin: string;
let customer: string;
let owner: string;
let store: string;
let address: string;
let burger: string;

const rpc = async <T>(user: string | null, sql: string, params: unknown[] = []): Promise<T> =>
  as(db, user, async (tx) => (await tx.query<{ r: T }>(`select ${sql} as r`, params)).rows[0]!.r);
const items = () => JSON.stringify([{ product_id: burger, quantity: 1 }]);
const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  admin = await createUser(db, { role: 'admin' });
  customer = await createUser(db, { role: 'customer' });
  owner = await createUser(db, { role: 'merchant' });
  store = await createStore(db, owner);
  address = (
    await db.query<{ id: string }>(
      `insert into public.customer_addresses (user_id, label, line1, city, latitude, longitude)
       values ($1, 'Home', '2 Customer Road', 'Testville', 24.87, 67.01) returning id`,
      [customer],
    )
  ).rows[0]!.id;
  burger = (
    await db.query<{ id: string }>(
      `insert into public.products (store_id, name, price) values ($1, 'Burger', 1000) returning id`,
      [store],
    )
  ).rows[0]!.id;
});
afterAll(async () => {
  await db?.close();
});

describe('scheduled orders', () => {
  it('accepts a time 45 minutes to 7 days ahead and stores it on the order', async () => {
    const quote = (at: string | null) =>
      rpc<{ ok: boolean; errors: Array<{ code: string }> }>(
        customer,
        `public.quote_order($1, $2, $3::jsonb, null, $4::timestamptz)`,
        [store, address, items(), at],
      );
    expect((await quote(inHours(0.25))).errors.map((e) => e.code)).toContain('schedule_invalid');
    expect((await quote(inHours(24 * 8))).errors.map((e) => e.code)).toContain('schedule_invalid');
    expect((await quote(inHours(3))).ok).toBe(true);

    const placed = await rpc<{ order_id: string; scheduled_for: string }>(
      customer,
      `public.place_order($1, $2, $3::jsonb, 'cash', gen_random_uuid(), null, null, $4::timestamptz)`,
      [store, address, items(), inHours(3)],
    );
    expect(placed.scheduled_for).not.toBeNull();
    await expect(
      rpc(
        customer,
        `public.place_order($1, $2, $3::jsonb, 'cash', gen_random_uuid(), null, null, $4::timestamptz)`,
        [store, address, items(), inHours(0.1)],
      ),
    ).rejects.toThrow(/45 minutes/);
  });

  it('can be scheduled while the store is closed now, but not for a closed time', async () => {
    // Open only 03:00–04:00 UTC daily (store timezone set to UTC for the test).
    await db.query(`update public.stores set timezone = 'UTC' where id = $1`, [store]);
    await db.query(`delete from public.store_hours where store_id = $1`, [store]);
    for (let d = 0; d < 7; d += 1) {
      await db.query(
        `insert into public.store_hours (store_id, day_of_week, opens_at, closes_at) values ($1, $2, '03:00', '04:00')`,
        [store, d],
      );
    }
    const next3am = new Date();
    next3am.setUTCHours(3, 30, 0, 0);
    if (next3am.getTime() < Date.now() + 3_600_000) next3am.setUTCDate(next3am.getUTCDate() + 1);
    const nextNoon = new Date(next3am);
    nextNoon.setUTCHours(12, 0, 0, 0);

    const codes = async (at: Date) =>
      (
        await rpc<{ errors: Array<{ code: string }> }>(
          customer,
          `public.quote_order($1, $2, $3::jsonb, null, $4::timestamptz)`,
          [store, address, items(), at.toISOString()],
        )
      ).errors.map((e) => e.code);
    expect(await codes(next3am)).toEqual([]);
    expect(await codes(nextNoon)).toContain('schedule_closed');
    await db.query(`delete from public.store_hours where store_id = $1`, [store]);
  });

  it('waits to offer a rider and reminds the restaurant when it is time to cook', async () => {
    const placed = await rpc<{ order_id: string }>(
      customer,
      `public.place_order($1, $2, $3::jsonb, 'cash', gen_random_uuid(), null, null, $4::timestamptz)`,
      [store, address, items(), inHours(2)],
    );
    const rider = await createUser(db, { role: 'rider' });
    await approveRider(db, rider);
    await db.query(
      `update public.rider_profiles set vehicle_type = 'motorbike' where user_id = $1`,
      [rider],
    );
    await rpc(rider, `public.rider_set_online(true, 24.861, 67.001)`);
    await rpc(owner, `public.merchant_update_order_status($1, 'accepted')`, [placed.order_id]);

    const offers = () =>
      db.query(`select 1 from public.delivery_assignments where order_id = $1`, [placed.order_id]);
    expect((await offers()).rows).toHaveLength(0);
    expect(
      Number(
        (await db.query<{ n: number }>(`select private.remind_scheduled_orders() as n`)).rows[0]!.n,
      ),
    ).toBe(0);

    // Time passes: the order is now due in 20 minutes.
    await db.query(
      `update public.orders set scheduled_for = now() + interval '20 minutes' where id = $1`,
      [placed.order_id],
    );
    await rpc(rider, `public.rider_get_work()`);
    expect((await offers()).rows).toHaveLength(1);
    expect(
      Number(
        (await db.query<{ n: number }>(`select private.remind_scheduled_orders() as n`)).rows[0]!.n,
      ),
    ).toBe(1);
    expect(
      Number(
        (await db.query<{ n: number }>(`select private.remind_scheduled_orders() as n`)).rows[0]!.n,
      ),
    ).toBe(0);
    const reminder = await queryAs<{ title: string }>(
      db,
      owner,
      `select title from public.notifications where title like 'Start scheduled order%'`,
    );
    expect(reminder).toHaveLength(1);
  });
});

describe('home banners', () => {
  it('shows only active banners in their window, and only admins manage them', async () => {
    await queryAs(
      db,
      admin,
      `insert into public.home_banners (title, action, store_id) values ('Burger week', 'store', $1)`,
      [store],
    );
    await queryAs(
      db,
      admin,
      `insert into public.home_banners (title, action, promo_code, starts_at) values ('Soon', 'promo', 'LATER10', now() + interval '1 day')`,
    );
    await queryAs(
      db,
      admin,
      `insert into public.home_banners (title, is_active) values ('Paused', false)`,
    );

    const visible = await as(
      db,
      null,
      async (tx) =>
        (await tx.query<{ title: string }>(`select title from public.home_banners order by title`))
          .rows,
    );
    expect(visible.map((b) => b.title)).toEqual(['Burger week']);
    await expect(
      queryAs(db, customer, `insert into public.home_banners (title) values ('Hacked')`),
    ).rejects.toThrow(/row-level security/);
    await expect(
      queryAs(
        db,
        admin,
        `insert into public.home_banners (title, action) values ('Broken', 'store')`,
      ),
    ).rejects.toThrow(/check constraint/);
  });
});
