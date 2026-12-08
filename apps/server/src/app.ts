import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import type { AppContext } from './context';
import { healthRoutes } from './routes/health';
import { sessionRoutes } from './routes/session';
import { calendarRoutes } from './routes/calendar';
import { coursesRoutes } from './routes/courses';
import { dashboardRoutes } from './routes/dashboard';
import { notificationsRoutes } from './routes/notifications';
import { hoursRoutes } from './routes/hours';
import { academicRoutes } from './routes/academic';
import { linksRoutes } from './routes/links';
import { notesRoutes } from './routes/notes';
import { assignmentsRoutes } from './routes/assignments';
import { settingsRoutes } from './routes/settings';
import { syncRoutes } from './routes/sync';
import { googleRoutes } from './routes/google';
import { mailRoutes } from './routes/mail';
import { chatRoutes } from './routes/chat';
import { libraryRoutes } from './routes/library';
import { serverRoutes } from './routes/server';
import { accessLog, securityMiddleware } from './security';

export function createApp(ctx: AppContext): Hono {
  const app = new Hono();
  app.use('*', accessLog(ctx.logger));
  app.use('*', securityMiddleware(ctx.config));

  app.route('/', healthRoutes);
  app.route('/', sessionRoutes(ctx));
  app.route('/', syncRoutes(ctx));
  app.route('/', dashboardRoutes(ctx));
  app.route('/', coursesRoutes(ctx));
  app.route('/', calendarRoutes(ctx));
  app.route('/', notificationsRoutes(ctx));
  app.route('/', settingsRoutes(ctx));
  app.route('/', hoursRoutes(ctx));
  app.route('/', academicRoutes(ctx));
  app.route('/', linksRoutes(ctx));
  app.route('/', notesRoutes(ctx));
  app.route('/', assignmentsRoutes(ctx));
  app.route('/', googleRoutes(ctx));
  app.route('/', mailRoutes(ctx));
  app.route('/', chatRoutes(ctx));
  app.route('/', libraryRoutes(ctx));
  app.route('/', serverRoutes(ctx));
  app.all('/api/*', (c) => c.json({ error: 'not_found' }, 404));

  // Front estático, com fallback de SPA para index.html em todo GET fora de /api.
  app.use('*', serveStatic({ root: ctx.config.webDist }));
  app.get('*', (c) => c.html(readFileSync(join(ctx.config.webDist, 'index.html'), 'utf8')));

  app.onError((err, c) => {
    ctx.logger.error({ err: { name: err.name, message: err.message } }, 'erro não tratado');
    return c.json({ error: 'internal' }, 500);
  });
  return app;
}
