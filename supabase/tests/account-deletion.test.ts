import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  approveRider,
  as,
  assignRider,
  createOrder,
  createServiceArea,
  createStore,
  createTestDb,
  createUser,
  queryAs,
} from './harness';

let db: PGlite;
let admin: string;
let owner: string;
let store: string;

const del = (user: string, confirm = 'DELETE') =>
  as(db, user, (tx) => tx.query(`select public.delete_my_account($1)`, [confirm]));

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  admin = await createUser(db, { role: 'admin' });
  owner = await createUser(db, { role: 'merchant' });
  store = await createStore(db, owner);
});
afterAll(async () => {
  await db?.close();
});

describe('delete_my_account', () => {
  it('removes personal data, keeps anonymized order records and blocks sign-in', async () => {
    const customer = await createUser(db, {
      role: 'customer',
      fullName: 'Ayesha Khan',
      email: 'ayesha@test.oyoo.local',
    });
    await db.query(`update public.profiles set phone = '+923001234567' where id = $1`, [customer]);
    await db.query(
      `insert into public.customer_addresses (user_id, label, line1, city, latitude, longitude)
       values ($1, 'Home', '5 Private Lane', 'Testville', 24.87, 67.01)`,
      [customer],
    );
    await db.query(
      `insert into public.device_tokens (user_id, token, platform, app) values ($1, 'ExponentPushToken[abc123xyz]', 'android', 'customer')`,
      [customer],
    );
    const order = await createOrder(db, customer, store, 'delivered');
    await db.query(
      `update public.orders set contact_name = 'Ayesha Khan', contact_phone = '+923001234567' where id = $1`,
      [order],
    );

    await expect(del(customer, 'delete')).rejects.toThrow(/Type DELETE/);
    await del(customer);

    const profile = await db.query(
      `select full_name, email, phone, status from public.profiles where id = $1`,
      [customer],
    );
    expect(profile.rows[0]).toEqual({
      full_name: 'Deleted user',
      email: null,
      phone: null,
      status: 'deleted',
    });
    const user = await db.query<{ email: string; encrypted_password: string | null }>(
      `select email, encrypted_password from auth.users where id = $1`,
      [customer],
    );
    expect(user.rows[0]!.email).toBe(`deleted-${customer}@deleted.invalid`);
    expect(user.rows[0]!.encrypted_password).toBeNull();
    for (const table of ['customer_addresses', 'device_tokens']) {
      const r = await db.query(`select 1 from public.${table} where user_id = $1`, [customer]);
      expect(r.rows).toHaveLength(0);
    }
    const kept = await db.query(
      `select total, contact_name, contact_phone, delivery_address_line, delivery_city from public.orders where id = $1`,
      [order],
    );
    expect(kept.rows[0]).toMatchObject({
      contact_name: null,
      contact_phone: null,
      delivery_address_line: 'Removed (account deleted)',
      delivery_city: 'Testville',
    });
    // The (still unexpired) token no longer grants access to anything.
    const access = await as(
      db,
      customer,
      async (tx) =>
        (await tx.query<{ a: { status: string } }>(`select public.get_my_access() as a`)).rows[0]!
          .a,
    );
    expect(access.status).toBe('deleted');
    const audit = await db.query(
      `select 1 from public.audit_logs where action = 'account.deleted' and entity_id = $1`,
      [customer],
    );
    expect(audit.rows).toHaveLength(1);
  });

  it('refuses while an order or delivery is in progress, for store owners and for admins', async () => {
    const busy = await createUser(db, { role: 'customer' });
    await createOrder(db, busy, store, 'preparing');
    await expect(del(busy)).rejects.toThrow(/order in progress/);

    const rider = await createUser(db, { role: 'rider' });
    await approveRider(db, rider);
    const o = await createOrder(db, await createUser(db, { role: 'customer' }), store, 'accepted');
    await assignRider(db, o, rider, 'accepted');
    await expect(del(rider)).rejects.toThrow(/current delivery/);

    await expect(del(owner)).rejects.toThrow(/own a restaurant/);
    await expect(del(admin)).rejects.toThrow(/another administrator/);
    expect(
      (
        await queryAs<{ status: string }>(
          db,
          owner,
          `select status from public.profiles where id = $1`,
          [owner],
        )
      )[0]!.status,
    ).toBe('active');
  });

  it('cannot be called anonymously', async () => {
    await expect(
      as(db, null, (tx) => tx.query(`select public.delete_my_account('DELETE')`)),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('support from the rider and merchant apps', () => {
  it('sends replies to the app the ticket came from', async () => {
    const rider = await createUser(db, { role: 'rider' });
    const ticket = await as(
      db,
      rider,
      async (tx) =>
        (
          await tx.query<{ id: string }>(
            `select public.create_support_ticket('payment', 'Cash deposit', 'Where do I pay in cash?', null, 'rider') as id`,
          )
        ).rows[0]!.id,
    );
    await queryAs(
      db,
      admin,
      `insert into public.support_ticket_messages (ticket_id, author_id, body) values ($1, $2, 'At the office.')`,
      [ticket, admin],
    );
    const notes = await queryAs<{ type: string }>(
      db,
      rider,
      `select type from public.notifications`,
    );
    expect(notes).toEqual([{ type: 'rider.support_reply' }]);
    const app = await db.query<{ a: string }>(
      `select private.notification_app('rider.support_reply') as a`,
    );
    expect(app.rows[0]!.a).toBe('rider');
  });
});
