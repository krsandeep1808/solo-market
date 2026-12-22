import type { APIRequestContext } from '@playwright/test';

export const uid = () => Math.random().toString(36).slice(2, 10);
import { TEST_CARD_OK, DECLINED_CARD } from '../server/money.ts';
export const GOOD_CARD = TEST_CARD_OK;
export { DECLINED_CARD };

export async function login(request: APIRequestContext, email: string) {
  const r = await request.post('/api/auth/login', { data: { email, password: process.env.ADMIN_PASSWORD } });
  return (await r.json()).token as string;
}
export const auth = (token: string) => ({ authorization: `Bearer ${token}` });

/** Creates a brand-new seller with an approved, payout-ready shop so tests never share balances. */
export async function freshSeller(request: APIRequestContext) {
  const email = `seller-${uid()}@test.dev`;
  const { token } = await (await request.post('/api/auth/signup', { data: { email, role: 'seller' } })).json();
  const shop = await (await request.post('/api/seller/shop', { headers: auth(token), data: { name: `Test Shop ${uid()}` } })).json();
  await request.put('/api/seller/shop', { headers: auth(token), data: { payoutAccount: `SIM-${uid().toUpperCase()}` } });
  const admin = await login(request, 'admin@market.test');
  await request.post(`/api/admin/shops/${shop.id}/status`, { headers: auth(admin), data: { status: 'active' } });
  return { token, shop, email };
}

export async function newProduct(request: APIRequestContext, token: string, price_cents: number, stock: number, title?: string) {
  const r = await request.post('/api/seller/products', {
    headers: auth(token), data: { title: title ?? `Widget ${uid()}`, price_cents, stock } });
  return r.json();
}

export async function cartWith(request: APIRequestContext, items: [productId: number, qty: number][]) {
  const { id } = await (await request.post('/api/carts')).json();
  for (const [productId, qty] of items) await request.put(`/api/carts/${id}/items`, { data: { productId, qty } });
  return id as string;
}

export function checkout(request: APIRequestContext, cartId: string, card = GOOD_CARD, key = uid()) {
  return request.post('/api/checkout', { data: { cartId, email: 'buyer@test.dev', card, idempotencyKey: key } });
}

export async function reconcile(request: APIRequestContext) {
  const admin = await login(request, 'admin@market.test');
  return (await request.get('/api/admin/reconcile', { headers: auth(admin) })).json();
}
