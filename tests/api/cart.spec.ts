import { expect, test } from '@playwright/test';
import { freshSeller, newProduct } from '../helpers.ts';

test('new cart is empty', async ({ request }) => {
  const { id } = await (await request.post('/api/carts')).json();
  const cart = await (await request.get(`/api/carts/${id}`)).json();
  expect(cart.items).toEqual([]);
  expect(cart.total_cents).toBe(0);
});

test('add, change and remove items; total follows', async ({ request }) => {
  const { id } = await (await request.post('/api/carts')).json();
  const p = await (await request.get('/api/products/3')).json();
  let cart = await (await request.put(`/api/carts/${id}/items`, { data: { productId: 3, qty: 2 } })).json();
  expect(cart.total_cents).toBe(p.price_cents * 2);
  cart = await (await request.put(`/api/carts/${id}/items`, { data: { productId: 3, qty: 5 } })).json();
  expect(cart.items[0].qty).toBe(5);
  cart = await (await request.put(`/api/carts/${id}/items`, { data: { productId: 3, qty: 0 } })).json();
  expect(cart.items).toEqual([]);
});

test('cannot add more than available stock', async ({ request }) => {
  const s = await freshSeller(request);
  const p = await newProduct(request, s.token, 500, 2);
  const { id } = await (await request.post('/api/carts')).json();
  const r = await request.put(`/api/carts/${id}/items`, { data: { productId: p.id, qty: 3 } });
  expect(r.status()).toBe(409);
  expect((await r.json()).available).toBe(2);
});

for (const [label, body] of [
  ['negative qty', { productId: 1, qty: -1 }],
  ['qty over 99', { productId: 1, qty: 100 }],
  ['fractional qty', { productId: 1, qty: 1.5 }],
  ['missing product', { qty: 1 }],
  ['string product id', { productId: '1', qty: 1 }],
] as const) {
  test(`rejects ${label}`, async ({ request }) => {
    const { id } = await (await request.post('/api/carts')).json();
    expect((await request.put(`/api/carts/${id}/items`, { data: body })).status()).toBe(400);
  });
}

test('unknown product is a 404', async ({ request }) => {
  const { id } = await (await request.post('/api/carts')).json();
  expect((await request.put(`/api/carts/${id}/items`, { data: { productId: 999999, qty: 1 } })).status()).toBe(404);
});

test('malformed and unknown cart ids are rejected', async ({ request }) => {
  expect((await request.get('/api/carts/not-a-uuid')).status()).toBe(400);
  const r = await request.put('/api/carts/00000000-0000-0000-0000-000000000000/items', { data: { productId: 1, qty: 1 } });
  expect(r.status()).toBe(404);
});

test('hidden products cannot be added', async ({ request }) => {
  const s = await freshSeller(request);
  const p = await newProduct(request, s.token, 500, 5);
  await request.patch(`/api/seller/products/${p.id}`, { headers: { authorization: `Bearer ${s.token}` }, data: { active: false } });
  const { id } = await (await request.post('/api/carts')).json();
  expect((await request.put(`/api/carts/${id}/items`, { data: { productId: p.id, qty: 1 } })).status()).toBe(404);
});

test('reading a cart that does not exist is a 404', async ({ request }) => {
  expect((await request.get('/api/carts/00000000-0000-0000-0000-000000000000')).status()).toBe(404);
});
