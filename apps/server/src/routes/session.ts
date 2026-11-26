import { AuthError, HttpTransportError, getMeta, setMeta } from '@faculdoug/core';
import { Hono } from 'hono';
import { z } from 'zod';
import { saveAuthProblem, wipeData, type AppContext } from '../context';

const SessionBody = z.object({
  username: z.string().regex(/^\d{6,12}$/),
  password: z.string().min(1).max(200),
});

export function sessionRoutes(ctx: AppContext) {
  return new Hono()
    .get('/api/session', async (c) => {
      const cred = ctx.credentials.load();
      const firstName = await getMeta(ctx.db, 'first_name');
      return c.json({
        authenticated: cred !== null,
        ...(cred ? { username: cred.username } : {}),
        ...(cred && firstName ? { firstName } : {}),
        keyring: ctx.credentials.keyring,
        authProblem: ctx.authProblem,
      });
    })
    .post('/api/session', async (c) => {
      const parsed = SessionBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
      const { username, password } = parsed.data;

      const moodle = ctx.createMoodleClient();
      try {
        await moodle.login(username, password);
      } catch (err) {
        if (err instanceof AuthError && err.code === 'invalid_credentials') {
          return c.json({ error: 'invalid_credentials' }, 401);
        }
        if (err instanceof AuthError && err.code === 'login_unexpected') {
          return c.json({ error: 'moodle_unexpected' }, 502);
        }
        if (err instanceof HttpTransportError) return c.json({ error: 'moodle_unreachable' }, 502);
        throw err;
      }

      const previous = await getMeta(ctx.db, 'username');
      if (previous !== null && previous !== username) await wipeData(ctx);

      // Aborta e espera uma sincronização em curso com a credencial antiga: ela não pode regravar a
      // pausa depois deste login. A execução nova é disparada logo abaixo.
      await ctx.syncGate.lockAndWait();
      try {
        const before = ctx.credentials.load();
        // Senha nova: a sessão do GURI em memória é da credencial antiga; a próxima execução refaz o login.
        if (!before || before.username !== username || before.password !== password) ctx.guri.forget();
        ctx.credentials.save({ username, password });
        ctx.moodle = moodle;
        await setMeta(ctx.db, 'username', username);
        ctx.authProblem = {
          moodle: null,
          guri: ctx.authProblem.guri === 'invalid_credentials' ? null : ctx.authProblem.guri,
        };
        await saveAuthProblem(ctx);
      } finally {
        ctx.syncGate.unlock();
      }
      ctx.logger.info({ event: 'session_created' }, 'login no Moodle aceito');
      // Login aceito encerra a pausa do Moodle e dispara uma execução imediata (design.md §6.11).
      ctx.scheduler.trigger('session');
      return c.json({ authenticated: true, firstName: await getMeta(ctx.db, 'first_name') });
    })
    .delete('/api/session', async (c) => {
      await wipeData(ctx);
      ctx.logger.info({ event: 'session_deleted' }, 'dados apagados');
      return c.body(null, 204);
    });
}
