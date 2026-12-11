import type { FastifyInstance } from 'fastify';
import { fastPool, pool } from '../db/pool.ts';
import { chargeCard, FEE_BPS } from '../money.ts';

const UUID = /^[0-9a-f-]{36}$/i;

// Analytics events are buffered and written once a second in a single insert,
// so tracking never adds a database round trip to a shopper's request.
let eventBuffer: { kind: string; productId: number | null }[] = [];
function logEvent(kind: string, productId: number | null) { eventBuffer.push({ kind, productId }); }
export async function flushEvents() {
  if (!eventBuffer.length) return;
  const batch = eventBuffer; eventBuffer = [];
  await fastPool.query('INSERT INTO events (kind, product_id) SELECT * FROM unnest($1::text[], $2::bigint[])',
    [batch.map((e) => e.kind), batch.map((e) => e.productId)]).catch(() => {});
}
setInterval(flushEvents, 1000).unref();

export async function shopperRoutes(app: FastifyInstance) {
  app.get('/api/shops', async () => {
    const { rows } = await pool.query(
      `SELECT s.id, s.name, s.slug, s.description, count(p.id)::int AS product_count
         FROM shops s LEFT JOIN products p ON p.shop_id = s.id AND p.active
        WHERE s.status = 'active' GROUP BY s.id ORDER BY s.name`);
    return rows;
  });

  app.get<{ Params: { slug: string } }>('/api/shops/:slug', async (req, reply) => {
    const { rows: [shop] } = await pool.query(
      `SELECT id, name, slug, description FROM shops WHERE slug = $1 AND status = 'active'`, [req.params.slug]);
    if (!shop) return reply.code(404).send({ error: 'shop_not_found' });
    const { rows: products } = await pool.query(
      `SELECT id, title, price_cents, stock FROM products WHERE shop_id = $1 AND active ORDER BY (stock = 0), id`, [shop.id]);
    return { ...shop, products };
  });

  app.get<{ Querystring: { q?: string; limit?: string; offset?: string } }>('/api/products', async (req) => {
    const q = (req.query.q ?? '').trim();
    const limit = Math.min(Number(req.query.limit) || 24, 100);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const base = `FROM products p JOIN shops s ON s.id = p.shop_id WHERE p.active AND s.status = 'active'`;
    const cols = `p.id, p.title, p.price_cents, p.stock, s.name AS shop_name, s.slug AS shop_slug`;
    const { rows } = q
      ? await pool.query(
          `SELECT ${cols} ${base} AND p.search @@ websearch_to_tsquery('english', $1)
           ORDER BY (p.stock = 0), ts_rank(p.search, websearch_to_tsquery('english', $1)) DESC, p.id LIMIT $2 OFFSET $3`,
          [q, limit, offset])
      // No search: newest first, taking turns between shops (each shop's newest, then each
      // shop's second-newest, …) so a new seller shows up on page one and no shop dominates.
      : await pool.query(
          `SELECT id, title, price_cents, stock, shop_name, shop_slug FROM (
             SELECT ${cols}, row_number() OVER (PARTITION BY p.shop_id ORDER BY (p.stock = 0), p.id DESC) AS turn
             ${base}) x
           ORDER BY (stock = 0), turn, id DESC LIMIT $1 OFFSET $2`, [limit, offset]);
    return rows;
  });

  app.get<{ Params: { id: string } }>('/api/products/:id', async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return reply.code(400).send({ error: 'bad_id' });
    const { rows: [p] } = await pool.query(
      `SELECT p.id, p.title, p.description, p.price_cents, p.stock, s.name AS shop_name, s.slug AS shop_slug
         FROM products p JOIN shops s ON s.id = p.shop_id
        WHERE p.id = $1 AND p.active AND s.status = 'active'`, [id]);
    if (!p) return reply.code(404).send({ error: 'product_not_found' });
    logEvent('view', id);
    return p;
  });

  // ---- Cart ----
  app.post('/api/carts', async (_req, reply) => {
    const { rows: [c] } = await fastPool.query('INSERT INTO carts DEFAULT VALUES RETURNING id');
    return reply.code(201).send({ id: c.id });
  });

  async function readCart(cartId: string) {
    const { rows } = await pool.query(
      `SELECT ci.product_id, ci.qty, p.title, p.price_cents, p.stock, s.name AS shop_name
         FROM cart_items ci JOIN products p ON p.id = ci.product_id JOIN shops s ON s.id = p.shop_id
        WHERE ci.cart_id = $1 ORDER BY ci.product_id`, [cartId]);
    const total_cents = rows.reduce((sum, r) => sum + r.price_cents * r.qty, 0);
    return { id: cartId, items: rows, total_cents };
  }

  app.get<{ Params: { id: string } }>('/api/carts/:id', async (req, reply) => {
    if (!UUID.test(req.params.id)) return reply.code(400).send({ error: 'bad_cart' });
    const { rowCount } = await pool.query('SELECT 1 FROM carts WHERE id = $1', [req.params.id]);
    if (!rowCount) return reply.code(404).send({ error: 'cart_not_found' });
    return readCart(req.params.id);
  });

  app.put<{ Params: { id: string }; Body: { productId: number; qty: number } }>(
    '/api/carts/:id/items', async (req, reply) => {
      const { productId, qty } = req.body ?? ({} as any);
      if (!UUID.test(req.params.id) || !Number.isInteger(productId) || !Number.isInteger(qty) || qty < 0 || qty > 99)
        return reply.code(400).send({ error: 'bad_request' });
      if (qty === 0) {
        await fastPool.query('DELETE FROM cart_items WHERE cart_id = $1 AND product_id = $2', [req.params.id, productId]);
      } else {
        // One statement: only inserts if the product is live with enough stock and the cart exists.
        // (Stock is only *checked* here; it is reserved for real at checkout.)
        const r = await fastPool.query(
          `INSERT INTO cart_items (cart_id, product_id, qty)
           SELECT c.id, p.id, $3 FROM carts c, products p
            WHERE c.id = $1 AND p.id = $2 AND p.active AND p.stock >= $3
           ON CONFLICT (cart_id, product_id) DO UPDATE SET qty = EXCLUDED.qty`, [req.params.id, productId, qty]);
        if (r.rowCount === 0) {
          const { rows: [p] } = await pool.query('SELECT stock, active FROM products WHERE id = $1', [productId]);
          if (!p || !p.active) return reply.code(404).send({ error: 'product_not_found' });
          if (p.stock < qty) return reply.code(409).send({ error: 'not_enough_stock', available: p.stock });
          return reply.code(404).send({ error: 'cart_not_found' });
        }
        logEvent('add_to_cart', productId);
      }
      return readCart(req.params.id);
    });

  // ---- Checkout ----
  // 1. Read the cart total (no locks).  2. Authorise the simulated card for that amount.
  // 3. Call place_order(), which in ONE round trip locks the cart's products in id order,
  //    re-checks stock and price, decrements stock, writes the order, items and ledger.
  //    Stock can never go below zero: the check and decrement happen under the row lock,
  //    and the column has a CHECK (stock >= 0) as a last line of defence.
  //    If stock ran out after authorisation, the authorisation is simply never captured.
  app.post<{ Body: { cartId: string; email: string; card: string; idempotencyKey: string } }>(
    '/api/checkout', async (req, reply) => {
      const { cartId, email, card, idempotencyKey } = req.body ?? ({} as any);
      if (!UUID.test(cartId ?? '') || !/^\S+@\S+\.\S+$/.test(email ?? '') || !idempotencyKey || !card)
        return reply.code(400).send({ error: 'bad_request' });

      const replay = async () => {
        const { rows: [o] } = await pool.query('SELECT id, total_cents FROM orders WHERE idempotency_key = $1', [idempotencyKey]);
        return o ? { orderId: o.id, total_cents: o.total_cents, replayed: true } : null;
      };
      const prior = await replay();
      if (prior) return prior;

      const { rows: [cart] } = await pool.query(
        `SELECT count(*)::int AS n, COALESCE(sum(p.price_cents::bigint * ci.qty), 0) AS total
           FROM cart_items ci JOIN products p ON p.id = ci.product_id WHERE ci.cart_id = $1`, [cartId]);
      // An empty cart may mean a duplicate request with the same key just finished: replay it.
      if (cart.n === 0) return (await replay()) ?? reply.code(400).send({ error: 'cart_empty' });

      const charge = chargeCard(card, cart.total);
      if (!charge.ok) return reply.code(402).send({ error: charge.reason });

      try {
        const { rows: [r] } = await pool.query(
          'SELECT * FROM place_order($1, $2, $3, $4, $5, $6)',
          [cartId, email, charge.ref, idempotencyKey, cart.total, FEE_BPS]);
        if (r.status === 'ok') {
          logEvent('checkout', null);
          return reply.code(201).send({ orderId: r.order_id, total_cents: r.total_cents });
        }
        if (r.status === 'cart_empty') return (await replay()) ?? reply.code(400).send({ error: 'cart_empty' });
        const code = 409;
        return reply.code(code).send({ error: r.status, products: r.short_products ?? undefined });
      } catch (err: any) {
        if (err.code === '23505') return (await replay())!; // same key raced in: return the winner
        throw err;
      }
    });

  app.get<{ Params: { id: string } }>('/api/orders/:id', async (req, reply) => {
    const { rows: [o] } = await pool.query('SELECT id, email, total_cents, created_at FROM orders WHERE id = $1', [Number(req.params.id) || 0]);
    if (!o) return reply.code(404).send({ error: 'order_not_found' });
    const { rows: items } = await pool.query(
      `SELECT oi.qty, oi.unit_price_cents, oi.line_total_cents, p.title FROM order_items oi JOIN products p ON p.id = oi.product_id
        WHERE oi.order_id = $1 ORDER BY oi.id`, [o.id]);
    return { ...o, items };
  });
}
