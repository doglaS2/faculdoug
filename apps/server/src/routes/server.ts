import { Hono } from 'hono';
import type { AppContext } from '../context';
import { nodeServerStatusDeps, readServerStatus, type ServerStatusDeps } from '../server-status';

/**
 * `GET /api/server/status` (design §3 da change add-server-status): só lê e devolve. Nunca cria notificação; os avisos
 * vêm só do vigia.
 */
export function serverRoutes(ctx: AppContext, deps: ServerStatusDeps = nodeServerStatusDeps(Date.now() - process.uptime() * 1000)) {
  return new Hono().get('/api/server/status', async (c) => c.json(await readServerStatus(ctx.config, deps)));
}
