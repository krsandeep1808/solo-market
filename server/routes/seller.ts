import type { FastifyInstance } from 'fastify';
import { pool, tx } from '../db/pool.ts';
import { requireRole } from '../auth.ts';

async function myShop(userId: number) {
  const { rows: [shop] } = await pool.query('SELECT * FROM shops WHERE owner_id = $1', [userId]);
  return shop;
}

export async function sellerRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireRole('seller'));

  // Onboarding step 1: create the shop (starts as 'pending' until an admin approves).
  app.post<{ Body: { name: string; description?: string } }>('/api/seller/shop', async (req, reply) => {
    const name = req.body?.name?.trim();
    if (!name || name.length > 80) return reply.code(400).send({ error: 'bad_name' });
    if (await myShop(req.user!.id)) return reply.code(409).send({ error: 'shop_exists' });
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + req.user!.id;
    const { rows: [shop] } = await pool.query(
      `INSERT INTO shops (owner_id, name, slug, description) VALUES ($1, $2, $3, $4) RETURNING *`,
      [req.user!.id, name, slug, req.body.description ?? '']);
    return reply.code(201).send(shop);
  });

  // Onboarding step 2: payout details.
  app.put<{ Body: { payoutAccount?: string; description?: string } }>('/api/seller/shop', async (req, reply) => {
    const shop = await myShop(req.user!.id);
    if (!shop) return reply.code(404).send({ error: 'no_shop' });
    const acct = req.body?.payoutAccount?.trim();
    if (acct !== undefined && !/^[A-Z0-9-]{6,34}$/.test(acct)) return reply.code(400).send({ error: 'bad_payout_account' });
    const { rows: [updated] } = await pool.query(
      `UPDATE shops SET payout_account = COALESCE($2, payout_account), description = COALESCE($3, description)
       WHERE id = $1 RETURNING *`, [shop.id, acct ?? null, req.body?.description ?? null]);
    return updated;
  });

  app.get('/api/seller/dashboard', async (req) => {
    const shop = await myShop(req.user!.id);
    if (!shop) return { shop: null };
    const [bal, sales, payouts, products, recent] = await Promise.all([
      pool.query(`SELECT COALESCE(sum(amount_cents), 0) AS v FROM ledger_entries WHERE account = $1`, [`seller:${shop.id}`]),
      pool.query(`SELECT COALESCE(sum(line_total_cents),0) AS gross, COALESCE(sum(fee_cents),0) AS fees,
                         COALESCE(sum(seller_net_cents),0) AS net, COALESCE(sum(qty),0) AS units, count(DISTINCT order_id) AS orders
                    FROM order_items WHERE shop_id = $1`, [shop.id]),
      pool.query('SELECT id, amount_cents, destination, created_at FROM payouts WHERE shop_id = $1 ORDER BY id DESC', [shop.id]),
      pool.query('SELECT id, title, price_cents, stock, active FROM products WHERE shop_id = $1 ORDER BY id', [shop.id]),
      pool.query(`SELECT oi.order_id, p.title, oi.qty, oi.seller_net_cents, o.created_at
                    FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
                   WHERE oi.shop_id = $1 ORDER BY oi.id DESC LIMIT 20`, [shop.id]),
    ]);
    return { shop, balance_cents: bal.rows[0].v, sales: sales.rows[0], payouts: payouts.rows,
             products: products.rows, recent_sales: recent.rows };
  });

  app.post<{ Body: { title: string; description?: string; price_cents: number; stock: number } }>(
    '/api/seller/products', async (req, reply) => {
      const shop = await myShop(req.user!.id);
      if (!shop) return reply.code(404).send({ error: 'no_shop' });
      const { title, description = '', price_cents, stock } = req.body ?? ({} as any);
      if (!title?.trim() || !Number.isInteger(price_cents) || price_cents <= 0 || !Number.isInteger(stock) || stock < 0)
        return reply.code(400).send({ error: 'bad_product' });
      const { rows: [p] } = await pool.query(
        `INSERT INTO products (shop_id, title, description, price_cents, stock, units_received)
         VALUES ($1, $2, $3, $4, $5, $5) RETURNING *`, [shop.id, title.trim(), description, price_cents, stock]);
      return reply.code(201).send(p);
    });

  // Stock changes are applied as a delta under a row lock so they never clobber concurrent sales.
  app.patch<{ Params: { id: string }; Body: { price_cents?: number; addStock?: number; active?: boolean; title?: string } }>(
    '/api/seller/products/:id', async (req, reply) => {
      const shop = await myShop(req.user!.id);
      const b = req.body ?? {};
      if (b.price_cents !== undefined && (!Number.isInteger(b.price_cents) || b.price_cents <= 0))
        return reply.code(400).send({ error: 'bad_price' });
      if (b.addStock !== undefined && !Number.isInteger(b.addStock)) return reply.code(400).send({ error: 'bad_stock' });
      try {
        const { rows: [p] } = await pool.query(
          `UPDATE products SET price_cents = COALESCE($3, price_cents), title = COALESCE($4, title),
                  active = COALESCE($5, active),
                  stock = stock + COALESCE($6, 0), units_received = units_received + COALESCE($6, 0)
            WHERE id = $1 AND shop_id = $2 RETURNING *`,
          [Number(req.params.id) || 0, shop?.id ?? 0, b.price_cents ?? null, b.title ?? null, b.active ?? null, b.addStock ?? null]);
        if (!p) return reply.code(404).send({ error: 'product_not_found' });
        return p;
      } catch (e: any) {
        if (e.code === '23514') return reply.code(409).send({ error: 'stock_would_go_negative' });
        throw e;
      }
    });

  // Pay out the whole available balance. Locking the shop row serialises payouts per shop.
  app.post('/api/seller/payouts', async (req, reply) => {
    try {
      const payout = await tx(async (c) => {
        const { rows: [shop] } = await c.query('SELECT * FROM shops WHERE owner_id = $1 FOR UPDATE', [req.user!.id]);
        if (!shop) throw Object.assign(new Error(), { status: 404, code: 'no_shop' });
        if (shop.status !== 'active') throw Object.assign(new Error(), { status: 409, code: 'shop_not_active' });
        if (!shop.payout_account) throw Object.assign(new Error(), { status: 409, code: 'no_payout_account' });
        const { rows: [b] } = await c.query(
          'SELECT COALESCE(sum(amount_cents), 0) AS v FROM ledger_entries WHERE account = $1', [`seller:${shop.id}`]);
        if (b.v <= 0) throw Object.assign(new Error(), { status: 409, code: 'nothing_to_pay' });
        const { rows: [p] } = await c.query(
          'INSERT INTO payouts (shop_id, amount_cents, destination) VALUES ($1, $2, $3) RETURNING *',
          [shop.id, b.v, shop.payout_account]);
        await c.query(
          `INSERT INTO ledger_entries (account, amount_cents, payout_id) VALUES ($1, $2, $4), ('payouts_sent', $3, $4)`,
          [`seller:${shop.id}`, -b.v, b.v, p.id]);
        return p;
      });
      return reply.code(201).send(payout);
    } catch (e: any) {
      if (e.status) return reply.code(e.status).send({ error: e.code });
      throw e;
    }
  });
}
