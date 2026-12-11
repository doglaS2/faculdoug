// Despacho das rotas de aluno (design §7.3 e §8.1 da change add-multi-user-sessions): o cookie do aluno escolhe o app
// Hono daquele aluno. O app de aluno não lê cookie e não acessa o registro.
import { TERMS_VERSION } from '@faculdoug/core';
import type { Context, MiddlewareHandler } from 'hono';
import { cookieHeader, readCookie, STUDENT_COOKIE } from './cookies';
import { findAppSession, renewAppSession } from './registry/app-sessions';
import { findUserById, touchUser, type UserRow } from './registry/users';
import type { ServerContext } from './server-context';
import { NotAuthenticated } from './students';

/** Validade da sessão do aluno: 30 dias, renovada no uso. */
export const STUDENT_SESSION_TTL = 2_592_000;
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
  const user = await findUserById(server.registry, session.userId);
  if (user === null) return null;
  if (now - session.lastUsedAt > RENEW_AFTER_SECONDS) {
    await renewAppSession(server.registry, session.tokenHash, now, STUDENT_SESSION_TTL);
    await touchUser(server.registry, user.id, now);
    return { user, tokenHash: session.tokenHash, setCookie: cookieHeader(c, STUDENT_COOKIE, token, STUDENT_SESSION_TTL, server.config) };
  }
  return { user, tokenHash: session.tokenHash, setCookie: null };
}

/** Para toda requisição `/api/*` que não casou com rota global. */
export function studentDispatch(server: ServerContext): MiddlewareHandler {
  return async (c) => {
    const auth = await authenticateStudent(server, c);
    if (auth === null) return c.json({ error: 'not_authenticated' }, 401);
    if (auth.user.termsVersion !== TERMS_VERSION) return c.json({ error: 'terms_required' }, 403);
    let app;
    try {
      app = await server.students.app(auth.user.id);
    } catch (err) {
      if (err instanceof NotAuthenticated) return c.json({ error: 'not_authenticated' }, 401);
      throw err;
    }
    const res = await app.fetch(c.req.raw, c.env);
    if (auth.setCookie !== null) res.headers.append('set-cookie', auth.setCookie);
    return res;
  };
}
