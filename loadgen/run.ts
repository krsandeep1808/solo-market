// Load test orchestrator.
// Spawns ceil(SHOPPERS / 1000) generator processes (≤1,000 connections each), sets up a
// "limited drop" product with tiny stock to force contention, pays sellers out mid-run,
// then checks p95 latency, oversell and reconciliation. Exits non-zero if any target fails.
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';
const SHOPPERS = Number(process.env.SHOPPERS ?? 2000);
const PER_PROCESS = 1000;
const HOT_PRODUCT = Number(process.env.HOT_PRODUCT ?? 1);
const HOT_STOCK = Number(process.env.HOT_STOCK ?? 40);
const P95_TARGET = Number(process.env.P95_TARGET_MS ?? 200);
const DURATION_S = Number(process.env.DURATION_S ?? 60);

async function j(path: string, init: { method?: string; body?: unknown; token?: string } = {}) {
  const res = await fetch(BASE + path, {
    method: init.method ?? 'GET',
    headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.token ? { authorization: `Bearer ${init.token}` } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  return { code: res.status, data: (await res.json().catch(() => ({}))) as any };
}
const login = async (email: string) =>
  (await j('/api/auth/login', { method: 'POST', body: { email, password: process.env.ADMIN_PASSWORD } })).data.token as string;

const admin = await login('admin@market.test');
const sellers = await Promise.all(Array.from({ length: 8 }, (_, i) => login(`seller${i + 1}@market.test`)));

// Make the hot product scarce: its seller (seller1 owns product 1 in the seed) trims stock to HOT_STOCK.
const hot = (await j(`/api/products/${HOT_PRODUCT}`)).data;
const ownerToken = sellers[0];
await j(`/api/seller/products/${HOT_PRODUCT}`, { method: 'PATCH', token: ownerToken, body: { addStock: HOT_STOCK - hot.stock } });
console.log(`Hot product #${HOT_PRODUCT} stock set to ${HOT_STOCK}. Starting ${SHOPPERS} shoppers for ${DURATION_S}s…`);

const procs = Math.ceil(SHOPPERS / PER_PROCESS);
const resultsP = Promise.all(Array.from({ length: procs }, (_, k) => new Promise<any>((resolve, reject) => {
  const shoppers = Math.min(PER_PROCESS, SHOPPERS - k * PER_PROCESS);
  const child = fork(fileURLToPath(new URL('./worker.ts', import.meta.url)), {
    execArgv: ['--import', 'tsx'],
    env: { ...process.env, SHOPPERS: String(shoppers), MAX_CONNECTIONS: String(PER_PROCESS), WORKER_ID: String(k),
           HOT_PRODUCT: String(HOT_PRODUCT), DURATION_S: String(DURATION_S) },
  });
  child.on('message', resolve);
  child.on('exit', (code) => code !== 0 && reject(new Error(`generator ${k} exited ${code}`)));
})));

// Mid-run payouts, racing the shoppers.
const midPayouts = new Promise((r) => setTimeout(r, (DURATION_S * 1000) / 2))
  .then(() => Promise.all(sellers.map((t) => j('/api/seller/payouts', { method: 'POST', token: t }))));
const [results] = await Promise.all([resultsP, midPayouts]);

const all: number[] = results.flatMap((r) => r.latencies).sort((a, b) => a - b);
const pct = (p: number) => all[Math.min(all.length - 1, Math.floor((p / 100) * all.length))] ?? NaN;
const status: Record<string, number> = {};
for (const r of results) for (const [k, v] of Object.entries(r.status as Record<string, number>)) status[k] = (status[k] ?? 0) + v;
const orders = results.reduce((s, r) => s + r.orders, 0);
const errors = results.reduce((s, r) => s + r.errors, 0);
const lostShoppers = results.reduce((s, r) => s + r.lostShoppers, 0);
const connectRetries = results.reduce((s, r) => s + r.connectRetries, 0);
const errorCodes: Record<string, number> = {};
for (const r of results) for (const [k, v] of Object.entries(r.errorCodes as Record<string, number>)) errorCodes[k] = (errorCodes[k] ?? 0) + v;

// Final payouts, then the books.
await Promise.all(sellers.map((t) => j('/api/seller/payouts', { method: 'POST', token: t })));
const rec = (await j('/api/admin/reconcile', { token: admin })).data;
const hotAfter = (await j(`/api/products/${HOT_PRODUCT}`)).data;

const p95 = pct(95);
const routes: Record<string, number[]> = {};
for (const r of results) for (const [k, v] of Object.entries(r.byRoute as Record<string, number[]>)) (routes[k] ??= []).push(...v);
const by_route = Object.fromEntries(Object.entries(routes).map(([k, v]) => {
  v.sort((a, b) => a - b);
  return [k, { n: v.length, p50: +v[Math.floor(v.length * 0.5)].toFixed(1), p95: +v[Math.floor(v.length * 0.95)].toFixed(1) }];
}));
const report = {
  shoppers: SHOPPERS, generator_processes: procs, max_connections_per_process: PER_PROCESS,
  requests: all.length, rps: Math.round(all.length / DURATION_S), network_errors: errors, network_error_types: errorCodes, refused_connects_retried: connectRetries,
  shoppers_who_never_connected: lostShoppers, status_codes: status,
  latency_ms: { p50: +pct(50).toFixed(1), p95: +p95.toFixed(1), p99: +pct(99).toFixed(1), max: +all[all.length - 1].toFixed(1) },
  by_route,
  orders_placed: orders, hot_product: { start_stock: HOT_STOCK, end_stock: hotAfter.stock },
  reconcile: rec.checks, totals: rec.totals,
};
console.log(JSON.stringify(report, null, 2));

const pass = { p95_under_target: p95 < P95_TARGET, all_shoppers_active: lostShoppers === 0,
               network_errors_under_0_1_percent: errors <= all.length * 0.001, books_reconcile: rec.ok,
               no_5xx: !Object.keys(status).some((c) => c.startsWith('5')), hot_stock_not_negative: hotAfter.stock >= 0 };
console.log('\nTARGETS', pass);
process.exit(Object.values(pass).every(Boolean) ? 0 : 1);
