import { defineConfig } from '@playwright/test';

/**
 * Admin end-to-end tests. They run against a real Supabase project (the dev project by default)
 * and need an admin login in the environment:
 *   E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD            (required)
 *   E2E_NON_ADMIN_EMAIL, E2E_NON_ADMIN_PASSWORD    (optional: checks that non-admins are refused)
 *   E2E_BASE_URL                                   (optional: test a deployed dashboard instead)
 * Tests only read data, except signing in and out. Run with `pnpm --filter @oyoo/admin e2e`.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
    // Use the locally installed Chrome; no browser download needed.
    channel: 'chrome',
    viewport: { width: 1366, height: 900 },
    trace: 'retain-on-failure',
  },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: 'pnpm dev',
        url: 'http://localhost:3000/login',
        reuseExistingServer: true,
        timeout: 180_000,
      },
});
