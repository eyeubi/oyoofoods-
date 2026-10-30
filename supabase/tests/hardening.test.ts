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
let store: string;
let address: string;
let burger: string;

const rpc = async <T>(user: string | null, sql: string, params: unknown[] = []): Promise<T> =>
  as(db, user, async (tx) => (await tx.query<{ r: T }>(`select ${sql} as r`, params)).rows[0]!.r);

const quote = (promo: string | null) =>
  rpc(customer, `public.quote_order($1, $2, $3::jsonb, $4)`, [
    store,
    address,
    JSON.stringify([{ product_id: burger, quantity: 1 }]),
    promo,
  ]);

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  admin = await createUser(db, { role: 'admin' });
  customer = await createUser(db, { role: 'customer' });
  otherCustomer = await createUser(db, { role: 'customer' });
  merchant = await createUser(db, { role: 'merchant' });
  store = await createStore(db, merchant);
  address = (
    await db.query<{ id: string }>(
      `insert into public.customer_addresses (user_id, label, line1, city, latitude, longitude)
       values ($1, 'Home', '2 Customer Road', 'Testville', 24.87, 67.01) returning id`,
      [customer],
    )
  ).rows[0]!.id;
  burger = (
    await db.query<{ id: string }>(
      `insert into public.products (store_id, name, price) values ($1, 'Burger', 1000) returning id`,
      [store],
    )
  ).rows[0]!.id;
});
afterAll(async () => {
  await db?.close();
});

describe('rate limits', () => {
  it('stops promo-code guessing without blocking normal quotes', async () => {
    for (let i = 0; i < 20; i += 1) await quote(`GUESS${i}`);
    await expect(quote('GUESS20')).rejects.toThrow(/Too many requests/);
    // Plain quotes have their own, larger budget.
    await expect(quote(null)).resolves.toBeTruthy();
    // The limit is per user.
    await expect(
      rpc(otherCustomer, `public.quote_order($1, $2, '[]'::jsonb, 'GUESS1')`, [store, address]),
    ).resolves.toBeTruthy();
  });

  it('throttles direct inserts per user, but not for admins', async () => {
    const insert = (user: string, i: number) =>
      queryAs(
        db,
        user,
        `insert into public.customer_addresses (user_id, label, line1, city, latitude, longitude)
         values ($1, $2, '9 Spam Street', 'Testville', 24.87, 67.01)`,
        [user, `A${i}`],
      );
    for (let i = 0; i < 30; i += 1) await insert(otherCustomer, i);
    await expect(insert(otherCustomer, 31)).rejects.toThrow(/Too many requests/);
    for (let i = 0; i < 31; i += 1) await insert(admin, i);
  });

  it('limits wrong delivery codes per rider across orders', async () => {
    const order = await createOrder(db, customer, store, 'on_the_way');
    const rider = await createUser(db, { role: 'rider' });
    const wrong = () =>
      db.transaction(async (tx) => {
        await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [rider]);
        await tx.query(
          `update public.order_delivery_codes set failed_attempts = failed_attempts + 1 where order_id = $1`,
          [order],
        );
      });
    for (let i = 0; i < 15; i += 1) await wrong();
    await expect(wrong()).rejects.toThrow(/Too many requests/);
  });
});

describe('client error reports', () => {
  it('accepts reports from anyone, keeps them admin-only and caps their size', async () => {
    await rpc(null, `public.report_client_error('customer', 'Boom', $1)`, [
      'Error: Boom\n    at Checkout (checkout.tsx:10)',
    ]);
    await rpc(customer, `public.report_client_error('customer', $1, null, '{"screen":"cart"}')`, [
      'x'.repeat(5000),
    ]);
    await expect(rpc(customer, `public.report_client_error('hacker', 'x')`)).rejects.toThrow(
      /Unknown app/,
    );

    expect(await queryAs(db, customer, `select id from public.client_errors`)).toHaveLength(0);
    const rows = await queryAs<{ message: string; user_id: string | null; context: object }>(
      db,
      admin,
      `select message, user_id, context from public.client_errors order by id`,
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]!.user_id).toBeNull();
    expect(rows[1]!.message).toHaveLength(1000);
    expect(rows[1]!.context).toEqual({ screen: 'cart' });
    await expect(
      queryAs(
        db,
        customer,
        `insert into public.client_errors (app, fingerprint, message) values ('customer', 'f', 'm')`,
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it('rate-limits error floods per user', async () => {
    const flooder = await createUser(db, { role: 'customer' });
    for (let i = 0; i < 30; i += 1)
      await rpc(flooder, `public.report_client_error('customer', $1)`, [`e${i}`]);
    await expect(rpc(flooder, `public.report_client_error('customer', 'e31')`)).rejects.toThrow(
      /Too many/,
    );
  });
});

describe('support tickets from the apps', () => {
  it('creates a ticket with its first message, linked only to the customer’s own orders', async () => {
    const order = await createOrder(db, customer, store, 'delivered');
    const id = await rpc<string>(
      customer,
      `public.create_support_ticket('order_issue', 'Cold food', 'My burger arrived cold.', $1)`,
      [order],
    );
    const ticket = await queryAs<{ priority: string; status: string }>(
      db,
      customer,
      `select priority, status from public.support_tickets where id = $1`,
      [id],
    );
    expect(ticket[0]).toEqual({ priority: 'high', status: 'open' });
    expect(
      await queryAs(
        db,
        customer,
        `select body from public.support_ticket_messages where ticket_id = $1`,
        [id],
      ),
    ).toEqual([{ body: 'My burger arrived cold.' }]);
    await expect(
      rpc(otherCustomer, `public.create_support_ticket('order_issue', 'Not mine', 'x', $1)`, [
        order,
      ]),
    ).rejects.toThrow(/not found/);
    await expect(rpc(customer, `public.create_support_ticket('other', 'Hi', 'x')`)).rejects.toThrow(
      /Subject/,
    );
  });

  it('reopens a resolved ticket on reply and refuses replies on closed tickets', async () => {
    const id = await rpc<string>(
      customer,
      `public.create_support_ticket('account', 'Change email', 'Please help')`,
    );
    const reply = () =>
      queryAs(
        db,
        customer,
        `insert into public.support_ticket_messages (ticket_id, author_id, body) values ($1, $2, 'Still broken')`,
        [id, customer],
      );
    await queryAs(
      db,
      admin,
      `update public.support_tickets set status = 'resolved' where id = $1`,
      [id],
    );
    await reply();
    const status = await db.query<{ status: string }>(
      `select status from public.support_tickets where id = $1`,
      [id],
    );
    expect(status.rows[0]!.status).toBe('open');
    await queryAs(db, admin, `update public.support_tickets set status = 'closed' where id = $1`, [
      id,
    ]);
    await expect(reply()).rejects.toThrow(/row-level security/);
  });
});

describe('policy layout', () => {
  it('has no FOR ALL write policies overlapping read policies on catalog tables', async () => {
    const r = await db.query<{ n: number }>(
      `select count(*)::int as n from pg_policies
       where schemaname = 'public' and cmd = 'ALL'
         and tablename in ('product_addon_groups', 'product_addons', 'product_categories', 'product_variants',
                           'products', 'service_areas', 'store_categories', 'store_category_links', 'store_hours')`,
    );
    expect(r.rows[0]!.n).toBe(0);
  });
});
