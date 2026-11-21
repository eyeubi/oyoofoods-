import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb } from './harness';

let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db?.close();
});

describe('brand name in database messages', () => {
  it('no function the apps call still says "Oyoo Foods"', async () => {
    const r = await db.query<{ name: string }>(
      `select n.nspname || '.' || p.proname as name
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'private') and p.prosrc like '%Oyoo Foods%'`,
    );
    expect(r.rows.map((x) => x.name)).toEqual([]);
    const texts = await db.query<{ en: string }>(
      `select en from private.notification_texts_ur where en like '%Oyoo Foods%' or ur like '%Oyoo Foods%'`,
    );
    expect(texts.rows).toEqual([]);
  });

  it('translates the cash deposit notice with the new name', async () => {
    const r = await db.query<{ body: string }>(
      `select (private.notification_text_ur('Cash deposit recorded', $1)).body as body`,
      ['Oyoo Food recorded a cash deposit from you. Reference: DEP-1'],
    );
    expect(r.rows[0]!.body).toBe(
      'Oyoo Food نے آپ کا جمع کروایا ہوا کیش درج کر لیا ہے۔ حوالہ: DEP-1',
    );
  });
});
