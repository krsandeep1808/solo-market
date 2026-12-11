// Safe to run on every deploy: creates the schema and demo data only if the database is empty.
import { readFileSync } from 'node:fs';
import { pool } from './pool.ts';
import { seedDemoData } from './seedData.ts';

const { rows: [r] } = await pool.query(`SELECT to_regclass('public.products') AS t`);
if (r.t) {
  console.log('Database already set up — nothing to do.');
} else {
  console.log('Empty database — creating tables and demo data…');
  await pool.query(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  await seedDemoData(pool);
}
await pool.end();
