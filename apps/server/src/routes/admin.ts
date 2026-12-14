// Área do administrador (design §9.3 e §9.4 da change add-multi-user-sessions): login com senha e TOTP, lista de
// alunos sem nenhum dado deles, exclusão, estado e avisos do servidor e o cliente OAuth Web do Google. Nenhuma rota
// daqui abre base de aluno.
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { authenticateAdmin, adminTotpKey, hashPassword, verifyPassword } from '../admin/accounts';
import { matchTotp } from '../admin/totp';
import { clientIp } from '../client-ip';
import { ADMIN_COOKIE, cookieHeader, readCookie } from '../cookies';
import { openString } from '../file-vault';
import { parseClientJson } from '../google/credentials';
import { findAdminByUsername, recordAdminLogin } from '../registry/admins';
import { createAppSession, deleteAppSession } from '../registry/app-sessions';
import { clearAttempts, releaseAttempts, reserveAttempts } from '../registry/login-attempts';
import { listServerAlerts } from '../registry/server-alerts';
import { findUserById, listUsers } from '../registry/users';
import type { ServerContext } from '../server-context';
import { readServerStatus } from '../server-status';
import { deleteStudent } from '../students';

/** Sessão do admin: 8 h fixas, sem renovação. */
export const ADMIN_SESSION_TTL = 28800;
const ADMIN_ATTEMPT_LIMIT = 5;
const IP_ATTEMPT_LIMIT = 20;

const LoginBody = z.object({ username: z.string().min(3).max(32), password: z.string().min(1).max(200), code: z.string().regex(/^\d{6}$/) });
const ClientBody = z.object({ json: z.string().min(1).max(20000) }).strict();
const STUDENT_ID = /^[0-9a-f]{32}$/;

/** Hash descartável: admin inexistente também paga o scrypt, e o tempo não revela quais nomes existem. */
const DUMMY_HASH = hashPassword('faculdoug-admin-inexistente');

const nowSeconds = () => Math.floor(Date.now() / 1000);
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

export function adminRoutes(server: ServerContext) {
  const { registry, logger } = server;
  const expiredCookie = (c: Context) => cookieHeader(c, ADMIN_COOKIE, '', 0, server.config);

  /** Passa adiante só com sessão de admin válida; o cookie do aluno nunca é lido aqui. */
  const requireAdmin = async (c: Context, next: () => Promise<void>) => {
    if ((await authenticateAdmin(server, c)) === null) return c.json({ error: 'not_authenticated' }, 401);
    await next();
  };

  return new Hono()
    .post('/api/admin/session', async (c) => {
      const parsed = LoginBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
      const { username, password, code } = parsed.data;
      const now = nowSeconds();
      const ids = await reserveAttempts(
        registry,
        [
          { kind: 'admin', key: username, limit: ADMIN_ATTEMPT_LIMIT },
          { kind: 'ip', key: clientIp(c, server.config.trustedProxyHops), limit: IP_ATTEMPT_LIMIT },
        ],
        now,
      );
      if (ids === null) return c.json({ error: 'too_many_attempts' }, 429);

      const admin = await findAdminByUsername(registry, username);
      let step: number | null = null;
      const passwordOk = await verifyPassword(password, admin?.passwordHash ?? (await DUMMY_HASH));
      if (admin !== null && passwordOk) {
        let secret: string | null = null;
        try {
          secret = openString(adminTotpKey(server.masterKey, admin.id), 'totp', admin.totpSealed);
        } catch {
          secret = null;
        }
        step = secret === null ? null : matchTotp(secret, code, Date.now());
      }
      // Passo já usado também falha: o mesmo código não entra duas vezes.
      if (admin === null || step === null || !(await recordAdminLogin(registry, admin.id, step, now))) {
        logger.info({ event: 'admin_login', ok: false }, 'login de admin recusado');
        return c.json({ error: 'invalid_admin_credentials' }, 401);
      }
      await clearAttempts(registry, 'admin', username);
      await releaseAttempts(registry, [ids[1]!]);
      const token = await createAppSession(registry, { adminId: admin.id }, now, ADMIN_SESSION_TTL);
      logger.info({ event: 'admin_login', ok: true }, 'login de admin aceito');
      c.header('set-cookie', cookieHeader(c, ADMIN_COOKIE, token, ADMIN_SESSION_TTL, server.config));
      return c.body(null, 204);
    })
    .post('/api/admin/session/logout', async (c) => {
      const token = readCookie(c, ADMIN_COOKIE);
      if (token) await deleteAppSession(registry, token);
      c.header('set-cookie', expiredCookie(c));
      return c.body(null, 204);
    })
    .get('/api/admin/session', async (c) => {
      const auth = await authenticateAdmin(server, c);
      return c.json(auth === null ? { authenticated: false } : { authenticated: true, username: auth.admin.username });
    })
    .get('/api/admin/students', requireAdmin, async (c) =>
      c.json((await listUsers(registry)).map((u) => ({ id: u.id, matricula: u.matricula, createdAt: iso(u.createdAt), lastSeenAt: iso(u.lastSeenAt) }))),
    )
    .delete('/api/admin/students/:id', requireAdmin, async (c) => {
      const id = c.req.param('id') ?? '';
      if (!STUDENT_ID.test(id)) return c.json({ error: 'invalid_body' }, 400);
      if ((await findUserById(registry, id)) === null) return c.json({ error: 'not_found' }, 404);
      await deleteStudent(server, id, 'admin');
      return c.body(null, 204);
    })
    .get('/api/admin/server/status', requireAdmin, async (c) => c.json(await readServerStatus(server.config, server.serverStatusDeps)))
    .get('/api/admin/server/alerts', requireAdmin, async (c) =>
      c.json((await listServerAlerts(registry, 50)).map((a) => ({ title: a.title, body: a.body, createdAt: iso(a.createdAt) }))),
    )
    .get('/api/admin/google/client', requireAdmin, (c) => c.json({ client: server.googleClient.load() ? 'present' : 'missing' }))
    .put('/api/admin/google/client', requireAdmin, async (c) => {
      const parsed = ClientBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
      // O JSON enviado nunca vai para disco, SQLite ou log: só clientId e clientSecret, no cofre global.
      const secret = parseClientJson(parsed.data.json, server.config.publicOrigin);
      if (!secret) return c.json({ error: 'invalid_client_json' }, 400);
      server.googleClient.save(secret);
      return c.body(null, 204);
    })
    .delete('/api/admin/google/client', requireAdmin, (c) => {
      server.googleClient.clear();
      return c.body(null, 204);
    });
}
