export type Role = 'shopper' | 'seller' | 'admin';

const store = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string | null) {
    try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* storage unavailable */ }
  },
};

export const tokens = {
  get: (role: Role) => store.get(`token:${role}`),
  set: (role: Role, t: string | null) => store.set(`token:${role}`, t),
};

export class ApiError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; role?: Role } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const t = opts.role ? tokens.get(opts.role) : null;
  if (t) headers.authorization = `Bearer ${t}`;
  const res = await fetch(`/api${path}`, {
    method: opts.method ?? 'GET', headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'error');
  return data as T;
}

export async function cartId(): Promise<string> {
  let id = store.get('cartId');
  if (!id) {
    id = (await api<{ id: string }>('/carts', { method: 'POST' })).id;
    store.set('cartId', id);
  }
  return id;
}
export const resetCart = () => store.set('cartId', null);

/** Loads the shopper's cart. If the saved cart no longer exists (e.g. the database was
 *  reset), quietly starts a new one instead of showing an error. */
export async function loadCart(): Promise<any> {
  try { return await api(`/carts/${await cartId()}`); }
  catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) { resetCart(); return api(`/carts/${await cartId()}`); }
    throw e;
  }
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const money = (cents: number) => usd.format(cents / 100);

export const errorText: Record<string, string> = {
  price_changed: 'A price changed while you were checking out. Please review your cart.',
  out_of_stock: 'Sorry, something in your cart just sold out. Please update your cart.',
  card_declined: 'Your card was declined. Try another card.',
  invalid_card: 'Please enter a 16-digit card number.',
  not_enough_stock: 'Not enough stock for that quantity.',
  cart_empty: 'Your cart is empty.',
  no_such_user: 'No account with that email.',
  wrong_password: 'Wrong password.',
  email_taken: 'That email is already registered.',
  nothing_to_pay: 'No balance to pay out yet.',
  no_payout_account: 'Add a payout account first.',
  shop_not_active: 'Your shop is waiting for admin approval.',
};
export const explain = (e: unknown) => (e instanceof ApiError ? errorText[e.code] ?? `Error: ${e.code}` : 'Network error');

/** Number of items in the saved cart, without creating a cart if there isn't one. */
export async function peekCartCount(): Promise<number> {
  const id = store.get('cartId');
  if (!id) return 0;
  try {
    const cart = await api(`/carts/${id}`);
    return cart.items.reduce((s: number, i: any) => s + i.qty, 0);
  } catch { return 0; }
}
