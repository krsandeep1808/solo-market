// One load-generator process: runs N simulated shoppers (the task allows at most 1,000
// connections per process). Like a browser tab, each shopper opens ONE keep-alive
// connection when it arrives and reuses it, so connections open gradually during the
// ramp-up instead of in bursts (Windows refuses bursts of new connections).
import { Client } from 'undici';
import { TEST_CARD_OK } from '../server/money.ts';

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';
const SHOPPERS = Number(process.env.SHOPPERS ?? 1000);
const MAX_CONNECTIONS = Math.min(Number(process.env.MAX_CONNECTIONS ?? 1000), 1000);
const DURATION_MS = Number(process.env.DURATION_S ?? 60) * 1000;
const THINK_MIN = Number(process.env.THINK_MIN_MS ?? 500);
const THINK_MAX = Number(process.env.THINK_MAX_MS ?? 1500);
const HOT_PRODUCT = Number(process.env.HOT_PRODUCT ?? 1);
const WORKER_ID = process.env.WORKER_ID ?? '0';
const RAMP_MS = Number(process.env.RAMP_S ?? 10) * 1000;
let lostShoppers = 0;

if (SHOPPERS > MAX_CONNECTIONS) throw new Error(`At most ${MAX_CONNECTIONS} shoppers per process`);
let connectRetries = 0;
const latencies: number[] = [];
const byRoute: Record<string, number[]> = {};
const status: Record<string, number> = {};
let orders = 0, soldOut = 0, errors = 0;
const errorCodes: Record<string, number> = {};
const words = ['mug', 'candle', 'lamp', 'scarf', 'notebook', 'soap', 'vintage', 'handmade', 'poster', 'cozy'];
const rand = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const end = Date.now() + DURATION_MS;

async function call(conn: Client, method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown, retry = true): Promise<{ code: number; data: any }> {
  const t0 = performance.now();
  try {
    const res = await conn.request({
      method, path, headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.body.json().catch(() => ({}));
    const ms = performance.now() - t0;
    latencies.push(ms);
    const route = `${method} ${path.replace(/\?.*/, '').replace(/[0-9a-f-]{36}|\d+/g, ':id')}`;
    (byRoute[route] ??= []).push(ms);
    status[res.statusCode] = (status[res.statusCode] ?? 0) + 1;
    return { code: res.statusCode, data: data as any };
  } catch (e: any) {
    const code = e?.code ?? e?.cause?.code ?? e?.name ?? 'unknown';
    // A refused connect never reached the server, so nothing ran twice: retry it once,
    // like a browser does. Retries are reported separately; only final failures are errors.
    if (code === 'ECONNREFUSED' && retry) {
      connectRetries++;
      await sleep(rand(100, 400));
      return call(conn, method, path, body, false);
    }
    errors++;
    errorCodes[code] = (errorCodes[code] ?? 0) + 1;
    return { code: 0, data: {} as any };
  }
}

async function shopper() {
  await sleep(Math.random() * RAMP_MS); // shoppers arrive spread over the ramp-up period
  const conn = new Client(BASE, { pipelining: 1, keepAliveTimeout: 120_000, keepAliveMaxTimeout: 120_000 });
  try { await runShopper(conn); } finally { await conn.close().catch(() => {}); }
}

async function runShopper(conn: Client) {
  // Like a browser, retry if the first connection fails, so one refused connect doesn't
  // silently remove a shopper from the test. Every failure is still counted.
  let cartId: string | undefined;
  for (let attempt = 0; attempt < 5 && !cartId && Date.now() < end; attempt++) {
    cartId = (await call(conn, 'POST', '/api/carts')).data.id;
    if (!cartId) await sleep(500 * (attempt + 1));
  }
  if (!cartId) { lostShoppers++; return; }
  while (Date.now() < end) {
    const q = Math.random() < 0.5 ? words[rand(0, words.length - 1)] : '';
    const list = await call(conn, 'GET', `/api/products?limit=24${q ? `&q=${q}` : ''}`);
    await sleep(rand(THINK_MIN, THINK_MAX));
    const pick = Math.random() < 0.2 || !list.data.length ? HOT_PRODUCT : list.data[rand(0, list.data.length - 1)].id;
    await call(conn, 'GET', `/api/products/${pick}`);
    await sleep(rand(THINK_MIN, THINK_MAX));
    const add = await call(conn, 'PUT', `/api/carts/${cartId}/items`, { productId: pick, qty: rand(1, 2) });
    if (add.code !== 200) { if (add.code === 409) soldOut++; continue; } // don't check out a cart that didn't update
    await sleep(rand(THINK_MIN, THINK_MAX));
    if (Math.random() < 0.6) {
      const r = await call(conn, 'POST', '/api/checkout', {
        cartId, email: `shopper${WORKER_ID}@load.test`, card: TEST_CARD_OK, idempotencyKey: crypto.randomUUID() });
      if (r.code === 201) orders++;
      else if (r.code === 409) { soldOut++; await call(conn, 'PUT', `/api/carts/${cartId}/items`, { productId: pick, qty: 0 }); }
      await sleep(rand(THINK_MIN, THINK_MAX));
    }
  }
}

await Promise.all(Array.from({ length: SHOPPERS }, shopper));
process.send!({ latencies, byRoute, status, orders, soldOut, errors, errorCodes, lostShoppers, connectRetries });
