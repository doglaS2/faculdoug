import { Hono } from 'hono';
import type { AppContext } from '../context';
import { readServerStatus } from '../server-status';

/**
 * `GET /api/server/status` (design §3 da change add-server-status): só lê e devolve. Nunca cria notificação; os avisos
 * vêm só do vigia.
 */
export function serverRoutes(ctx: AppContext) {
  return new Hono().get('/api/server/status', async (c) => c.json(await readServerStatus(ctx.config, ctx.serverStatusDeps)));
}
