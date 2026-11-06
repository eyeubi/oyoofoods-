import type { PGlite } from '@electric-sql/pglite';
import { travelMinutes } from '@oyoo/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  as,
  createOrder,
  createServiceArea,
  createStore,
  createTestDb,
  createUser,
} from './harness';

let db: PGlite;
let owner: string;
let customer: string;
let store: string;

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  owner = await createUser(db, { role: 'merchant' });
  store = await createStore(db, owner); // prep time 20 min (default)
  customer = await createUser(db);
});
afterAll(async () => {
  await db?.close();
});

/** Minutes from now to the order's delivery estimate, rounded. */
async function etaMinutes(order: string): Promise<number> {
  const r = await db.query<{ m: number }>(
    `select round(extract(epoch from estimated_delivery_at - now()) / 60)::int as m from public.orders where id = $1`,
    [order],
  );
  return r.rows[0]!.m;
}

const transition = (order: string, to: string, actor: string) =>
  db.query(
    `select private.apply_order_transition($1, $2::public.order_status, $3::public.actor_type)`,
    [order, to, actor],
  );

async function notificationsOf(user: string, type: string) {
  const r = await db.query<{ title: string; body: string }>(
    `select title, body from public.notifications where user_id = $1 and type = $2`,
    [user, type],
  );
  return r.rows;
}

describe('delivery estimate', () => {
  it('uses the same travel time as the apps', async () => {
    for (const meters of [0, 249, 250, 999, 1500, 12_345]) {
      const r = await db.query<{ m: number }>(`select private.travel_minutes($1) as m`, [meters]);
      expect(r.rows[0]!.m).toBe(travelMinutes(meters));
    }
    const unknown = await db.query<{ m: number }>(`select private.travel_minutes(null) as m`);
    expect(unknown.rows[0]!.m).toBe(travelMinutes(null));
  });

  it('follows the order: placed, accepted with a prep time, picked up', async () => {
    // The test order is 1.5 km away: 6 minutes of travel.
    const order = await createOrder(db, customer, store);
    expect(await etaMinutes(order)).toBe(20 + 5 + 6);

    await as(db, owner, (tx) =>
      tx.query(`select public.merchant_update_order_status($1, 'accepted', null, 15)`, [order]),
    );
    expect(await etaMinutes(order)).toBe(15 + 6 + 5);

    await transition(order, 'preparing', 'merchant');
    await transition(order, 'ready_for_pickup', 'merchant');
    await transition(order, 'picked_up', 'rider');
    expect(await etaMinutes(order)).toBe(6);
  });

  it('is never earlier than a scheduled time', async () => {
    const order = await createOrder(db, customer, store);
    await db.query(
      `update public.orders set scheduled_for = now() + interval '3 hours' where id = $1`,
      [order],
    );
    await as(db, owner, (tx) =>
      tx.query(`select public.merchant_update_order_status($1, 'accepted', null, 15)`, [order]),
    );
    expect(await etaMinutes(order)).toBe(180);
  });
});

describe('late-order alerts', () => {
  it('alerts the restaurant once when an order is 10 minutes past its ready time', async () => {
    const order = await createOrder(db, customer, store, 'accepted');
    const number = (
      await db.query<{ order_number: string }>(
        `select order_number from public.orders where id = $1`,
        [order],
      )
    ).rows[0]!.order_number;
    await db.query(
      `update public.orders set estimated_ready_at = now() - interval '5 minutes' where id = $1`,
      [order],
    );
    await db.query(`select private.notify_late_orders()`);
    expect(await notificationsOf(owner, 'store.order_late')).toHaveLength(0);

    await db.query(
      `update public.orders set estimated_ready_at = now() - interval '15 minutes' where id = $1`,
      [order],
    );
    await db.query(`select private.notify_late_orders()`);
    await db.query(`select private.notify_late_orders()`);
    const alerts = await notificationsOf(owner, 'store.order_late');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.title).toBe(`Order running late · ${number}`);
    expect(alerts[0]!.body).toMatch(/^It was due to be ready at \d\d:\d\d\.$/);
  });

  it('does not count a scheduled order as late before it has to leave', async () => {
    const before = (await notificationsOf(owner, 'store.order_late')).length;
    const order = await createOrder(db, customer, store, 'accepted');
    await db.query(
      `update public.orders set scheduled_for = now() + interval '2 hours' where id = $1`,
      [order],
    );
    await db.query(
      `update public.orders set estimated_ready_at = now() - interval '30 minutes' where id = $1`,
      [order],
    );
    await db.query(`select private.notify_late_orders()`);
    expect(await notificationsOf(owner, 'store.order_late')).toHaveLength(before);
  });

  it('apologises to the customer once, in their language, when delivery is 10 minutes late', async () => {
    const urdu = await createUser(db);
    await db.query(`update public.profiles set locale = 'ur' where id = $1`, [urdu]);
    const order = await createOrder(db, urdu, store, 'on_the_way');
    await db.query(
      `update public.orders set estimated_delivery_at = now() - interval '11 minutes' where id = $1`,
      [order],
    );
    await db.query(`select private.notify_late_orders()`);
    await db.query(`select private.notify_late_orders()`);
    const alerts = await notificationsOf(urdu, 'order.late');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.title).toMatch(/^آرڈر میں تاخیر · OY\d+$/);
    expect(alerts[0]!.body).toBe(
      'معذرت، آپ کے آرڈر میں توقع سے زیادہ وقت لگ رہا ہے۔ ہم اس پر نظر رکھے ہوئے ہیں۔',
    );

    // Delivered orders are never reported late.
    const done = await createOrder(db, urdu, store, 'delivered');
    await db.query(
      `update public.orders set estimated_delivery_at = now() - interval '1 hour' where id = $1`,
      [done],
    );
    await db.query(`select private.notify_late_orders()`);
    expect(await notificationsOf(urdu, 'order.late')).toHaveLength(1);
  });
});
