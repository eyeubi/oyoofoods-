import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

/**
 * Smoke tests for the web builds of the customer, restaurant and rider apps. Each test signs in with a
 * demo account on a real Supabase project (the dev project by default), opens every main screen and
 * fails on a JavaScript error or the app's "Something went wrong" screen. They only read data: nothing
 * is ordered, saved or switched on.
 *
 * Accounts come from the environment; an app whose account is missing is skipped:
 *   E2E_CUSTOMER_EMAIL / E2E_CUSTOMER_PASSWORD
 *   E2E_MERCHANT_EMAIL / E2E_MERCHANT_PASSWORD   (a restaurant owner)
 *   E2E_RIDER_EMAIL / E2E_RIDER_PASSWORD         (an approved rider)
 * The Expo web servers are started on ports 8081–8083 (or reused when already running).
 * Run with `pnpm --filter @oyoo/e2e e2e`.
 */
const app = (name: string) => fileURLToPath(new URL(`../../apps/${name}`, import.meta.url));
const server = (name: string, port: number) => ({
  command: `npx expo start --web --port ${port}`,
  cwd: app(name),
  url: `http://localhost:${port}`,
  reuseExistingServer: true,
  timeout: 240_000,
});

export default defineConfig({
  testDir: './src',
  timeout: 120_000,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [['list']],
  use: {
    channel: 'chrome',
    viewport: { width: 400, height: 860 },
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'customer',
      testMatch: /customer\.spec\.ts/,
      use: { baseURL: 'http://localhost:8081' },
    },
    {
      name: 'merchant',
      testMatch: /merchant\.spec\.ts/,
      use: { baseURL: 'http://localhost:8082' },
    },
    { name: 'rider', testMatch: /rider\.spec\.ts/, use: { baseURL: 'http://localhost:8083' } },
  ],
  webServer: [server('customer', 8081), server('merchant', 8082), server('rider', 8083)],
});
