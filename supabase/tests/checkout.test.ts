import type { PGlite } from '@electric-sql/pglite';
import { calculateDeliveryFee, calculateOrderTotals, haversineMeters } from '@oyoo/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, createServiceArea, createStore, createTestDb, createUser, queryAs } from './harness';

interface Quote {
  ok: boolean;
  errors: Array<{ code: string; message: string; item?: number }>;
  items: Array<{ product_name: string; unit_price: number; line_total: number; addons: unknown[] }>;
  subtotal: number;
  discount: number;
  delivery_fee: number;
  service_fee: number;
  tax: number;
  total: number;
  distance_meters: number;
  commission_bps?: number;
}
interface Placed {
  order_id: string;
  order_number: string;
  status: string;
  total: number;
  replayed: boolean;
}

let db: PGlite;
let customer: string;
let otherCustomer: string;
let merchant: string;
let otherMerchant: string;
let store: string;
let otherStore: string;
let address: string;
let farAddress: string;
let otherAddress: string;
let burger: string;
let pizza: string;
let pizzaLarge: string;
let cheese: string;
let spiceGroupProduct: string;
let mild: string;
let hot: string;
let soldOut: string;
let foreignProduct: string;

const STORE = { lat: 24.861, lng: 67.001 };
const HOME = { lat: 24.87, lng: 67.01 };
const AREA = {
  baseFee: 200,
  perKmFee: 50,
  includedMeters: 2000,
  maxDistanceMeters: 10000,
  freeDeliveryThreshold: null,
};

async function addAddress(userId: string, lat: number, lng: number): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into public.customer_addresses (user_id, label, line1, city, latitude, longitude, is_default)
     values ($1, 'Home', '2 Customer Road', 'Testville', $2, $3, false) returning id`,
    [userId, lat, lng],
  );
  return r.rows[0]!.id;
}

async function product(storeId: string, name: string, price: number, extra = ''): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into public.products (store_id, name, price${extra ? ', ' + extra.split('=')[0] : ''})
     values ($1, $2, $3${extra ? ', ' + extra.split('=')[1] : ''}) returning id`,
    [storeId, name, price],
  );
  return r.rows[0]!.id;
}

const quote = (
  user: string,
  items: unknown[],
  opts: { promo?: string; address?: string; store?: string } = {},
) =>
  as(
    db,
    user,
    async (tx) =>
      (
        await tx.query<{ q: Quote }>(`select public.quote_order($1, $2, $3::jsonb, $4) as q`, [
          opts.store ?? store,
          opts.address ?? address,
          JSON.stringify(items),
          opts.promo ?? null,
        ])
      ).rows[0]!.q,
  );

const place = (
  user: string,
  items: unknown[],
  opts: { promo?: string; address?: string; key?: string; method?: string; store?: string } = {},
) =>
  as(
    db,
    user,
    async (tx) =>
      (
        await tx.query<{ r: Placed }>(
          `select public.place_order($1, $2, $3::jsonb, $4::public.payment_method, coalesce($5::uuid, gen_random_uuid()), $6, 'Ring the bell') as r`,
          [
            opts.store ?? store,
            opts.address ?? address,
            JSON.stringify(items),
            opts.method ?? 'cash',
            opts.key ?? null,
            opts.promo ?? null,
          ],
        )
      ).rows[0]!.r,
  );

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db); // center 24.86/67.00, radius 15 km, fee 200 + 50/km after 2 km, max 10 km
  await db.query(`update public.platform_settings set tax_bps = 1000, service_fee = 50`);
  customer = await createUser(db, { role: 'customer', fullName: 'Casey Customer' });
  otherCustomer = await createUser(db, { role: 'customer' });
  merchant = await createUser(db, { role: 'merchant' });
  otherMerchant = await createUser(db, { role: 'merchant' });
  store = await createStore(db, merchant, { name: 'Checkout Kitchen' });
  otherStore = await createStore(db, otherMerchant, { name: 'Other Kitchen' });
  address = await addAddress(customer, HOME.lat, HOME.lng);
  farAddress = await addAddress(customer, 25.5, 67.9);
  otherAddress = await addAddress(otherCustomer, HOME.lat, HOME.lng);

  burger = await product(store, 'Burger', 1000);
  pizza = await product(store, 'Pizza', 1200);
  pizzaLarge = (
    await db.query<{ id: string }>(
      `insert into public.product_variants (product_id, name, price) values ($1, 'Large', 1500) returning id`,
      [pizza],
    )
  ).rows[0]!.id;
  await db.query(
    `insert into public.product_variants (product_id, name, price) values ($1, 'Medium', 1200)`,
    [pizza],
  );
  const extras = (
    await db.query<{ id: string }>(
      `insert into public.product_addon_groups (product_id, name, min_select, max_select) values ($1, 'Extras', 0, 2) returning id`,
      [pizza],
    )
  ).rows[0]!.id;
  cheese = (
    await db.query<{ id: string }>(
      `insert into public.product_addons (group_id, name, price) values ($1, 'Cheese', 100) returning id`,
      [extras],
    )
  ).rows[0]!.id;
  // A second extra, so the "Extras" group has a real choice (max 2).
  await db.query(
    `insert into public.product_addons (group_id, name, price) values ($1, 'Jalapeño', 50)`,
    [extras],
  );
  spiceGroupProduct = await product(store, 'Curry', 900);
  const spice = (
    await db.query<{ id: string }>(
      `insert into public.product_addon_groups (product_id, name, min_select, max_select) values ($1, 'Spice level', 1, 1) returning id`,
      [spiceGroupProduct],
    )
  ).rows[0]!.id;
  mild = (
    await db.query<{ id: string }>(
      `insert into public.product_addons (group_id, name) values ($1, 'Mild') returning id`,
      [spice],
    )
  ).rows[0]!.id;
  hot = (
    await db.query<{ id: string }>(
      `insert into public.product_addons (group_id, name) values ($1, 'Hot') returning id`,
      [spice],
    )
  ).rows[0]!.id;
  soldOut = await product(store, 'Seasonal Special', 800, 'is_available=false');
  foreignProduct = await product(otherStore, 'Foreign Dish', 500);
});
afterAll(async () => {
  await db?.close();
});

const basket = () => [
  { product_id: burger, quantity: 2 },
  {
    product_id: pizza,
    variant_id: pizzaLarge,
    addon_ids: [cheese],
    quantity: 1,
    notes: 'Well done',
  },
];

describe('quote_order', () => {
  it('prices the cart entirely from database rows, matching the TypeScript pricing functions', async () => {
    const q = await quote(customer, basket());
    expect(q.errors).toEqual([]);
    expect(q.ok).toBe(true);
    expect(q.items.map((i) => [i.product_name, i.unit_price, i.line_total])).toEqual([
      ['Burger', 1000, 2000],
      ['Pizza', 1500, 1600],
    ]);
    const distance = haversineMeters(STORE.lat, STORE.lng, HOME.lat, HOME.lng);
    expect(Math.abs(q.distance_meters - distance)).toBeLessThanOrEqual(1);
    const fee = calculateDeliveryFee(AREA, q.distance_meters, 3600);
    expect(fee.ok && q.delivery_fee).toBe(fee.ok ? fee.fee : -1);
    expect(q).toMatchObject(
      (({ subtotal, discount, deliveryFee, serviceFee, tax, total }) => ({
        subtotal,
        discount,
        delivery_fee: deliveryFee,
        service_fee: serviceFee,
        tax,
        total,
      }))(
        calculateOrderTotals({
          subtotal: 3600,
          discount: 0,
          deliveryFee: q.delivery_fee,
          serviceFee: 50,
          taxBps: 1000,
        }),
      ),
    );
  });

  it('ignores any client-supplied prices', async () => {
    const q = await quote(customer, [
      { product_id: burger, quantity: 1, price: 1, unit_price: 1, total: 1 },
    ]);
    expect(q.items[0]!.unit_price).toBe(1000);
    expect(q.subtotal).toBe(1000);
  });

  it('never exposes internal commission data', async () => {
    const q = await quote(customer, basket());
    expect(q).not.toHaveProperty('commission_bps');
    expect(q).not.toHaveProperty('promo_code_id');
  });

  it.each([
    [
      'a product from another store',
      () => [{ product_id: foreignProduct, quantity: 1 }],
      'item_unavailable',
    ],
    ['an unavailable product', () => [{ product_id: soldOut, quantity: 1 }], 'item_unavailable'],
    [
      'a product without its required variant',
      () => [{ product_id: pizza, quantity: 1 }],
      'variant_required',
    ],
    [
      'a variant of a different product',
      () => [{ product_id: burger, variant_id: pizzaLarge, quantity: 1 }],
      'variant_invalid',
    ],
    [
      'an add-on of a different product',
      () => [{ product_id: burger, addon_ids: [cheese], quantity: 1 }],
      'addon_invalid',
    ],
    [
      'a duplicated add-on',
      () => [
        { product_id: pizza, variant_id: pizzaLarge, addon_ids: [cheese, cheese], quantity: 1 },
      ],
      'addon_invalid',
    ],
    [
      'a missing required choice',
      () => [{ product_id: spiceGroupProduct, quantity: 1 }],
      'addon_selection',
    ],
    [
      'too many choices in a group',
      () => [{ product_id: spiceGroupProduct, addon_ids: [mild, hot], quantity: 1 }],
      'addon_selection',
    ],
    ['a zero quantity', () => [{ product_id: burger, quantity: 0 }], 'quantity_invalid'],
    ['a fractional quantity', () => [{ product_id: burger, quantity: 1.5 }], 'quantity_invalid'],
    [
      'a malformed product id',
      () => [{ product_id: 'not-a-uuid', quantity: 1 }],
      'item_unavailable',
    ],
    ['an empty cart', () => [], 'cart_empty'],
  ])('rejects %s', async (_label, items, code) => {
    const q = await quote(customer, items());
    expect(q.ok).toBe(false);
    expect(q.errors.map((e) => e.code)).toContain(code);
  });

  it('accepts a valid required choice', async () => {
    const q = await quote(customer, [
      { product_id: spiceGroupProduct, addon_ids: [hot], quantity: 1 },
    ]);
    expect(q.ok).toBe(true);
  });

  it("rejects another customer's address and addresses outside the delivery area", async () => {
    expect(
      (await quote(customer, basket(), { address: otherAddress })).errors.map((e) => e.code),
    ).toContain('address_invalid');
    expect(
      (await quote(customer, basket(), { address: farAddress })).errors.map((e) => e.code),
    ).toContain('out_of_area');
  });

  it('rejects orders when the store is closed', async () => {
    await db.query(`update public.stores set is_open = false where id = $1`, [store]);
    try {
      expect((await quote(customer, basket())).errors.map((e) => e.code)).toContain('store_closed');
    } finally {
      await db.query(`update public.stores set is_open = true where id = $1`, [store]);
    }
  });

  it('enforces the store minimum order amount', async () => {
    await db.query(`update public.stores set min_order_amount = 5000 where id = $1`, [store]);
    try {
      expect((await quote(customer, basket())).errors.map((e) => e.code)).toContain(
        'below_minimum',
      );
    } finally {
      await db.query(`update public.stores set min_order_amount = 0 where id = $1`, [store]);
    }
  });

  it('requires a signed-in customer', async () => {
    await expect(quote(merchant, basket())).rejects.toThrow(/customer account is required/);
    await expect(
      queryAs(db, null, `select public.quote_order($1, $2, '[]'::jsonb)`, [store, address]),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('promo codes', () => {
  beforeAll(async () => {
    await db.query(`
      insert into public.promo_codes (code, discount_type, value, max_discount, min_subtotal, per_user_limit, usage_limit, starts_at, ends_at) values
        ('SAVE20', 'percent', 2000, 500, 1000, 1, null, now() - interval '1 day', null),
        ('FLAT300', 'fixed', 300, null, 0, 5, 1, now() - interval '1 day', null),
        ('OLDCODE', 'percent', 1000, null, 0, 1, null, now() - interval '10 days', now() - interval '1 day')`);
  });

  it('applies a capped percentage discount and taxes the discounted subtotal', async () => {
    const q = await quote(customer, basket(), { promo: 'save20' });
    expect(q.ok).toBe(true);
    expect(q.discount).toBe(500); // 20% of 3600 = 720, capped at 500
    expect(q.tax).toBe(310); // 10% of 3100
  });

  it('rejects expired codes and unknown codes', async () => {
    expect(
      (await quote(customer, basket(), { promo: 'OLDCODE' })).errors.map((e) => e.code),
    ).toContain('promo_invalid');
    expect(
      (await quote(customer, basket(), { promo: 'NOPE' })).errors.map((e) => e.code),
    ).toContain('promo_invalid');
  });

  it('enforces per-user and total usage limits', async () => {
    const first = await place(otherCustomer, basket(), { promo: 'SAVE20', address: otherAddress });
    expect(first.status).toBe('placed');
    expect(
      (await quote(otherCustomer, basket(), { promo: 'SAVE20', address: otherAddress })).errors.map(
        (e) => e.code,
      ),
    ).toContain('promo_used');

    await place(otherCustomer, basket(), { promo: 'FLAT300', address: otherAddress });
    expect(
      (await quote(customer, basket(), { promo: 'FLAT300' })).errors.map((e) => e.code),
    ).toContain('promo_exhausted');

    const redemptions = await db.query<{ n: number }>(
      `select times_redeemed as n from public.promo_codes where code = 'FLAT300'`,
    );
    expect(redemptions.rows[0]!.n).toBe(1);
  });
});

describe('place_order', () => {
  it('creates a complete order snapshot with history, payment, delivery code and merchant alert', async () => {
    const q = await quote(customer, basket());
    const placed = await place(customer, basket());
    expect(placed).toMatchObject({ status: 'placed', total: q.total, replayed: false });
    expect(placed.order_number).toMatch(/^OY\d+$/);

    const [order] = await queryAs<Record<string, unknown>>(
      db,
      customer,
      `select * from public.orders where id = $1`,
      [placed.order_id],
    );
    expect(order).toMatchObject({
      status: 'placed',
      payment_method: 'cash',
      payment_status: 'pending',
      currency: 'PKR',
      delivery_instructions: 'Ring the bell',
      contact_name: 'Casey Customer',
      commission_bps: 1500,
    });
    expect(Number(order!.subtotal)).toBe(3600);

    const items = await queryAs<{ product_name: string; unit_price: string; notes: string | null }>(
      db,
      customer,
      `select product_name, unit_price, notes from public.order_items where order_id = $1 order by product_name`,
      [placed.order_id],
    );
    expect(items.map((i) => [i.product_name, Number(i.unit_price), i.notes])).toEqual([
      ['Burger', 1000, null],
      ['Pizza', 1500, 'Well done'],
    ]);
    const addons = await queryAs(
      db,
      customer,
      `select a.addon_name from public.order_item_addons a join public.order_items i on i.id = a.order_item_id where i.order_id = $1`,
      [placed.order_id],
    );
    expect(addons).toEqual([{ addon_name: 'Cheese' }]);

    const history = await queryAs(
      db,
      customer,
      `select from_status, to_status, actor, actor_id from public.order_status_history where order_id = $1`,
      [placed.order_id],
    );
    expect(history).toEqual([
      { from_status: null, to_status: 'placed', actor: 'customer', actor_id: customer },
    ]);

    const payments = await queryAs<{ provider: string; status: string; amount: string }>(
      db,
      customer,
      `select provider, status, amount from public.payments where order_id = $1`,
      [placed.order_id],
    );
    expect(payments.map((p) => [p.provider, p.status, Number(p.amount)])).toEqual([
      ['cash', 'pending', q.total],
    ]);

    const codes = await queryAs<{ code: string }>(
      db,
      customer,
      `select code from public.order_delivery_codes where order_id = $1`,
      [placed.order_id],
    );
    expect(codes[0]!.code).toMatch(/^\d{4}$/);

    const alerts = await queryAs(
      db,
      merchant,
      `select type from public.notifications where data ->> 'order_id' = $1`,
      [placed.order_id],
    );
    expect(alerts).toEqual([{ type: 'order.new' }]);
    // The merchant sees the order; another merchant does not.
    expect(
      await queryAs(db, merchant, `select id from public.orders where id = $1`, [placed.order_id]),
    ).toHaveLength(1);
    expect(
      await queryAs(db, otherMerchant, `select id from public.orders where id = $1`, [
        placed.order_id,
      ]),
    ).toHaveLength(0);
  });

  it('is idempotent: retrying with the same key returns the original order', async () => {
    const key = '8f6b5d3e-1a2b-4c3d-8e9f-001122334455';
    const first = await place(customer, basket(), { key });
    const retry = await place(customer, [{ product_id: burger, quantity: 9 }], { key });
    expect(retry).toMatchObject({ order_id: first.order_id, total: first.total, replayed: true });
    const count = await db.query<{ n: number }>(
      `select count(*)::int as n from public.orders where idempotency_key = $1`,
      [key],
    );
    expect(count.rows[0]!.n).toBe(1);
  });

  it('raises a readable error for an invalid cart and creates nothing', async () => {
    const before = await db.query<{ n: number }>(`select count(*)::int as n from public.orders`);
    await expect(place(customer, [{ product_id: soldOut, quantity: 1 }])).rejects.toThrow(
      /currently unavailable/,
    );
    const after = await db.query<{ n: number }>(`select count(*)::int as n from public.orders`);
    expect(after.rows[0]!.n).toBe(before.rows[0]!.n);
  });

  it('rejects online payment until a provider is configured', async () => {
    await expect(place(customer, basket(), { method: 'online' })).rejects.toThrow(
      /Online payment is not available/,
    );
  });

  it('decrements tracked stock and refuses to oversell', async () => {
    const limited = await product(store, 'Limited Pie', 700, 'stock_quantity=3');
    await expect(
      place(otherCustomer, [{ product_id: limited, quantity: 4 }], { address: otherAddress }),
    ).rejects.toThrow(/Only 3 left/);
    // Two lines of the same product are counted together.
    await expect(
      place(
        otherCustomer,
        [
          { product_id: limited, quantity: 2 },
          { product_id: limited, quantity: 2 },
        ],
        { address: otherAddress },
      ),
    ).rejects.toThrow(/Only 3 left/);
    await place(otherCustomer, [{ product_id: limited, quantity: 3 }], { address: otherAddress });
    const stock = await db.query<{ s: number }>(
      `select stock_quantity as s from public.products where id = $1`,
      [limited],
    );
    expect(stock.rows[0]!.s).toBe(0);
  });

  it('limits how many orders a customer can place in a short time', async () => {
    const burst = await createUser(db, { role: 'customer' });
    const home = await addAddress(burst, HOME.lat, HOME.lng);
    for (let i = 0; i < 5; i += 1)
      await place(burst, [{ product_id: burger, quantity: 1 }], { address: home });
    await expect(
      place(burst, [{ product_id: burger, quantity: 1 }], { address: home }),
    ).rejects.toThrow(/Too many orders/);
  });

  it('cannot be called by merchants, riders or anonymous users', async () => {
    await expect(place(merchant, basket())).rejects.toThrow(/customer account is required/);
    await expect(
      queryAs(
        db,
        null,
        `select public.place_order($1, $2, '[]'::jsonb, 'cash', gen_random_uuid())`,
        [store, address],
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it('keeps internal helpers private', async () => {
    await expect(
      queryAs(db, customer, `select private.build_quote($1, $2, $3, '[]'::jsonb, null)`, [
        customer,
        store,
        address,
      ]),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('list_stores', () => {
  it('lists approved stores for guests, open stores first, with distance and fee estimates', async () => {
    const pending = await createStore(db, merchant, { name: 'Hidden Pending', status: 'pending' });
    await db.query(`update public.stores set is_open = false where id = $1`, [otherStore]);
    try {
      const rows = await queryAs<{
        id: string;
        is_open: boolean;
        distance_meters: number;
        delivery_fee: string;
      }>(db, null, `select * from public.list_stores($1, $2)`, [HOME.lat, HOME.lng]);
      const ids = rows.map((r) => r.id);
      expect(ids).not.toContain(pending);
      expect(ids.indexOf(store)).toBeLessThan(ids.indexOf(otherStore));
      const mine = rows.find((r) => r.id === store)!;
      expect(mine.is_open).toBe(true);
      expect(mine.distance_meters).toBeGreaterThan(0);
      expect(Number(mine.delivery_fee)).toBe(200);
    } finally {
      await db.query(`update public.stores set is_open = true where id = $1`, [otherStore]);
    }
  });

  it('returns nothing for a location outside every delivery area', async () => {
    expect(await queryAs(db, null, `select * from public.list_stores(40.0, -74.0)`)).toEqual([]);
  });

  it('searches store and dish names', async () => {
    const byDish = await queryAs<{ id: string }>(
      db,
      null,
      `select id from public.list_stores(null, null, null, 'curry')`,
    );
    expect(byDish.map((r) => r.id)).toEqual([store]);
    const byStore = await queryAs<{ id: string }>(
      db,
      null,
      `select id from public.list_stores(null, null, null, 'other kitch')`,
    );
    expect(byStore.map((r) => r.id)).toEqual([otherStore]);
  });

  it('filters by category', async () => {
    await db.query(`insert into public.store_categories (name, slug) values ('Pizza', 'pizza')`);
    await db.query(
      `insert into public.store_category_links (store_id, category_id) select $1, id from public.store_categories where slug = 'pizza'`,
      [store],
    );
    const rows = await queryAs<{ id: string; categories: string[] }>(
      db,
      null,
      `select id, categories from public.list_stores(null, null, 'pizza')`,
    );
    expect(rows).toEqual([{ id: store, categories: ['pizza'] }]);
  });
});
