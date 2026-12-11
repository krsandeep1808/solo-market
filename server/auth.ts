import type { FastifyRequest, FastifyReply } from 'fastify';
import { pool } from './db/pool.ts';

export type Role = 'shopper' | 'seller' | 'admin';
export interface User { id: number; email: string; name: string; role: Role }

declare module 'fastify' {
  interface FastifyRequest { user?: User }
}

// Demo auth: passwordless sign-in by email, bearer token stored in `sessions`.
// Replace with real passwords/OAuth before any real launch.
export async function loadUser(req: FastifyRequest) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return;
  const { rows } = await pool.query(
    `SELECT u.id, u.email, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = $1`,
    [header.slice(7)]);
  if (rows[0]) req.user = rows[0];
}

export function requireRole(...roles: Role[]) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    await loadUser(req);
    if (!req.user) return reply.code(401).send({ error: 'not_signed_in' });
    if (!roles.includes(req.user.role)) return reply.code(403).send({ error: 'forbidden' });
  };
}
