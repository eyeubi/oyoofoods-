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
let admin: string;
let customer: string;
let otherCustomer: string;
let merchant: string;
let otherMerchant: string;
let store: string;

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  admin = await createUser(db, { role: 'admin' });
  customer = await createUser(db, { role: 'customer' });
  otherCustomer = await createUser(db, { role: 'customer' });
  merchant = await createUser(db, { role: 'merchant' });
  otherMerchant = await createUser(db, { role: 'merchant' });
  store = await createStore(db, merchant);
  await createStore(db, otherMerchant);
});
afterAll(async () => {
  await db?.close();
});

const merchantMove = (user: string, orderId: string, to: string, reason: string | null = null) =>
  as(db, user, (tx) =>
    tx.query(`select public.merchant_update_order_status($1, $2, $3)`, [orderId, to, reason]),
  );

describe('merchant order workflow', () => {
  it('walks placed -> accepted -> preparing -> ready_for_pickup and records history with actors', async () => {
    const order = await createOrder(db, customer, store);
    await as(db, merchant, (tx) =>
      tx.query(`select public.merchant_update_order_status($1, 'accepted', null, 15)`, [order]),
    );
    await merchantMove(merchant, order, 'preparing');
    await merchantMove(merchant, order, 'ready_for_pickup');

    const rows = await queryAs<{ status: string; estimated_ready_at: string | null }>(
      db,
      customer,
      `select status, estimated_ready_at from public.orders where id = $1`,
      [order],
    );
    expect(rows[0]!.status).toBe('ready_for_pickup');
    expect(rows[0]!.estimated_ready_at).not.toBeNull();

    const history = await queryAs<{
      from_status: string;
      to_status: string;
      actor: string;
      actor_id: string;
    }>(
      db,
      customer,
      `select from_status, to_status, actor, actor_id from public.order_status_history where order_id = $1 order by id`,
      [order],
    );
    expect(history).toEqual([
      { from_status: 'placed', to_status: 'accepted', actor: 'merchant', actor_id: merchant },
      { from_status: 'accepted', to_status: 'preparing', actor: 'merchant', actor_id: merchant },
      {
        from_status: 'preparing',
        to_status: 'ready_for_pickup',
        actor: 'merchant',
        actor_id: merchant,
      },
    ]);
  });

  it('rejects skipped steps and rider-only or delivery transitions by merchants', async () => {
    const order = await createOrder(db, customer, store);
    await expect(merchantMove(merchant, order, 'ready_for_pickup')).rejects.toThrow(/not allowed/);
    await expect(merchantMove(merchant, order, 'delivered')).rejects.toThrow(/not allowed/);
    await merchantMove(merchant, order, 'accepted');
    await merchantMove(merchant, order, 'preparing');
    await merchantMove(merchant, order, 'ready_for_pickup');
    await expect(merchantMove(merchant, order, 'picked_up')).rejects.toThrow(/not allowed/);
  });

  it("hides other stores' orders from merchants", async () => {
    const order = await createOrder(db, customer, store);
    await expect(merchantMove(otherMerchant, order, 'accepted')).rejects.toThrow(/Order not found/);
  });

  it('requires a reason to reject', async () => {
    const order = await createOrder(db, customer, store);
    await expect(merchantMove(merchant, order, 'rejected')).rejects.toThrow(/reason is required/);
    await merchantMove(merchant, order, 'rejected', 'Out of ingredients');
    const rows = await queryAs<{ status: string; cancellation_reason: string }>(
      db,
      customer,
      `select status, cancellation_reason from public.orders where id = $1`,
      [order],
    );
    expect(rows[0]).toEqual({ status: 'rejected', cancellation_reason: 'Out of ingredients' });
  });

  it('prevents any transition out of a terminal state', async () => {
    const order = await createOrder(db, customer, store, 'delivered');
    await expect(
      as(db, admin, (tx) =>
        tx.query(`select public.admin_update_order_status($1, 'cancelled', 'test')`, [order]),
      ),
    ).rejects.toThrow(/not allowed/);
  });

  it('the status guard trigger blocks invalid transitions even from privileged code paths', async () => {
    const order = await createOrder(db, customer, store);
    await expect(
      db.query(`update public.orders set status = 'delivered' where id = $1`, [order]),
    ).rejects.toThrow(/Invalid order status transition placed -> delivered/);
  });
});

describe('customer cancellation', () => {
  it('allows cancelling a placed order within the window', async () => {
    const order = await createOrder(db, customer, store);
    await as(db, customer, (tx) =>
      tx.query(`select public.customer_cancel_order($1, 'Changed my mind')`, [order]),
    );
    const rows = await queryAs<{ status: string }>(
      db,
      customer,
      `select status from public.orders where id = $1`,
      [order],
    );
    expect(rows[0]!.status).toBe('cancelled');
  });

  it('refuses cancellation after the window has passed', async () => {
    const order = await createOrder(db, customer, store);
    await db.query(`update public.orders set placed_at = now() - interval '1 hour' where id = $1`, [
      order,
    ]);
    await expect(
      as(db, customer, (tx) => tx.query(`select public.customer_cancel_order($1)`, [order])),
    ).rejects.toThrow(/cancellation window/);
  });

  it('refuses cancellation once the merchant has accepted', async () => {
    const order = await createOrder(db, customer, store);
    await merchantMove(merchant, order, 'accepted');
    await expect(
      as(db, customer, (tx) => tx.query(`select public.customer_cancel_order($1)`, [order])),
    ).rejects.toThrow(/not allowed/);
  });

  it("refuses cancelling another customer's order", async () => {
    const order = await createOrder(db, customer, store);
    await expect(
      as(db, otherCustomer, (tx) => tx.query(`select public.customer_cancel_order($1)`, [order])),
    ).rejects.toThrow(/Order not found/);
  });
});

describe('admin overrides', () => {
  it('require a reason and are audited', async () => {
    const order = await createOrder(db, customer, store);
    await expect(
      as(db, admin, (tx) =>
        tx.query(`select public.admin_update_order_status($1, 'cancelled', '')`, [order]),
      ),
    ).rejects.toThrow(/reason is required/);
    await as(db, admin, (tx) =>
      tx.query(
        `select public.admin_update_order_status($1, 'cancelled', 'Customer called support')`,
        [order],
      ),
    );
    const logs = await queryAs(db, admin, `select 1 from public.audit_logs where entity_id = $1`, [
      order,
    ]);
    expect(logs).toHaveLength(1);
  });

  it('are refused for non-admins', async () => {
    const order = await createOrder(db, customer, store);
    await expect(
      as(db, merchant, (tx) =>
        tx.query(`select public.admin_update_order_status($1, 'cancelled', 'x')`, [order]),
      ),
    ).rejects.toThrow(/Administrator access required/);
  });
});
