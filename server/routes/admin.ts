import type { FastifyInstance } from 'fastify';
import { pool } from '../db/pool.ts';
import { requireRole } from '../auth.ts';

// Every check here must hold to the cent. Used by the admin page, the load test and the tests.
export async function reconcile() {
  const q = async (sql: string) => (await pool.query(sql)).rows;
  const [[l], [o], [oi], badOrders, shopRows, stockRows] = await Promise.all([
    q(`SELECT COALESCE(sum(amount_cents),0) AS ledger_sum,
              COALESCE(sum(amount_cents) FILTER (WHERE account='customer_payments'),0) AS customer_payments,
              COALESCE(sum(amount_cents) FILTER (WHERE account='platform_fees'),0) AS platform_fees,
              COALESCE(sum(amount_cents) FILTER (WHERE account='payouts_sent'),0) AS payouts_sent
         FROM ledger_entries`),
    q(`SELECT COALESCE(sum(total_cents),0) AS orders_total, count(*)::int AS orders FROM orders`),
    q(`SELECT COALESCE(sum(fee_cents),0) AS fees FROM order_items`),
    q(`SELECT o.id FROM orders o JOIN order_items oi ON oi.order_id = o.id GROUP BY o.id
        HAVING o.total_cents <> sum(oi.line_total_cents)`),
    q(`SELECT s.id,
              COALESCE((SELECT sum(seller_net_cents) FROM order_items WHERE shop_id = s.id),0) AS earned,
              COALESCE((SELECT sum(amount_cents) FROM payouts WHERE shop_id = s.id),0) AS paid_out,
              COALESCE((SELECT sum(amount_cents) FROM ledger_entries WHERE account = 'seller:' || s.id),0) AS ledger_balance
         FROM shops s`),
    q(`SELECT p.id FROM products p
         LEFT JOIN (SELECT product_id, sum(qty) AS sold FROM order_items GROUP BY product_id) x ON x.product_id = p.id
        WHERE p.stock < 0 OR p.stock <> p.units_received - COALESCE(x.sold, 0)`),
  ]);
  const [{ payouts_total }] = await q(`SELECT COALESCE(sum(amount_cents),0) AS payouts_total FROM payouts`);
  const badShops = shopRows.filter((s) => s.ledger_balance !== s.earned - s.paid_out).map((s) => s.id);
  const checks = {
    ledger_sums_to_zero: l.ledger_sum === 0,
    customer_payments_match_orders: -l.customer_payments === o.orders_total,
    order_totals_match_lines: badOrders.length === 0,
    platform_fees_match_lines: l.platform_fees === oi.fees,
    seller_balances_match: badShops.length === 0,
    payouts_match_ledger: l.payouts_sent === payouts_total,
    stock_never_oversold: stockRows.length === 0,
  };
  return {
    ok: Object.values(checks).every(Boolean), checks,
    totals: { orders: o.orders, gmv_cents: o.orders_total, platform_fees_cents: l.platform_fees, payouts_cents: payouts_total },
    problems: { orders: badOrders.map((r) => r.id), shops: badShops, products: stockRows.map((r) => r.id) },
  };
}

export async function adminRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireRole('admin'));

  app.get('/api/admin/shops', async () => (await pool.query(
    `SELECT s.id, s.name, s.slug, s.status, s.payout_account, u.email AS owner_email,
            (SELECT count(*)::int FROM products p WHERE p.shop_id = s.id) AS products
       FROM shops s JOIN users u ON u.id = s.owner_id ORDER BY s.status = 'pending' DESC, s.id`)).rows);

  app.post<{ Params: { id: string }; Body: { status: string } }>('/api/admin/shops/:id/status', async (req, reply) => {
    if (!['active', 'suspended', 'pending'].includes(req.body?.status)) return reply.code(400).send({ error: 'bad_status' });
    const { rows: [s] } = await pool.query('UPDATE shops SET status = $2 WHERE id = $1 RETURNING *', [Number(req.params.id) || 0, req.body.status]);
    if (!s) return reply.code(404).send({ error: 'shop_not_found' });
    return s;
  });

  app.get('/api/admin/orders', async () => (await pool.query(
    'SELECT id, email, total_cents, created_at FROM orders ORDER BY id DESC LIMIT 50')).rows);

  app.get('/api/admin/reconcile', async () => reconcile());

  app.get('/api/admin/analytics', async () => {
    const [daily, top, funnel, shops] = await Promise.all([
      pool.query(`SELECT to_char(date_trunc('hour', created_at), 'YYYY-MM-DD HH24:00') AS bucket,
                         count(*)::int AS orders, sum(total_cents) AS gmv_cents
                    FROM orders GROUP BY 1 ORDER BY 1 DESC LIMIT 24`),
      pool.query(`SELECT p.id, p.title, sum(oi.qty)::int AS units, sum(oi.line_total_cents) AS revenue_cents
                    FROM order_items oi JOIN products p ON p.id = oi.product_id GROUP BY p.id ORDER BY units DESC LIMIT 10`),
      pool.query(`SELECT kind, count(*)::int AS n FROM events GROUP BY kind`),
      pool.query(`SELECT s.name, COALESCE(sum(oi.line_total_cents),0) AS gmv_cents, COALESCE(sum(oi.fee_cents),0) AS fee_cents
                    FROM shops s LEFT JOIN order_items oi ON oi.shop_id = s.id GROUP BY s.id ORDER BY gmv_cents DESC`),
    ]);
    const f = Object.fromEntries(funnel.rows.map((r) => [r.kind, r.n]));
    return {
      by_hour: daily.rows, top_products: top.rows, by_shop: shops.rows,
      funnel: { views: f.view ?? 0, add_to_cart: f.add_to_cart ?? 0, checkouts: f.checkout ?? 0 },
    };
  });
}
