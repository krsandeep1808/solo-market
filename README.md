# Solo Market — a marketplace on PostgreSQL

Shoppers browse shops, search, fill a cart and pay with a simulated card. Sellers sign up, open a shop, list products and get paid out. An admin approves shops, watches analytics and checks that the books balance to the cent. A load generator runs 2,000 simulated shoppers against all of it.

**Stack:** Node 22 + TypeScript, Fastify, PostgreSQL 16, React + Vite, Playwright.

## Run it

You need Node 22+, PostgreSQL 16 and Google Chrome.

```bash
# one-time database setup (adjust user/password if yours differ)
psql -U postgres -c "CREATE USER market WITH PASSWORD 'market' SUPERUSER;"
psql -U postgres -c "CREATE DATABASE market OWNER market;"
psql -U postgres -c "CREATE DATABASE market_test OWNER market;"

npm install
npm run setup        # reset schema, seed 8 shops × 25 products, build the web app
npm start            # http://localhost:3000  (2 API worker processes)
```

Open in Chrome:

| Page | URL | Sign in with |
|---|---|---|
| Shopper | http://localhost:3000/ | — |
| Seller | http://localhost:3000/seller | `seller1@market.test` … `seller8@market.test`, or create a new seller |
| Admin | http://localhost:3000/admin | `admin@market.test` |

Sign-in is **demo only**: email, no password. Test cards: `4242 4242 4242 4242` works, `4000 0000 0000 0002` is declined.

Mobile layout: open Chrome DevTools → device toolbar (Ctrl+Shift+M), or run `npx tsx scripts/screenshots.ts` to save desktop and mobile screenshots of every page.

## Commands

| Command | What it does |
|---|---|
| `npm run setup` | Reset DB, seed demo data, build frontend |
| `npm run db:migrate` | Runs on every deploy. Creates tables + demo data if the database is empty; keeps your data otherwise. If `DEMO_DATA_VERSION` in `server/db/seedData.ts` is raised, the next deploy rebuilds the database once (**deletes all data**) |
| `npm start` | Start the API + web app with 2 worker processes (`WORKERS=n` to change) |
| `npm run load` | 2,000-shopper load test, then checks p95, oversell and reconciliation. Exits 1 if any target fails |
| `npm test` | Playwright: API tests + UI tests on desktop and mobile (uses the `market_test` DB on port 3100) |
| `npm run typecheck` | TypeScript check |

Load test settings (env vars): `SHOPPERS` (2000), `DURATION_S` (60), `RAMP_S` (10, shoppers arrive spread over this), `THINK_MIN_MS`/`THINK_MAX_MS` (500/1500), `HOT_STOCK` (40).

The load test fails if: p95 ≥ 200 ms, any shopper never manages to connect, network errors exceed 0.1% of requests, any 5xx happens, stock goes negative, or the books don't reconcile. Network errors are broken down by type (`network_error_types`) so you can see what went wrong.

## Deploy to Render (free)

The repo includes `render.yaml`, which creates a web service and a Postgres database on Render's free plan (Singapore region).

1. Push this folder to a **private** GitHub repository.
2. On render.com: **New → Blueprint**, connect GitHub, pick the repo.
3. When asked for `ADMIN_PASSWORD`, enter a strong password. The admin page needs it to sign in.
4. Click **Apply**. The first deploy takes about 5 minutes. On first start, `npm run db:migrate` creates the tables and the demo shops. Later deploys keep your data.

Free-plan limits: the site sleeps after 15 minutes without visitors (the next visit takes ~1 minute to wake it), and the free database is deleted after 30 days unless you upgrade.

Seller sign-in is still email-only (demo). Anyone can sign in as a demo seller and "pay out" fake money. Payments are simulated; no real card is ever charged.

## How the hard parts work

**Stock never oversells.** Checkout calls one Postgres function, `place_order()`, in a single round trip. It locks the cart's product rows in id order (so two checkouts can't deadlock), re-checks stock, and only then subtracts it. If any line is short, nothing is written. The `stock` column also has `CHECK (stock >= 0)` as a final guard. It uses `FOR NO KEY UPDATE` so shoppers adding the same product to their carts aren't blocked while a checkout holds the row.

**Payouts reconcile to the cent.** All money is integer cents, never floats. Every sale writes double-entry ledger rows that add up to zero: `customer_payments` (−total), `platform_fees` (+fee), `seller:<id>` (+net). Fee = floor(10% of each line), and the seller gets the rest, so fee + net always equals the line. A payout locks the shop row (so two payout clicks can't both pay) and moves the whole balance to `payouts_sent`. `GET /api/admin/reconcile` checks 7 invariants, including that every seller's ledger balance = what they earned − what they were paid out, and that every product's stock = units received − units sold.

**No double charges.** Each checkout carries an idempotency key with a unique constraint. A retry or double-click gets back the original order.

**Speed.** Analytics events are buffered and written once a second in one insert. Cart writes use a separate connection pool that doesn't wait for the disk flush on commit (losing the last few cart edits in a crash is acceptable; orders, payments and payouts always flush). The API runs as a Node cluster.

## Current status against the "Done when" targets

Measured in a 2-CPU cloud sandbox, with the load generator, API and Postgres all sharing those 2 CPUs:

| Target | Status |
|---|---|
| 2,000 shoppers, ≤1,000 connections per process | ✅ 2 generator processes × 1,000 connections |
| p95 under 200 ms | ✅ p95 125–176 ms across runs (p50 ~7–10 ms, ~2,200 req/s, 0 errors, 0 server errors). Close to the limit on 2 CPUs; expect more headroom on a normal laptop |
| Stock never oversells | ✅ the scarce product hits exactly 0 under load; race tests (e.g. 40 buyers for 10 units → exactly 10 win) |
| Payouts reconcile to the cent | ✅ all 7 checks pass after ~11,800 orders and payouts made during the run |
| 500 Playwright tests pass | ⚠️ **102 tests, all passing.** The rest still need to be written (see below) |

## What's left to do

- **Tests: 102 → 500.** Good next areas: search ranking and pagination edge cases, the seller product edit form, admin suspend/re-approve flows, mobile versions of the seller/admin forms, payment edge cases, accessibility checks, and the API's error responses for every route.
- **Real auth** (passwords or OAuth, CSRF protection) before anything goes beyond localhost.
- Product images, order history for shoppers, refunds (a refund would be a reversing ledger entry).
- Clean up abandoned carts on a schedule.

## Layout

```
server/            Fastify API
  db/schema.sql    tables, constraints, place_order() checkout function
  routes/          shopper.ts, seller.ts, admin.ts (incl. reconcile + analytics), auth.ts
  cluster.ts       multi-process start
web/src/           React app: pages/Shopper.tsx, Seller.tsx, Admin.tsx
loadgen/           run.ts (orchestrator + checks), worker.ts (1 process = ≤1,000 shoppers)
tests/             Playwright: api/*.spec.ts, ui/*.spec.ts (runs on desktop + mobile)
scripts/           screenshots.ts
```
