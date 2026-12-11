import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { studentDispatch } from './dispatch';
import { adminRoutes } from './routes/admin';
import { googleCallbackRoute } from './routes/google-callback';
import { healthRoutes } from './routes/health';
import { sessionRoutes } from './routes/session';
import { termsRoutes } from './routes/terms';
import { accessLog, securityMiddleware } from './security';
import type { ServerContext } from './server-context';

/** App raiz (design §7.1 da change add-multi-user-sessions): rotas globais, despacho das rotas de aluno e front estático. */
export function createApp(server: ServerContext): Hono {
  const app = new Hono();
  app.use('*', accessLog(server.logger));
  app.use('*', securityMiddleware(server.config));

  app.route('/', healthRoutes);
  app.route('/', sessionRoutes(server));
  app.route('/', termsRoutes(server));
  app.route('/', googleCallbackRoute(server));
  app.route('/', adminRoutes(server));
  app.all('/api/*', studentDispatch(server));

  // Front estático, com fallback de SPA para index.html em todo GET fora de /api.
  app.use('*', serveStatic({ root: server.config.webDist }));
  app.get('*', (c) => c.html(readFileSync(join(server.config.webDist, 'index.html'), 'utf8')));

  app.onError((err, c) => {
    server.logger.error({ err: { name: err.name, message: err.message } }, 'erro não tratado');
    return c.json({ error: 'internal' }, 500);
  });
  return app;
}
