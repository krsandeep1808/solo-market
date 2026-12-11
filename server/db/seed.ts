import { pool } from './pool.ts';
import { seedDemoData } from './seedData.ts';

await seedDemoData(pool);
await pool.end();
