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
let owner: string;
let staff: string;
let otherOwner: string;
let customer: string;
let store: string;
let otherStore: string;

const MEDIA = (storeId: string, file = 'logo.png') =>
  `https://abc.supabase.co/storage/v1/object/public/public-media/stores/${storeId}/${file}`;

const save = (user: string, storeId: string, product: unknown) =>
  as(
    db,
    user,
    async (tx) =>
      (
        await tx.query<{ id: string }>(`select public.merchant_save_product($1, $2::jsonb) as id`, [
          storeId,
          JSON.stringify(product),
        ])
      ).rows[0]!.id,
  );

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  admin = await createUser(db, { role: 'admin' });
  owner = await createUser(db, { role: 'merchant' });
  staff = await createUser(db, { role: 'merchant' });
  otherOwner = await createUser(db, { role: 'merchant' });
  customer = await createUser(db, { role: 'customer' });
  store = await createStore(db, owner, { name: 'Owner Kitchen' });
  otherStore = await createStore(db, otherOwner, { name: 'Rival Kitchen' });
  await db.query(
    `insert into public.store_members (store_id, user_id, role) values ($1, $2, 'staff')`,
    [store, staff],
  );
});
afterAll(async () => {
  await db?.close();
});

describe('opening hours', () => {
  it('replaces the weekly schedule atomically', async () => {
    const hours = [
      { day_of_week: 1, opens_at: '09:00', closes_at: '17:00' },
      { day_of_week: 5, opens_at: '18:00', closes_at: '02:00' },
    ];
    await as(db, owner, (tx) =>
      tx.query(`select public.merchant_set_store_hours($1, $2::jsonb)`, [
        store,
        JSON.stringify(hours),
      ]),
    );
    await as(db, owner, (tx) =>
      tx.query(`select public.merchant_set_store_hours($1, $2::jsonb)`, [
        store,
        JSON.stringify(hours.slice(0, 1)),
      ]),
    );
    const rows = await queryAs<{ day_of_week: number }>(
      db,
      null,
      `select day_of_week from public.store_hours where store_id = $1`,
      [store],
    );
    expect(rows).toEqual([{ day_of_week: 1 }]);
  });

  it('respects the schedule when deciding if the store is open', async () => {
    // Monday 10:00 UTC is inside 09:00–17:00; Tuesday is not scheduled.
    const open = await db.query<{ a: boolean; b: boolean }>(
      `select public.is_store_open($1, '2026-11-02 10:00+00') as a, public.is_store_open($1, '2026-11-03 10:00+00') as b`,
      [store],
    );
    expect(open.rows[0]).toEqual({ a: true, b: false });
    await as(db, owner, (tx) =>
      tx.query(`select public.merchant_set_store_hours($1, '[]'::jsonb)`, [store]),
    );
  });

  it('rejects malformed times and other merchants', async () => {
    await expect(
      as(db, owner, (tx) =>
        tx.query(
          `select public.merchant_set_store_hours($1, '[{"day_of_week":1,"opens_at":"25:00","closes_at":"10:00"}]'::jsonb)`,
          [store],
        ),
      ),
    ).rejects.toThrow(/HH:MM/);
    await expect(
      as(db, otherOwner, (tx) =>
        tx.query(`select public.merchant_set_store_hours($1, '[]'::jsonb)`, [store]),
      ),
    ).rejects.toThrow(/Store not found/);
    await expect(
      as(db, staff, (tx) =>
        tx.query(`select public.merchant_set_store_hours($1, '[]'::jsonb)`, [store]),
      ),
    ).rejects.toThrow(/Store not found/);
  });
});

describe('product editor', () => {
  let productId: string;
  let largeId: string;
  let groupId: string;

  it('creates a product with options and extras in one call', async () => {
    productId = await save(owner, store, {
      name: 'Pizza',
      description: 'Stone baked',
      price: 1000,
      variants: [
        { name: 'Medium', price: 1000 },
        { name: 'Large', price: 1400 },
      ],
      addon_groups: [
        {
          name: 'Extras',
          min_select: 0,
          max_select: 2,
          addons: [
            { name: 'Cheese', price: 100 },
            { name: 'Olives', price: 80 },
          ],
        },
      ],
    });
    const v = await queryAs<{ id: string; name: string }>(
      db,
      owner,
      `select id, name from public.product_variants where product_id = $1 order by sort_order`,
      [productId],
    );
    expect(v.map((x) => x.name)).toEqual(['Medium', 'Large']);
    largeId = v[1]!.id;
    const g = await queryAs<{ id: string }>(
      db,
      owner,
      `select id from public.product_addon_groups where product_id = $1`,
      [productId],
    );
    groupId = g[0]!.id;
  });

  it('updates in place, keeps ids of retained rows and deletes removed ones', async () => {
    await save(owner, store, {
      id: productId,
      name: 'Pizza Margherita',
      price: 1100,
      variants: [{ id: largeId, name: 'Large', price: 1500 }],
      addon_groups: [
        {
          id: groupId,
          name: 'Extras',
          min_select: 0,
          max_select: 1,
          addons: [{ name: 'Basil', price: 0 }],
        },
      ],
    });
    const v = await queryAs<{ id: string; price: number }>(
      db,
      owner,
      `select id, price from public.product_variants where product_id = $1`,
      [productId],
    );
    expect(v.map((x) => [x.id, Number(x.price)])).toEqual([[largeId, 1500]]);
    const a = await queryAs<{ name: string }>(
      db,
      owner,
      `select name from public.product_addons where group_id = $1`,
      [groupId],
    );
    expect(a).toEqual([{ name: 'Basil' }]);
  });

  it('refuses to edit another store, to move options between products, or invalid prices', async () => {
    await expect(
      save(otherOwner, store, { id: productId, name: 'Hijack', price: 1 }),
    ).rejects.toThrow(/Store not found/);
    await expect(
      save(otherOwner, otherStore, { id: productId, name: 'Hijack', price: 1 }),
    ).rejects.toThrow(/Product not found/);
    const other = await save(otherOwner, otherStore, { name: 'Rival dish', price: 500 });
    await expect(
      save(owner, store, {
        id: productId,
        name: 'X',
        price: 1,
        variants: [{ id: largeId, name: 'L', price: 1 }],
        addon_groups: [],
      }),
    ).resolves.toBe(productId);
    await expect(
      save(otherOwner, otherStore, {
        id: other,
        name: 'Rival dish',
        price: 500,
        variants: [{ id: largeId, name: 'Stolen', price: 1 }],
      }),
    ).rejects.toThrow(/does not belong/);
    await expect(save(owner, store, { name: 'Bad', price: '12.50' })).rejects.toThrow(
      /valid price/,
    );
    await expect(save(owner, store, { name: 'Bad', price: -5 })).rejects.toThrow(/valid price/);
  });

  it('does not let staff edit the menu', async () => {
    await expect(save(staff, store, { name: 'Staff special', price: 100 })).rejects.toThrow(
      /Store not found/,
    );
  });

  it("only accepts images uploaded to the store's own media folder", async () => {
    await expect(
      save(owner, store, {
        name: 'Tracked',
        price: 100,
        image_url: 'https://evil.example/pixel.png',
      }),
    ).rejects.toThrow(/uploaded through Oyoo/);
    await expect(
      save(owner, store, {
        name: 'Wrong folder',
        price: 100,
        image_url: MEDIA(otherStore, 'x.jpg'),
      }),
    ).rejects.toThrow(/uploaded through Oyoo/);
    await expect(
      save(owner, store, { name: 'Good', price: 100, image_url: MEDIA(store, 'products/a1.jpg') }),
    ).resolves.toMatch(/-/);
    await expect(
      as(db, owner, (tx) =>
        tx.query(`update public.stores set logo_url = 'https://evil.example/x.png' where id = $1`, [
          store,
        ]),
      ),
    ).rejects.toThrow(/uploaded through Oyoo/);
    await as(db, owner, (tx) =>
      tx.query(`update public.stores set logo_url = $2 where id = $1`, [store, MEDIA(store)]),
    );
  });
});

describe('order handling and notifications', () => {
  it('runs accept → preparing → ready and notifies the customer at each step', async () => {
    const order = await createOrder(db, customer, store);
    for (const [to, prep] of [
      ['accepted', 20],
      ['preparing', null],
      ['ready_for_pickup', null],
    ] as const) {
      await as(db, staff, (tx) =>
        tx.query(`select public.merchant_update_order_status($1, $2, null, $3)`, [order, to, prep]),
      );
    }
    const notes = await queryAs<{ title: string }>(
      db,
      customer,
      `select title from public.notifications where data ->> 'order_id' = $1 order by created_at`,
      [order],
    );
    expect(notes.map((n) => n.title.split(' · ')[0])).toEqual([
      'Order accepted',
      'Being prepared',
      'Ready for pickup',
    ]);
  });

  it('tells the customer why an order was rejected', async () => {
    const order = await createOrder(db, customer, store);
    await as(db, owner, (tx) =>
      tx.query(
        `select public.merchant_update_order_status($1, 'rejected', 'Kitchen closed early')`,
        [order],
      ),
    );
    const [n] = await queryAs<{ body: string }>(
      db,
      customer,
      `select body from public.notifications where data ->> 'order_id' = $1`,
      [order],
    );
    expect(n!.body).toContain('Kitchen closed early');
  });

  it('does not notify the customer about their own cancellation', async () => {
    const order = await createOrder(db, customer, store);
    await as(db, customer, (tx) => tx.query(`select public.customer_cancel_order($1)`, [order]));
    expect(
      await queryAs(
        db,
        customer,
        `select 1 from public.notifications where data ->> 'order_id' = $1`,
        [order],
      ),
    ).toHaveLength(0);
  });
});

describe('sales summary', () => {
  it('reports delivered sales, commission and counts for the store only', async () => {
    const fresh = await createStore(db, owner, { name: 'Sales Kitchen' });
    await createOrder(db, customer, fresh, 'delivered'); // subtotal 1000, commission 1500 bps
    await createOrder(db, customer, fresh, 'delivered');
    await createOrder(db, customer, fresh, 'cancelled');
    await createOrder(db, customer, fresh, 'placed');
    await createOrder(db, customer, otherStore, 'delivered');
    const [row] = await queryAs<{ s: Record<string, number> }>(
      db,
      owner,
      `select public.merchant_sales_summary($1, now() - interval '1 day', now() + interval '1 day') as s`,
      [fresh],
    );
    expect(row!.s).toMatchObject({
      orders_total: 4,
      orders_delivered: 2,
      orders_cancelled: 1,
      orders_in_progress: 1,
      gross_sales: 2000,
      commission: 300,
      net_earnings: 1700,
    });
    await expect(
      queryAs(
        db,
        otherOwner,
        `select public.merchant_sales_summary($1, now() - interval '1 day', now())`,
        [fresh],
      ),
    ).rejects.toThrow(/Store not found/);
  });
});

describe('verification documents', () => {
  it('lets owners submit documents and only admins review them', async () => {
    const [doc] = await as(
      db,
      owner,
      async (tx) =>
        (
          await tx.query<{ id: string }>(
            `insert into public.verification_documents (owner_id, store_id, doc_type, storage_path)
         values (auth.uid(), $1, 'business_license', auth.uid()::text || '/license.pdf') returning id`,
            [store],
          )
        ).rows,
    );
    await expect(
      as(db, owner, (tx) =>
        tx.query(`select public.admin_review_document($1, 'approved')`, [doc!.id]),
      ),
    ).rejects.toThrow(/Administrator access required/);
    await as(db, admin, (tx) =>
      tx.query(`select public.admin_review_document($1, 'approved', 'Looks good')`, [doc!.id]),
    );
    const [row] = await queryAs<{ status: string; reviewed_by: string }>(
      db,
      owner,
      `select status, reviewed_by from public.verification_documents where id = $1`,
      [doc!.id],
    );
    expect(row).toEqual({ status: 'approved', reviewed_by: admin });
  });

  it("rejects documents stored outside the uploader's folder or for stores they do not own", async () => {
    await expect(
      as(db, owner, (tx) =>
        tx.query(
          `insert into public.verification_documents (owner_id, doc_type, storage_path) values (auth.uid(), 'other', 'someone-else/x.pdf')`,
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      as(db, owner, (tx) =>
        tx.query(
          `insert into public.verification_documents (owner_id, store_id, doc_type, storage_path) values (auth.uid(), $1, 'other', auth.uid()::text || '/x.pdf')`,
          [otherStore],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });
});
