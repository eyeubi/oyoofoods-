import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // Each test file boots its own in-process Postgres (PGlite) and applies all migrations.
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
