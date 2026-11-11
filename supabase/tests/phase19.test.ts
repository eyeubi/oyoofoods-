import type { PGlite } from '@electric-sql/pglite';
import { answerDeadline } from '@oyoo/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  as,
  approveRider,
  assignRider,
  createOrder,
  createServiceArea,
  createStore,
  createTestDb,
  createUser,
} from './harness';

let db: PGlite;
let owner: string;
let customer: string;
let admin: string;
let store: string;

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  owner = await createUser(db, { role: 'merchant' });
  store = await createStore(db, owner); // prep time 20 min (default)
  customer = await createUser(db);
  admin = await createUser(db, { role: 'admin' });
});
afterAll(async () => {
  await db?.close();
});

/** A placed order whose clock started `minutes` ago. */
async function placedAgo(minutes: number, user = customer): Promise<string> {
  const order = await createOrder(db, user, store);
  await db.query(
    `update public.orders set placed_at = now() - make_interval(mins => $2) where id = $1`,
    [order, minutes],
  );
  return order;
}

const run = () => db.query(`select private.handle_unanswered_orders()`);
const statusOf = async (order: string) =>
  (await db.query<{ status: string }>(`select status from public.orders where id = $1`, [order]))
    .rows[0]!.status;
const notes = async (user: string, type: string) =>
  (
    await db.query<{ title: string; body: string; data: { order_id: string } }>(
      `select title, body, data from public.notifications where user_id = $1 and type = $2 order by created_at`,
      [user, type],
    )
  ).rows;

describe('orders the restaurant does not answer', () => {
  it('leaves new orders alone for the first 3 minutes', async () => {
    const order = await placedAgo(2);
    await run();
    expect(await statusOf(order)).toBe('placed');
    expect(
      (await notes(owner, 'store.order_waiting')).filter((n) => n.data.order_id === order),
    ).toHaveLength(0);
  });

  it('reminds the restaurant once after 3 minutes', async () => {
    const order = await placedAgo(4);
    await run();
    await run();
    const waiting = (await notes(owner, 'store.order_waiting')).filter(
      (n) => n.data.order_id === order,
    );
    expect(waiting).toHaveLength(1);
    expect(waiting[0]!.title).toMatch(/^Order waiting · OY/);
    expect(await statusOf(order)).toBe('placed');
  });

  it('cancels after the time limit, tells the customer why and the restaurant it missed it', async () => {
    const order = await placedAgo(11);
    await run();
    expect(await statusOf(order)).toBe('cancelled');
    const history = await db.query<{ actor: string; reason: string }>(
      `select actor, reason from public.order_status_history where order_id = $1 and to_status = 'cancelled'`,
      [order],
    );
    expect(history.rows[0]).toEqual({
      actor: 'system',
      reason: 'The restaurant did not respond in time.',
    });
    const customerNote = (await notes(customer, 'order.status')).find(
      (n) => n.data.order_id === order,
    );
    expect(customerNote!.body).toBe(
      'Your order has been cancelled. Reason: The restaurant did not respond in time.',
    );
    const missed = (await notes(owner, 'store.order_missed')).find(
      (n) => n.data.order_id === order,
    );
    expect(missed!.body).toBe('It was cancelled because nobody accepted it in 10 minutes.');
  });

  it('follows the admin setting for the time limit', async () => {
    await db.query(`update public.platform_settings set merchant_accept_minutes = 20`);
    const order = await placedAgo(15);
    await run();
    expect(await statusOf(order)).toBe('placed');
    await db.query(`update public.platform_settings set merchant_accept_minutes = 10`);
    await expect(
      db.query(`update public.platform_settings set merchant_accept_minutes = 2`),
    ).rejects.toThrow();
  });

  it('counts scheduled orders from when the kitchen should start', async () => {
    // Due in 3 hours: the kitchen starts 35 minutes before, so nothing happens yet.
    const order = await placedAgo(60);
    await db.query(
      `update public.orders set scheduled_for = now() + interval '3 hours' where id = $1`,
      [order],
    );
    await run();
    expect(await statusOf(order)).toBe('placed');
    // Due in 20 minutes: the kitchen should have started 15 minutes ago.
    await db.query(
      `update public.orders set scheduled_for = now() + interval '20 minutes' where id = $1`,
      [order],
    );
    await run();
    expect(await statusOf(order)).toBe('cancelled');
  });

  it('tells Urdu readers in Urdu, reason included', async () => {
    const urdu = await createUser(db);
    await db.query(`update public.profiles set locale = 'ur' where id = $1`, [urdu]);
    const order = await placedAgo(11, urdu);
    await run();
    const note = (await notes(urdu, 'order.status')).find((n) => n.data.order_id === order)!;
    expect(note.body).toBe(
      'آپ کا آرڈر منسوخ کر دیا گیا ہے۔ وجہ: ریسٹورنٹ نے وقت پر جواب نہیں دیا۔',
    );
  });
});

describe('answer clock', () => {
  it('matches the apps (answerDeadline)', async () => {
    const placedAt = '2026-11-11T12:00:00Z';
    for (const scheduledFor of [null, '2026-11-11T15:00:00Z', '2026-11-11T12:20:00Z']) {
      const order = await createOrder(db, customer, store);
      await db.query(`update public.orders set placed_at = $2, scheduled_for = $3 where id = $1`, [
        order,
        placedAt,
        scheduledFor,
      ]);
      const r = await db.query<{ t: Date }>(
        `select private.answer_clock_start(o, 20) as t from public.orders o where o.id = $1`,
        [order],
      );
      const ts = answerDeadline({ placedAt, scheduledFor, prepMinutes: 20, limitMinutes: 10 });
      expect(new Date(r.rows[0]!.t).toISOString()).toBe(ts.startsAt.toISOString());
      await db.query(`update public.orders set status = 'cancelled' where id = $1`, [order]);
    }
  });
});

describe('admin attention list', () => {
  const attention = () =>
    as(
      db,
      admin,
      async (tx) =>
        (
          await tx.query<{ r: Array<{ id: string; kind: string }> }>(
            `select public.admin_attention_orders() as r`,
          )
        ).rows[0]!.r,
    );

  it('lists unanswered, riderless and late orders, and is for admins only', async () => {
    const waiting = await placedAgo(5);
    const noRider = await createOrder(db, customer, store, 'accepted');
    await db.query(
      `insert into public.order_status_history (order_id, from_status, to_status, actor, created_at)
       values ($1, 'placed', 'accepted', 'merchant', now() - interval '12 minutes')`,
      [noRider],
    );
    const covered = await createOrder(db, customer, store, 'accepted');
    await db.query(
      `insert into public.order_status_history (order_id, from_status, to_status, actor, created_at)
       values ($1, 'placed', 'accepted', 'merchant', now() - interval '12 minutes')`,
      [covered],
    );
    const rider = await createUser(db, { role: 'rider' });
    await approveRider(db, rider);
    await assignRider(db, covered, rider, 'accepted');
    const late = await createOrder(db, customer, store, 'on_the_way');
    await db.query(
      `update public.orders set estimated_delivery_at = now() - interval '15 minutes' where id = $1`,
      [late],
    );

    const list = await attention();
    const kindOf = (id: string) => list.find((x) => x.id === id)?.kind;
    expect(kindOf(waiting)).toBe('waiting_restaurant');
    expect(kindOf(noRider)).toBe('no_rider');
    expect(kindOf(covered)).toBeUndefined();
    expect(kindOf(late)).toBe('late');

    await expect(
      as(db, customer, (tx) => tx.query(`select public.admin_attention_orders()`)),
    ).rejects.toThrow();
  });
});
