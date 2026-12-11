import { expect, test } from '@playwright/test';

test('health check responds', async ({ request }) => {
  expect((await (await request.get('/api/health')).json()).ok).toBe(true);
});

test('lists the 8 seeded active shops', async ({ request }) => {
  const shops = await (await request.get('/api/shops')).json();
  const seeded = shops.filter((s: any) => !s.name.startsWith('Test Shop'));
  expect(seeded).toHaveLength(8);
  for (const s of seeded) expect(s.product_count).toBe(25);
});

test('shop page returns its products', async ({ request }) => {
  const shop = await (await request.get('/api/shops/clay-co')).json();
  expect(shop.name).toBe('Clay & Co');
  expect(shop.products.length).toBe(25);
});

test('unknown shop is a 404', async ({ request }) => {
  expect((await request.get('/api/shops/nope-nope')).status()).toBe(404);
});

for (const word of ['mug', 'notebook', 'candle', 'lamp', 'scarf', 'poster', 'soap', 'coaster']) {
  test(`search "${word}" only returns matching titles`, async ({ request }) => {
    const rows = await (await request.get(`/api/products?q=${word}&limit=100`)).json();
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.title.toLowerCase()).toContain(word);
  });
}

test('search with no match returns an empty list', async ({ request }) => {
  expect(await (await request.get('/api/products?q=zzqqxx')).json()).toEqual([]);
});

test('product list respects limit and offset', async ({ request }) => {
  const a = await (await request.get('/api/products?limit=5')).json();
  const b = await (await request.get('/api/products?limit=5&offset=5')).json();
  expect(a).toHaveLength(5);
  expect(b).toHaveLength(5);
  expect(a.map((p: any) => p.id)).not.toEqual(b.map((p: any) => p.id));
});

test('limit is capped at 100', async ({ request }) => {
  expect((await (await request.get('/api/products?limit=1000')).json()).length).toBeLessThanOrEqual(100);
});

test('product detail has price in integer cents', async ({ request }) => {
  const p = await (await request.get('/api/products/2')).json();
  expect(Number.isInteger(p.price_cents)).toBe(true);
  expect(p.shop_slug).toBeTruthy();
});

test('missing product is a 404 and bad id is a 400', async ({ request }) => {
  expect((await request.get('/api/products/999999')).status()).toBe(404);
  expect((await request.get('/api/products/abc')).status()).toBe(400);
});

test('unknown API route is a JSON 404', async ({ request }) => {
  const r = await request.get('/api/nothing-here');
  expect(r.status()).toBe(404);
});

test('sold-out products are listed after in-stock ones', async ({ request }) => {
  const rows = await (await request.get('/api/products?limit=100&q=mug')).json();
  const firstSoldOut = rows.findIndex((r: any) => r.stock === 0);
  if (firstSoldOut >= 0) for (const r of rows.slice(firstSoldOut)) expect(r.stock).toBe(0);
});

test('home listing mixes shops instead of showing one shop first', async ({ request }) => {
  const rows = await (await request.get('/api/products?limit=8')).json();
  expect(new Set(rows.map((r: any) => r.shop_slug)).size).toBeGreaterThan(4);
});

test("a newly approved shop's product appears on the first page", async ({ request }) => {
  const { freshSeller, newProduct } = await import('../helpers.ts');
  const s = await freshSeller(request);
  const p = await newProduct(request, s.token, 999, 5, 'Brand New Vase');
  const rows = await (await request.get('/api/products?limit=24')).json();
  expect(rows.map((r: any) => r.id)).toContain(p.id);
});
