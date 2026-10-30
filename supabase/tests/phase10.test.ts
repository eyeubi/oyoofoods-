import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, createServiceArea, createStore, createTestDb, createUser, queryAs } from './harness';

let db: PGlite;
let admin: string;
let customer: string;
let other: string;
let store: string;
let pendingStore: string;

beforeAll(async () => {
  db = await createTestDb();
  await createServiceArea(db);
  admin = await createUser(db, { role: 'admin' });
  customer = await createUser(db, { role: 'customer' });
  other = await createUser(db, { role: 'customer' });
  const owner = await createUser(db, { role: 'merchant' });
  store = await createStore(db, owner);
  pendingStore = await createStore(db, owner, { status: 'pending', name: 'Not Yet Open' });
});
afterAll(async () => {
  await db?.close();
});

describe('storage cleanup after account deletion', () => {
  it('queues the user’s documents and avatar folder for admins only', async () => {
    const rider = await createUser(db, { role: 'rider' });
    await queryAs(
      db,
      rider,
      `insert into public.verification_documents (owner_id, doc_type, storage_path) values ($1, 'national_id', $2)`,
      [rider, `${rider}/national_id-1.pdf`],
    );
    await as(db, rider, (tx) => tx.query(`select public.delete_my_account('DELETE')`));

    const queue = await queryAs<{ bucket_id: string; path: string; is_folder: boolean }>(
      db,
      admin,
      `select bucket_id, path, is_folder from public.storage_cleanup_queue where path like $1 order by bucket_id, path`,
      [`${rider}%`],
    );
    expect(queue).toEqual([
      { bucket_id: 'avatars', path: rider, is_folder: true },
      { bucket_id: 'documents', path: rider, is_folder: true },
      { bucket_id: 'documents', path: `${rider}/national_id-1.pdf`, is_folder: false },
    ]);
    expect(await queryAs(db, customer, `select id from public.storage_cleanup_queue`)).toHaveLength(
      0,
    );
    await expect(
      queryAs(db, customer, `update public.storage_cleanup_queue set status = 'done'`),
    ).resolves.toEqual([]);
    const pending = await db.query(
      `select 1 from public.storage_cleanup_queue where status = 'pending'`,
    );
    expect(pending.rows).toHaveLength(3);
  });

  it('lets admins, and only admins, delete private document files', async () => {
    await db.query(
      `insert into storage.buckets (id, name) values ('documents', 'documents') on conflict do nothing`,
    );
    await db.query(
      `insert into storage.objects (bucket_id, name) values ('documents', $1), ('documents', $2)`,
      [`${other}/id.pdf`, `${other}/licence.pdf`],
    );
    const del = (user: string, name: string) =>
      queryAs(
        db,
        user,
        `delete from storage.objects where bucket_id = 'documents' and name = $1 returning name`,
        [name],
      );
    expect(await del(other, `${other}/id.pdf`)).toHaveLength(0);
    expect(await del(admin, `${other}/id.pdf`)).toHaveLength(1);
  });
});

describe('favourite restaurants', () => {
  it('are private, limited to public stores, and removable', async () => {
    await queryAs(
      db,
      customer,
      `insert into public.favorite_stores (user_id, store_id) values ($1, $2)`,
      [customer, store],
    );
    await expect(
      queryAs(
        db,
        customer,
        `insert into public.favorite_stores (user_id, store_id) values ($1, $2)`,
        [customer, pendingStore],
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      queryAs(db, other, `insert into public.favorite_stores (user_id, store_id) values ($1, $2)`, [
        customer,
        store,
      ]),
    ).rejects.toThrow(/row-level security/);
    expect(await queryAs(db, other, `select * from public.favorite_stores`)).toHaveLength(0);
    expect(await queryAs(db, customer, `select store_id from public.favorite_stores`)).toEqual([
      { store_id: store },
    ]);
    await queryAs(db, customer, `delete from public.favorite_stores where store_id = $1`, [store]);
    expect(await queryAs(db, customer, `select * from public.favorite_stores`)).toHaveLength(0);
  });
});
