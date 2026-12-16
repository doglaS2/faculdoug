import { serveStatic } from '@hono/node-server/serve-static';
import { Hono, type MiddlewareHandler } from 'hono';
import { studentDispatch } from './dispatch';
import { appPageHandler, publicHeaders, serviceWorkerHandler } from './public-headers';
import { adminRoutes } from './routes/admin';
import { googleCallbackRoute } from './routes/google-callback';
import { healthRoutes } from './routes/health';
import { sessionRoutes } from './routes/session';
import { BODY_DEADLINE_MS, JSON_BODY_LIMIT, requestGuard } from './request-guard';
import { termsRoutes } from './routes/terms';
import { accessLog, errorForLog, securityMiddleware } from './security';
import type { ServerContext } from './server-context';

/** Nenhuma resposta da API vai para cache (design §5.3 da change harden-pentest-findings). */
const noStore: MiddlewareHandler = async (c, next) => {
  await next();
  if (!c.res.headers.has('cache-control')) c.res.headers.set('cache-control', 'no-store');
};

/** App raiz (design §7.1 da change add-multi-user-sessions): rotas globais, despacho das rotas de aluno e front estático. */
export function createApp(server: ServerContext, opts: { bodyDeadlineMs?: number } = {}): Hono {
  const app = new Hono();
  app.use('*', ...publicHeaders(server.config));
  app.use('*', accessLog(server.logger));
  app.use('/api/*', noStore);
  app.use('*', requestGuard({ jsonBodyLimit: JSON_BODY_LIMIT, bodyDeadlineMs: opts.bodyDeadlineMs ?? BODY_DEADLINE_MS }));
  app.use('*', securityMiddleware(server.config));

  app.route('/', healthRoutes);
  app.route('/', sessionRoutes(server));
  app.route('/', termsRoutes(server));
  app.route('/', googleCallbackRoute(server));
  app.route('/', adminRoutes(server));
  app.all('/api/*', studentDispatch(server));

  // Front estático, com fallback de SPA para index.html em todo GET fora de /api.
  const appPage = appPageHandler(server.config);
  app.get('/', appPage);
  app.get('/index.html', appPage);
  // Service worker do push (add-push-notifications §4.3): cabeçalhos próprios, antes do serveStatic.
  app.get('/sw.js', serviceWorkerHandler(server.config));
  // Nada de arquivos e pastas com ponto, como `.vite/manifest.json` (design §6.1 da change harden-pentest-findings).
  const dotSegment = (path: string) => path.split('/').some((s) => s.startsWith('.'));
  app.get('*', async (c, next) => {
    let decoded = c.req.path;
    try {
      decoded = decodeURIComponent(c.req.path);
    } catch {
      return c.text('Not Found', 404);
    }
    return dotSegment(c.req.path) || dotSegment(decoded) ? c.text('Not Found', 404) : next();
  });
  app.use('*', serveStatic({ root: server.config.webDist }));
  // Arquivo ausente em /assets/ não cai no fallback da SPA (design §6.2).
  app.get('/assets/*', (c) => c.text('Not Found', 404));
  app.get('*', appPage);

  app.onError((err, c) => {
    server.logger.error({ err: errorForLog(err) }, 'erro não tratado');
    return c.json({ error: 'internal' }, 500);
  });
  return app;
}
