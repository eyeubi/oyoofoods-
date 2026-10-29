import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';

const here = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(here, '..', 'migrations');

export type Tx = Transaction;

export function migrationFiles(): string[] {
  return readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
}

/** Boots an in-memory Postgres, applies the Supabase shim and every migration in order. */
export async function createTestDb(options: { seed?: boolean } = {}): Promise<PGlite> {
  const db = new PGlite({ extensions: { pgcrypto, pg_trgm } });
  await db.exec(readFileSync(join(here, 'supabase-shim.sql'), 'utf8'));
  for (const file of migrationFiles()) {
    try {
      await db.exec(readFileSync(join(migrationsDir, file), 'utf8'));
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${(error as Error).message}`, { cause: error });
    }
  }
  if (options.seed) {
    await db.exec(readFileSync(join(here, '..', 'seed.sql'), 'utf8'));
  }
  return db;
}

/**
 * Runs `fn` the way PostgREST would for a request: inside a transaction, as the
 * `authenticated` role with the user's JWT claims (or as `anon` when userId is null).
 * The transaction is rolled back if `fn` throws.
 */
export async function as<T>(
  db: PGlite,
  userId: string | null,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    const role = userId ? 'authenticated' : 'anon';
    await tx.query(
      `select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`,
      [userId ?? '', JSON.stringify(userId ? { sub: userId, role } : { role })],
    );
    await tx.exec(`set local role ${role}`);
    return fn(tx);
  });
}

/** Convenience: run a single query as a user and return its rows. */
export async function queryAs<R = Record<string, unknown>>(
  db: PGlite,
  userId: string | null,
  sql: string,
  params: unknown[] = [],
): Promise<R[]> {
  return as(db, userId, async (tx) => (await tx.query<R>(sql, params)).rows);
}

let counter = 0;

/** Simulates Supabase Auth sign-up: inserting into auth.users fires the profile trigger. */
export async function createUser(
  db: PGlite,
  opts: {
    role?: 'customer' | 'rider' | 'merchant' | 'admin';
    fullName?: string;
    email?: string;
  } = {},
): Promise<string> {
  counter += 1;
  const email = opts.email ?? `user${counter}-${Date.now()}@test.oyoo.local`;
  const requested = opts.role === 'admin' ? 'customer' : (opts.role ?? 'customer');
  const res = await db.query<{ id: string }>(
    `insert into auth.users (id, email, raw_user_meta_data)
     values (gen_random_uuid(), $1, jsonb_build_object('full_name', $2::text, 'requested_role', $3::text))
     returning id`,
    [email, opts.fullName ?? `Test User ${counter}`, requested],
  );
  const id = res.rows[0]!.id;
  if (opts.role === 'admin') {
    // Bootstrapping an admin is a privileged, out-of-band operation (see docs/SECURITY.md).
    await db.query(`insert into public.user_roles (user_id, role) values ($1, 'admin')`, [id]);
  }
  return id;
}

export async function approveRider(db: PGlite, riderId: string): Promise<void> {
  await db.query(
    `update public.rider_profiles set approval_status = 'approved' where user_id = $1`,
    [riderId],
  );
}

export async function createServiceArea(db: PGlite): Promise<string> {
  const res = await db.query<{ id: string }>(
    `insert into public.service_areas (name, city, center_lat, center_lng, radius_meters, base_fee, per_km_fee,
                                       included_meters, max_distance_meters, free_delivery_threshold)
     values ('Test Area ' || gen_random_uuid(), 'Testville', 24.86, 67.00, 15000, 200, 50, 2000, 10000, null)
     returning id`,
  );
  return res.rows[0]!.id;
}

/** Creates an approved store owned by `ownerId` (who must have the merchant role). */
export async function createStore(
  db: PGlite,
  ownerId: string,
  opts: { status?: 'pending' | 'approved'; name?: string } = {},
): Promise<string> {
  const storeId = await as(db, ownerId, async (tx) => {
    const r = await tx.query<{ id: string }>(
      `select public.register_store($1, '1 Test Street', 'Testville', 24.861, 67.001) as id`,
      [opts.name ?? 'Test Kitchen'],
    );
    return r.rows[0]!.id;
  });
  if ((opts.status ?? 'approved') === 'approved') {
    await db.query(`update public.stores set status = 'approved' where id = $1`, [storeId]);
  }
  return storeId;
}

export async function createProduct(db: PGlite, storeId: string, price = 1000): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into public.products (store_id, name, price) values ($1, 'Test Burger', $2) returning id`,
    [storeId, price],
  );
  return r.rows[0]!.id;
}

/** Inserts an order directly (as the migration owner) in the given status, for access/state tests. */
export async function createOrder(
  db: PGlite,
  customerId: string,
  storeId: string,
  status = 'placed',
): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into public.orders (customer_id, store_id, idempotency_key, status, payment_method, currency,
        subtotal, total, tax_bps, commission_bps, delivery_address_line, delivery_city,
        delivery_latitude, delivery_longitude, distance_meters, placed_at)
     values ($1, $2, gen_random_uuid(), $3::public.order_status, 'cash', 'USD', 1000, 1000, 0, 1500,
        '2 Customer Road', 'Testville', 24.87, 67.01, 1500, now())
     returning id`,
    [customerId, storeId, status],
  );
  const orderId = r.rows[0]!.id;
  await db.query(`insert into public.order_delivery_codes (order_id, code) values ($1, '4821')`, [
    orderId,
  ]);
  return orderId;
}

export async function assignRider(
  db: PGlite,
  orderId: string,
  riderId: string,
  status = 'accepted',
): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into public.delivery_assignments (order_id, rider_id, status)
     values ($1, $2, $3::public.delivery_assignment_status) returning id`,
    [orderId, riderId, status],
  );
  return r.rows[0]!.id;
}
