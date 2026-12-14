// Despacho das rotas de aluno (design §7.3 e §8.1 da change add-multi-user-sessions): o cookie do aluno escolhe o app
// Hono daquele aluno. O app de aluno não lê cookie e não acessa o registro.
import { TERMS_VERSION } from '@faculdoug/core';
import type { Context, MiddlewareHandler } from 'hono';
import { cookieHeader, readCookie, STUDENT_COOKIE } from './cookies';
import { deleteAppSessionByHash, findAppSession, renewAppSession } from './registry/app-sessions';
import { findUserById, touchUser, type UserRow } from './registry/users';
import { isUploadRoute, releaseBodyDeadline } from './request-guard';
import { createRequestLimiter, STUDENT_REQUEST_CAPACITY, STUDENT_REQUEST_REFILL_PER_SECOND } from './request-limit';
import type { ServerContext } from './server-context';
import { NotAuthenticated } from './students';

/** Validade da sessão do aluno: 30 dias, renovada no uso. */
export const STUDENT_SESSION_TTL = 2_592_000;
/** Vida máxima da sessão do aluno desde o login (design §3.2 da change harden-pentest-findings): 90 dias. */
export const STUDENT_SESSION_MAX_AGE = 7_776_000;
/** Intervalo mínimo entre renovações da sessão, em segundos. */
const RENEW_AFTER_SECONDS = 3600;

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** Aluno do cookie `faculdoug_session`, com o `Set-Cookie` da renovação quando a sessão foi renovada. */
export async function authenticateStudent(server: ServerContext, c: Context): Promise<{ user: UserRow; tokenHash: string; setCookie: string | null } | null> {
  const token = readCookie(c, STUDENT_COOKIE);
  if (!token) return null;
  const now = nowSeconds();
  const session = await findAppSession(server.registry, token, now);
  if (session === null || session.userId === null) return null;
  if (now - session.createdAt >= STUDENT_SESSION_MAX_AGE) {
    await deleteAppSessionByHash(server.registry, session.tokenHash);
    return null;
  }
  const user = await findUserById(server.registry, session.userId);
  if (user === null) return null;
  if (now - session.lastUsedAt > RENEW_AFTER_SECONDS) {
    // Mesmo token na renovação (design §3.3), limitado à vida máxima.
    const expiresAt = Math.min(now + STUDENT_SESSION_TTL, session.createdAt + STUDENT_SESSION_MAX_AGE);
    await renewAppSession(server.registry, session.tokenHash, now, expiresAt);
    await touchUser(server.registry, user.id, now);
    return { user, tokenHash: session.tokenHash, setCookie: cookieHeader(c, STUDENT_COOKIE, token, expiresAt - now, server.config) };
  }
  return { user, tokenHash: session.tokenHash, setCookie: null };
}

/** Para toda requisição `/api/*` que não casou com rota global. */
export function studentDispatch(server: ServerContext): MiddlewareHandler {
  const limiter = createRequestLimiter({ capacity: STUDENT_REQUEST_CAPACITY, refillPerSecond: STUDENT_REQUEST_REFILL_PER_SECOND });
  return async (c) => {
    const auth = await authenticateStudent(server, c);
    if (auth === null) return c.json({ error: 'not_authenticated' }, 401);
    if (auth.user.termsVersion !== TERMS_VERSION) return c.json({ error: 'terms_required' }, 403);
    // Balde por conta, não por token (design §5.2 da change harden-pentest-findings).
    const wait = limiter.take(auth.user.id, Date.now());
    if (wait !== null) {
      c.header('retry-after', String(wait));
      return c.json({ error: 'rate_limited' }, 429);
    }
    let app;
    try {
      app = await server.students.app(auth.user.id);
    } catch (err) {
      if (err instanceof NotAuthenticated) return c.json({ error: 'not_authenticated' }, 401);
      throw err;
    }
    // Prazo longo do corpo só para aluno autenticado numa rota de upload (design §5.1 da change harden-pentest-findings).
    if (isUploadRoute(c)) releaseBodyDeadline(c);
    const res = await app.fetch(c.req.raw, c.env);
    if (auth.setCookie !== null) res.headers.append('set-cookie', auth.setCookie);
    return res;
  };
}
