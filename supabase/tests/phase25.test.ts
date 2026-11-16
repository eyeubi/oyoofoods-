import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  as,
  createOrder,
  createServiceArea,
  createStore,
  createTestDb,
  createUser,
} from './harness';

interface Insights {
  top_items: Array<{ name: string; quantity: number; revenue: number }>;
  hours: Array<{ hour: number; orders: number }>;
  avg_ready_minutes: number | null;
  rating: { average: number | null; count: number };
  issues: Array<{ kind: string; count: number }>;
}

let db: PGlite;
let owner: string;
let staff: string;
let customer: string;
let store: string;

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  owner = await createUser(db, { role: 'merchant' });
  staff = await createUser(db, { role: 'merchant' });
  store = await createStore(db, owner);
  await db.query(`update public.stores set timezone = 'Asia/Karachi' where id = $1`, [store]);
  await db.query(
    `insert into public.store_members (store_id, user_id, role) values ($1, $2, 'staff')`,
    [store, staff],
  );
  customer = await createUser(db);

  // Delivered: 13:30 Karachi with 2 burgers + 1 fries; 13:50 with 1 burger; 20:10 with 3 fries.
  const delivered = async (utc: string, lines: Array<[string, number, number]>) => {
    const order = await createOrder(db, customer, store, 'delivered');
    await db.query(`update public.orders set placed_at = $2 where id = $1`, [order, utc]);
    for (const [name, qty, total] of lines) {
      await db.query(
        `insert into public.order_items (order_id, product_name, unit_price, quantity, line_total)
         values ($1, $2, $3::bigint / $4::integer, $4::integer, $3::bigint)`,
        [order, name, total, qty],
      );
    }
    return order;
  };
  const a = await delivered('2026-11-10T08:30:00Z', [
    ['Burger', 2, 1000],
    ['Fries', 1, 300],
  ]);
  await delivered('2026-11-10T08:50:00Z', [['Burger', 1, 500]]);
  await delivered('2026-11-10T15:10:00Z', [['Fries', 3, 900]]);
  // A cancelled order does not count.
  const cancelled = await createOrder(db, customer, store, 'cancelled');
  await db.query(`update public.orders set placed_at = '2026-11-10T09:00:00Z' where id = $1`, [
    cancelled,
  ]);
  await db.query(
    `insert into public.order_items (order_id, product_name, unit_price, quantity, line_total)
     values ($1, 'Pizza', 1000, 5, 5000)`,
    [cancelled],
  );
  // Kitchen: accepted 08:31, ready 08:49 → 18 minutes.
  await db.query(
    `insert into public.order_status_history (order_id, from_status, to_status, actor, created_at) values
       ($1, 'placed', 'accepted', 'merchant', '2026-11-10T08:31:00Z'),
       ($1, 'preparing', 'ready_for_pickup', 'merchant', '2026-11-10T08:49:00Z')`,
    [a],
  );
  await db.query(
    `insert into public.reviews (order_id, customer_id, store_id, rating, created_at)
     values ($1, $2, $3, 4, '2026-11-10T10:00:00Z')`,
    [a, customer, store],
  );
  await db.query(
    `insert into public.order_issues (order_id, customer_id, kind, created_at)
     values ($1, $2, 'missing_items', '2026-11-10T10:00:00Z')`,
    [a, customer],
  );
});
afterAll(async () => {
  await db?.close();
});

const insights = (user: string) =>
  as(
    db,
    user,
    async (tx) =>
      (
        await tx.query<{ r: Insights }>(
          `select public.merchant_sales_insights($1, '2026-11-10T00:00:00Z', '2026-11-11T00:00:00Z') as r`,
          [store],
        )
      ).rows[0]!.r,
  );

describe('sales insights', () => {
  it('ranks dishes, groups busy hours in local time and reports kitchen speed, rating and problems', async () => {
    const r = await insights(owner);
    expect(r.top_items).toEqual([
      { name: 'Fries', quantity: 4, revenue: 1200 },
      { name: 'Burger', quantity: 3, revenue: 1500 },
    ]);
    expect(r.hours).toEqual([
      { hour: 13, orders: 2 },
      { hour: 20, orders: 1 },
    ]);
    expect(r.avg_ready_minutes).toBe(18);
    expect(r.rating).toEqual({ average: 4, count: 1 });
    expect(r.issues).toEqual([{ kind: 'missing_items', count: 1 }]);
  });

  it('is for owners and managers only', async () => {
    await expect(insights(staff)).rejects.toThrow(/Store not found/);
    await expect(insights(customer)).rejects.toThrow(/Store not found/);
  });
});
