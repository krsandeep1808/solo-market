import { expect, test } from '@playwright/test';
import { auth, cartWith, checkout, freshSeller, login, newProduct, reconcile, uid } from '../helpers.ts';

test('seller onboarding: new shop is pending and hidden until approved', async ({ request }) => {
  const { token } = await (await request.post('/api/auth/signup', { data: { email: `s-${uid()}@t.dev`, role: 'seller' } })).json();
  const shop = await (await request.post('/api/seller/shop', { headers: auth(token), data: { name: 'Pending Place' } })).json();
  expect(shop.status).toBe('pending');
  expect((await request.get(`/api/shops/${shop.slug}`)).status()).toBe(404);
  const admin = await login(request, 'admin@market.test');
  await request.post(`/api/admin/shops/${shop.id}/status`, { headers: auth(admin), data: { status: 'active' } });
  expect((await request.get(`/api/shops/${shop.slug}`)).status()).toBe(200);
});

test('a seller can only open one shop', async ({ request }) => {
  const s = await freshSeller(request);
  expect((await request.post('/api/seller/shop', { headers: auth(s.token), data: { name: 'Second' } })).status()).toBe(409);
});

test('payout needs a payout account', async ({ request }) => {
  const { token } = await (await request.post('/api/auth/signup', { data: { email: `s-${uid()}@t.dev`, role: 'seller' } })).json();
  const shop = await (await request.post('/api/seller/shop', { headers: auth(token), data: { name: 'No Bank' } })).json();
  const admin = await login(request, 'admin@market.test');
  await request.post(`/api/admin/shops/${shop.id}/status`, { headers: auth(admin), data: { status: 'active' } });
  const r = await request.post('/api/seller/payouts', { headers: auth(token) });
  expect((await r.json()).error).toBe('no_payout_account');
});

for (const bad of ['short', 'has spaces in it', 'lower-case-123']) {
  test(`rejects payout account "${bad}"`, async ({ request }) => {
    const s = await freshSeller(request);
    expect((await request.put('/api/seller/shop', { headers: auth(s.token), data: { payoutAccount: bad } })).status()).toBe(400);
  });
}

test('payout moves the whole balance and zeroes it', async ({ request }) => {
  const s = await freshSeller(request);
  const p = await newProduct(request, s.token, 777, 10);
  await checkout(request, await cartWith(request, [[p.id, 3]]));
  const r = await request.post('/api/seller/payouts', { headers: auth(s.token) });
  expect(r.status()).toBe(201);
  expect((await r.json()).amount_cents).toBe(2331 - 233);
  const d = await (await request.get('/api/seller/dashboard', { headers: auth(s.token) })).json();
  expect(d.balance_cents).toBe(0);
  expect((await request.post('/api/seller/payouts', { headers: auth(s.token) })).status()).toBe(409);
});

test('concurrent payout requests pay out exactly once', async ({ request }) => {
  const s = await freshSeller(request);
  const p = await newProduct(request, s.token, 5000, 10);
  await checkout(request, await cartWith(request, [[p.id, 2]]));
  const rs = await Promise.all(Array.from({ length: 8 }, () => request.post('/api/seller/payouts', { headers: auth(s.token) })));
  expect(rs.filter((r) => r.status() === 201)).toHaveLength(1);
  const d = await (await request.get('/api/seller/dashboard', { headers: auth(s.token) })).json();
  expect(d.payouts).toHaveLength(1);
  expect(d.payouts[0].amount_cents).toBe(9000);
});

test('restocking adds to stock; removing more than on hand is refused', async ({ request }) => {
  const s = await freshSeller(request);
  const p = await newProduct(request, s.token, 100, 5);
  let r = await request.patch(`/api/seller/products/${p.id}`, { headers: auth(s.token), data: { addStock: 10 } });
  expect((await r.json()).stock).toBe(15);
  r = await request.patch(`/api/seller/products/${p.id}`, { headers: auth(s.token), data: { addStock: -16 } });
  expect(r.status()).toBe(409);
});

test("a seller cannot edit another seller's product", async ({ request }) => {
  const a = await freshSeller(request);
  const b = await freshSeller(request);
  const p = await newProduct(request, a.token, 100, 5);
  expect((await request.patch(`/api/seller/products/${p.id}`, { headers: auth(b.token), data: { price_cents: 1 } })).status()).toBe(404);
});

for (const [label, body] of [
  ['zero price', { title: 'x', price_cents: 0, stock: 1 }],
  ['negative stock', { title: 'x', price_cents: 100, stock: -1 }],
  ['blank title', { title: '  ', price_cents: 100, stock: 1 }],
  ['decimal price', { title: 'x', price_cents: 9.99, stock: 1 }],
]) {
  test(`new product rejects ${label}`, async ({ request }) => {
    const s = await freshSeller(request);
    expect((await request.post('/api/seller/products', { headers: auth(s.token), data: body })).status()).toBe(400);
  });
}

test('roles are enforced', async ({ request }) => {
  const shopper = (await (await request.post('/api/auth/signup', { data: { email: `b-${uid()}@t.dev` } })).json()).token;
  const seller = (await freshSeller(request)).token;
  expect((await request.get('/api/seller/dashboard')).status()).toBe(401);
  expect((await request.get('/api/seller/dashboard', { headers: auth(shopper) })).status()).toBe(403);
  expect((await request.get('/api/admin/reconcile', { headers: auth(seller) })).status()).toBe(403);
  expect((await request.get('/api/admin/reconcile', { headers: { authorization: 'Bearer junk' } })).status()).toBe(401);
});

test('nobody can sign up as admin', async ({ request }) => {
  expect((await request.post('/api/auth/signup', { data: { email: `a-${uid()}@t.dev`, role: 'admin' } })).status()).toBe(400);
});

test('suspending a shop hides it from shoppers', async ({ request }) => {
  const s = await freshSeller(request);
  const admin = await login(request, 'admin@market.test');
  await request.post(`/api/admin/shops/${s.shop.id}/status`, { headers: auth(admin), data: { status: 'suspended' } });
  expect((await request.get(`/api/shops/${s.shop.slug}`)).status()).toBe(404);
});

test('analytics returns funnel, shops and top products', async ({ request }) => {
  const admin = await login(request, 'admin@market.test');
  const a = await (await request.get('/api/admin/analytics', { headers: auth(admin) })).json();
  expect(a.funnel).toHaveProperty('views');
  expect(Array.isArray(a.by_shop)).toBe(true);
  expect(Array.isArray(a.top_products)).toBe(true);
});

test('reconciliation passes', async ({ request }) => {
  expect((await reconcile(request)).ok).toBe(true);
});
