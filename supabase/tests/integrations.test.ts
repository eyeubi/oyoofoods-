import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  approveRider,
  as,
  assignRider,
  createServiceArea,
  createStore,
  createTestDb,
  createUser,
  queryAs,
} from './harness';

interface Placed {
  order_id: string;
  order_number: string;
  status: string;
  total: number;
}

let db: PGlite;
let admin: string;
let customer: string;
let otherCustomer: string;
let merchant: string;
let store: string;
let address: string;
let burger: string;

const rpc = async <T>(user: string, sql: string, params: unknown[] = []): Promise<T> =>
  as(db, user, async (tx) => (await tx.query<{ r: T }>(`select ${sql} as r`, params)).rows[0]!.r);

/** Runs SQL the way an Edge Function with the service role key would. */
const service = async <T>(sql: string, params: unknown[] = []): Promise<T> =>
  db.transaction(async (tx) => {
    await tx.exec('set local role service_role');
    return (await tx.query<{ r: T }>(`select ${sql} as r`, params)).rows[0]!.r;
  });

const place = async (method: 'cash' | 'online', quantity = 1, promo: string | null = null) => {
  // Stay under the 5-orders-per-10-minutes limit without ageing unpaid orders towards expiry.
  await db.query(
    `update public.orders set created_at = created_at - interval '11 minutes'
     where customer_id = $1 and status <> 'pending_payment'`,
    [customer],
  );
  return rpc<Placed>(
    customer,
    `public.place_order($1, $2, $3::jsonb, $4::public.payment_method, gen_random_uuid(), $5)`,
    [store, address, JSON.stringify([{ product_id: burger, quantity }]), method, promo],
  );
};

const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows[0]!;

const stock = async () =>
  Number(
    (
      await one<{ s: number }>(`select stock_quantity as s from public.products where id = $1`, [
        burger,
      ])
    ).s,
  );

/** Creates the Safepay checkout for an online order, as the payments-start function does. */
async function startCheckout(order: Placed, tracker: string) {
  const prepared = await service<{ payment_id: string; amount: number }>(
    `public.payment_prepare_checkout($1, $2)`,
    [order.order_id, customer],
  );
  await service(`public.payment_attach_tracker($1, $2)`, [prepared.payment_id, tracker]);
  return prepared;
}

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  admin = await createUser(db, { role: 'admin' });
  customer = await createUser(db, { role: 'customer', fullName: 'Casey Customer' });
  otherCustomer = await createUser(db, { role: 'customer' });
  merchant = await createUser(db, { role: 'merchant' });
  store = await createStore(db, merchant);
  address = (
    await one<{ id: string }>(
      `insert into public.customer_addresses (user_id, label, line1, city, latitude, longitude)
       values ($1, 'Home', '2 Customer Road', 'Testville', 24.87, 67.01) returning id`,
      [customer],
    )
  ).id;
  burger = (
    await one<{ id: string }>(
      `insert into public.products (store_id, name, price, stock_quantity) values ($1, 'Burger', 1000, 50) returning id`,
      [store],
    )
  ).id;
  await db.query(
    `insert into public.promo_codes (code, discount_type, value) values ('SAVE10', 'percent', 1000)`,
  );
});
afterAll(async () => {
  await db?.close();
});

describe('online checkout', () => {
  it('stays unavailable until an admin enables online payments', async () => {
    await expect(place('online')).rejects.toThrow(/not available yet/);
    await db.query(`update public.platform_settings set online_payments_enabled = true`);
  });

  it('creates an unpaid order the restaurant does not see as new until it is paid', async () => {
    const before = await stock();
    const order = await place('online', 2);
    expect(order.status).toBe('pending_payment');
    expect(await stock()).toBe(before - 2);
    const payment = await one(
      `select provider, status, amount from public.payments where order_id = $1`,
      [order.order_id],
    );
    expect(payment).toMatchObject({ provider: 'safepay', status: 'pending' });
    expect(Number(payment.amount)).toBe(order.total);
    const alerts = await queryAs(
      db,
      merchant,
      `select 1 from public.notifications where data ->> 'order_id' = $1`,
      [order.order_id],
    );
    expect(alerts).toHaveLength(0);
  });

  it('confirms a payment only for the stored amount, once, and then alerts the restaurant', async () => {
    const order = await place('online');
    await expect(
      service(`public.payment_prepare_checkout($1, $2)`, [order.order_id, otherCustomer]),
    ).rejects.toThrow(/not found/);
    const prepared = await startCheckout(order, 'track_ok_1');
    expect(Number(prepared.amount)).toBe(order.total);

    expect(
      await service(`public.payment_confirm('safepay', 'track_ok_1', $1)`, [order.total - 1]),
    ).toBe('amount_mismatch');
    expect(
      (await one(`select status from public.orders where id = $1`, [order.order_id])).status,
    ).toBe('pending_payment');
    expect(
      await service(`public.payment_confirm('safepay', 'track_ok_1', $1)`, [order.total]),
    ).toBe('confirmed');
    expect(
      await service(`public.payment_confirm('safepay', 'track_ok_1', $1)`, [order.total]),
    ).toBe('already_confirmed');
    expect(
      await one(`select status, payment_status from public.orders where id = $1`, [order.order_id]),
    ).toEqual({
      status: 'placed',
      payment_status: 'succeeded',
    });
    const alerts = await queryAs(
      db,
      merchant,
      `select type from public.notifications where data ->> 'order_id' = $1`,
      [order.order_id],
    );
    expect(alerts).toEqual([{ type: 'order.new' }]);
    await expect(service(`public.payment_confirm('safepay', 'track_unknown', 1)`)).rejects.toThrow(
      /Unknown/,
    );
  });

  it('keeps payment state changes away from every client role', async () => {
    const order = await place('online');
    await startCheckout(order, 'track_guard');
    for (const user of [customer, merchant, admin]) {
      await expect(
        rpc(user, `public.payment_confirm('safepay', 'track_guard', $1)`, [order.total]),
      ).rejects.toThrow(/permission denied/);
      await expect(
        rpc(user, `public.payment_prepare_checkout($1, $2)`, [order.order_id, customer]),
      ).rejects.toThrow(/permission denied/);
    }
    await expect(
      as(db, null, (tx) =>
        tx.query(`select public.payment_record_event('safepay', 'e', 't', '{}')`),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it('stores each provider event once', async () => {
    const payload = JSON.stringify({ data: { tracker: 'track_ok_1' } });
    expect(
      await service(
        `public.payment_record_event('safepay', 'evt_1', 'payment.succeeded', $1::jsonb)`,
        [payload],
      ),
    ).toBe(true);
    expect(
      await service(
        `public.payment_record_event('safepay', 'evt_1', 'payment.succeeded', $1::jsonb)`,
        [payload],
      ),
    ).toBe(false);
    const event = await one<{ payment_id: string | null }>(
      `select payment_id from public.payment_events where event_id = 'evt_1'`,
    );
    expect(event.payment_id).not.toBeNull();
  });

  it('expires unpaid orders, releases stock and promo usage, and refunds a late payment', async () => {
    const before = await stock();
    const order = await place('online', 3, 'SAVE10');
    await startCheckout(order, 'track_late');
    expect(
      Number(
        (await one(`select times_redeemed from public.promo_codes where code = 'SAVE10'`))
          .times_redeemed,
      ),
    ).toBe(1);
    await db.query(
      `update public.orders set created_at = now() - interval '31 minutes' where id = $1`,
      [order.order_id],
    );
    await expect(
      service(`public.payment_prepare_checkout($1, $2)`, [order.order_id, customer]),
    ).rejects.toThrow(/run out/);

    expect(Number((await one(`select private.expire_unpaid_orders() as n`)).n)).toBe(1);
    expect(
      (await one(`select status from public.orders where id = $1`, [order.order_id])).status,
    ).toBe('payment_failed');
    expect(await stock()).toBe(before);
    expect(
      Number(
        (await one(`select times_redeemed from public.promo_codes where code = 'SAVE10'`))
          .times_redeemed,
      ),
    ).toBe(0);

    // The payment arrives anyway: the customer is owed a refund.
    await db.query(`update public.payments set status = 'pending' where order_id = $1`, [
      order.order_id,
    ]);
    expect(
      await service(`public.payment_confirm('safepay', 'track_late', $1)`, [order.total]),
    ).toBe('refund_queued');
    const refund = await one(`select amount, status from public.refunds where order_id = $1`, [
      order.order_id,
    ]);
    expect(refund).toMatchObject({ status: 'pending' });
    expect(Number(refund.amount)).toBe(order.total);
  });

  it('releases stock when a cash order is cancelled before the restaurant accepts', async () => {
    const before = await stock();
    const order = await place('cash', 4);
    expect(await stock()).toBe(before - 4);
    await rpc(customer, `public.customer_cancel_order($1, 'Changed my mind')`, [order.order_id]);
    expect(await stock()).toBe(before);
  });
});

describe('refunds', () => {
  it('queues a full refund when a paid order is rejected and records the provider reference', async () => {
    const order = await place('online');
    await startCheckout(order, 'track_rejected');
    await service(`public.payment_confirm('safepay', 'track_rejected', $1)`, [order.total]);
    await rpc(merchant, `public.merchant_update_order_status($1, 'rejected', 'Kitchen closed')`, [
      order.order_id,
    ]);

    const refund = await one<{ id: string; amount: number }>(
      `select id, amount from public.refunds where order_id = $1`,
      [order.order_id],
    );
    expect(Number(refund.amount)).toBe(order.total);
    expect(
      (await one(`select payment_status from public.orders where id = $1`, [order.order_id]))
        .payment_status,
    ).toBe('refund_pending');
    await expect(
      rpc(admin, `public.admin_complete_refund($1, 'succeeded')`, [refund.id]),
    ).rejects.toThrow(/reference/);
    await expect(
      rpc(merchant, `public.admin_complete_refund($1, 'succeeded', 'X')`, [refund.id]),
    ).rejects.toThrow();
    await rpc(admin, `public.admin_complete_refund($1, 'succeeded', 'SFPY-RF-1')`, [refund.id]);
    expect(
      (await one(`select payment_status from public.orders where id = $1`, [order.order_id]))
        .payment_status,
    ).toBe('refunded');
    const note = await queryAs(
      db,
      customer,
      `select 1 from public.notifications where type = 'order.refund'`,
    );
    expect(note).toHaveLength(1);
    // Nothing was settled for a rejected order, so no ledger entries are needed.
    expect(
      (
        await db.query(`select 1 from public.financial_ledger_entries where order_id = $1`, [
          order.order_id,
        ])
      ).rows,
    ).toHaveLength(0);
  });

  it('balances the ledger for a partial refund on a delivered order charged to the restaurant', async () => {
    const order = await place('cash');
    const rider = await createUser(db, { role: 'rider' });
    await approveRider(db, rider);
    // Walk the order through the state machine as an admin would.
    for (const to of ['accepted', 'preparing', 'ready_for_pickup']) {
      await rpc(merchant, `public.merchant_update_order_status($1, $2::public.order_status)`, [
        order.order_id,
        to,
      ]);
    }
    await db.query(
      `update public.delivery_assignments set status = 'cancelled' where order_id = $1`,
      [order.order_id],
    );
    await assignRider(db, order.order_id, rider, 'accepted');
    for (const to of ['picked_up', 'on_the_way', 'delivered']) {
      await rpc(admin, `public.admin_update_order_status($1, $2::public.order_status, 'test')`, [
        order.order_id,
        to,
      ]);
    }

    await expect(
      rpc(admin, `public.admin_request_refund($1, $2, 'Missing drink', 'merchant')`, [
        order.order_id,
        order.total + 1,
      ]),
    ).rejects.toThrow(/at most/);
    const refundId = await rpc<string>(
      admin,
      `public.admin_request_refund($1, 300, 'Missing drink', 'merchant')`,
      [order.order_id],
    );
    await rpc(admin, `public.admin_complete_refund($1, 'succeeded', 'CASH-77')`, [refundId]);

    const lines = await db.query<{ account_type: string; amount: number }>(
      `select account_type, amount from public.financial_ledger_entries where order_id = $1 and entry_type = 'refund'`,
      [order.order_id],
    );
    expect(Object.fromEntries(lines.rows.map((l) => [l.account_type, Number(l.amount)]))).toEqual({
      platform_cash: 300,
      merchant: -300,
    });
    const all = await one<{ s: number }>(
      `select sum(amount) as s from public.financial_ledger_entries where order_id = $1`,
      [order.order_id],
    );
    expect(Number(all.s)).toBe(0);
    expect(
      (await one(`select payment_status from public.orders where id = $1`, [order.order_id]))
        .payment_status,
    ).toBe('partially_refunded');
  });
});

describe('push notifications', () => {
  it('queues a push for each device of the app the notification belongs to', async () => {
    const both = await createUser(db, { role: 'rider' });
    await approveRider(db, both);
    await db.query(
      `insert into public.device_tokens (user_id, token, platform, app) values
         ($1, 'ExponentPushToken[rider-device]', 'android', 'rider'),
         ($1, 'ExponentPushToken[customer-device]', 'android', 'customer')`,
      [both],
    );
    await db.query(
      `insert into public.notifications (user_id, type, title, body) values ($1, 'delivery.offer', 'New delivery offer', 'Pickup soon')`,
      [both],
    );
    const queued = await db.query<{ token: string; status: string }>(
      `select t.token, o.status from public.push_outbox o join public.device_tokens t on t.id = o.device_token_id
       join public.notifications n on n.id = o.notification_id where n.user_id = $1`,
      [both],
    );
    // Without pg_net (as in tests) messages stay queued; on Supabase they are sent at once.
    expect(queued.rows).toEqual([{ token: 'ExponentPushToken[rider-device]', status: 'queued' }]);
    expect(
      await queryAs(db, both, `select * from public.push_outbox`).catch((e: Error) => e.message),
    ).toMatch(/permission denied/);
  });

  it('maps notification types to apps', async () => {
    const r = await db.query<{ a: string; b: string; c: string; d: string }>(
      `select private.notification_app('delivery.offer') a, private.notification_app('order.new') b,
              private.notification_app('order.status') c, private.notification_app('rider.cash_deposit') d`,
    );
    expect(r.rows[0]).toEqual({ a: 'rider', b: 'merchant', c: 'customer', d: 'rider' });
  });
});

describe('customer delivery tracking', () => {
  it('shows the assigned rider’s first name and position to the order’s customer only', async () => {
    const order = await place('cash');
    const rider = await createUser(db, { role: 'rider', fullName: 'Rafi Rider Khan' });
    await approveRider(db, rider);
    await db.query(
      `update public.rider_profiles set vehicle_type = 'motorbike' where user_id = $1`,
      [rider],
    );
    expect(await rpc(customer, `public.customer_delivery_status($1)`, [order.order_id])).toBeNull();
    await assignRider(db, order.order_id, rider, 'accepted');
    await db.query(
      `insert into public.rider_locations (rider_id, latitude, longitude, recorded_at) values ($1, 24.865, 67.005, now())`,
      [rider],
    );
    const s = await rpc<Record<string, unknown>>(customer, `public.customer_delivery_status($1)`, [
      order.order_id,
    ]);
    expect(s).toMatchObject({ rider_name: 'Rafi', vehicle_type: 'motorbike', latitude: 24.865 });
    await expect(
      rpc(otherCustomer, `public.customer_delivery_status($1)`, [order.order_id]),
    ).rejects.toThrow(/not found/);
  });
});
