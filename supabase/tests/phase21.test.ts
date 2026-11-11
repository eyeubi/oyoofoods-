import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, createTestDb, createUser, queryAs } from './harness';

let db: PGlite;
let admin: string;
let customer: string;
let urduCustomer: string;
let suspended: string;
let rider: string;
let merchant: string;

beforeAll(async () => {
  db = await createTestDb();
  admin = await createUser(db, { role: 'admin' });
  customer = await createUser(db);
  urduCustomer = await createUser(db);
  suspended = await createUser(db);
  rider = await createUser(db, { role: 'rider' });
  merchant = await createUser(db, { role: 'merchant' });
  await db.query(`update public.profiles set locale = 'ur' where id = $1`, [urduCustomer]);
  await db.query(`update public.profiles set status = 'suspended' where id = $1`, [suspended]);
});
afterAll(async () => {
  await db?.close();
});

const send = (
  user: string,
  audience: string,
  title = 'Snow on the roads',
  body = 'Deliveries may take longer today. Thank you for your patience.',
  titleUr: string | null = null,
  bodyUr: string | null = null,
) =>
  as(
    db,
    user,
    async (tx) =>
      (
        await tx.query<{ r: { id: string; recipients: number } }>(
          `select public.admin_send_announcement($1, $2, $3, $4, $5) as r`,
          [audience, title, body, titleUr, bodyUr],
        )
      ).rows[0]!.r,
  );

const received = async (user: string, announcement: string) =>
  (
    await db.query<{ type: string; title: string; body: string }>(
      `select type, title, body from public.notifications
       where user_id = $1 and data ->> 'announcement_id' = $2`,
      [user, announcement],
    )
  ).rows;

describe('announcements', () => {
  it('reaches only active customers, in Urdu for Urdu readers', async () => {
    const r = await send(
      admin,
      'customers',
      'Snow on the roads',
      'Deliveries may take longer today.',
      'سڑکوں پر برف',
      'آج ڈیلیوری میں زیادہ وقت لگ سکتا ہے۔',
    );
    expect(await received(customer, r.id)).toEqual([
      {
        type: 'announcement',
        title: 'Snow on the roads',
        body: 'Deliveries may take longer today.',
      },
    ]);
    expect(await received(urduCustomer, r.id)).toEqual([
      { type: 'announcement', title: 'سڑکوں پر برف', body: 'آج ڈیلیوری میں زیادہ وقت لگ سکتا ہے۔' },
    ]);
    expect(await received(suspended, r.id)).toHaveLength(0);
    expect(
      await received(rider, r.id).then((n) => n.filter((x) => x.type !== 'announcement')),
    ).toHaveLength(0);
    const row = await db.query<{ recipients: number }>(
      `select recipients from public.announcements where id = $1`,
      [r.id],
    );
    expect(row.rows[0]!.recipients).toBe(r.recipients);
    expect(r.recipients).toBeGreaterThanOrEqual(2);
  });

  it('sends riders and restaurant teams their own app types', async () => {
    const toRiders = await send(admin, 'riders');
    expect((await received(rider, toRiders.id)).map((n) => n.type)).toEqual(['rider.announcement']);
    expect(await received(customer, toRiders.id)).toHaveLength(0);
    const toMerchants = await send(admin, 'merchants');
    expect((await received(merchant, toMerchants.id)).map((n) => n.type)).toEqual([
      'store.announcement',
    ]);
    const everyone = await send(admin, 'everyone');
    expect((await received(rider, everyone.id)).map((n) => n.type)).toContain('rider.announcement');
    expect((await received(customer, everyone.id)).map((n) => n.type)).toEqual(['announcement']);
  });

  it('checks the input and is for admins only', async () => {
    await expect(send(customer, 'customers')).rejects.toThrow();
    await expect(send(admin, 'friends')).rejects.toThrow(/Choose who/);
    await expect(send(admin, 'customers', ' ', 'x')).rejects.toThrow(/English title/);
    await expect(send(admin, 'customers', 'x'.repeat(81), 'x')).rejects.toThrow(/English title/);
    await expect(send(admin, 'customers', 'Title', 'Body', 'عنوان', null)).rejects.toThrow(
      /both an Urdu title and message/,
    );
    expect(await queryAs(db, customer, `select id from public.announcements`)).toHaveLength(0);
  });

  it('allows at most 5 announcements an hour per admin', async () => {
    const other = await createUser(db, { role: 'admin' });
    for (let i = 0; i < 5; i++) await send(other, 'riders');
    await expect(send(other, 'riders')).rejects.toThrow(/Too many/i);
  });
});
