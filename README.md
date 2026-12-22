# Solo Market

A multi-seller marketplace built on PostgreSQL. Shoppers browse independent shops, search, fill one cart and check out with a simulated card. Sellers open a shop, list products and get paid out. An admin approves shops, watches analytics and checks that the books balance to the cent. A load generator runs 2,000 simulated shoppers against the whole thing.

**Live demo:** https://solo-market-nag8.onrender.com
*(Free hosting: the first visit after 15 idle minutes takes about 50 seconds to wake the server.)*

![Home page](docs/home.png)

## Features

**Shoppers**
- Browse shops and products, with in-stock items first and a mix of shops on the home page
- Full-text search with category shortcuts
- One cart across many shops, with quantity controls and live totals
- Simulated card checkout with clear errors for declined cards and sold-out items
- Order confirmation page

**Sellers**
- Self-service onboarding: create an account, name the shop, add a payout account
- Add products, restock, hide or show listings
- Dashboard with available balance, gross sales, platform fees, units and orders
- One-click payout of the full balance

**Admin** (password protected)
- Approve, suspend or re-approve shops; new shops stay hidden until approved
- Live reconciliation panel that checks 7 money and stock rules
- Analytics: shopping funnel, sales by shop, top products

**Everywhere**
- Responsive layout for desktop and mobile
- Payments are simulated; no real card is ever charged

| Product page | Seller dashboard |
|---|---|
| ![Product](docs/product.png) | ![Seller](docs/seller.png) |

| Admin | Mobile cart |
|---|---|
| ![Admin](docs/admin.png) | ![Mobile cart](docs/mobile-cart.png) |

## Tech stack

| Layer | Choice |
|---|---|
| API | Node 22, TypeScript, Fastify, run as a Node cluster |
| Database | PostgreSQL 16 (double-entry ledger, a PL/pgSQL checkout function, full-text search) |
| Web app | React 18, React Router, Vite |
| Tests | Playwright (API tests, plus UI tests on desktop and mobile viewports) |
| Load testing | Custom generator built on undici |
| Hosting | Render (web service + managed Postgres) via `render.yaml` |

## How the hard parts work

**Stock never oversells.** Checkout runs one Postgres function, `place_order()`, in a single round trip. It locks the cart's product rows in id order, so two checkouts can't deadlock. It then re-checks stock and only then subtracts it. If any line is short, nothing is written. The `stock` column also has `CHECK (stock >= 0)` as a final guard. It uses `FOR NO KEY UPDATE`, so shoppers adding the same product to their carts aren't blocked while a checkout holds the row.

**Payouts reconcile to the cent.** All money is stored as integer cents, never floats. Every sale writes double-entry ledger rows that add up to zero: `customer_payments` (−total), `platform_fees` (+fee) and `seller:<id>` (+net). The fee is floor(10% of each line) and the seller gets the rest, so fee + net always equals the line. A payout locks the shop row, so two payout clicks can't both pay, and moves the whole balance to `payouts_sent`. `GET /api/admin/reconcile` checks 7 rules. Among them: every seller's ledger balance equals earnings minus payouts, and every product's stock equals units received minus units sold.

**No double charges.** Each checkout carries an idempotency key with a unique constraint. A retry or double-click returns the original order.

**Speed.** Analytics events are buffered and written once a second in a single insert. Cart writes use a separate connection pool that doesn't wait for the disk flush on commit. Losing the last few cart edits in a crash is acceptable; orders, payments and payouts always flush.

## Results

Measured on a Windows laptop, with the load generator, API and Postgres on the same machine:

| Check | Result |
|---|---|
| 2,000 simulated shoppers, ≤1,000 connections per generator process | ✅ 2 processes × 1,000 connections, all 2,000 shoppers active |
| p95 latency under 200 ms | ✅ **p95 33 ms** (p50 7 ms, about 2,160 requests/s, 0 network errors, 0 server errors) |
| Stock never oversells | ✅ a scarce 40-unit product sold exactly 40 under load; race tests (e.g. 40 buyers for 10 units → exactly 10 win) |
| Payouts reconcile to the cent | ✅ all 7 checks pass after about 11,800 orders, with payouts made during the load test |
| Automated tests | ✅ **112 Playwright tests, all passing** (API, desktop UI, mobile UI). The original brief called for 500; the remaining tests are listed under Roadmap |

## Run it locally

You need Node 22+, PostgreSQL 16 and Google Chrome.

```bash
# one-time database setup (adjust user/password if yours differ)
psql -U postgres -c "CREATE USER market WITH PASSWORD 'market' SUPERUSER;"
psql -U postgres -c "CREATE DATABASE market OWNER market;"
psql -U postgres -c "CREATE DATABASE market_test OWNER market;"

npm install
npm run setup        # create tables, seed 8 shops × 25 products, build the web app
npm start            # http://localhost:3000
```

| Page | URL | Sign in with |
|---|---|---|
| Shop | http://localhost:3000/ | — |
| Seller | http://localhost:3000/seller | `seller1@market.test` … `seller8@market.test`, or create a new seller |
| Admin | http://localhost:3000/admin | `admin@market.test` (plus `ADMIN_PASSWORD` if you set one) |

Payments are simulated. The checkout page comes pre-filled with a test card that succeeds and shows the test card that is declined (both defined in `server/money.ts`). No real card numbers are used anywhere.

### Commands

| Command | What it does |
|---|---|
| `npm run setup` | Reset the database, seed demo data, build the frontend |
| `npm start` | Start the API and web app (2 worker processes; `WORKERS=n` to change) |
| `npm test` | Run all Playwright tests (separate `market_test` database, port 3100) |
| `npm run load` | 2,000-shopper load test; exits 1 if any target fails |
| `npm run db:migrate` | Runs on every deploy. Creates tables and demo data if the database is empty and keeps your data otherwise. Raising `DEMO_DATA_VERSION` in `server/db/seedData.ts` rebuilds the database once on the next deploy (**deletes all data**) |
| `npm run typecheck` | TypeScript check |

Load test settings (env vars): `SHOPPERS` (2000), `DURATION_S` (60), `RAMP_S` (10), `THINK_MIN_MS`/`THINK_MAX_MS` (500/1500), `HOT_STOCK` (40). The test fails if p95 ≥ 200 ms, any shopper never connects, network errors exceed 0.1% of requests, any 5xx occurs, stock goes negative, or the books don't reconcile.

## Deploy (Render, free)

`render.yaml` creates a web service and a Postgres database on Render's free plan, in the Singapore region.

1. Push the repo to GitHub (private is fine).
2. On render.com: **New → Blueprint**, then pick the repo.
3. Enter a strong `ADMIN_PASSWORD` when asked.
4. Click **Deploy Blueprint**. Every later `git push` to `main` redeploys automatically and keeps your data.

Free-plan limits: the server sleeps after 15 idle minutes, and the free database is deleted after 30 days unless upgraded.

## Project layout

```
server/            Fastify API
  db/schema.sql    tables, constraints, place_order() checkout function
  db/migrate.ts    safe-on-every-deploy database setup
  routes/          shopper.ts, seller.ts, admin.ts (reconcile + analytics), auth.ts
  cluster.ts       multi-process start
web/src/           React app: pages/Shopper.tsx, Seller.tsx, Admin.tsx, Login.tsx; ui.tsx (shared visuals)
loadgen/           run.ts (orchestrator + target checks), worker.ts (1 process = up to 1,000 shoppers)
tests/             Playwright: api/*.spec.ts, ui/*.spec.ts (desktop + mobile)
scripts/           screenshots.ts
docs/              README screenshots
render.yaml        Render deployment blueprint
```

## Known limitations and roadmap

- **Seller sign-in is email-only** (demo). Anyone can sign in as a demo seller. Real passwords or OAuth would come before real use.
- **Payments are simulated.** A real payment provider would replace `server/money.ts`.
- **Tests:** extend from 112 toward the brief's 500, covering search and pagination edge cases, seller and admin forms on mobile, error responses for every route, and accessibility.
- Product images, shopper order history, refunds (as reversing ledger entries), and scheduled clean-up of abandoned carts.
