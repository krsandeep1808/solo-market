// Production-style start: one API process per worker, sharing port 3000.
// Keep WORKERS × (PG_POOL_MAX + PG_FAST_POOL_MAX) below Postgres max_connections (default 100).
import cluster from 'node:cluster';
import os from 'node:os';

const workers = Number(process.env.WORKERS ?? Math.min(2, os.availableParallelism()));

if (cluster.isPrimary) {
  process.env.PG_POOL_MAX ??= String(Math.floor(64 / workers));
  process.env.PG_FAST_POOL_MAX ??= String(Math.floor(24 / workers));
  for (let i = 0; i < workers; i++) cluster.fork();
  cluster.on('exit', (w, code) => { if (code !== 0) { console.error(`worker ${w.process.pid} died, restarting`); cluster.fork(); } });
  console.log(`Primary ${process.pid}: started ${workers} API workers`);
} else {
  await import('./index.ts');
}
