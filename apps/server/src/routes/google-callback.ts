// Retorno do OAuth Web do Google (design §10.3 da change add-multi-user-sessions). Rota global e GET: só adota um token
// para o aluno do cookie e exige o `state` do fluxo daquele aluno.
import { TERMS_VERSION } from '@faculdoug/core';
import { Hono } from 'hono';
import { authenticateStudent } from '../dispatch';
import type { ServerContext } from '../server-context';
import { NotAuthenticated } from '../students';

const SETTINGS = '/app/configuracoes';

export function googleCallbackRoute(server: ServerContext) {
  return new Hono().get('/api/google/callback', async (c) => {
    const auth = await authenticateStudent(server, c);
    if (auth === null || auth.user.termsVersion !== TERMS_VERSION) return c.redirect(`${SETTINGS}?google=erro`, 302);
    let ctx;
    try {
      ctx = await server.students.get(auth.user.id);
    } catch (err) {
      if (!(err instanceof NotAuthenticated)) throw err;
      return c.redirect(`${SETTINGS}?google=erro`, 302);
    }
    const result = await ctx.google.finishConnect({
      code: c.req.query('code') ?? null,
      state: c.req.query('state') ?? null,
      error: c.req.query('error') ?? null,
    });
    return c.redirect(`${SETTINGS}?google=${result}`, 302);
  });
}
