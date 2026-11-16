import { test } from '@playwright/test';
import { account, expectHealthy, openTab, signIn, watchErrors } from './helpers';

test('restaurant app: every main screen opens without errors', async ({ page }) => {
  const { email, password } = account('MERCHANT');
  const errors = watchErrors(page);
  await signIn(page, email, password);
  await expectHealthy(page, errors, 'orders');

  for (const tab of ['Menu', 'Store', 'Sales', 'Orders']) {
    await openTab(page, tab);
    await expectHealthy(page, errors, `${tab} tab`);
  }

  for (const path of ['/store/deal', '/store/hours', '/store/team', '/notifications', '/support']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await page.waitForTimeout(1500);
    await expectHealthy(page, errors, path);
  }
});
