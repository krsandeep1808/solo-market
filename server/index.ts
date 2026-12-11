import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { authRoutes } from './routes/auth.ts';
import { shopperRoutes } from './routes/shopper.ts';
import { sellerRoutes } from './routes/seller.ts';
import { adminRoutes } from './routes/admin.ts';

export async function buildApp() {
  const app = Fastify({ logger: process.env.LOG === '1' });
  app.get('/api/health', async () => ({ ok: true }));
  await app.register(authRoutes);
  await app.register(shopperRoutes);
  await app.register(sellerRoutes);
  await app.register(adminRoutes);

  const dist = fileURLToPath(new URL('../web/dist', import.meta.url));
  if (existsSync(dist)) {
    await app.register(fastifyStatic, { root: dist });
    // Single-page app: unknown non-API paths return index.html.
    app.setNotFoundHandler((req, reply) =>
      req.url.startsWith('/api/') ? reply.code(404).send({ error: 'not_found' }) : reply.sendFile('index.html'));
  }
  return app;
}

const app = await buildApp();
const port = Number(process.env.PORT ?? 3000);
// Large accept queue so a burst of new shopper connections isn't refused (matters on Windows).
await app.listen({ port, host: '0.0.0.0', backlog: 4096 });
console.log(`Marketplace running on http://localhost:${port}`);
