import { expect, test } from '@playwright/test';
import { account, expectHealthy, openTab, signIn, watchErrors } from './helpers';

test('customer app: every main screen opens without errors', async ({ page }) => {
  const { email, password } = account('CUSTOMER');
  const errors = watchErrors(page);
  await signIn(page, email, password);

  await expect(page.getByRole('search', { name: /Search restaurants/ })).toBeVisible();
  await expectHealthy(page, errors, 'home');

  // A restaurant's menu, from the first restaurant card on the home screen (cards are named with
  // their delivery time, e.g. "… 35–45 min …").
  await page
    .getByRole('button', { name: /\d+–\d+ min/ })
    .first()
    .click();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(1500);
  await expectHealthy(page, errors, 'restaurant menu');
  await page.goBack();

  for (const tab of ['Search', 'Orders', 'Account', 'Home']) {
    await openTab(page, tab);
    await expectHealthy(page, errors, `${tab} tab`);
  }

  for (const path of ['/notifications', '/addresses', '/support', '/cart']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await page.waitForTimeout(1500);
    await expectHealthy(page, errors, path);
  }
});
