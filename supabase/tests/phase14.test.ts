import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  approveRider,
  assignRider,
  createOrder,
  createServiceArea,
  createStore,
  createTestDb,
  createUser,
  queryAs,
} from './harness';

let db: PGlite;
let customer: string;
let rider: string;
let store: string;
let order: string;
let orderNumber: string;

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  const owner = await createUser(db, { role: 'merchant' });
  store = await createStore(db, owner);
  customer = await createUser(db);
  rider = await createUser(db, { role: 'rider' });
  await approveRider(db, rider);
  order = await createOrder(db, customer, store, 'picked_up');
  await assignRider(db, order, rider, 'picked_up');
  orderNumber = (
    await db.query<{ order_number: string }>(
      `select order_number from public.orders where id = $1`,
      [order],
    )
  ).rows[0]!.order_number;
});
afterAll(async () => {
  await db?.close();
});

const send = (user: string, orderId: string, body: string) =>
  queryAs(db, user, `select public.send_order_message($1, $2) as id`, [orderId, body]);

const messages = (user: string, orderId: string) =>
  queryAs<{ sender_role: string; body: string; read_at: string | null }>(
    db,
    user,
    `select sender_role, body, read_at from public.order_messages where order_id = $1 order by created_at, id`,
    [orderId],
  );

async function lastNotification(user: string) {
  const r = await db.query<{
    type: string;
    title: string;
    body: string;
    data: { order_id: string };
  }>(
    `select type, title, body, data from public.notifications where user_id = $1 order by created_at desc limit 1`,
    [user],
  );
  return r.rows[0];
}

describe('order chat', () => {
  it('lets the customer and the delivering rider write to each other, notifying the other side', async () => {
    await send(customer, order, '  Green gate next to the mosque  ');
    expect(await lastNotification(rider)).toMatchObject({
      type: 'delivery.message',
      title: `Message from the customer · ${orderNumber}`,
      body: 'Green gate next to the mosque',
      data: { order_id: order },
    });

    await send(rider, order, 'Arriving in 5 minutes');
    expect(await lastNotification(customer)).toMatchObject({
      type: 'order.message',
      title: `Message from your rider · ${orderNumber}`,
      body: 'Arriving in 5 minutes',
    });

    const expected = [
      { sender_role: 'customer', body: 'Green gate next to the mosque', read_at: null },
      { sender_role: 'rider', body: 'Arriving in 5 minutes', read_at: null },
    ];
    expect(await messages(customer, order)).toEqual(expected);
    expect(await messages(rider, order)).toEqual(expected);
  });

  it('marks only the other side’s messages as read', async () => {
    const changed = await queryAs<{ n: number }>(
      db,
      customer,
      `select public.mark_order_messages_read($1) as n`,
      [order],
    );
    expect(changed[0]!.n).toBe(1);
    const rows = await messages(customer, order);
    expect(rows.find((m) => m.sender_role === 'rider')!.read_at).not.toBeNull();
    expect(rows.find((m) => m.sender_role === 'customer')!.read_at).toBeNull();
  });

  it('keeps everyone else out', async () => {
    const stranger = await createUser(db);
    const otherRider = await createUser(db, { role: 'rider' });
    await approveRider(db, otherRider);
    for (const user of [stranger, otherRider]) {
      expect(await messages(user, order)).toEqual([]);
      await expect(send(user, order, 'hello')).rejects.toThrow('Order not found');
    }
    // No direct writes, even to one's own order.
    await expect(
      queryAs(
        db,
        customer,
        `insert into public.order_messages (order_id, sender_id, sender_role, body) values ($1, $2, 'rider', 'x')`,
        [order, customer],
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it('is read-only once the delivery is over, and needs a rider to open', async () => {
    const done = await createOrder(db, customer, store, 'delivered');
    await assignRider(db, done, rider, 'delivered');
    await expect(send(customer, done, 'Thanks!')).rejects.toThrow(
      'Chat is open only while a rider is delivering this order',
    );
    const waiting = await createOrder(db, customer, store, 'preparing');
    await expect(send(customer, waiting, 'Hello?')).rejects.toThrow(
      'Chat is open only while a rider is delivering this order',
    );
    // The finished chat stays readable for both sides.
    expect(await messages(rider, done)).toEqual([]);
  });

  it('checks the length and sends the title in Urdu to Urdu readers', async () => {
    await expect(send(customer, order, '   ')).rejects.toThrow('Messages are 1 to 500 characters');
    await expect(send(customer, order, 'x'.repeat(501))).rejects.toThrow(
      'Messages are 1 to 500 characters',
    );
    await db.query(`update public.profiles set locale = 'ur' where id = $1`, [rider]);
    await send(customer, order, 'Please call when you arrive');
    expect(await lastNotification(rider)).toMatchObject({
      title: `کسٹمر کا پیغام · ${orderNumber}`,
      body: 'Please call when you arrive',
    });
  });
});
