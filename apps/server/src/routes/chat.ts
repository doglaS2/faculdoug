import {
  chatMessagesQuery,
  chatSpacesQuery,
  createChatMessage,
  getChatMessageByClientId,
  getChatSpace,
  getMeta,
  markChatSpaceSeen,
  refreshChatSpace,
  saveSentChatMessage,
  toChatMessage,
  type ChatMessage,
  type ChatSpace,
} from '@faculdoug/core';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context';
import { isGoogleFailure } from './mail';

/** `ChatSpace.id` (parte depois de `spaces/`): só caracteres de id, sem barra. */
const SPACE_ID = /^[A-Za-z0-9_-]{1,128}$/;
const MessagesQuery = z.object({ refresh: z.enum(['0', '1']).optional() }).strict();
const SendBody = z.object({ text: z.string().min(1).max(4096), clientId: z.string().uuid() }).strict();

/** Rotas do Chat (design §7.4 e §10 da change add-google-workspace-integration). */
export function chatRoutes(ctx: AppContext) {
  const sub = async () => (await getMeta(ctx.db, 'google_sub')) ?? '';
  /** Espaço guardado a partir do `:id`; `null` responde 404. */
  const spaceOf = async (c: Context) => {
    const id = c.req.param('id') ?? '';
    if (!SPACE_ID.test(id)) return null;
    return (await getChatSpace(ctx.db, `spaces/${id}`)) ?? null;
  };
  const unreachable = (c: Context, err: unknown, event: string) => {
    if (!isGoogleFailure(err)) throw err;
    // sem texto de mensagem nem nomes no log (design §10)
    ctx.logger.warn({ event, error: err instanceof Error ? err.name : 'unknown' }, 'falha ao falar com o Google Chat');
    return c.json({ error: 'google_unreachable' }, 502);
  };

  return new Hono()
    .get('/api/chat/spaces', async (c) => {
      if (!ctx.google.hasFeature('chat')) return c.json({ error: 'feature_unavailable' }, 409);
      return c.json<ChatSpace[]>(await chatSpacesQuery(ctx.db, await sub()));
    })
    .get('/api/chat/spaces/:id/messages', async (c) => {
      const parsed = MessagesQuery.safeParse(c.req.query());
      if (!parsed.success) return c.json({ error: 'invalid_query' }, 400);
      const space = await spaceOf(c);
      if (!space) return c.json({ error: 'not_found' }, 404);
      if (parsed.data.refresh === '1') {
        const client = ctx.google.apiClient();
        if (!client) return c.json({ error: 'google_unreachable' }, 502);
        try {
          await refreshChatSpace(ctx.db, client, space.name, Math.floor(Date.now() / 1000));
        } catch (err) {
          return unreachable(c, err, 'chat_refresh_failed');
        }
      }
      return c.json<ChatMessage[]>(await chatMessagesQuery(ctx.db, space.name, await sub()));
    })
    .post('/api/chat/spaces/:id/messages', async (c) => {
      const parsed = SendBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
      const space = await spaceOf(c);
      if (!space) return c.json({ error: 'not_found' }, 404);
      const googleSub = await sub();
      // mesmo clientId já gravado: devolve a mesma mensagem, sem chamar o Google de novo
      const known = await getChatMessageByClientId(ctx.db, parsed.data.clientId);
      if (known) return c.json<ChatMessage>(toChatMessage(known, googleSub), 201);
      const client = ctx.google.apiClient();
      if (!client) return c.json({ error: 'google_unreachable' }, 502);
      let created: Awaited<ReturnType<typeof createChatMessage>>;
      try {
        // requestId = clientId: o Google devolve a mesma mensagem num reenvio manual
        created = await createChatMessage(client, space.name, parsed.data.text, parsed.data.clientId);
      } catch (err) {
        return unreachable(c, err, 'chat_send_failed');
      }
      const row = await saveSentChatMessage(ctx.db, space.name, created, parsed.data.clientId);
      return c.json<ChatMessage>(toChatMessage(row, googleSub), 201);
    })
    .post('/api/chat/spaces/:id/seen', async (c) => {
      const space = await spaceOf(c);
      if (space) await markChatSpaceSeen(ctx.db, space.name, Math.floor(Date.now() / 1000));
      return c.body(null, 204);
    });
}
