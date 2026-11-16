import { expect, test, type Page } from '@playwright/test';

/** Demo account for an app from the environment, or skips the test when it is not set. */
export function account(prefix: 'CUSTOMER' | 'MERCHANT' | 'RIDER'): {
  email: string;
  password: string;
} {
  const email = process.env[`E2E_${prefix}_EMAIL`];
  const password = process.env[`E2E_${prefix}_PASSWORD`];
  test.skip(
    !email || !password,
    `Set E2E_${prefix}_EMAIL and E2E_${prefix}_PASSWORD to run this test`,
  );
  return { email: email!, password: password! };
}

/**
 * Collects uncaught JavaScript errors from the page. The apps' error boundary catches render errors
 * and shows "Something went wrong on this screen", which `expectHealthy` checks for as well.
 */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

/** Fails when the page shows the error screen or threw an uncaught error. */
export async function expectHealthy(page: Page, errors: string[], where: string): Promise<void> {
  await expect(
    page.getByText('Something went wrong on this screen'),
    `error screen on ${where}`,
  ).toHaveCount(0);
  expect(errors, `JavaScript errors on ${where}`).toEqual([]);
}

/** Opens the app in English, skips the welcome slides and signs in. */
export async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('oyoo.language', 'en');
    // Keep the customer home's once-a-day promotion from covering the screen.
    localStorage.setItem('oyoo.promoPopupDay', new Date().toISOString().slice(0, 10));
  });
  await page.goto('/');
  const emailField = page.getByLabel(/^Email$/).first();
  const skip = page.getByText('Skip', { exact: true }).first();
  // The first screen is the welcome slides (customer), the sign-in form, or the app when signed in.
  await expect(emailField.or(skip).or(page.getByRole('tab').first())).toBeVisible({
    timeout: 90_000,
  });
  if (await skip.isVisible()) {
    await skip.click();
    if (!(await emailField.isVisible().catch(() => false))) await page.goto('/sign-in');
  }
  await expect(emailField).toBeVisible({ timeout: 60_000 });
  await emailField.fill(email);
  await page.getByLabel(/^Password$/).fill(password);
  await page.getByTestId('sign-in-submit').click();
  await expect(page.getByRole('tab').first()).toBeVisible({ timeout: 60_000 });
  // Should the promotion still open (e.g. the date rolled over), close it.
  const close = page.getByTestId('promo-popup-close');
  if (await close.isVisible({ timeout: 3000 }).catch(() => false)) await close.click();
}

/** Opens a bottom tab by its name and waits for it to settle. */
export async function openTab(page: Page, name: string): Promise<void> {
  // Tab names start with the icon glyph, so match the end of the name.
  await page.getByRole('tab', { name: new RegExp(`${name}$`) }).click();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(1500);
}
