-- Solo Marketplace schema. All money is stored as integer cents (never floats).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Small key/value table for app housekeeping (e.g. which version of the demo data is loaded).
CREATE TABLE app_meta (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL
);

CREATE TABLE users (
  id          BIGSERIAL PRIMARY KEY,
  email       TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('shopper', 'seller', 'admin')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token       TEXT PRIMARY KEY DEFAULT encode(gen_random_bytes(24), 'hex'),
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE shops (
  id              BIGSERIAL PRIMARY KEY,
  owner_id        BIGINT NOT NULL REFERENCES users(id),
  name            TEXT NOT NULL,
  slug            TEXT NOT NULL UNIQUE,
  description     TEXT NOT NULL DEFAULT '',
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'suspended')),
  payout_account  TEXT,               -- simulated bank account, required before payouts
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id           BIGSERIAL PRIMARY KEY,
  shop_id      BIGINT NOT NULL REFERENCES shops(id),
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  price_cents  INTEGER NOT NULL CHECK (price_cents > 0),
  stock        INTEGER NOT NULL CHECK (stock >= 0),   -- the database itself refuses negative stock
  units_received INTEGER NOT NULL,                   -- invariant: stock = units_received - units sold
  active       BOOLEAN NOT NULL DEFAULT true,
  search       TSVECTOR GENERATED ALWAYS AS (
                 setweight(to_tsvector('english', title), 'A') ||
                 setweight(to_tsvector('english', description), 'B')) STORED,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX products_search_idx ON products USING GIN (search);
CREATE INDEX products_shop_idx ON products (shop_id);

CREATE TABLE carts (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE cart_items (
  cart_id     UUID NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  product_id  BIGINT NOT NULL REFERENCES products(id),
  qty         INTEGER NOT NULL CHECK (qty > 0),
  PRIMARY KEY (cart_id, product_id)
);

CREATE TABLE orders (
  id               BIGSERIAL PRIMARY KEY,
  cart_id          UUID NOT NULL,
  email            TEXT NOT NULL,
  total_cents      BIGINT NOT NULL CHECK (total_cents > 0),
  payment_ref      TEXT NOT NULL,
  idempotency_key  TEXT NOT NULL UNIQUE,  -- a retried checkout can never charge twice
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX orders_created_idx ON orders (created_at);

CREATE TABLE order_items (
  id                BIGSERIAL PRIMARY KEY,
  order_id          BIGINT NOT NULL REFERENCES orders(id),
  product_id        BIGINT NOT NULL REFERENCES products(id),
  shop_id           BIGINT NOT NULL REFERENCES shops(id),
  qty               INTEGER NOT NULL CHECK (qty > 0),
  unit_price_cents  INTEGER NOT NULL,
  line_total_cents  BIGINT NOT NULL,
  fee_cents         BIGINT NOT NULL,
  seller_net_cents  BIGINT NOT NULL,
  CHECK (fee_cents + seller_net_cents = line_total_cents)
);
CREATE INDEX order_items_shop_idx ON order_items (shop_id);
CREATE INDEX order_items_order_idx ON order_items (order_id);

CREATE TABLE payouts (
  id            BIGSERIAL PRIMARY KEY,
  shop_id       BIGINT NOT NULL REFERENCES shops(id),
  amount_cents  BIGINT NOT NULL CHECK (amount_cents > 0),
  destination   TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Double-entry ledger. Every money movement writes rows that sum to zero.
-- Accounts: 'customer_payments', 'platform_fees', 'seller:<shop_id>', 'payouts_sent'.
CREATE TABLE ledger_entries (
  id            BIGSERIAL PRIMARY KEY,
  account       TEXT NOT NULL,
  amount_cents  BIGINT NOT NULL,
  order_id      BIGINT REFERENCES orders(id),
  payout_id     BIGINT REFERENCES payouts(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ledger_account_idx ON ledger_entries (account);

-- Lightweight funnel events for analytics.
CREATE TABLE events (
  id          BIGSERIAL PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('view', 'add_to_cart', 'checkout')),
  product_id  BIGINT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX events_kind_idx ON events (kind, created_at);

-- Checkout in ONE database round trip, so hot product rows are locked for as short a
-- time as possible. Rows are locked in product-id order (no deadlocks); if any line is
-- short on stock, nothing is written. Fee is rounded down; seller gets the remainder.
CREATE FUNCTION place_order(p_cart UUID, p_email TEXT, p_payment_ref TEXT, p_idem TEXT,
                            p_authorized_cents BIGINT, p_fee_bps INT)
RETURNS TABLE (status TEXT, order_id BIGINT, total_cents BIGINT, short_products BIGINT[])
LANGUAGE plpgsql AS $$
#variable_conflict use_column
DECLARE
  v_total BIGINT;
  v_short BIGINT[];
  v_order BIGINT;
  v_count INT;
BEGIN
  -- Lock the products in this cart, in id order.
  PERFORM 1 FROM products p JOIN cart_items ci ON ci.product_id = p.id
   WHERE ci.cart_id = p_cart ORDER BY p.id FOR NO KEY UPDATE OF p;

  SELECT count(*), COALESCE(sum(p.price_cents::bigint * ci.qty), 0),
         array_agg(p.id) FILTER (WHERE NOT p.active OR p.stock < ci.qty)
    INTO v_count, v_total, v_short
    FROM cart_items ci JOIN products p ON p.id = ci.product_id WHERE ci.cart_id = p_cart;

  IF v_count = 0 THEN RETURN QUERY SELECT 'cart_empty', NULL::BIGINT, 0::BIGINT, NULL::BIGINT[]; RETURN; END IF;
  IF v_short IS NOT NULL THEN RETURN QUERY SELECT 'out_of_stock', NULL::BIGINT, v_total, v_short; RETURN; END IF;
  IF v_total <> p_authorized_cents THEN RETURN QUERY SELECT 'price_changed', NULL::BIGINT, v_total, NULL::BIGINT[]; RETURN; END IF;

  UPDATE products p SET stock = p.stock - ci.qty FROM cart_items ci WHERE ci.cart_id = p_cart AND p.id = ci.product_id;

  INSERT INTO orders (cart_id, email, total_cents, payment_ref, idempotency_key)
  VALUES (p_cart, p_email, v_total, p_payment_ref, p_idem) RETURNING id INTO v_order;

  INSERT INTO order_items (order_id, product_id, shop_id, qty, unit_price_cents, line_total_cents, fee_cents, seller_net_cents)
  SELECT v_order, p.id, p.shop_id, ci.qty, p.price_cents, x.line, x.fee, x.line - x.fee
    FROM cart_items ci JOIN products p ON p.id = ci.product_id
   CROSS JOIN LATERAL (SELECT p.price_cents::bigint * ci.qty AS line,
                              (p.price_cents::bigint * ci.qty * p_fee_bps) / 10000 AS fee) x
   WHERE ci.cart_id = p_cart;

  INSERT INTO ledger_entries (account, amount_cents, order_id)
  SELECT 'customer_payments', -v_total, v_order
  UNION ALL SELECT 'platform_fees', sum(fee_cents), v_order FROM order_items WHERE order_id = v_order
  UNION ALL SELECT 'seller:' || shop_id, sum(seller_net_cents), v_order FROM order_items WHERE order_id = v_order GROUP BY shop_id;

  DELETE FROM cart_items WHERE cart_id = p_cart;
  RETURN QUERY SELECT 'ok', v_order, v_total, NULL::BIGINT[];
END $$;
