import { test } from '@playwright/test';
import { account, expectHealthy, openTab, signIn, watchErrors } from './helpers';

test('rider app: every main screen opens without errors', async ({ page }) => {
  const { email, password } = account('RIDER');
  const errors = watchErrors(page);
  await signIn(page, email, password);
  // The rider is not switched online: the test only looks.
  await expectHealthy(page, errors, 'deliveries');

  for (const tab of ['Earnings', 'Account', 'Deliveries']) {
    await openTab(page, tab);
    await expectHealthy(page, errors, `${tab} tab`);
  }

  for (const path of ['/notifications', '/support', '/vehicle', '/documents']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await page.waitForTimeout(1500);
    await expectHealthy(page, errors, path);
  }
});
