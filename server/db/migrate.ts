// Runs on every deploy (see render.yaml).
//  - Empty database            -> create tables + demo data.
//  - Older demo data version   -> rebuild ONCE with the new demo data (deletes existing data).
//  - Up to date                -> do nothing; your data is kept.
import { readFileSync } from 'node:fs';
import { pool } from './pool.ts';
import { DEMO_DATA_VERSION, seedDemoData } from './seedData.ts';

const TABLES = ['events', 'ledger_entries', 'payouts', 'order_items', 'orders', 'cart_items', 'carts',
                'products', 'shops', 'sessions', 'users', 'app_meta'];

async function currentVersion(): Promise<number | null> {
  const { rows: [r] } = await pool.query(`SELECT to_regclass('public.products') AS products, to_regclass('public.app_meta') AS meta`);
  if (!r.products) return null;               // nothing set up yet
  if (!r.meta) return 1;                       // set up before versions existed
  const { rows } = await pool.query(`SELECT value FROM app_meta WHERE key = 'demo_data_version'`);
  return Number(rows[0]?.value ?? 1);
}

const version = await currentVersion();
if (version !== null && version >= DEMO_DATA_VERSION) {
  console.log(`Database up to date (demo data v${version}) — nothing to do.`);
} else {
  if (version === null) console.log('Empty database — creating tables and demo data…');
  else console.log(`Demo data v${version} is older than v${DEMO_DATA_VERSION} — rebuilding the database (existing data is deleted)…`);
  await pool.query(`DROP TABLE IF EXISTS ${TABLES.join(', ')} CASCADE`);
  await pool.query('DROP FUNCTION IF EXISTS place_order(UUID, TEXT, TEXT, TEXT, BIGINT, INT)');
  await pool.query(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  await seedDemoData(pool);
}
await pool.end();
