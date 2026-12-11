import type { FastifyInstance } from 'fastify';
import { pool } from '../db/pool.ts';
import { timingSafeEqual } from 'node:crypto';
import { loadUser } from '../auth.ts';

// When ADMIN_PASSWORD is set (always, on a public deploy), admin sign-in needs it.
function adminPasswordOk(given: unknown) {
  const want = process.env.ADMIN_PASSWORD;
  if (!want) return true;
  const a = Buffer.from(String(given ?? '')), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function authRoutes(app: FastifyInstance) {
  app.post<{ Body: { email: string; name?: string; role?: 'shopper' | 'seller' } }>('/api/auth/signup', async (req, reply) => {
    const email = req.body?.email?.trim().toLowerCase();
    const role = req.body?.role ?? 'shopper';
    if (!email || !/^\S+@\S+\.\S+$/.test(email) || !['shopper', 'seller'].includes(role))
      return reply.code(400).send({ error: 'bad_request' });
    const { rows: [u] } = await pool.query(
      `INSERT INTO users (email, name, role) VALUES ($1, $2, $3) ON CONFLICT (email) DO NOTHING RETURNING *`,
      [email, req.body.name?.trim() || email.split('@')[0], role]);
    if (!u) return reply.code(409).send({ error: 'email_taken' });
    const { rows: [s] } = await pool.query('INSERT INTO sessions (user_id) VALUES ($1) RETURNING token', [u.id]);
    return reply.code(201).send({ token: s.token, user: u });
  });

  app.post<{ Body: { email: string; password?: string } }>('/api/auth/login', async (req, reply) => {
    const { rows: [u] } = await pool.query('SELECT * FROM users WHERE email = $1', [req.body?.email?.trim().toLowerCase()]);
    if (!u) return reply.code(404).send({ error: 'no_such_user' });
    if (u.role === 'admin' && !adminPasswordOk(req.body?.password)) return reply.code(401).send({ error: 'wrong_password' });
    const { rows: [s] } = await pool.query('INSERT INTO sessions (user_id) VALUES ($1) RETURNING token', [u.id]);
    return { token: s.token, user: u };
  });

  // Lets the sign-in page know whether to show a password box.
  app.get('/api/auth/config', async () => ({ adminPasswordRequired: !!process.env.ADMIN_PASSWORD }));

  app.get('/api/auth/me', async (req, reply) => {
    await loadUser(req);
    if (!req.user) return reply.code(401).send({ error: 'not_signed_in' });
    return req.user;
  });
}
