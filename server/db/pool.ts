import pg from 'pg';

// BIGINT columns come back as strings by default; our sums fit safely in JS numbers.
pg.types.setTypeParser(20, (v) => Number(v));
pg.types.setTypeParser(1700, (v) => Number(v));
const parseTextArray = pg.types.getTypeParser(1009 as any); // text[] parser, reused for bigint[]
pg.types.setTypeParser(1016 as any, (v) => (parseTextArray(v) as string[]).map(Number));

// Hosted databases reached over the internet need TLS: set PGSSL=1.
const ssl = process.env.PGSSL === '1' ? { rejectUnauthorized: false } : undefined;

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? 'postgres://market:market@localhost:5432/market',
  max: Number(process.env.PG_POOL_MAX ?? 40),
  ssl,
});

// Second, smaller pool for low-value writes (carts, analytics events). Its sessions skip
// waiting for the disk flush on commit, so a crash could lose the last few cart edits —
// never an order, payment or payout, which always go through the durable `pool`.
export const fastPool = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? 'postgres://market:market@localhost:5432/market',
  max: Number(process.env.PG_FAST_POOL_MAX ?? 10),
  options: '-c synchronous_commit=off',
  ssl,
});

export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
