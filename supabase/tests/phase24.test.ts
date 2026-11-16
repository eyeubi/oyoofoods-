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
let customer: string;
let stranger: string;
let admin: string;
let store: string;

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  owner = await createUser(db, { role: 'merchant' });
  store = await createStore(db, owner);
  customer = await createUser(db);
  stranger = await createUser(db);
  admin = await createUser(db, { role: 'admin' });
});
afterAll(async () => {
  await db?.close();
});

/** A delivered order with two lines: 2× Burger (1000 total) and 1× Fries (300). */
async function deliveredOrder(
  hoursAgo = 1,
): Promise<{ order: string; burger: string; fries: string }> {
  const order = await createOrder(db, customer, store, 'delivered');
  await db.query(
    `update public.orders set delivered_at = now() - make_interval(hours => $2), subtotal = 1300, total = 1300
     where id = $1`,
    [order, hoursAgo],
  );
  const line = async (name: string, unit: number, qty: number) =>
    (
      await db.query<{ id: string }>(
        `insert into public.order_items (order_id, product_name, unit_price, quantity, line_total)
         values ($1, $2, $3::bigint, $4::integer, $3::bigint * $4::integer) returning id`,
        [order, name, unit, qty],
      )
    ).rows[0]!.id;
  return { order, burger: await line('Burger', 500, 2), fries: await line('Fries', 300, 1) };
}

const report = (
  user: string,
  order: string,
  kind: string,
  items: unknown[] = [],
  note: string | null = null,
) =>
  as(
    db,
    user,
    async (tx) =>
      (
        await tx.query<{
          r: { id: string; suggested_refund: number; ticket_id: string; items: unknown[] };
        }>(`select public.report_order_issue($1, $2, $3::jsonb, $4) as r`, [
          order,
          kind,
          JSON.stringify(items),
          note,
        ])
      ).rows[0]!.r,
  );

describe('reporting a problem', () => {
  it('records missing items with a suggested refund, opens a ticket and tells the restaurant', async () => {
    const o = await deliveredOrder();
    const r = await report(
      customer,
      o.order,
      'missing_items',
      [
        { order_item_id: o.burger, quantity: 1 },
        { order_item_id: o.fries, quantity: 1 },
      ],
      'The fries never came.',
    );
    expect(Number(r.suggested_refund)).toBe(500 + 300);
    const ticket = await db.query<{ category: string; priority: string; subject: string }>(
      `select category, priority, subject from public.support_tickets where id = $1`,
      [r.ticket_id],
    );
    expect(ticket.rows[0]).toMatchObject({ category: 'order_issue', priority: 'high' });
    expect(ticket.rows[0]!.subject).toMatch(/^Problem with order OY\d+: Missing items$/);
    const body = await db.query<{ body: string }>(
      `select body from public.support_ticket_messages where ticket_id = $1`,
      [r.ticket_id],
    );
    expect(body.rows[0]!.body).toBe(
      'Missing items.\n- 1× Burger\n- 1× Fries\n\nThe fries never came.',
    );
    const note = await db.query<{ title: string; body: string }>(
      `select title, body from public.notifications where user_id = $1 and type = 'store.order_issue'`,
      [owner],
    );
    expect(note.rows[0]!.body).toBe('The customer reported: missing items.');
    // The restaurant team can read the report.
    expect(
      await queryAs(db, owner, `select id from public.order_issues where order_id = $1`, [o.order]),
    ).toHaveLength(1);
    expect(
      await queryAs(db, stranger, `select id from public.order_issues where order_id = $1`, [
        o.order,
      ]),
    ).toHaveLength(0);
  });

  it('allows one report per order, only by its customer, only within 48 hours of delivery', async () => {
    const o = await deliveredOrder();
    await expect(report(stranger, o.order, 'late')).rejects.toThrow(/Order not found/);
    await report(customer, o.order, 'late');
    await expect(report(customer, o.order, 'other')).rejects.toThrow(/already been reported/);
    const old = await deliveredOrder(49);
    await expect(report(customer, old.order, 'late')).rejects.toThrow(/48 hours/);
    const open = await createOrder(db, customer, store, 'on_the_way');
    await expect(report(customer, open, 'late')).rejects.toThrow(/48 hours/);
  });

  it('checks the items and suggests no refund for problems that are not about the food', async () => {
    const o = await deliveredOrder();
    await expect(report(customer, o.order, 'missing_items')).rejects.toThrow(/Choose the items/);
    await expect(
      report(customer, o.order, 'wrong_items', [{ order_item_id: o.burger, quantity: 3 }]),
    ).rejects.toThrow(/how many/);
    const other = await deliveredOrder();
    await expect(
      report(customer, o.order, 'wrong_items', [{ order_item_id: other.burger, quantity: 1 }]),
    ).rejects.toThrow(/how many/);
    await expect(report(customer, o.order, 'cold')).rejects.toThrow(/Choose what went wrong/);
    const late = await report(customer, o.order, 'late', [{ order_item_id: o.fries, quantity: 1 }]);
    expect(Number(late.suggested_refund)).toBe(0);
  });
});

describe('admin decision', () => {
  it('closes the report once and tells the customer, in Urdu for Urdu readers', async () => {
    await db.query(`update public.profiles set locale = 'ur' where id = $1`, [customer]);
    const o = await deliveredOrder();
    const r = await report(customer, o.order, 'quality');
    const resolve = (user: string, status: string, note: string | null) =>
      as(db, user, (tx) =>
        tx.query(`select public.admin_resolve_order_issue($1, $2, $3)`, [r.id, status, note]),
      );
    await expect(resolve(customer, 'resolved', 'x')).rejects.toThrow();
    await expect(resolve(admin, 'resolved', ' ')).rejects.toThrow(/note for the customer/);
    await resolve(admin, 'resolved', 'Rs 300 refunded to you');
    await expect(resolve(admin, 'rejected', 'again')).rejects.toThrow(/already closed/);
    const note = await db.query<{ title: string; body: string }>(
      `select title, body from public.notifications where user_id = $1 and type = 'order.issue'`,
      [customer],
    );
    expect(note.rows[0]!.title).toMatch(/^آپ کی رپورٹ دیکھ لی گئی · OY/);
    expect(note.rows[0]!.body).toBe(
      'ہم نے آپ کے آرڈر کا مسئلہ حل کر دیا ہے۔ وجہ: Rs 300 refunded to you',
    );
  });
});
