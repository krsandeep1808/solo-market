import { expect, test } from '@playwright/test';
import { uid } from '../helpers.ts';

async function signIn(page: any, path: '/seller' | '/admin', email: string) {
  await page.goto(path);
  await page.getByTestId('login-email').fill(email);
  await page.getByTestId('login-submit').click();
}

test('new seller onboarding through the UI, then admin approval', async ({ page }) => {
  const shopName = `Onboard ${uid()}`;
  await page.goto('/seller');
  await page.getByTestId('toggle-signup').click();
  await page.getByTestId('login-email').fill(`new-${uid()}@t.dev`);
  await page.getByTestId('login-submit').click();
  await page.getByTestId('shop-name-input').fill(shopName);
  await page.getByTestId('create-shop-submit').click();
  await expect(page.getByTestId('seller-shop-name')).toHaveText(shopName);
  await expect(page.getByTestId('shop-status')).toContainText('pending');
  await page.getByTestId('payout-account-input').fill(`sim-bank-${uid()}`);
  await page.getByTestId('payout-account-save').click();
  await expect(page.getByTestId('payout-account-input')).toHaveCount(0);

  await page.getByTestId('new-product-title').fill('Onboarding Vase');
  await page.getByTestId('new-product-price').fill('12.34');
  await page.getByTestId('new-product-submit').click();
  await expect(page.getByTestId('seller-product-row')).toContainText('$12.34');

  await signIn(page, '/admin', 'admin@market.test');
  const row = page.getByTestId('admin-shop-row').filter({ hasText: shopName });
  await row.getByTestId('approve-shop').click();
  await expect(row.getByTestId('admin-shop-status')).toHaveText('active');
});

test('wrong role cannot use the seller page', async ({ page }) => {
  await signIn(page, '/seller', 'admin@market.test');
  await expect(page.getByTestId('error')).toContainText('not a seller');
});

test('unknown email shows a clear error', async ({ page }) => {
  await signIn(page, '/seller', `ghost-${uid()}@t.dev`);
  await expect(page.getByTestId('error')).toContainText('No account');
});

test('seller can restock a product', async ({ page }) => {
  await page.goto('/seller');
  await page.getByTestId('toggle-signup').click();
  await page.getByTestId('login-email').fill(`rs-${uid()}@t.dev`);
  await page.getByTestId('login-submit').click();
  await page.getByTestId('shop-name-input').fill(`Restock ${uid()}`);
  await page.getByTestId('create-shop-submit').click();
  await page.getByTestId('new-product-title').fill('Box');
  await page.getByTestId('new-product-price').fill('5');
  await page.getByTestId('new-product-stock').fill('3');
  await page.getByTestId('new-product-submit').click();
  await page.getByTestId('add-stock').click();
  await expect(page.getByTestId('seller-stock')).toHaveText('13');
});

test('admin dashboard shows the books reconcile and analytics', async ({ page }) => {
  await signIn(page, '/admin', 'admin@market.test');
  await expect(page.getByTestId('reconcile-status')).toHaveText('Books reconcile to the cent');
  await expect(page.getByTestId('check-stock_never_oversold')).toContainText('✔');
  await expect(page.getByTestId('funnel')).toBeVisible();
  await expect(page.getByTestId('shop-bars')).toBeVisible();
});

test('seeded seller sees dashboard stats', async ({ page }) => {
  await signIn(page, '/seller', 'seller5@market.test');
  await expect(page.getByTestId('seller-shop-name')).toHaveText('Bright Lights');
  await expect(page.getByTestId('stat-balance')).toBeVisible();
  await expect(page.getByTestId('seller-product-row')).toHaveCount(25);
});
