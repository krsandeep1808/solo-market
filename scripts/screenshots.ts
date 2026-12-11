// Saves screenshots of the shopper, seller and admin pages (desktop + mobile) to ./screenshots.
import { chromium, devices } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';
const OUT = process.env.OUT ?? 'screenshots';
mkdirSync(OUT, { recursive: true });
const token = async (email: string) =>
  (await (await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: process.env.ADMIN_PASSWORD }) })).json()).token;
const seller = await token('seller1@market.test');
const admin = await token('admin@market.test');
const list = await (await fetch(`${BASE}/api/products?limit=100&offset=100`)).json();
const inStock = list.find((p: any) => p.stock > 5)?.id ?? 1;

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome' });
for (const [label, opts] of [['desktop', { viewport: { width: 1280, height: 900 } }], ['mobile', devices['Pixel 7']]] as const) {
  const ctx = await browser.newContext(opts as any);
  await ctx.addInitScript(([s, a]) => { localStorage.setItem('token:seller', s); localStorage.setItem('token:admin', a); }, [seller, admin]);
  const page = await ctx.newPage();
  const shot = async (name: string, path: string, full = true) => {
    await page.goto(BASE + path); await page.waitForLoadState('networkidle');
    await page.screenshot({ path: `${OUT}/${label}-${name}.png`, fullPage: full });
  };
  await shot('1-home', '/', false);
  await shot('2-product', `/products/${inStock}`);
  await page.getByTestId('add-to-cart').click(); await page.waitForURL(/cart/);
  await shot('3-cart', '/cart');
  await shot('4-seller', '/seller', false);
  await shot('5-admin', '/admin', label === 'mobile' ? false : true);
  await ctx.close();
}
await browser.close();
console.log(`Saved to ${OUT}/`);
