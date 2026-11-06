import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Every place the English messages come from: SQL, the API client and validation. */
function messageSources(): string {
  const migrations = join(root, 'supabase', 'migrations');
  const files = [
    ...readdirSync(migrations).map((f) => join(migrations, f)),
    ...['index.ts', 'core.ts', 'network.ts', 'customer.ts', 'merchant.ts', 'rider.ts'].map((f) =>
      join(root, 'packages', 'api-client', 'src', f),
    ),
    join(root, 'packages', 'validation', 'src', 'index.ts'),
  ];
  return files.map((f) => readFileSync(f, 'utf8')).join('\n');
}

describe('Urdu translations of server messages', () => {
  it('only lists messages that the database, API client or validation really send', () => {
    // A reworded English message would otherwise silently show in English to Urdu readers.
    const dictionary = readFileSync(
      join(root, 'packages', 'ui', 'src', 'i18n', 'serverMessages.ts'),
      'utf8',
    );
    const keys = [...dictionary.matchAll(/^ {2}'([^']+)':/gm)].map((m) => m[1]!);
    expect(keys.length).toBeGreaterThan(100);
    const sources = messageSources();
    expect(keys.filter((k) => !sources.includes(k))).toEqual([]);
  });
});
