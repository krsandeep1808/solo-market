import { expect, test } from '@playwright/test';
import { DECLINED_CARD, freshSeller, newProduct, uid } from '../helpers.ts';

test('home shows shops and products', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('shop-link').first()).toBeVisible();
  await expect(page.getByTestId('product-card')).toHaveCount(24);
});

test('search finds matching products', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('search-input').fill('lamp');
  await page.getByTestId('search-button').click();
  await expect(page).toHaveURL(/q=lamp/);
  const cards = page.getByTestId('product-card');
  await expect(cards.first()).toBeVisible();
  for (const t of await cards.allInnerTexts()) expect(t.toLowerCase()).toContain('lamp');
});

test('search with no results says so', async ({ page }) => {
  await page.goto('/?q=zzqqxx');
  await expect(page.getByTestId('no-results')).toBeVisible();
});

test('shop page lists its products', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('shop-link').filter({ hasText: 'Wick House' }).click();
  await expect(page.getByTestId('shop-name')).toHaveText('Wick House');
  await expect(page.getByTestId('product-card')).toHaveCount(25);
});

test('full purchase: product → cart → pay → confirmation', async ({ page, request }) => {
  const s = await freshSeller(request);
  const p = await newProduct(request, s.token, 1550, 5, 'UI Test Teapot');
  await page.goto(`/products/${p.id}`);
  await expect(page.getByTestId('product-title')).toHaveText('UI Test Teapot');
  await expect(page.getByTestId('product-price')).toHaveText('$15.50');
  await page.getByTestId('qty-input').fill('2');
  await page.getByTestId('add-to-cart').click();
  await expect(page).toHaveURL(/\/cart$/);
  await expect(page.getByTestId('cart-total')).toHaveText('$31.00');
  await page.getByTestId('checkout-email').fill('ui@test.dev');
  await page.getByTestId('place-order').click();
  await expect(page.getByTestId('order-confirmed')).toBeVisible();
  await expect(page.getByTestId('order-total')).toHaveText('$31.00');
  await page.goto(`/products/${p.id}`);
  await expect(page.getByTestId('product-stock')).toHaveText('3 in stock');
});

test('declined card shows an error and keeps the cart', async ({ page }) => {
  await page.goto('/products/4');
  await page.getByTestId('add-to-cart').click();
  await page.getByTestId('checkout-email').fill('ui@test.dev');
  await page.getByTestId('checkout-card').fill(DECLINED_CARD);
  await page.getByTestId('place-order').click();
  await expect(page.getByTestId('error')).toContainText('declined');
  await expect(page.getByTestId('cart-row')).toHaveCount(1);
});

test('changing quantity updates the total; removing empties the cart', async ({ page }) => {
  await page.goto('/products/6');
  const price = (await page.getByTestId('product-price').innerText()).replace('$', '');
  await page.getByTestId('add-to-cart').click();
  await page.getByTestId('cart-qty').fill('3');
  await expect(page.getByTestId('cart-total')).toHaveText(`$${(Number(price) * 3).toFixed(2)}`);
  await page.getByTestId('remove-item').click();
  await expect(page.getByTestId('cart-empty')).toBeVisible();
});

test('sold-out product shows Sold out and no add button', async ({ page, request }) => {
  const s = await freshSeller(request);
  const p = await newProduct(request, s.token, 100, 0);
  await page.goto(`/products/${p.id}`);
  await expect(page.getByTestId('product-stock')).toHaveText('Sold out');
  await expect(page.getByTestId('add-to-cart')).toHaveCount(0);
});

test('layout adapts to screen size', async ({ page }, info) => {
  await page.goto('/');
  const cards = page.getByTestId('product-card');
  await expect(cards.first()).toBeVisible();
  const [a, b] = [await cards.nth(0).boundingBox(), await cards.nth(1).boundingBox()];
  const columns = Math.round((page.viewportSize()!.width - 20) / (b!.x - a!.x));
  if (info.project.name === 'mobile') expect(columns).toBe(2);
  else expect(columns).toBeGreaterThanOrEqual(4);
  // Nothing should scroll sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('a saved cart that no longer exists is replaced, not shown as an error', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('cartId', '00000000-0000-0000-0000-000000000000'));
  await page.goto('/products/9');
  await page.getByTestId('add-to-cart').click();
  await expect(page).toHaveURL(/\/cart$/);
  await expect(page.getByTestId('cart-row')).toHaveCount(1);
});

test('home page shows in-stock products before sold-out ones', async ({ page, request }) => {
  const s = await freshSeller(request);
  await newProduct(request, s.token, 100, 0, 'Zero Stock Item');
  await page.goto('/');
  await expect(page.getByTestId('product-card').first()).not.toContainText('Sold out');
});

test("a newly approved seller's product appears on the home page", async ({ page, request }) => {
  const s = await freshSeller(request);
  const title = `Brand New Teapot ${uid()}`; // unique: desktop and mobile runs each add one
  await newProduct(request, s.token, 1299, 5, title);
  await page.goto('/');
  await expect(page.getByTestId('product-card').filter({ hasText: title })).toHaveCount(1);
});
