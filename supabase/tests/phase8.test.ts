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
let customer: string;
let otherCustomer: string;
let owner: string;
let store: string;

const rpc = async <T>(user: string | null, sql: string, params: unknown[] = []): Promise<T> =>
  as(db, user, async (tx) => (await tx.query<{ r: T }>(`select ${sql} as r`, params)).rows[0]!.r);

/** Runs as a user whose JWT carries the given authenticator assurance level. */
const asAal = <T>(user: string, aal: 'aal1' | 'aal2', sql: string, params: unknown[] = []) =>
  db.transaction(async (tx) => {
    await tx.query(
      `select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`,
      [user, JSON.stringify({ sub: user, role: 'authenticated', aal })],
    );
    await tx.exec('set local role authenticated');
    return (await tx.query<T>(sql, params)).rows;
  });

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  admin = await createUser(db, { role: 'admin' });
  customer = await createUser(db, { role: 'customer', fullName: 'Sara Ahmed' });
  otherCustomer = await createUser(db, { role: 'customer' });
  owner = await createUser(db, { role: 'merchant' });
  store = await createStore(db, owner);
});
afterAll(async () => {
  await db?.close();
});

describe('reviews', () => {
  it('lets the customer review a delivered order once and updates store and rider ratings', async () => {
    const order = await createOrder(db, customer, store, 'delivered');
    await db.query(`update public.orders set delivered_at = now() where id = $1`, [order]);
    const rider = await createUser(db, { role: 'rider' });
    await approveRider(db, rider);
    await assignRider(db, order, rider, 'delivered');

    await expect(rpc(otherCustomer, `public.submit_review($1, 5)`, [order])).rejects.toThrow(
      /not found/,
    );
    await expect(rpc(customer, `public.submit_review($1, 6)`, [order])).rejects.toThrow(/1 to 5/);
    await rpc(customer, `public.submit_review($1, 4, 5, ' Tasty, a bit late ')`, [order]);
    await expect(rpc(customer, `public.submit_review($1, 5)`, [order])).rejects.toThrow(
      /already reviewed/,
    );

    const s = await db.query<{ rating_avg: string; rating_count: number }>(
      `select rating_avg, rating_count from public.stores where id = $1`,
      [store],
    );
    expect(s.rows[0]).toMatchObject({ rating_count: 1 });
    expect(Number(s.rows[0]!.rating_avg)).toBe(4);
    const r = await db.query<{ rating_avg: string; rating_count: number }>(
      `select rating_avg, rating_count from public.rider_profiles where user_id = $1`,
      [rider],
    );
    expect(Number(r.rows[0]!.rating_avg)).toBe(5);
    const alert = await queryAs(
      db,
      owner,
      `select title from public.notifications where type = 'order.review'`,
    );
    expect(alert).toEqual([{ title: 'New 4★ review' }]);
  });

  it('refuses reviews for undelivered or old orders', async () => {
    const pending = await createOrder(db, customer, store, 'placed');
    await expect(rpc(customer, `public.submit_review($1, 5)`, [pending])).rejects.toThrow(
      /delivered/,
    );
    const old = await createOrder(db, customer, store, 'delivered');
    await db.query(
      `update public.orders set delivered_at = now() - interval '15 days' where id = $1`,
      [old],
    );
    await expect(rpc(customer, `public.submit_review($1, 5)`, [old])).rejects.toThrow(/14 days/);
  });

  it('shows public reviews with first names only and lets owners reply', async () => {
    const list = await as(
      db,
      null,
      async (tx) =>
        (
          await tx.query<{ author: string; comment: string; id: string }>(
            `select * from public.store_reviews($1)`,
            [store],
          )
        ).rows,
    );
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ author: 'Sara', comment: 'Tasty, a bit late' });

    await expect(
      rpc(otherCustomer, `public.merchant_reply_review($1, 'Thanks')`, [list[0]!.id]),
    ).rejects.toThrow(/not found/);
    await rpc(owner, `public.merchant_reply_review($1, 'Sorry for the wait!')`, [list[0]!.id]);
    const after = await as(
      db,
      null,
      async (tx) =>
        (
          await tx.query<{ merchant_reply: string }>(
            `select merchant_reply from public.store_reviews($1)`,
            [store],
          )
        ).rows,
    );
    expect(after[0]!.merchant_reply).toBe('Sorry for the wait!');
    // Clients still cannot write reviews directly.
    await expect(
      queryAs(db, customer, `update public.reviews set rating = 5 where store_id = $1`, [store]),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('restaurant team', () => {
  it('invites by email, accepts only for the matching account, and manages roles', async () => {
    const helper = await createUser(db, { role: 'customer', email: 'helper@test.oyoo.local' });
    const stranger = await createUser(db, { role: 'merchant', email: 'stranger@test.oyoo.local' });

    await expect(
      rpc(stranger, `public.merchant_invite_member($1, 'helper@test.oyoo.local', 'staff')`, [
        store,
      ]),
    ).rejects.toThrow(/owner/);
    const invite = await rpc<string>(
      owner,
      `public.merchant_invite_member($1, ' Helper@Test.oyoo.local ', 'manager')`,
      [store],
    );
    expect(await queryAs(db, stranger, `select * from public.my_store_invitations()`)).toHaveLength(
      0,
    );
    await expect(rpc(stranger, `public.accept_store_invitation($1)`, [invite])).rejects.toThrow(
      /no longer valid/,
    );

    const mine = await queryAs<{ store_name: string; role: string }>(
      db,
      helper,
      `select * from public.my_store_invitations()`,
    );
    expect(mine).toEqual([expect.objectContaining({ role: 'manager' })]);
    await rpc(helper, `public.accept_store_invitation($1)`, [invite]);
    const access = await rpc<{ roles: string[] }>(helper, `public.get_my_access()`);
    expect(access.roles).toContain('merchant');
    expect(
      await queryAs(db, helper, `select 1 from public.stores where id = $1`, [store]),
    ).toHaveLength(1);

    const team = await queryAs<{ email: string; role: string }>(
      db,
      owner,
      `select email, role from public.merchant_team($1)`,
      [store],
    );
    expect(team.map((m) => m.role)).toEqual(['owner', 'manager']);
    await expect(
      queryAs(db, helper, `select * from public.merchant_team($1)`, [store]),
    ).rejects.toThrow(/not found/);

    await expect(
      rpc(owner, `public.merchant_update_member($1, $2, 'owner')`, [store, helper]),
    ).rejects.toThrow(/manager or staff/);
    await expect(
      rpc(owner, `public.merchant_update_member($1, $2, 'staff')`, [store, owner]),
    ).rejects.toThrow(/own membership/);
    await rpc(owner, `public.merchant_update_member($1, $2, 'staff')`, [store, helper]);
    await rpc(owner, `public.merchant_update_member($1, $2, null)`, [store, helper]);
    expect(
      await queryAs(db, helper, `select 1 from public.store_members where store_id = $1`, [store]),
    ).toHaveLength(0);
    await expect(rpc(helper, `public.accept_store_invitation($1)`, [invite])).rejects.toThrow(
      /no longer valid/,
    );
  });
});

describe('admin MFA', () => {
  it('can only be required from an MFA session, and then blocks password-only admin sessions', async () => {
    await expect(
      asAal(admin, 'aal1', `update public.platform_settings set admin_mfa_required = true`),
    ).rejects.toThrow(/two-step verification/);
    await asAal(admin, 'aal2', `update public.platform_settings set admin_mfa_required = true`);

    const read = (aal: 'aal1' | 'aal2') =>
      asAal<{ id: number }>(admin, aal, `select id from public.audit_logs limit 1`);
    expect(await read('aal2')).toHaveLength(1);
    expect(await read('aal1')).toHaveLength(0);
    await expect(
      asAal(admin, 'aal1', `select public.admin_set_store_status($1, 'suspended', 'test')`, [
        store,
      ]),
    ).rejects.toThrow();

    await asAal(admin, 'aal2', `update public.platform_settings set admin_mfa_required = false`);
    expect(await read('aal1')).toHaveLength(1);
  });
});
