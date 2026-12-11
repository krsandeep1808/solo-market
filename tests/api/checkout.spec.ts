import { expect, test } from '@playwright/test';
import { auth, cartWith, checkout, DECLINED_CARD, freshSeller, newProduct, reconcile, uid } from '../helpers.ts';

test('successful checkout creates an order, takes stock and empties the cart', async ({ request }) => {
  const s = await freshSeller(request);
  const p = await newProduct(request, s.token, 1234, 10);
  const cart = await cartWith(request, [[p.id, 3]]);
  const r = await checkout(request, cart);
  expect(r.status()).toBe(201);
  const o = await r.json();
  expect(o.total_cents).toBe(3702);
  expect((await (await request.get(`/api/products/${p.id}`)).json()).stock).toBe(7);
  expect((await (await request.get(`/api/carts/${cart}`)).json()).items).toEqual([]);
  const order = await (await request.get(`/api/orders/${o.orderId}`)).json();
  expect(order.items[0].qty).toBe(3);
});

test('same idempotency key never charges twice', async ({ request }) => {
  const s = await freshSeller(request);
  const p = await newProduct(request, s.token, 999, 10);
  const cart = await cartWith(request, [[p.id, 1]]);
  const key = uid();
  const [a, b] = await Promise.all([checkout(request, cart, undefined, key), checkout(request, cart, undefined, key)]);
  const [ja, jb] = [await a.json(), await b.json()];
  expect(ja.orderId).toBe(jb.orderId);
  expect((await (await request.get(`/api/products/${p.id}`)).json()).stock).toBe(9);
});

test('declined card: 402, no order, stock untouched, cart kept', async ({ request }) => {
  const s = await freshSeller(request);
  const p = await newProduct(request, s.token, 500, 4);
  const cart = await cartWith(request, [[p.id, 2]]);
  const r = await checkout(request, cart, DECLINED_CARD);
  expect(r.status()).toBe(402);
  expect((await r.json()).error).toBe('card_declined');
  expect((await (await request.get(`/api/products/${p.id}`)).json()).stock).toBe(4);
  expect((await (await request.get(`/api/carts/${cart}`)).json()).items).toHaveLength(1);
});

for (const [label, card] of [['too short', '4242'], ['letters', '4242abcd42424242'], ['17 digits', '42424242424242424']]) {
  test(`invalid card (${label}) is refused`, async ({ request }) => {
    const cart = await cartWith(request, [[2, 1]]);
    const r = await checkout(request, cart, card);
    expect(r.status()).toBe(402);
    expect((await r.json()).error).toBe('invalid_card');
  });
}

test('empty cart cannot check out', async ({ request }) => {
  const { id } = await (await request.post('/api/carts')).json();
  expect((await checkout(request, id)).status()).toBe(400);
});

test('bad email is rejected', async ({ request }) => {
  const cart = await cartWith(request, [[2, 1]]);
  const r = await request.post('/api/checkout', { data: { cartId: cart, email: 'nope', card: '4242424242424242', idempotencyKey: uid() } });
  expect(r.status()).toBe(400);
});

test('if one line is short, nothing is sold (all or nothing)', async ({ request }) => {
  const s = await freshSeller(request);
  const plenty = await newProduct(request, s.token, 300, 50);
  const scarce = await newProduct(request, s.token, 300, 1);
  const a = await cartWith(request, [[plenty.id, 2], [scarce.id, 1]]);
  const b = await cartWith(request, [[plenty.id, 2], [scarce.id, 1]]);
  expect((await checkout(request, a)).status()).toBe(201);
  const r = await checkout(request, b);
  expect(r.status()).toBe(409);
  expect((await r.json()).products).toEqual([scarce.id]);
  expect((await (await request.get(`/api/products/${plenty.id}`)).json()).stock).toBe(48);
});

for (const [stock, buyers] of [[1, 10], [3, 25], [10, 40]]) {
  test(`race: ${buyers} shoppers for ${stock} unit(s) — exactly ${stock} win, stock ends at 0`, async ({ request }) => {
    const s = await freshSeller(request);
    const p = await newProduct(request, s.token, 2500, stock);
    const carts = await Promise.all(Array.from({ length: buyers }, () => cartWith(request, [[p.id, 1]])));
    const results = await Promise.all(carts.map((c) => checkout(request, c)));
    const codes = results.map((r) => r.status());
    expect(codes.filter((c) => c === 201)).toHaveLength(stock);
    expect(codes.filter((c) => c === 409)).toHaveLength(buyers - stock);
    expect((await (await request.get(`/api/products/${p.id}`)).json()).stock).toBe(0);
  });
}

// Fee = floor(10% of line), seller gets the rest. Odd prices make sure rounding is exact.
for (const [price, qty] of [[1, 1], [9, 1], [10, 1], [11, 3], [99, 7], [101, 1], [333, 3], [1999, 2], [4999, 1], [12345, 9]]) {
  test(`fee split is exact for ${qty} × ${price}¢`, async ({ request }) => {
    const s = await freshSeller(request);
    const p = await newProduct(request, s.token, price, 20);
    const cart = await cartWith(request, [[p.id, qty]]);
    expect((await checkout(request, cart)).status()).toBe(201);
    const d = await (await request.get('/api/seller/dashboard', { headers: auth(s.token) })).json();
    const line = price * qty;
    const fee = Math.floor(line / 10);
    expect(d.sales.gross).toBe(line);
    expect(d.sales.fees).toBe(fee);
    expect(d.sales.net).toBe(line - fee);
    expect(d.balance_cents).toBe(line - fee);
  });
}

test('multi-shop order splits money to each seller', async ({ request }) => {
  const a = await freshSeller(request);
  const b = await freshSeller(request);
  const pa = await newProduct(request, a.token, 1001, 5);
  const pb = await newProduct(request, b.token, 2003, 5);
  const cart = await cartWith(request, [[pa.id, 1], [pb.id, 2]]);
  expect((await checkout(request, cart)).status()).toBe(201);
  const da = await (await request.get('/api/seller/dashboard', { headers: auth(a.token) })).json();
  const db = await (await request.get('/api/seller/dashboard', { headers: auth(b.token) })).json();
  expect(da.balance_cents).toBe(1001 - 100);
  expect(db.balance_cents).toBe(4006 - 400);
});

test('books still reconcile after all of the above', async ({ request }) => {
  const rec = await reconcile(request);
  expect(rec.checks).toEqual(Object.fromEntries(Object.keys(rec.checks).map((k) => [k, true])));
});
