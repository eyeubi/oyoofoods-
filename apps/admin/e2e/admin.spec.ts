import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD;

async function signIn(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: /sign in/i }).click();
}

test.describe('access control', () => {
  test('redirects signed-out visitors to the login page', async ({ page }) => {
    for (const path of ['/dashboard', '/dashboard/orders', '/dashboard/finance']) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login/);
    }
  });

  test('rejects a wrong password', async ({ page }) => {
    await signIn(page, ADMIN_EMAIL ?? 'nobody@example.com', 'definitely-wrong-password-1');
    await expect(page.locator('.alert')).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test('refuses accounts without the admin role', async ({ page }) => {
    const email = process.env.E2E_NON_ADMIN_EMAIL;
    const password = process.env.E2E_NON_ADMIN_PASSWORD;
    test.skip(!email || !password, 'E2E_NON_ADMIN_EMAIL/PASSWORD not set');
    await signIn(page, email!, password!);
    await expect(page).toHaveURL(/\/login\?error=not_admin|\/login/);
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe('signed in as admin', () => {
  test.skip(!ADMIN_EMAIL || !ADMIN_PASSWORD, 'E2E_ADMIN_EMAIL/PASSWORD not set');

  // One sign-in for the whole group: Supabase Auth rate-limits repeated sign-ins per IP.
  test.describe.configure({ mode: 'serial' });
  let context: BrowserContext;
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    context = await browser.newContext({
      baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
      viewport: { width: 1366, height: 900 },
    });
    page = await context.newPage();
    await signIn(page, ADMIN_EMAIL!, ADMIN_PASSWORD!);
    // The first visit compiles the dashboard in dev mode, which can take a while.
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 60_000 });
  });

  test.afterAll(async () => {
    await context?.close();
  });

  const pages = [
    ['/dashboard', 'Overview'],
    ['/dashboard/orders?status=all', 'Orders'],
    ['/dashboard/stores?status=approved', 'Stores'],
    ['/dashboard/riders?status=approved', 'Riders'],
    ['/dashboard/users', 'Users'],
    ['/dashboard/finance?tab=merchant', 'Finance'],
    ['/dashboard/finance?tab=refunds', 'Finance'],
    ['/dashboard/promos', 'Promotions'],
    ['/dashboard/areas', 'Delivery areas'],
    ['/dashboard/support', 'Support'],
    ['/dashboard/settings', 'Settings'],
    ['/dashboard/errors', 'Errors'],
    ['/dashboard/security', 'Security'],
    ['/dashboard/reports', 'Reports'],
    ['/dashboard/banners', 'Home banners'],
    ['/dashboard/audit', 'Audit log'],
  ] as const;

  for (const [path, heading] of pages) {
    test(`${heading} loads without errors (${path})`, async () => {
      const pageErrors: string[] = [];
      page.on('pageerror', (e) => pageErrors.push(e.message));
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      await expect(page.locator('.alert')).toHaveCount(0);
      expect(pageErrors).toEqual([]);
    });
  }

  test('downloads report CSVs and refuses bad parameters', async () => {
    const res = await page.request.get(
      '/dashboard/reports/export?kind=orders&from=2026-01-01&to=2026-12-31',
    );
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/csv');
    const csv = await res.text();
    expect(csv.replace(/^﻿/, '').split('\r\n')[0]).toMatch(/^Order,Placed,Scheduled for,Delivered/);
    for (const kind of ['stores', 'riders', 'payouts']) {
      const r = await page.request.get(
        `/dashboard/reports/export?kind=${kind}&from=2026-01-01&to=2026-12-31`,
      );
      expect(r.status()).toBe(200);
    }
    const bad = await page.request.get('/dashboard/reports/export?kind=secrets&from=x&to=y');
    expect(bad.status()).toBe(400);
  });

  test('opens an order from the list and shows its history and payment', async () => {
    await page.goto('/dashboard/orders?status=all');
    const first = page.locator('table a').first();
    test.skip((await first.count()) === 0, 'no orders in this project');
    const number = (await first.textContent())!.trim();
    await first.click();
    await expect(page.getByRole('heading', { level: 1, name: number })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Status history' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Payment' })).toBeVisible();
  });

  test('marks the current section in the navigation and signs out', async () => {
    const nav = page.getByRole('navigation', { name: 'Main' });
    await nav.getByRole('link', { name: 'Orders', exact: true }).click();
    await expect(nav.getByRole('link', { name: 'Orders', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
  });
});
