import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, createServiceArea, createStore, createTestDb, createUser, queryAs } from './harness';

let db: PGlite;
let owner: string;
let staff: string;
let outsider: string;
let store: string;

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  owner = await createUser(db, { role: 'merchant' });
  staff = await createUser(db, { role: 'merchant' });
  outsider = await createUser(db, { role: 'merchant' });
  store = await createStore(db, owner); // prep time 20 min (default)
  await db.query(
    `insert into public.store_members (store_id, user_id, role) values ($1, $2, 'staff')`,
    [store, staff],
  );
});
afterAll(async () => {
  await db?.close();
});

const busy = (user: string, extra: number, forMinutes = 60) =>
  as(db, user, (tx) =>
    tx.query(`select public.merchant_set_busy($1, $2, $3)`, [store, extra, forMinutes]),
  );

const storeRow = async () =>
  (
    await db.query<{
      prep_time_minutes: number;
      busy_extra_minutes: number;
      busy_until: Date | null;
    }>(
      `select prep_time_minutes, busy_extra_minutes, busy_until from public.stores where id = $1`,
      [store],
    )
  ).rows[0]!;

describe('kitchen busy mode', () => {
  it('lets any team member add time, and refuses outsiders and odd values', async () => {
    await expect(busy(outsider, 20)).rejects.toThrow(/Not allowed/);
    await expect(busy(staff, 15)).rejects.toThrow(/10, 20 or 30/);
    await expect(busy(staff, 20, 45)).rejects.toThrow(/10, 20 or 30/);
    await busy(staff, 20);
    const row = await storeRow();
    expect(row.prep_time_minutes).toBe(40);
    expect(row.busy_extra_minutes).toBe(20);
    expect(new Date(row.busy_until!).getTime()).toBeGreaterThan(Date.now() + 59 * 60_000);
  });

  it('changes the extra time without stacking it', async () => {
    await busy(owner, 30);
    expect((await storeRow()).prep_time_minutes).toBe(50);
    await busy(owner, 10);
    expect((await storeRow()).prep_time_minutes).toBe(30);
  });

  it('shows customers the longer time and the busy state', async () => {
    const seen = await queryAs<{ prep_time_minutes: number; busy_extra_minutes: number }>(
      db,
      null,
      `select prep_time_minutes, busy_extra_minutes from public.stores where id = $1`,
      [store],
    );
    expect(seen[0]).toEqual({ prep_time_minutes: 30, busy_extra_minutes: 10 });
  });

  it('blocks editing the normal prep time while busy, and direct changes to busy mode', async () => {
    await expect(
      as(db, owner, (tx) =>
        tx.query(`update public.stores set prep_time_minutes = 25 where id = $1`, [store]),
      ),
    ).rejects.toThrow(/End busy mode/);
    await expect(
      as(db, owner, (tx) =>
        tx.query(`update public.stores set busy_extra_minutes = 0 where id = $1`, [store]),
      ),
    ).rejects.toThrow();
  });

  it('ends early on request and by itself when the time is up, restoring the normal time', async () => {
    await busy(staff, 0);
    expect(await storeRow()).toEqual({
      prep_time_minutes: 20,
      busy_extra_minutes: 0,
      busy_until: null,
    });

    await busy(staff, 20, 30);
    await db.query(`select private.end_expired_busy_mode()`);
    expect((await storeRow()).prep_time_minutes).toBe(40);
    await db.query(
      `update public.stores set busy_until = now() - interval '1 minute' where id = $1`,
      [store],
    );
    await db.query(`select private.end_expired_busy_mode()`);
    expect(await storeRow()).toEqual({
      prep_time_minutes: 20,
      busy_extra_minutes: 0,
      busy_until: null,
    });
    // Editing the normal time works again.
    await as(db, owner, (tx) =>
      tx.query(`update public.stores set prep_time_minutes = 25 where id = $1`, [store]),
    );
    expect((await storeRow()).prep_time_minutes).toBe(25);
  });
});
