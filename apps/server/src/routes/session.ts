import {
  AuthError,
  HttpTransportError,
  getMeta,
  setMeta,
  type AuthCode,
  type SessionCreated,
  type SessionResponse,
  type SourceLogin,
} from '@faculdoug/core';
import { Hono } from 'hono';
import { z } from 'zod';
import { saveAuthProblem, wipeData, type AppContext } from '../context';

const SessionBody = z.object({
  username: z.string().regex(/^\d{6,12}$/),
  password: z.string().min(1).max(200),
});

function classify(r: PromiseSettledResult<unknown>): SourceLogin {
  if (r.status === 'fulfilled') return 'ok';
  const err: unknown = r.reason;
  if (err instanceof AuthError && err.code === 'invalid_credentials') return 'invalid_credentials';
  if (err instanceof AuthError && err.code === 'captcha_required') return 'captcha_required';
  if (err instanceof AuthError && err.code === 'login_unexpected') return 'unavailable';
  if (err instanceof HttpTransportError) return 'unavailable';
  throw err;
}

function problemFor(result: SourceLogin): AuthCode | null {
  if (result === 'ok') return null;
  if (result === 'unavailable') return 'session_expired';
  return result;
}

export function sessionRoutes(ctx: AppContext) {
  return new Hono()
    .get('/api/session', async (c) => {
      const saved = ctx.sessions.load();
      const username = await getMeta(ctx.db, 'username');
      const firstName = await getMeta(ctx.db, 'first_name');
      const authenticated = saved !== null && username !== null;
      return c.json<SessionResponse>({
        authenticated,
        ...(authenticated ? { username } : {}),
        ...(authenticated && firstName ? { firstName } : {}),
        authProblem: ctx.authProblem,
      });
    })
    .post('/api/session', async (c) => {
      const parsed = SessionBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
      const { username, password } = parsed.data;

      const moodle = ctx.createMoodleClient();
      const guri = ctx.createGuriClient();
      const [m, g] = await Promise.allSettled([moodle.login(username, password), guri.login(username, password)]);
      const mResult = classify(m);
      const gResult = classify(g);

      const cleanupOk = async () => {
        if (mResult === 'ok') await moodle.logout();
        if (gResult === 'ok') await guri.logout();
      };

      if (mResult === 'invalid_credentials') {
        await cleanupOk();
        return c.json({ error: 'invalid_credentials' }, 401);
      }
      if (mResult !== 'ok' && gResult !== 'ok') {
        if (gResult === 'invalid_credentials') {
          await cleanupOk();
          return c.json({ error: 'invalid_credentials' }, 401);
        }
        if (gResult === 'captcha_required') {
          await cleanupOk();
          return c.json({ error: 'captcha_required' }, 401);
        }
        return c.json({ error: 'unipampa_unreachable' }, 502);
      }

      const previous = await getMeta(ctx.db, 'username');
      if (previous !== null && previous !== username) await wipeData(ctx);

      await ctx.syncGate.lockAndWait();
      try {
        ctx.moodle.forget();
        ctx.guri.forget();
        ctx.moodle = moodle;
        ctx.guri = guri;
        ctx.sessions.save({
          username,
          moodle: mResult === 'ok' ? await moodle.http.exportCookies() : null,
          guri: gResult === 'ok' ? await guri.http.exportCookies() : null,
          savedAt: Math.floor(Date.now() / 1000),
        });
        await setMeta(ctx.db, 'username', username);
        ctx.authProblem = { moodle: problemFor(mResult), guri: problemFor(gResult) };
        await saveAuthProblem(ctx);
      } finally {
        ctx.syncGate.unlock();
      }

      ctx.logger.info({ event: 'session_created', moodle: mResult, guri: gResult }, 'login aceito');
      ctx.scheduler.trigger('session');
      return c.json<SessionCreated>({
        authenticated: true,
        firstName: await getMeta(ctx.db, 'first_name'),
        sources: { moodle: mResult, guri: gResult },
      });
    })
    .post('/api/session/logout', async (c) => {
      await ctx.syncGate.lockAndWait();
      try {
        if (ctx.sessions.load() !== null) await Promise.all([ctx.moodle.logout(), ctx.guri.logout()]);
        ctx.sessions.clear();
        ctx.authProblem = { moodle: 'session_expired', guri: 'session_expired' };
        await saveAuthProblem(ctx);
      } finally {
        ctx.syncGate.unlock();
      }
      ctx.logger.info({ event: 'session_ended' }, 'sessões encerradas');
      return c.body(null, 204);
    })
    .delete('/api/session', async (c) => {
      await wipeData(ctx);
      ctx.logger.info({ event: 'session_deleted' }, 'dados apagados');
      return c.body(null, 204);
    });
}
