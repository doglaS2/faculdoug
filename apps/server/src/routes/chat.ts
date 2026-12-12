import {
  attachmentDisposition,
  AttachmentLengthMismatch,
  CHAT_MAX_ATTACHMENT_BYTES,
  chatMessagesQuery,
  chatSpacesQuery,
  cleanFilename,
  cleanMimeType,
  createChatMessage,
  getChatMessage,
  getChatMessageByClientId,
  getChatSpace,
  getMeta,
  isBlockedFilename,
  markChatSpaceSeen,
  openChatMedia,
  refreshChatSpace,
  saveSentChatMessage,
  toChatMessage,
  uploadChatAttachment,
  type ChatAttachmentRef,
  type ChatMessage,
  type ChatSpace,
  type StoredChatAttachment,
} from '@faculdoug/core';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context';
import { BodyReadError, guardBodyIdle, releaseWhenSettled } from '../release-stream';
import { isAttachmentRejected, isGoogleFailure } from './mail';

/** `ChatSpace.id` (parte depois de `spaces/`): só caracteres de id, sem barra. */
const SPACE_ID = /^[A-Za-z0-9_-]{1,128}$/;
const MessagesQuery = z.object({ refresh: z.enum(['0', '1']).optional() }).strict();
const Ref = z
  .object({ resourceName: z.string().min(1).max(2048).optional(), attachmentUploadToken: z.string().min(1).max(8192).optional() })
  .strict()
  .refine((r) => r.resourceName !== undefined || r.attachmentUploadToken !== undefined);
const SendBody = z
  .object({ text: z.string().max(4096), clientId: z.string().uuid(), attachment: Ref.nullable().default(null) })
  .strict()
  .refine((b) => b.text.trim() !== '' || b.attachment !== null);
/** `:msg` e `:n` do download de anexo (add-chat-mail-attachments §7.5). */
const MESSAGE_ID = /^[A-Za-z0-9_.-]{1,200}$/;
const ATTACHMENT_INDEX = /^\d{1,3}$/;
/** Validade de uma referência de upload entregue ao aluno (§14.3) e quantas ficam guardadas por aluno. */
const REF_TTL_MS = 3_600_000;
const MAX_ISSUED_REFS = 50;

/** Chave de `issuedRefs` (§14.3). */
const refKey = (ref: ChatAttachmentRef) => JSON.stringify([ref.resourceName ?? null, ref.attachmentUploadToken ?? null]);

/** Anexos guardados numa linha de `chat_messages`; JSON inválido vira lista vazia. */
function storedAttachmentsOf(json: string): StoredChatAttachment[] {
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? (v as StoredChatAttachment[]) : [];
  } catch {
    return [];
  }
}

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
  /** Recusa do Google a um anexo: 422, com o log só do evento e do nome do erro (§7.2 e §14.5). */
  const rejected = (c: Context, err: unknown) => {
    ctx.logger.warn({ event: 'chat_attachment_rejected', error: err instanceof Error ? err.name : 'unknown' }, 'o Google Chat recusou o anexo');
    return c.json({ error: 'attachment_rejected' }, 422);
  };

  /** Refs entregues por este aluno nesta execução do servidor: chave `refKey(ref)`, valor = expiração em ms. */
  const issuedRefs = new Map<string, number>();
  const issueRef = (ref: ChatAttachmentRef) => {
    const now = Date.now();
    for (const [key, expires] of issuedRefs) if (expires <= now) issuedRefs.delete(key);
    if (issuedRefs.size >= MAX_ISSUED_REFS) issuedRefs.delete(issuedRefs.keys().next().value!);
    issuedRefs.set(refKey(ref), now + REF_TTL_MS);
  };

  let chatTransfersInFlight = 0;
  /** Vez do aluno e vaga global. 'busy': este aluno já tem uma transferência do Chat em andamento ou na fila; null: o navegador desistiu na fila. */
  const enterChatTransfer = async (signal: AbortSignal): Promise<(() => void) | 'busy' | null> => {
    if (chatTransfersInFlight >= 1) return 'busy';
    chatTransfersInFlight += 1;
    const slot = await ctx.slots.chatTransfer.acquire(signal);
    if (slot === null) {
      chatTransfersInFlight -= 1;
      return null;
    }
    let done = false;
    return () => {
      if (done) return;
      done = true;
      chatTransfersInFlight -= 1;
      slot();
    };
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
      const attachment = parsed.data.attachment;
      // a referência só vale para o aluno que subiu o arquivo, nesta execução do servidor (§14.3)
      if (attachment !== null) {
        const expires = issuedRefs.get(refKey(attachment));
        if (expires === undefined || expires <= Date.now()) return c.json({ error: 'attachment_expired' }, 409);
      }
      const client = ctx.google.apiClient();
      if (!client) return c.json({ error: 'google_unreachable' }, 502);
      let created: Awaited<ReturnType<typeof createChatMessage>>;
      try {
        // requestId = clientId: o Google devolve a mesma mensagem num reenvio manual
        created = await createChatMessage(client, space.name, { text: parsed.data.text, attachment }, parsed.data.clientId);
      } catch (err) {
        if (attachment !== null && isAttachmentRejected(err)) return rejected(c, err);
        return unreachable(c, err, 'chat_send_failed');
      }
      if (attachment !== null) issuedRefs.delete(refKey(attachment));
      const row = await saveSentChatMessage(ctx.db, space.name, created, parsed.data.clientId);
      return c.json<ChatMessage>(toChatMessage(row, googleSub), 201);
    })
    .post('/api/chat/spaces/:id/attachments', async (c) => {
      // Upload de anexo (add-chat-mail-attachments §7.3): o corpo cru vai em blocos ao Google, sem passar por disco.
      if (!ctx.google.hasFeature('chat')) return c.json({ error: 'feature_unavailable' }, 409);
      const space = await spaceOf(c);
      if (!space) return c.json({ error: 'not_found' }, 404);
      const declared = c.req.header('content-length') ?? '';
      if (!/^\d+$/.test(declared)) return c.json({ error: 'length_required' }, 411);
      const length = Number(declared);
      if (length === 0) return c.json({ error: 'invalid_body' }, 400);
      if (length > CHAT_MAX_ATTACHMENT_BYTES) return c.json({ error: 'file_too_large' }, 413);
      const encodedName = c.req.header('x-file-name');
      if (encodedName === undefined) return c.json({ error: 'invalid_body' }, 400);
      let decodedName: string;
      try {
        decodedName = decodeURIComponent(encodedName);
      } catch {
        return c.json({ error: 'invalid_body' }, 400);
      }
      const filename = cleanFilename(decodedName);
      if (isBlockedFilename(filename, 'chat')) return c.json({ error: 'blocked_file_type' }, 422);
      const client = ctx.google.apiClient();
      if (!client) return c.json({ error: 'google_unreachable' }, 502);
      const body = c.req.raw.body;
      if (body === null) return c.json({ error: 'invalid_body' }, 400);
      const release = await enterChatTransfer(c.req.raw.signal);
      if (release === 'busy') return c.json({ error: 'chat_transfer_busy' }, 429);
      if (release === null) return new Response(null, { status: 499 });
      try {
        const ref = await uploadChatAttachment(
          client,
          space.name,
          { filename, contentType: cleanMimeType(c.req.header('content-type')), length, source: guardBodyIdle(body) },
          c.req.raw.signal,
        );
        issueRef(ref);
        return c.json({ ref }, 201);
      } catch (err) {
        if (err instanceof AttachmentLengthMismatch || err instanceof BodyReadError) return c.json({ error: 'invalid_body' }, 400);
        if (isAttachmentRejected(err)) return rejected(c, err);
        return unreachable(c, err, 'chat_upload_failed');
      } finally {
        release();
      }
    })
    .get('/api/chat/spaces/:id/messages/:msg/attachments/:n', async (c) => {
      // Download de anexo enviado ao Chat (§7.5): em faixas, sempre como arquivo; nada é gravado.
      if (!ctx.google.hasFeature('chat')) return c.json({ error: 'feature_unavailable' }, 409);
      const space = await spaceOf(c);
      const msg = c.req.param('msg');
      const n = c.req.param('n');
      if (!space || !MESSAGE_ID.test(msg) || !ATTACHMENT_INDEX.test(n)) return c.json({ error: 'not_found' }, 404);
      const row = await getChatMessage(ctx.db, `${space.name}/messages/${msg}`);
      if (!row) return c.json({ error: 'not_found' }, 404);
      const attachment = storedAttachmentsOf(row.attachments_json)[Number(n)];
      if (!attachment || attachment.source !== 'uploaded' || !attachment.resourceName) return c.json({ error: 'not_found' }, 404);
      const client = ctx.google.apiClient();
      if (!client) return c.json({ error: 'google_unreachable' }, 502);
      // calculado antes da vaga: nada entre a vaga e a resposta pode lançar sem devolvê-la
      const disposition = attachmentDisposition(attachment.contentName);
      const release = await enterChatTransfer(c.req.raw.signal);
      if (release === 'busy') return c.json({ error: 'chat_transfer_busy' }, 429);
      if (release === null) return new Response(null, { status: 499 });
      let media: Awaited<ReturnType<typeof openChatMedia>>;
      try {
        media = await openChatMedia(client, attachment.resourceName, c.req.raw.signal);
      } catch (err) {
        release();
        return unreachable(c, err, 'chat_attachment_failed');
      }
      return new Response(releaseWhenSettled(media.stream, release), {
        status: 200,
        headers: {
          'content-type': 'application/octet-stream',
          'content-disposition': disposition,
          'content-length': String(media.total),
          'x-content-type-options': 'nosniff',
          'cache-control': 'no-store',
        },
      });
    })
    .post('/api/chat/spaces/:id/seen', async (c) => {
      const space = await spaceOf(c);
      if (space) await markChatSpaceSeen(ctx.db, space.name, Math.floor(Date.now() / 1000));
      return c.body(null, 204);
    });
}
