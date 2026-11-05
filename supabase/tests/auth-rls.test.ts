import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  approveRider,
  as,
  assignRider,
  createOrder,
  createProduct,
  createServiceArea,
  createStore,
  createTestDb,
  createUser,
  queryAs,
} from './harness';

let db: PGlite;
let admin: string;
let customerA: string;
let customerB: string;
let merchantA: string;
let merchantB: string;
let riderApproved: string;
let riderOther: string;
let riderPending: string;
let storeA: string;
let storeB: string;
let pendingStore: string;
let orderA: string;

const DENIED = /permission denied|row-level security|violates row-level/i;

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  admin = await createUser(db, { role: 'admin' });
  customerA = await createUser(db, { role: 'customer' });
  customerB = await createUser(db, { role: 'customer' });
  merchantA = await createUser(db, { role: 'merchant' });
  merchantB = await createUser(db, { role: 'merchant' });
  riderApproved = await createUser(db, { role: 'rider' });
  riderOther = await createUser(db, { role: 'rider' });
  riderPending = await createUser(db, { role: 'rider' });
  await approveRider(db, riderApproved);
  await approveRider(db, riderOther);
  storeA = await createStore(db, merchantA, { name: 'Store A' });
  storeB = await createStore(db, merchantB, { name: 'Store B' });
  pendingStore = await createStore(db, merchantB, { name: 'Pending Store', status: 'pending' });
  orderA = await createOrder(db, customerA, storeA);
  await assignRider(db, orderA, riderApproved);
});
afterAll(async () => {
  await db?.close();
});

describe('sign-up and roles', () => {
  it('creates a profile and the requested role', async () => {
    const access = await queryAs<{ a: { roles: string[]; status: string } }>(
      db,
      customerA,
      `select public.get_my_access() as a`,
    );
    expect(access[0]!.a.roles).toEqual(['customer']);
    expect(access[0]!.a.status).toBe('active');
  });

  it('never grants admin through sign-up metadata', async () => {
    const r = await db.query<{ id: string }>(
      `insert into auth.users (id, email, raw_user_meta_data)
       values (gen_random_uuid(), 'sneaky@test.local', '{"requested_role": "admin"}') returning id`,
    );
    const roles = await db.query<{ role: string }>(
      `select role from public.user_roles where user_id = $1`,
      [r.rows[0]!.id],
    );
    expect(roles.rows.map((x) => x.role)).toEqual(['customer']);
  });

  it('creates a pending rider profile for rider sign-ups', async () => {
    const rows = await queryAs<{ approval_status: string }>(
      db,
      riderPending,
      `select approval_status from public.rider_profiles where user_id = auth.uid()`,
    );
    expect(rows[0]!.approval_status).toBe('pending');
  });

  it('prevents users from granting themselves roles', async () => {
    await expect(
      as(db, customerA, (tx) =>
        tx.query(`insert into public.user_roles (user_id, role) values (auth.uid(), 'admin')`),
      ),
    ).rejects.toThrow(DENIED);
    await expect(
      as(db, customerA, (tx) => tx.query(`select public.admin_grant_role(auth.uid(), 'admin')`)),
    ).rejects.toThrow(/Administrator access required/);
  });

  it('lets a rider add the unprivileged customer role but nothing else', async () => {
    await as(db, riderOther, (tx) => tx.query(`select public.ensure_customer_role()`));
    const roles = await queryAs<{ role: string }>(
      db,
      riderOther,
      `select role from public.user_roles where user_id = auth.uid() order by role`,
    );
    expect(roles.map((r) => r.role)).toEqual(['customer', 'rider']);
  });
});

describe('profiles', () => {
  it('customers see only their own profile', async () => {
    const rows = await queryAs<{ id: string }>(db, customerA, `select id from public.profiles`);
    expect(rows.map((r) => r.id)).toEqual([customerA]);
  });

  it('anonymous users see no profiles', async () => {
    await expect(queryAs(db, null, `select id from public.profiles`)).rejects.toThrow(DENIED);
  });

  it('users can edit their name but not their account status', async () => {
    await as(db, customerA, (tx) =>
      tx.query(`update public.profiles set full_name = 'Renamed' where id = auth.uid()`),
    );
    await expect(
      as(db, customerA, (tx) =>
        tx.query(`update public.profiles set status = 'active' where id = auth.uid()`),
      ),
    ).rejects.toThrow(DENIED);
  });

  it("users cannot edit someone else's profile", async () => {
    const res = await as(db, customerB, (tx) =>
      tx.query(`update public.profiles set full_name = 'Hacked' where id = $1`, [customerA]),
    );
    expect(res.affectedRows).toBe(0);
  });

  it('admins can see all profiles', async () => {
    const rows = await queryAs<{ n: number }>(
      db,
      admin,
      `select count(*)::int as n from public.profiles`,
    );
    expect(rows[0]!.n).toBeGreaterThanOrEqual(9);
  });
});

describe('customer addresses', () => {
  it('are private to their owner', async () => {
    await as(db, customerA, (tx) =>
      tx.query(`insert into public.customer_addresses (user_id, label, line1, city, latitude, longitude)
                values (auth.uid(), 'Home', '2 Customer Road', 'Testville', 24.87, 67.01)`),
    );
    expect(await queryAs(db, customerA, `select id from public.customer_addresses`)).toHaveLength(
      1,
    );
    expect(await queryAs(db, customerB, `select id from public.customer_addresses`)).toHaveLength(
      0,
    );
  });

  it('cannot be created for another user', async () => {
    await expect(
      as(db, customerB, (tx) =>
        tx.query(
          `insert into public.customer_addresses (user_id, label, line1, city, latitude, longitude)
                  values ($1, 'Fake', '1 Fake St', 'Testville', 1, 1)`,
          [customerA],
        ),
      ),
    ).rejects.toThrow(DENIED);
  });
});

describe('stores and menus', () => {
  it('hides pending stores from the public but shows them to their members and admins', async () => {
    const anon = await queryAs<{ id: string }>(db, null, `select id from public.stores`);
    expect(anon.map((s) => s.id)).not.toContain(pendingStore);
    expect(anon.map((s) => s.id)).toEqual(expect.arrayContaining([storeA, storeB]));
    expect(
      await queryAs(db, merchantB, `select id from public.stores where id = $1`, [pendingStore]),
    ).toHaveLength(1);
    expect(
      await queryAs(db, merchantA, `select id from public.stores where id = $1`, [pendingStore]),
    ).toHaveLength(0);
    expect(
      await queryAs(db, admin, `select id from public.stores where id = $1`, [pendingStore]),
    ).toHaveLength(1);
  });

  it('attaches stores to the containing service area automatically', async () => {
    const rows = await db.query<{ service_area_id: string | null }>(
      `select service_area_id from public.stores where id = $1`,
      [storeA],
    );
    expect(rows.rows[0]!.service_area_id).not.toBeNull();
  });

  it('only merchants can register stores', async () => {
    await expect(
      as(db, customerA, (tx) =>
        tx.query(`select public.register_store('X', '1 St', 'City', 1, 1)`),
      ),
    ).rejects.toThrow(/Merchant role required/);
  });

  it('merchants can update their own store but not approve it or touch other stores', async () => {
    await as(db, merchantA, (tx) =>
      tx.query(`update public.stores set prep_time_minutes = 25 where id = $1`, [storeA]),
    );
    await expect(
      as(db, merchantB, (tx) =>
        tx.query(`update public.stores set status = 'approved' where id = $1`, [pendingStore]),
      ),
    ).rejects.toThrow(DENIED);
    const res = await as(db, merchantA, (tx) =>
      tx.query(`update public.stores set name = 'Hijacked' where id = $1`, [storeB]),
    );
    expect(res.affectedRows).toBe(0);
    await expect(
      as(db, merchantB, (tx) =>
        tx.query(`select public.admin_set_store_status($1, 'approved')`, [pendingStore]),
      ),
    ).rejects.toThrow(/Administrator access required/);
  });

  it("merchants cannot add products to another merchant's store", async () => {
    await as(db, merchantA, (tx) =>
      tx.query(
        `insert into public.products (store_id, name, price) values ($1, 'Own Product', 500)`,
        [storeA],
      ),
    );
    await expect(
      as(db, merchantA, (tx) =>
        tx.query(`insert into public.products (store_id, name, price) values ($1, 'Injected', 1)`, [
          storeB,
        ]),
      ),
    ).rejects.toThrow(DENIED);
  });

  it('customers cannot modify products', async () => {
    const productId = await createProduct(db, storeA);
    const res = await as(db, customerA, (tx) =>
      tx.query(`update public.products set price = 1 where id = $1`, [productId]),
    );
    expect(res.affectedRows).toBe(0);
  });

  it('commission overrides are admin-only', async () => {
    await as(db, admin, (tx) =>
      tx.query(`select public.admin_set_store_commission($1, 1200)`, [storeA]),
    );
    expect(
      await queryAs(db, merchantA, `select * from public.store_commission_overrides`),
    ).toHaveLength(0);
    expect(
      await queryAs(db, admin, `select * from public.store_commission_overrides`),
    ).toHaveLength(1);
  });
});

describe('orders', () => {
  it('cannot be inserted or updated directly by any client role', async () => {
    await expect(
      as(db, customerA, (tx) =>
        tx.query(
          `insert into public.orders (customer_id, store_id, idempotency_key, status, payment_method, currency,
                    subtotal, total, tax_bps, commission_bps, delivery_address_line, delivery_city,
                    delivery_latitude, delivery_longitude, distance_meters)
                  values (auth.uid(), $1, gen_random_uuid(), 'placed', 'cash', 'USD', 1, 1, 0, 0, 'x', 'y', 1, 1, 1)`,
          [storeA],
        ),
      ),
    ).rejects.toThrow(DENIED);
    await expect(
      as(db, merchantA, (tx) =>
        tx.query(`update public.orders set total = 0 where id = $1`, [orderA]),
      ),
    ).rejects.toThrow(DENIED);
  });

  it('are visible only to the customer, store members, the assigned rider and admins', async () => {
    const visible = async (user: string) =>
      (await queryAs(db, user, `select id from public.orders where id = $1`, [orderA])).length ===
      1;
    expect(await visible(customerA)).toBe(true);
    expect(await visible(merchantA)).toBe(true);
    expect(await visible(riderApproved)).toBe(true);
    expect(await visible(admin)).toBe(true);
    expect(await visible(customerB)).toBe(false);
    expect(await visible(merchantB)).toBe(false);
    expect(await visible(riderOther)).toBe(false);
    expect(await visible(riderPending)).toBe(false);
  });

  it('expose the delivery code only to the ordering customer', async () => {
    expect(
      await queryAs(db, customerA, `select code from public.order_delivery_codes`),
    ).toHaveLength(1);
    expect(
      await queryAs(db, riderApproved, `select code from public.order_delivery_codes`),
    ).toHaveLength(0);
    expect(
      await queryAs(db, merchantA, `select code from public.order_delivery_codes`),
    ).toHaveLength(0);
  });

  it('prevent two riders from holding the same delivery', async () => {
    await expect(assignRider(db, orderA, riderOther)).rejects.toThrow(/duplicate key/);
  });

  it('do not expose promo codes to customers', async () => {
    expect(await queryAs(db, customerA, `select * from public.promo_codes`)).toHaveLength(0);
  });
});

describe('rider locations', () => {
  it('are visible to the rider, admins and parties to an active delivery only', async () => {
    await db.query(
      `insert into public.rider_locations (rider_id, latitude, longitude, recorded_at) values ($1, 24.86, 67.0, now()), ($2, 24.8, 67.1, now())`,
      [riderApproved, riderOther],
    );
    expect(await queryAs(db, customerA, `select rider_id from public.rider_locations`)).toEqual([
      { rider_id: riderApproved },
    ]);
    expect(await queryAs(db, merchantA, `select rider_id from public.rider_locations`)).toEqual([
      { rider_id: riderApproved },
    ]);
    expect(
      await queryAs(db, customerB, `select rider_id from public.rider_locations`),
    ).toHaveLength(0);
    expect(await queryAs(db, riderOther, `select rider_id from public.rider_locations`)).toEqual([
      { rider_id: riderOther },
    ]);
    expect(await queryAs(db, admin, `select rider_id from public.rider_locations`)).toHaveLength(2);
  });
});

describe('financial data isolation', () => {
  beforeAll(async () => {
    const orderB = await createOrder(db, customerB, storeB, 'delivered');
    await db.query(
      `insert into public.commission_records (order_id, store_id, base_amount, commission_bps, commission_amount, merchant_net)
       values ($1, $2, 1000, 1500, 150, 850), ($3, $4, 1000, 1500, 150, 850)`,
      [orderA, storeA, orderB, storeB],
    );
    await db.query(
      `insert into public.rider_payouts (rider_id, period_start, period_end, delivery_earnings, net_amount, currency)
       values ($1, '2026-10-01', '2026-10-07', 1000, 1000, 'USD'), ($2, '2026-10-01', '2026-10-07', 500, 500, 'USD')`,
      [riderApproved, riderOther],
    );
  });

  it('merchants see only their own commission records', async () => {
    const rows = await queryAs<{ store_id: string }>(
      db,
      merchantA,
      `select store_id from public.commission_records`,
    );
    expect(rows.map((r) => r.store_id)).toEqual([storeA]);
    expect(await queryAs(db, customerA, `select * from public.commission_records`)).toHaveLength(0);
  });

  it('riders see only their own payouts', async () => {
    const rows = await queryAs<{ rider_id: string }>(
      db,
      riderOther,
      `select rider_id from public.rider_payouts`,
    );
    expect(rows.map((r) => r.rider_id)).toEqual([riderOther]);
  });

  it('ledger transactions must balance and are append-only', async () => {
    await expect(
      db.query(`select private.post_ledger_transaction($1, 'USD', $2::jsonb)`, [
        orderA,
        JSON.stringify([{ account_type: 'platform', amount: 100, entry_type: 'test' }]),
      ]),
    ).rejects.toThrow(/Unbalanced/);
    await db.query(`select private.post_ledger_transaction($1, 'USD', $2::jsonb)`, [
      orderA,
      JSON.stringify([
        { account_type: 'cash_clearing', amount: -1000, entry_type: 'order_cash' },
        { account_type: 'merchant', account_id: storeA, amount: 850, entry_type: 'merchant_net' },
        { account_type: 'platform', amount: 150, entry_type: 'commission' },
      ]),
    ]);
    await expect(db.query(`update public.financial_ledger_entries set amount = 1`)).rejects.toThrow(
      /append-only/,
    );
    await expect(db.query(`delete from public.financial_ledger_entries`)).rejects.toThrow(
      /append-only/,
    );
    expect(
      await queryAs(db, merchantA, `select * from public.financial_ledger_entries`),
    ).toHaveLength(1);
    expect(
      await queryAs(db, merchantB, `select * from public.financial_ledger_entries`),
    ).toHaveLength(0);
  });

  it('client roles cannot call internal ledger or transition functions', async () => {
    await expect(
      as(db, admin, (tx) =>
        tx.query(`select private.post_ledger_transaction(null, 'USD', '[]'::jsonb)`),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      as(db, admin, (tx) =>
        tx.query(`select private.apply_order_transition($1, 'delivered', 'system')`, [orderA]),
      ),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('suspension and admin operations', () => {
  it('suspended merchants lose store access immediately', async () => {
    const m = await createUser(db, { role: 'merchant' });
    const s = await createStore(db, m);
    expect(
      await queryAs(db, m, `select id from public.stores where id = $1 and status = 'approved'`, [
        s,
      ]),
    ).toHaveLength(1);
    await as(db, admin, (tx) =>
      tx.query(`select public.admin_set_account_status($1, 'suspended', 'Fraud review')`, [m]),
    );
    const res = await as(db, m, (tx) =>
      tx.query(`update public.stores set prep_time_minutes = 10 where id = $1`, [s]),
    );
    expect(res.affectedRows).toBe(0);
    const access = await queryAs<{ a: { status: string } }>(
      db,
      m,
      `select public.get_my_access() as a`,
    );
    expect(access[0]!.a.status).toBe('suspended');
  });

  it('suspended riders are forced offline and lose order visibility', async () => {
    const r = await createUser(db, { role: 'rider' });
    await approveRider(db, r);
    await db.query(`update public.rider_profiles set is_online = true where user_id = $1`, [r]);
    const o = await createOrder(db, customerB, storeB);
    await assignRider(db, o, r);
    expect(await queryAs(db, r, `select id from public.orders where id = $1`, [o])).toHaveLength(1);
    await as(db, admin, (tx) =>
      tx.query(`select public.admin_set_account_status($1, 'suspended')`, [r]),
    );
    expect(await queryAs(db, r, `select id from public.orders where id = $1`, [o])).toHaveLength(0);
    const online = await db.query<{ is_online: boolean }>(
      `select is_online from public.rider_profiles where user_id = $1`,
      [r],
    );
    expect(online.rows[0]!.is_online).toBe(false);
  });

  it('admins cannot suspend themselves or remove their own admin role', async () => {
    await expect(
      as(db, admin, (tx) =>
        tx.query(`select public.admin_set_account_status(auth.uid(), 'suspended')`),
      ),
    ).rejects.toThrow(/own account status/);
    await expect(
      as(db, admin, (tx) => tx.query(`select public.admin_revoke_role(auth.uid(), 'admin')`)),
    ).rejects.toThrow(/own admin role/);
  });

  it('admin actions are written to the audit log, readable only by admins', async () => {
    await as(db, admin, (tx) =>
      tx.query(`select public.admin_set_rider_approval($1, 'approved', 'Docs verified')`, [
        riderPending,
      ]),
    );
    const logs = await queryAs<{ action: string; actor_id: string }>(
      db,
      admin,
      `select action, actor_id from public.audit_logs where entity_id = $1`,
      [riderPending],
    );
    expect(logs).toEqual([{ action: 'rider.approval_changed', actor_id: admin }]);
    expect(await queryAs(db, customerA, `select * from public.audit_logs`)).toHaveLength(0);
    await expect(db.query(`delete from public.audit_logs`)).rejects.toThrow(/append-only/);
  });

  it('platform settings are readable by everyone but editable only by admins', async () => {
    expect(await queryAs(db, null, `select currency from public.platform_settings`)).toHaveLength(
      1,
    );
    const res = await as(db, merchantA, (tx) =>
      tx.query(`update public.platform_settings set tax_bps = 0`),
    );
    expect(res.affectedRows).toBe(0);
    await as(db, admin, (tx) => tx.query(`update public.platform_settings set tax_bps = 500`));
    const logs = await queryAs(
      db,
      admin,
      // Migrations can also update settings (e.g. the PKR switch); count only this admin's change.
      `select 1 from public.audit_logs where action = 'platform_settings.update' and actor_id = $1`,
      [admin],
    );
    expect(logs).toHaveLength(1);
  });
});

describe('storage policies', () => {
  const insertObject = (user: string, bucket: string, name: string) =>
    as(db, user, (tx) =>
      tx.query(`insert into storage.objects (bucket_id, name, owner) values ($1, $2, auth.uid())`, [
        bucket,
        name,
      ]),
    );

  it('documents are private to their owner and admins', async () => {
    await insertObject(riderPending, 'documents', `${riderPending}/license.pdf`);
    await expect(
      insertObject(riderPending, 'documents', `${riderOther}/forged.pdf`),
    ).rejects.toThrow(DENIED);
    expect(
      await queryAs(
        db,
        riderPending,
        `select name from storage.objects where bucket_id = 'documents'`,
      ),
    ).toHaveLength(1);
    expect(
      await queryAs(
        db,
        riderOther,
        `select name from storage.objects where bucket_id = 'documents'`,
      ),
    ).toHaveLength(0);
    expect(
      await queryAs(db, null, `select name from storage.objects where bucket_id = 'documents'`),
    ).toHaveLength(0);
    expect(
      await queryAs(db, admin, `select name from storage.objects where bucket_id = 'documents'`),
    ).toHaveLength(1);
  });

  it('store media can only be uploaded by members of that store', async () => {
    await insertObject(merchantA, 'public-media', `stores/${storeA}/logo.png`);
    await expect(
      insertObject(merchantA, 'public-media', `stores/${storeB}/logo.png`),
    ).rejects.toThrow(DENIED);
    await expect(insertObject(customerA, 'public-media', `stores/${storeA}/x.png`)).rejects.toThrow(
      DENIED,
    );
    await expect(
      insertObject(merchantA, 'public-media', `stores/not-a-uuid/x.png`),
    ).rejects.toThrow(DENIED);
  });
});
