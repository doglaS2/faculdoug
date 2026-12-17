// App Hono de um aluno (design §7.2 da change add-multi-user-sessions): as rotas de aluno sobre o contexto dele. Não lê
// cookie e não acessa o registro: essa é a fronteira de isolamento.
import { Hono } from 'hono';
import type { AppContext } from './context';
import { academicRoutes } from './routes/academic';
import { assignmentsRoutes } from './routes/assignments';
import { boardRoutes } from './routes/board';
import { calendarRoutes } from './routes/calendar';
import { chatRoutes } from './routes/chat';
import { coursesRoutes } from './routes/courses';
import { dashboardRoutes } from './routes/dashboard';
import { googleRoutes } from './routes/google';
import { hoursRoutes } from './routes/hours';
import { libraryRoutes } from './routes/library';
import { linksRoutes } from './routes/links';
import { mailRoutes } from './routes/mail';
import { notesRoutes } from './routes/notes';
import { notificationsRoutes } from './routes/notifications';
import { pushRoutes } from './routes/push';
import { syncRoutes } from './routes/sync';
import { errorForLog } from './security';

export function createStudentApp(ctx: AppContext): Hono {
  const app = new Hono();
  app.route('/', syncRoutes(ctx));
  app.route('/', dashboardRoutes(ctx));
  app.route('/', coursesRoutes(ctx));
  app.route('/', calendarRoutes(ctx));
  app.route('/', notificationsRoutes(ctx));
  app.route('/', hoursRoutes(ctx));
  app.route('/', academicRoutes(ctx));
  app.route('/', linksRoutes(ctx));
  app.route('/', notesRoutes(ctx));
  app.route('/', boardRoutes(ctx));
  app.route('/', assignmentsRoutes(ctx));
  app.route('/', googleRoutes(ctx));
  app.route('/', mailRoutes(ctx));
  app.route('/', chatRoutes(ctx));
  app.route('/', libraryRoutes(ctx));
  app.route('/', pushRoutes(ctx));
  app.all('/api/*', (c) => c.json({ error: 'not_found' }, 404));
  app.onError((err, c) => {
    ctx.logger.error({ err: errorForLog(err) }, 'erro não tratado');
    return c.json({ error: 'internal' }, 500);
  });
  return app;
}
