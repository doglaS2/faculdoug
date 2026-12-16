// Sessão do aluno (design §8 da change add-multi-user-sessions): login com termos e limite de tentativas, cookie
// `faculdoug_session`, "Sair" e "Sair e apagar dados". Rotas globais: ficam no app raiz, antes do despacho.
import { randomBytes } from 'node:crypto';
import {
  AuthError,
  HttpTransportError,
  PergamumApiError,
  PergamumAuthError,
  getMeta,
  setMeta,
  TERMS_VERSION,
  type AuthCode,
  type SessionCreated,
  type SessionResponse,
  type SourceLogin,
} from '@faculdoug/core';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { clientIp } from '../client-ip';
import { saveAuthProblem, signOutStudent } from '../context';
import { cookieHeader, readCookie, STUDENT_COOKIE } from '../cookies';
import { authenticateStudent, STUDENT_SESSION_TTL } from '../dispatch';
import { createAppSession, deleteAppSession, deleteUserAppSessions } from '../registry/app-sessions';
import { clearAttempts, releaseAttempts, reserveAttempts, TERMS_IP_ATTEMPT_LIMIT, termsIpKey } from '../registry/login-attempts';
import { acceptTerms, findUserByMatricula, insertUser, touchUser } from '../registry/users';
import type { ServerContext } from '../server-context';
import { deleteStudent } from '../students';
import { removeAllSubscriptions } from '../push/subscriptions';

const SessionBody = z.object({
  username: z.string().regex(/^\d{6,12}$/),
  password: z.string().min(1).max(200),
  acceptTerms: z.string().optional(),
});

/** Limites do login do aluno na janela de 900 s (design §8.4). */
export const MATRICULA_ATTEMPT_LIMIT = 5;
export const IP_ATTEMPT_LIMIT = 20;

const NO_PROBLEM = { moodle: null, guri: null } as const;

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

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** Teto do login no Meu Pergamum durante o login do app (design §16.2 da change add-push-notifications). */
export const PERGAMUM_LOGIN_TIMEOUT_MS = 5000;

type PergamumSignIn = { refresh: string } | { failure: number | string };

/** Login no Meu Pergamum com a mesma matrícula e senha, com teto de 5 s; nunca lança. Só o refresh token volta. */
function pergamumSignIn(server: ServerContext, username: string, password: string): Promise<PergamumSignIn> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<PergamumSignIn>((resolve) => {
    timer = setTimeout(() => resolve({ failure: 'timeout' }), PERGAMUM_LOGIN_TIMEOUT_MS);
  });
  const attempt = server
    .createPergamumAccountClient()
    .login(username, password)
    .then(
      (t): PergamumSignIn => ({ refresh: t.refreshToken }),
      (err: unknown): PergamumSignIn => ({
        failure: err instanceof PergamumAuthError || err instanceof PergamumApiError ? err.status : err instanceof HttpTransportError ? err.kind : 'error',
      }),
    );
  return Promise.race([attempt, timeout]).finally(() => clearTimeout(timer));
}

const isUniqueViolation = (err: unknown) => err instanceof Error && /UNIQUE/.test(err.message);

export function sessionRoutes(server: ServerContext) {
  const { registry, students, logger } = server;
  const expiredCookie = (c: Context) => cookieHeader(c, STUDENT_COOKIE, '', 0, server.config);

  return new Hono()
    .get('/api/session', async (c) => {
      const auth = await authenticateStudent(server, c);
      if (auth?.setCookie) c.header('set-cookie', auth.setCookie);
      if (auth === null) return c.json<SessionResponse>({ authenticated: false, termsVersion: TERMS_VERSION, authProblem: { ...NO_PROBLEM } });
      const { user } = auth;
      if (user.termsVersion !== TERMS_VERSION) {
        return c.json<SessionResponse>({
          authenticated: true,
          username: user.matricula,
          termsAccepted: false,
          termsVersion: TERMS_VERSION,
          authProblem: { ...NO_PROBLEM },
        });
      }
      const state = await students.withLock(user.id, async (ctx) =>
        ctx === null ? null : { firstName: await getMeta(ctx.db, 'first_name'), authProblem: ctx.authProblem },
      );
      if (state === null) return c.json<SessionResponse>({ authenticated: false, termsVersion: TERMS_VERSION, authProblem: { ...NO_PROBLEM } });
      return c.json<SessionResponse>({
        authenticated: true,
        username: user.matricula,
        ...(state.firstName ? { firstName: state.firstName } : {}),
        termsAccepted: true,
        termsVersion: TERMS_VERSION,
        authProblem: state.authProblem,
      });
    })
    .post('/api/session', async (c) => {
      const parsed = SessionBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
      const { username, password } = parsed.data;
      const wantsTerms = parsed.data.acceptTerms === TERMS_VERSION;

      const ip = clientIp(c, server.config.trustedProxyHops);

      // Termos antes de tudo: sem aceite, ninguém é contatado e nada é gravado além da vaga do balde dos termos por IP
      // (design §8.5 passo 2 da change add-multi-user-sessions e §4.2 da change harden-pentest-findings).
      const existing = await findUserByMatricula(registry, username);
      if ((existing === null || existing.termsVersion !== TERMS_VERSION) && !wantsTerms) {
        const termsIds = await reserveAttempts(registry, [{ kind: 'ip', key: termsIpKey(ip), limit: TERMS_IP_ATTEMPT_LIMIT }], nowSeconds());
        if (termsIds === null) {
          logger.info({ event: 'login_rate_limited' }, 'login bloqueado pelo limite de tentativas');
          return c.json({ error: 'too_many_attempts' }, 429);
        }
        return c.json({ error: 'terms_required', termsVersion: TERMS_VERSION }, 409);
      }

      const ids = await reserveAttempts(
        registry,
        [
          { kind: 'matricula', key: username, limit: MATRICULA_ATTEMPT_LIMIT },
          { kind: 'ip', key: ip, limit: IP_ATTEMPT_LIMIT },
        ],
        nowSeconds(),
      );
      if (ids === null) {
        logger.info({ event: 'login_rate_limited' }, 'login bloqueado pelo limite de tentativas');
        return c.json({ error: 'too_many_attempts' }, 429);
      }
      const ipReservation = ids[1]!;
      // `keep`: senha recusada, as reservas ficam; `settled`: já ajustadas no login aceito; `release`: qualquer outro desfecho.
      let reservations: 'keep' | 'settled' | 'release' = 'release';

      try {
        const moodle = server.createMoodleClient();
        const guri = server.createGuriClient();
        const [m, g] = await Promise.allSettled([moodle.login(username, password), guri.login(username, password)]);
        const mResult = classify(m);
        const gResult = classify(g);

        const cleanupOk = async () => {
          if (mResult === 'ok') await moodle.logout();
          if (gResult === 'ok') await guri.logout();
        };
        const reject = (reason: 'invalid_credentials' | 'captcha_required' | 'unipampa_unreachable') => {
          logger.info({ event: 'login_rejected', reason }, 'login recusado');
          return c.json({ error: reason }, reason === 'unipampa_unreachable' ? 502 : 401);
        };

        if (mResult === 'invalid_credentials') {
          await cleanupOk();
          reservations = 'keep';
          return reject('invalid_credentials');
        }
        if (mResult !== 'ok' && gResult !== 'ok') {
          if (gResult === 'invalid_credentials') {
            await cleanupOk();
            reservations = 'keep';
            return reject('invalid_credentials');
          }
          if (gResult === 'captcha_required') {
            await cleanupOk();
            return reject('captcha_required');
          }
          return reject('unipampa_unreachable');
        }

        // Login aceito: o Meu Pergamum entra com a mesma matrícula e senha (add-push-notifications §16.2), em paralelo ao
        // resto. O resultado nunca muda o aceite, e a senha não é usada depois disso.
        const pergamumLogin = pergamumSignIn(server, username, password);

        // Conta, nesta ordem fixa (design §8.5 passo 5.1).
        const now = nowSeconds();
        let user = existing;
        if (user === null) {
          try {
            await insertUser(registry, { id: randomBytes(16).toString('hex'), matricula: username, now });
          } catch (err) {
            // Outro login da mesma matrícula nova chegou junto: segue com a linha dele.
            if (!isUniqueViolation(err)) throw err;
          }
          user = await findUserByMatricula(registry, username);
          if (user === null) throw new Error('conta ausente depois do cadastro');
        }
        if (wantsTerms && user.termsVersion !== TERMS_VERSION) await acceptTerms(registry, user.id, TERMS_VERSION, now);
        await touchUser(registry, user.id, now);

        // Contexto aberto, troca dos clientes e sessão do app sob o lock do aluno: uma exclusão da conta (design §8.8)
        // não cai no meio e não deixa cookies da Unipampa num diretório já apagado.
        const userId = user.id;
        const opened = await students.withLock(userId, async (ctx) => {
          if (ctx === null) return null;
          await ctx.syncGate.lockAndWait();
          await ctx.google.scheduler.lockAndWait();
          try {
            ctx.moodle.forget();
            ctx.guri.forget();
            ctx.moodle = moodle;
            ctx.guri = guri;
            ctx.sessions.save({
              username,
              moodle: mResult === 'ok' ? await moodle.http.exportCookies() : null,
              guri: gResult === 'ok' ? await guri.http.exportCookies() : null,
              savedAt: nowSeconds(),
            });
            await setMeta(ctx.db, 'username', username);
            ctx.authProblem = { moodle: problemFor(mResult), guri: problemFor(gResult) };
            await saveAuthProblem(ctx);
          } finally {
            ctx.syncGate.unlock();
            ctx.google.scheduler.unlock();
          }
          // Só o refresh token vai para o cofre; a trava espera no máximo 5 s (leitura ou renovação em curso).
          const pergamum = await pergamumLogin;
          if (!('refresh' in pergamum)) {
            logger.warn({ event: 'pergamum_login_failed', status: pergamum.failure }, 'login da biblioteca falhou');
          } else {
            // Nunca muda o aceite do login: falha ao gravar no cofre só vira log.
            const stored = await ctx.pergamumLoans.storeLoginToken(pergamum.refresh, nowSeconds()).catch(() => 'error' as const);
            if (stored !== true) logger.warn({ event: 'pergamum_login_failed', status: stored === false ? 'timeout' : 'error' }, 'login da biblioteca falhou');
          }
          const previousToken = readCookie(c, STUDENT_COOKIE);
          if (previousToken) await deleteAppSession(registry, previousToken);
          const token = await createAppSession(registry, { userId }, nowSeconds(), STUDENT_SESSION_TTL);
          await clearAttempts(registry, 'matricula', username);
          await releaseAttempts(registry, [ipReservation]);
          reservations = 'settled';
          await students.startIfAllowed(ctx);
          ctx.scheduler.trigger('session');
          return { token, firstName: await getMeta(ctx.db, 'first_name') };
        });
        if (opened === null) {
          // Conta excluída no meio do login.
          await cleanupOk();
          return c.json({ error: 'not_authenticated' }, 401);
        }
        logger.info({ event: 'login_accepted', moodle: mResult, guri: gResult }, 'login aceito');

        c.header('set-cookie', cookieHeader(c, STUDENT_COOKIE, opened.token, STUDENT_SESSION_TTL, server.config));
        return c.json<SessionCreated>({
          authenticated: true,
          firstName: opened.firstName,
          sources: { moodle: mResult, guri: gResult },
        });
      } finally {
        if (reservations === 'release') await releaseAttempts(registry, ids);
      }
    })
    .post('/api/session/logout', async (c) => {
      const auth = await authenticateStudent(server, c);
      if (auth === null) return c.json({ error: 'not_authenticated' }, 401);
      // `withLock` abre o contexto: o logout funciona com termos desatualizados.
      await students.withLock(auth.user.id, async (ctx) => {
        if (ctx) await signOutStudent(ctx);
      });
      const token = readCookie(c, STUDENT_COOKIE);
      if (token) await deleteAppSession(registry, token);
      logger.info({ event: 'session_ended' }, 'sessões encerradas');
      c.header('set-cookie', expiredCookie(c));
      return c.body(null, 204);
    })
    .post('/api/session/logout-all', async (c) => {
      const auth = await authenticateStudent(server, c);
      if (auth === null) return c.json({ error: 'not_authenticated' }, 401);
      await students.withLock(auth.user.id, async (ctx) => {
        if (ctx) await signOutStudent(ctx);
      });
      await deleteUserAppSessions(registry, auth.user.id);
      // Todos os aparelhos param de receber push (add-push-notifications §4.2), antes de responder.
      await removeAllSubscriptions(registry, auth.user.id);
      await server.push?.refreshActive(auth.user.id);
      logger.info({ event: 'sessions_ended_all' }, 'todas as sessões do app encerradas');
      c.header('set-cookie', expiredCookie(c));
      return c.body(null, 204);
    })
    .delete('/api/session', async (c) => {
      const auth = await authenticateStudent(server, c);
      if (auth === null) return c.json({ error: 'not_authenticated' }, 401);
      await deleteStudent(server, auth.user.id, 'self');
      c.header('set-cookie', expiredCookie(c));
      return c.body(null, 204);
    });
}
