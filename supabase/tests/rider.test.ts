import type { PGlite } from '@electric-sql/pglite';
import { calculateRiderFee } from '@oyoo/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  approveRider,
  as,
  createOrder,
  createServiceArea,
  createStore,
  createTestDb,
  createUser,
  queryAs,
} from './harness';

interface Work {
  is_online: boolean;
  offer: null | {
    id: string;
    order_id: string;
    rider_fee: number;
    cash_to_collect: number;
    store: { name: string };
    [key: string]: unknown;
  };
  active: null | {
    id: string;
    status: string;
    order: { id: string; status: string; contact_phone: string | null; items: unknown[] };
  };
}
interface Point {
  lat: number;
  lng: number;
}

let db: PGlite;
let admin: string;
let customer: string;
let seq = 0;

const BASE_FEE = 150;
const PER_KM = 30;
const ORDER_DISTANCE = 1500; // set by createOrder
const RIDER_FEE = calculateRiderFee(BASE_FEE, PER_KM, ORDER_DISTANCE);

/** About `meters` north of a point. */
const north = (p: Point, meters: number): Point => ({ lat: p.lat + meters / 111_320, lng: p.lng });

const rpc = async <T>(user: string, sql: string, params: unknown[] = []): Promise<T> =>
  as(db, user, async (tx) => (await tx.query<{ r: T }>(`select ${sql} as r`, params)).rows[0]!.r);

const work = (rider: string) => rpc<Work>(rider, 'public.rider_get_work()');
const respond = (rider: string, assignment: string, accept: boolean, reason?: string) =>
  rpc<Work>(rider, 'public.rider_respond_to_offer($1, $2, $3)', [
    assignment,
    accept,
    reason ?? null,
  ]);
const step = (rider: string, assignment: string, s: string, reason?: string) =>
  rpc<Work>(rider, 'public.rider_delivery_step($1, $2, $3)', [assignment, s, reason ?? null]);
const complete = (rider: string, assignment: string, code: string) =>
  rpc<{ ok: boolean; attempts_left: number; error?: string }>(
    rider,
    'public.rider_complete_delivery($1, $2)',
    [assignment, code],
  );
const merchantStatus = (owner: string, order: string, to: string, reason?: string) =>
  rpc(owner, 'public.merchant_update_order_status($1, $2::public.order_status, $3)', [
    order,
    to,
    reason ?? null,
  ]);

/**
 * Each scenario gets its own store far away from every other scenario, so riders and orders
 * left over from earlier tests are never inside the dispatch radius.
 */
async function scenario() {
  seq += 1;
  const at: Point = { lat: 1 + seq * 0.5, lng: 30 };
  const owner = await createUser(db, { role: 'merchant' });
  const store = await createStore(db, owner, { name: `Kitchen ${seq}` });
  await db.query(`update public.stores set latitude = $2, longitude = $3 where id = $1`, [
    store,
    at.lat,
    at.lng,
  ]);
  const order = await createOrder(db, customer, store);
  return { at, owner, store, order };
}

async function onlineRider(at: Point): Promise<string> {
  const rider = await createUser(db, { role: 'rider' });
  await approveRider(db, rider);
  await db.query(`update public.rider_profiles set vehicle_type = 'motorbike' where user_id = $1`, [
    rider,
  ]);
  await rpc(rider, 'public.rider_set_online(true, $1, $2)', [at.lat, at.lng]);
  return rider;
}

/** Accepted, picked-up delivery for `rider`; returns the assignment id. */
async function deliveryInProgress(s: Awaited<ReturnType<typeof scenario>>, rider: string) {
  await merchantStatus(s.owner, s.order, 'accepted');
  const offer = (await work(rider)).offer!;
  await respond(rider, offer.id, true);
  await merchantStatus(s.owner, s.order, 'preparing');
  await merchantStatus(s.owner, s.order, 'ready_for_pickup');
  await step(rider, offer.id, 'picked_up');
  await step(rider, offer.id, 'on_the_way');
  return offer.id;
}

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  await db.query(`update public.platform_settings set rider_base_fee = $1, rider_per_km_fee = $2`, [
    BASE_FEE,
    PER_KM,
  ]);
  admin = await createUser(db, { role: 'admin' });
  customer = await createUser(db, { role: 'customer' });
});
afterAll(async () => {
  await db?.close();
});

describe('going online', () => {
  it('is only possible for approved riders with a location and vehicle details', async () => {
    const pending = await createUser(db, { role: 'rider' });
    await expect(work(pending)).rejects.toThrow(/approved riders/);
    await expect(rpc(customer, 'public.rider_get_work()')).rejects.toThrow(/approved riders/);

    const rider = await createUser(db, { role: 'rider' });
    await approveRider(db, rider);
    await expect(rpc(rider, 'public.rider_set_online(true, 1, 1)')).rejects.toThrow(/vehicle/);
    await db.query(`update public.rider_profiles set vehicle_type = 'bicycle' where user_id = $1`, [
      rider,
    ]);
    await expect(rpc(rider, 'public.rider_set_online(true)')).rejects.toThrow(/location/);
    const w = await rpc<Work>(rider, 'public.rider_set_online(true, 1, 1)');
    expect(w.is_online).toBe(true);
    expect((await rpc<Work>(rider, 'public.rider_set_online(false)')).is_online).toBe(false);
  });

  it('only accepts location updates while online', async () => {
    const rider = await onlineRider({ lat: 0.5, lng: 0.5 });
    await rpc(rider, 'public.rider_update_location(0.51, 0.5)');
    const loc = await queryAs<{ latitude: number }>(
      db,
      rider,
      `select latitude from public.rider_locations where rider_id = $1`,
      [rider],
    );
    expect(loc[0]!.latitude).toBeCloseTo(0.51);
    await rpc(rider, 'public.rider_set_online(false)');
    await expect(rpc(rider, 'public.rider_update_location(0.5, 0.5)')).rejects.toThrow(/online/);
    await expect(rpc(rider, 'public.rider_update_location(95, 0.5)')).rejects.toThrow();
  });
});

describe('dispatch', () => {
  it('offers an accepted order to the nearest available rider only', async () => {
    const s = await scenario();
    const far = await onlineRider(north(s.at, 20_000)); // outside the 7 km radius
    const near = await onlineRider(north(s.at, 300));
    const nearer = await onlineRider(north(s.at, 100));
    const offline = await onlineRider(north(s.at, 50));
    await rpc(offline, 'public.rider_set_online(false)');

    expect((await work(nearer)).offer).toBeNull(); // not dispatched before the merchant accepts
    await merchantStatus(s.owner, s.order, 'accepted');

    const w = await work(nearer);
    expect(w.offer?.order_id).toBe(s.order);
    expect(w.offer?.rider_fee).toBe(RIDER_FEE);
    expect(w.offer?.cash_to_collect).toBe(1000);
    for (const other of [far, near]) expect((await work(other)).offer).toBeNull();
    expect((await work(offline)).offer).toBeNull();
  });

  it('keeps customer details hidden until the rider accepts', async () => {
    const s = await scenario();
    const rider = await onlineRider(north(s.at, 100));
    await merchantStatus(s.owner, s.order, 'accepted');
    const offer = (await work(rider)).offer!;
    expect(JSON.stringify(offer)).not.toMatch(/contact|Customer Road/);
    expect(
      await queryAs(db, rider, `select id from public.orders where id = $1`, [s.order]),
    ).toHaveLength(0);

    const w = await respond(rider, offer.id, true);
    expect(w.offer).toBeNull();
    expect(w.active?.order.id).toBe(s.order);
    expect(w.active?.order.items).toHaveLength(0);
    expect(
      await queryAs(db, rider, `select id from public.orders where id = $1`, [s.order]),
    ).toHaveLength(1);
  });

  it('moves a rejected offer to the next rider and never back', async () => {
    const s = await scenario();
    const first = await onlineRider(north(s.at, 100));
    const second = await onlineRider(north(s.at, 400));
    await merchantStatus(s.owner, s.order, 'accepted');
    const offer = (await work(first)).offer!;
    const after = await respond(first, offer.id, false, 'Too far');
    expect(after.offer).toBeNull();
    expect((await work(second)).offer?.order_id).toBe(s.order);
    await respond(second, (await work(second)).offer!.id, false);
    expect((await work(first)).offer).toBeNull(); // nobody left: the order waits for a new rider
    const late = await onlineRider(north(s.at, 800));
    expect((await work(late)).offer?.order_id).toBe(s.order);
  });

  it('expires unanswered offers and re-offers the order', async () => {
    const s = await scenario();
    const slow = await onlineRider(north(s.at, 100));
    await merchantStatus(s.owner, s.order, 'accepted');
    const offer = (await work(slow)).offer!;
    const backup = await onlineRider(north(s.at, 500));
    await db.query(
      `update public.delivery_assignments set expires_at = now() - interval '1 second' where id = $1`,
      [offer.id],
    );
    await expect(respond(slow, offer.id, true)).rejects.toThrow(/expired/);
    expect((await work(backup)).offer?.order_id).toBe(s.order);
    const old = await db.query<{ status: string }>(
      `select status from public.delivery_assignments where id = $1`,
      [offer.id],
    );
    expect(old.rows[0]!.status).toBe('expired');
  });

  it('never lets two riders hold the same order', async () => {
    const s = await scenario();
    const a = await onlineRider(north(s.at, 100));
    const b = await onlineRider(north(s.at, 200));
    await merchantStatus(s.owner, s.order, 'accepted');
    const offer = (await work(a)).offer!;
    await expect(respond(b, offer.id, true)).rejects.toThrow(/not found/);
    await expect(
      db.query(
        `insert into public.delivery_assignments (order_id, rider_id, status) values ($1, $2, 'offered')`,
        [s.order, b],
      ),
    ).rejects.toThrow(/duplicate key/);
    await respond(a, offer.id, true);
    await expect(respond(a, offer.id, true)).rejects.toThrow(/no longer available/);
  });

  it('gives a pending offer back when the rider goes offline', async () => {
    const s = await scenario();
    const leaving = await onlineRider(north(s.at, 100));
    const staying = await onlineRider(north(s.at, 300));
    await merchantStatus(s.owner, s.order, 'accepted');
    expect((await work(leaving)).offer?.order_id).toBe(s.order);
    await rpc(leaving, 'public.rider_set_online(false)');
    expect((await work(staying)).offer?.order_id).toBe(s.order);
  });
});

describe('delivery', () => {
  it('runs pickup to proof-of-delivery and settles the money', async () => {
    const s = await scenario();
    await db.query(
      `insert into public.payments (order_id, provider, amount, currency) values ($1, 'cash', 1000, 'USD')`,
      [s.order],
    );
    const rider = await onlineRider(north(s.at, 100));
    await merchantStatus(s.owner, s.order, 'accepted');
    const offer = (await work(rider)).offer!;
    await respond(rider, offer.id, true);
    expect((await step(rider, offer.id, 'arrived_at_store')).active?.status).toBe(
      'arrived_at_store',
    );
    await expect(step(rider, offer.id, 'picked_up')).rejects.toThrow(/not marked this order ready/);
    await merchantStatus(s.owner, s.order, 'preparing');
    await merchantStatus(s.owner, s.order, 'ready_for_pickup');
    const picked = await step(rider, offer.id, 'picked_up');
    expect(picked.active?.status).toBe('picked_up');
    expect(picked.active?.order.status).toBe('picked_up');
    await expect(complete(rider, offer.id, '4821')).rejects.toThrow(/Start the trip/);
    await step(rider, offer.id, 'on_the_way');

    const wrong = await complete(rider, offer.id, '0000');
    expect(wrong).toMatchObject({ ok: false, attempts_left: 4 });
    expect(await complete(rider, offer.id, ' 4821 ')).toMatchObject({ ok: true });

    const order = await db.query<{ status: string; payment_status: string }>(
      `select status, payment_status from public.orders where id = $1`,
      [s.order],
    );
    expect(order.rows[0]).toEqual({ status: 'delivered', payment_status: 'succeeded' });
    expect((await work(rider)).active).toBeNull();

    const ledger = await db.query<{ account_type: string; amount: number }>(
      `select account_type, amount from public.financial_ledger_entries where order_id = $1 order by id`,
      [s.order],
    );
    const lines = Object.fromEntries(ledger.rows.map((l) => [l.account_type, Number(l.amount)]));
    expect(lines).toEqual({
      cash_clearing: -1000,
      merchant: 850,
      rider: RIDER_FEE,
      platform: 1000 - 850 - RIDER_FEE,
    });
    const commission = await db.query<{ commission_amount: number }>(
      `select commission_amount from public.commission_records where order_id = $1`,
      [s.order],
    );
    expect(Number(commission.rows[0]!.commission_amount)).toBe(150);

    const summary = await rpc<Record<string, number>>(
      rider,
      `public.rider_earnings_summary(now() - interval '1 day', now() + interval '1 minute')`,
    );
    expect(summary).toMatchObject({
      deliveries: 1,
      earnings: RIDER_FEE,
      cash_collected: 1000,
      cash_in_hand: 1000,
      unpaid_earnings: RIDER_FEE,
    });
    // The rider sees their own ledger lines but not the platform's or the merchant's.
    const visible = await queryAs<{ account_type: string }>(
      db,
      rider,
      `select account_type from public.financial_ledger_entries where order_id = $1`,
      [s.order],
    );
    expect(visible.map((v) => v.account_type)).toEqual(['rider']);
  });

  it('locks the delivery code after five wrong attempts', async () => {
    const s = await scenario();
    const rider = await onlineRider(north(s.at, 100));
    const assignment = await deliveryInProgress(s, rider);
    for (let i = 4; i >= 0; i -= 1) {
      expect((await complete(rider, assignment, '1111')).attempts_left).toBe(i);
    }
    const locked = await complete(rider, assignment, '4821');
    expect(locked.ok).toBe(false);
    expect(locked.error).toMatch(/Contact support/);
  });

  it('lets a rider release a delivery before pickup, with a reason', async () => {
    const s = await scenario();
    const first = await onlineRider(north(s.at, 100));
    const second = await onlineRider(north(s.at, 300));
    await merchantStatus(s.owner, s.order, 'accepted');
    const offer = (await work(first)).offer!;
    await respond(first, offer.id, true);
    await expect(step(first, offer.id, 'release')).rejects.toThrow(/reason/);
    expect((await step(first, offer.id, 'release', 'Bike puncture')).active).toBeNull();
    expect((await work(second)).offer?.order_id).toBe(s.order);
  });

  it('records a failed delivery after pickup', async () => {
    const s = await scenario();
    const rider = await onlineRider(north(s.at, 100));
    const assignment = await deliveryInProgress(s, rider);
    await expect(step(rider, assignment, 'release', 'nope')).rejects.toThrow(/cannot be released/);
    await expect(step(rider, assignment, 'failed')).rejects.toThrow(/reason/);
    await step(rider, assignment, 'failed', 'Customer not reachable');
    const r = await db.query<{ status: string; cancellation_reason: string; a: string }>(
      `select o.status, o.cancellation_reason, d.status as a from public.orders o
       join public.delivery_assignments d on d.order_id = o.id where d.id = $1`,
      [assignment],
    );
    expect(r.rows[0]).toEqual({
      status: 'delivery_failed',
      cancellation_reason: 'Customer not reachable',
      a: 'failed',
    });
    expect(
      await db.query(`select 1 from public.financial_ledger_entries where order_id = $1`, [
        s.order,
      ]),
    ).toMatchObject({ rows: [] });
  });

  it('releases and notifies the rider when the merchant cancels', async () => {
    const s = await scenario();
    const rider = await onlineRider(north(s.at, 100));
    await merchantStatus(s.owner, s.order, 'accepted');
    await respond(rider, (await work(rider)).offer!.id, true);
    await merchantStatus(s.owner, s.order, 'cancelled', 'Out of ingredients');
    expect((await work(rider)).active).toBeNull();
    const notes = await queryAs<{ type: string; body: string }>(
      db,
      rider,
      `select type, body from public.notifications where type = 'delivery.cancelled'`,
    );
    expect(notes[0]!.body).toMatch(/Out of ingredients/);
  });

  it('settles orders an admin marks delivered', async () => {
    const s = await scenario();
    const rider = await onlineRider(north(s.at, 100));
    const assignment = await deliveryInProgress(s, rider);
    await rpc(admin, `public.admin_update_order_status($1, 'delivered', 'Confirmed by phone')`, [
      s.order,
    ]);
    const a = await db.query<{ status: string }>(
      `select status from public.delivery_assignments where id = $1`,
      [assignment],
    );
    expect(a.rows[0]!.status).toBe('delivered');
    const count = await db.query<{ n: number }>(
      `select count(*)::int as n from public.financial_ledger_entries where order_id = $1`,
      [s.order],
    );
    expect(count.rows[0]!.n).toBe(4);
  });
});

describe('admin assignment and access control', () => {
  it('lets only admins reassign a delivery to a chosen rider', async () => {
    const s = await scenario();
    const auto = await onlineRider(north(s.at, 100));
    const chosen = await onlineRider(north(s.at, 3000));
    await merchantStatus(s.owner, s.order, 'accepted');
    expect((await work(auto)).offer?.order_id).toBe(s.order);

    await expect(
      rpc(s.owner, 'public.admin_assign_rider($1, $2, $3)', [s.order, chosen, 'x']),
    ).rejects.toThrow();
    await expect(
      rpc(admin, 'public.admin_assign_rider($1, $2, $3)', [s.order, chosen, ' ']),
    ).rejects.toThrow(/reason/);
    await rpc(admin, 'public.admin_assign_rider($1, $2, $3)', [s.order, chosen, 'VIP customer']);
    expect((await work(auto)).offer).toBeNull();
    expect((await work(chosen)).offer?.order_id).toBe(s.order);
    const audit = await db.query(
      `select 1 from public.audit_logs where action = 'delivery.assigned' and entity_id = $1`,
      [s.order],
    );
    expect(audit.rows).toHaveLength(1);
  });

  it('keeps rider RPCs to riders and assignments read-only for clients', async () => {
    const s = await scenario();
    const rider = await onlineRider(north(s.at, 100));
    await merchantStatus(s.owner, s.order, 'accepted');
    const offer = (await work(rider)).offer!;
    await expect(respond(s.owner, offer.id, true)).rejects.toThrow(/approved riders/);
    await expect(
      as(db, rider, (tx) =>
        tx.query(`update public.delivery_assignments set status = 'accepted' where id = $1`, [
          offer.id,
        ]),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(rpc(null as unknown as string, 'public.rider_get_work()')).rejects.toThrow(
      /permission denied/,
    );
    for (const fn of [
      'private.dispatch_tick()',
      `private.offer_order('${s.order}')`,
      `private.settle_delivered_order('${s.order}')`,
    ]) {
      await expect(rpc(rider, fn)).rejects.toThrow(/permission denied/);
    }
  });

  it('computes rider pay identically in SQL and TypeScript', async () => {
    for (const meters of [0, 1, 499, 500, 1500, 2550, 9999]) {
      const r = await db.query<{ fee: number }>(`select private.rider_fee($1) as fee`, [meters]);
      expect(Number(r.rows[0]!.fee)).toBe(calculateRiderFee(BASE_FEE, PER_KM, meters));
    }
  });
});
