// Aceite dos termos de uso (design §8.3 da change add-multi-user-sessions). Rota global.
import { TERMS_VERSION } from '@faculdoug/core';
import { Hono } from 'hono';
import { z } from 'zod';
import { authenticateStudent } from '../dispatch';
import { acceptTerms } from '../registry/users';
import type { ServerContext } from '../server-context';
import { NotAuthenticated } from '../students';

const TermsBody = z.object({ version: z.string() });

export function termsRoutes(server: ServerContext) {
  return new Hono().post('/api/terms/accept', async (c) => {
    const auth = await authenticateStudent(server, c);
    if (auth === null) return c.json({ error: 'not_authenticated' }, 401);
    const parsed = TermsBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success || parsed.data.version !== TERMS_VERSION) return c.json({ error: 'invalid_body' }, 400);
    await acceptTerms(server.registry, auth.user.id, TERMS_VERSION, Math.floor(Date.now() / 1000));
    let ctx;
    try {
      ctx = await server.students.get(auth.user.id);
    } catch (err) {
      if (!(err instanceof NotAuthenticated)) throw err;
      return c.json({ error: 'not_authenticated' }, 401);
    }
    await server.students.startIfAllowed(ctx);
    server.logger.info({ event: 'terms_accepted' }, 'termos aceitos');
    return c.body(null, 204);
  });
}
