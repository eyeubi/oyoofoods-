import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  as,
  createOrder,
  createServiceArea,
  createStore,
  createTestDb,
  createUser,
  queryAs,
} from './harness';

let db: PGlite;
let owner: string;
let store: string;

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  owner = await createUser(db, { role: 'merchant' });
  store = await createStore(db, owner);
});
afterAll(async () => {
  await db?.close();
});

async function setLocale(userId: string, locale: string) {
  return queryAs(
    db,
    userId,
    `update public.profiles set locale = $1 where id = $2 returning locale`,
    [locale, userId],
  );
}

async function latestNotification(userId: string) {
  const r = await db.query<{ title: string; body: string }>(
    `select title, body from public.notifications where user_id = $1 order by created_at desc, id limit 1`,
    [userId],
  );
  return r.rows[0];
}

async function notify(userId: string, type: string, title: string, body: string) {
  await db.query(
    `insert into public.notifications (user_id, type, title, body) values ($1, $2, $3, $4)`,
    [userId, type, title, body],
  );
  return latestNotification(userId);
}

describe('profile language', () => {
  it('lets people set only their own language, to a supported value', async () => {
    const a = await createUser(db);
    const b = await createUser(db);
    expect(await setLocale(a, 'ur')).toEqual([{ locale: 'ur' }]);
    // Someone else's row is invisible to the update (RLS), so nothing changes.
    expect(
      await queryAs(db, a, `update public.profiles set locale = 'ur' where id = $1 returning id`, [
        b,
      ]),
    ).toEqual([]);
    await expect(setLocale(a, 'fr')).rejects.toThrow(/check constraint/);
  });
});

describe('notifications in the recipient’s language', () => {
  it('translates order status updates for Urdu readers and keeps the reason as written', async () => {
    const customer = await createUser(db);
    await setLocale(customer, 'ur');
    const order = await createOrder(db, customer, store);
    const number = (
      await db.query<{ order_number: string }>(
        `select order_number from public.orders where id = $1`,
        [order],
      )
    ).rows[0]!.order_number;

    await as(db, owner, (tx) =>
      tx.query(
        `select public.merchant_update_order_status($1, 'rejected', 'Kitchen closed early')`,
        [order],
      ),
    );
    expect(await latestNotification(customer)).toEqual({
      title: `آرڈر قبول نہیں ہوا · ${number}`,
      body: 'ریسٹورنٹ آپ کا آرڈر قبول نہیں کر سکا۔ وجہ: Kitchen closed early',
    });
  });

  it('leaves English readers’ notifications unchanged', async () => {
    const customer = await createUser(db);
    expect(
      await notify(customer, 'order.status', 'Delivered · OY100009', 'Enjoy your meal!'),
    ).toEqual({
      title: 'Delivered · OY100009',
      body: 'Enjoy your meal!',
    });
  });

  it('fills values into the Urdu templates', async () => {
    const rider = await createUser(db, { role: 'rider' });
    await setLocale(rider, 'ur');
    expect(
      await notify(
        rider,
        'delivery.offer',
        'New delivery offer',
        'Pickup at Gilgit Grill. Respond within 45 seconds.',
      ),
    ).toEqual({
      title: 'ڈیلیوری کی نئی پیشکش',
      body: 'Gilgit Grill سے پک اپ۔ 45 سیکنڈ میں جواب دیں۔',
    });

    await setLocale(owner, 'ur');
    expect(
      await notify(
        owner,
        'order.new',
        'Start scheduled order OY100010',
        'Due at 19:30. Time to start preparing.',
      ),
    ).toEqual({
      title: 'شیڈول آرڈر OY100010 کی تیاری شروع کریں',
      body: 'ڈیلیوری کا وقت 19:30 ہے۔ تیاری شروع کر دیں۔',
    });
    expect(
      await notify(owner, 'store.member_joined', 'New team member', 'Sana joined as manager.'),
    ).toEqual({
      title: 'ٹیم کا نیا رکن',
      body: 'Sana بطور مینیجر ٹیم میں شامل ہو گئے ہیں۔',
    });
    expect(await notify(owner, 'order.review', 'New 5★ review', 'Best chapshuro in town')).toEqual({
      title: 'نیا 5★ ریویو',
      body: 'Best chapshuro in town',
    });
  });

  it('keeps free text and unknown messages as written', async () => {
    const customer = await createUser(db);
    await setLocale(customer, 'ur');
    expect(
      await notify(
        customer,
        'support.reply',
        'Reply from Oyoo support',
        'Sorry about that. Reason: the rider was delayed.',
      ),
    ).toEqual({
      title: 'Oyoo سپورٹ کا جواب',
      body: 'Sorry about that. Reason: the rider was delayed.',
    });
    expect(await notify(customer, 'other', 'Something new', 'Not a known template.')).toEqual({
      title: 'Something new',
      body: 'Not a known template.',
    });
  });
});
