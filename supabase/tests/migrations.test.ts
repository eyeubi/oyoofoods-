import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { PGlite } from '@electric-sql/pglite';
import { ORDER_TRANSITIONS, applyBps, haversineMeters } from '@oyoo/domain';
import {
  ACTOR_TYPES,
  APP_ROLES,
  APPROVAL_STATUSES,
  DELIVERY_ASSIGNMENT_STATUSES,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
} from '@oyoo/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, migrationFiles } from './harness';

let db: PGlite;
beforeAll(async () => {
  db = await createTestDb({ seed: true });
});
afterAll(async () => {
  await db?.close();
});

describe('migrations', () => {
  it('apply cleanly in order, including the development seed', () => {
    expect(migrationFiles().length).toBeGreaterThanOrEqual(8);
  });

  it('enable RLS on every public table', async () => {
    const { rows } = await db.query<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    );
    expect(rows).toEqual([]);
  });

  it('grant anon nothing beyond SELECT on any public table', async () => {
    const { rows } = await db.query<{ table_name: string; privilege_type: string }>(
      `select table_name, privilege_type from information_schema.role_table_grants
       where grantee = 'anon' and table_schema = 'public' and privilege_type <> 'SELECT'`,
    );
    expect(rows).toEqual([]);
  });

  it('never let client roles write financial or order tables directly', async () => {
    const protectedTables = [
      'orders',
      'order_items',
      'order_status_history',
      'delivery_assignments',
      'payments',
      'payment_events',
      'refunds',
      'commission_records',
      'financial_ledger_entries',
      'merchant_payouts',
      'rider_payouts',
      'user_roles',
      'audit_logs',
      'promo_redemptions',
      'rider_locations',
      'order_delivery_codes',
      'store_members',
      'store_commission_overrides',
    ];
    const { rows } = await db.query<{ table_name: string; privilege_type: string }>(
      `select table_name, privilege_type from information_schema.role_table_grants
       where grantee in ('anon', 'authenticated') and table_schema = 'public'
         and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE') and table_name = any($1)`,
      [protectedTables],
    );
    expect(rows).toEqual([]);
    const cols = await db.query(
      `select table_name, column_name from information_schema.column_privileges
       where grantee in ('anon', 'authenticated') and table_schema = 'public'
         and privilege_type in ('INSERT', 'UPDATE') and table_name = any($1)`,
      [protectedTables],
    );
    expect(cols.rows).toEqual([]);
  });

  it('use SET search_path on every SECURITY DEFINER function', async () => {
    const { rows } = await db.query<{ proname: string }>(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'private') and p.prosecdef
         and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`,
    );
    expect(rows).toEqual([]);
  });
});

describe('TypeScript and SQL stay in sync', () => {
  async function enumValues(name: string): Promise<string[]> {
    const { rows } = await db.query<{ v: string }>(
      `select unnest(enum_range(null::public.${name}))::text as v`,
    );
    return rows.map((r) => r.v);
  }

  it('enums match @oyoo/types', async () => {
    expect(await enumValues('app_role')).toEqual([...APP_ROLES]);
    expect(await enumValues('order_status')).toEqual([...ORDER_STATUSES]);
    expect(await enumValues('payment_status')).toEqual([...PAYMENT_STATUSES]);
    expect(await enumValues('approval_status')).toEqual([...APPROVAL_STATUSES]);
    expect(await enumValues('actor_type')).toEqual([...ACTOR_TYPES]);
    expect(await enumValues('delivery_assignment_status')).toEqual([
      ...DELIVERY_ASSIGNMENT_STATUSES,
    ]);
  });

  it('order_status_transitions matches ORDER_TRANSITIONS in @oyoo/domain', async () => {
    const { rows } = await db.query<{ k: string }>(
      `select from_status || '>' || to_status || ':' || actor as k from public.order_status_transitions`,
    );
    const sql = rows.map((r) => r.k).sort();
    const ts = ORDER_TRANSITIONS.flatMap((t) =>
      t.actors.map((a) => `${t.from}>${t.to}:${a}`),
    ).sort();
    expect(sql).toEqual(ts);
  });

  it('apply_bps and haversine_meters match the TypeScript implementations', async () => {
    const cases: Array<[number, number]> = [
      [1000, 1500],
      [333, 5000],
      [0, 1700],
      [123457, 875],
      [99, 1],
    ];
    for (const [amount, bps] of cases) {
      const { rows } = await db.query<{ v: string }>(`select public.apply_bps($1, $2)::text as v`, [
        amount,
        bps,
      ]);
      expect(Number(rows[0]!.v)).toBe(applyBps(amount, bps));
    }
    const pts: Array<[number, number, number, number]> = [
      [24.8607, 67.0011, 24.8707, 67.0011],
      [51.5, -0.12, 48.85, 2.35],
    ];
    for (const [a, b, c, d] of pts) {
      const { rows } = await db.query<{ v: number }>(
        `select public.haversine_meters($1, $2, $3, $4) as v`,
        [a, b, c, d],
      );
      expect(Math.abs(rows[0]!.v - haversineMeters(a, b, c, d))).toBeLessThanOrEqual(1);
    }
  });
});

describe('seed data', () => {
  it('creates approved stores with products and a service area', async () => {
    const { rows } = await db.query<{ stores: number; products: number; areas: number }>(
      `select (select count(*)::int from public.stores where status = 'approved') as stores,
              (select count(*)::int from public.products) as products,
              (select count(*)::int from public.service_areas) as areas`,
    );
    expect(rows[0]!.stores).toBeGreaterThan(0);
    expect(rows[0]!.products).toBeGreaterThan(0);
    expect(rows[0]!.areas).toBeGreaterThan(0);
  });

  it('contains no real-looking secrets', () => {
    const seed = readFileSync(fileURLToPath(new URL('../seed.sql', import.meta.url)), 'utf8');
    expect(seed).not.toMatch(/sk_live_|service_role|eyJhbGci/);
  });
});
