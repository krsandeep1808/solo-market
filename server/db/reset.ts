import { readFileSync } from 'node:fs';
import { pool } from './pool.ts';

const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
await pool.query(schema);
console.log('Database reset.');
await pool.end();
