import {
  adoptDirectMessage,
  attachmentDisposition,
  AttachmentLengthMismatch,
  CHAT_MAX_ATTACHMENT_BYTES,
  chatMessagesQuery,
  chatSpacesQuery,
  cleanFilename,
  cleanMimeType,
  CHAT_PEOPLE_MAX_QUERY,
  CHAT_PEOPLE_MIN_QUERY,
  createChatMessage,
  findDirectMessage,
  findLocalDirectMessage,
  GoogleApiError,
  getChatMessage,
  getChatMarkRead,
  getChatMessageByClientId,
  getChatSpace,
  getMeta,
  isBlockedFilename,
  markChatSpaceSeen,
  openChatMedia,
  pushSpaceReadState,
  refreshChatSpace,
  saveSentChatMessage,
  searchChatPeople,
  setupDirectMessage,
  storedChatAttachments,
  SyncAborted,
  toChatMessage,
  uploadChatAttachment,
  type ChatAttachmentRef,
  type ChatMessage,
  type ChatPerson,
  type ChatSpace,
  type DirectMessageLookup,
  type DirectMessageSent,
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

/** Busca de pessoas e DMs (add-chat-search §4): consulta, `userId` emitido e corpo do primeiro envio. */
const PeopleQuery = z.object({ q: z.string() }).strict();
const LookupBody = z.object({ userId: z.string().regex(/^\d{1,30}$/) }).strict();
const DirectMessageBody = z
  .object({ userId: z.string().regex(/^\d{1,30}$/), text: z.string().max(4096), clientId: z.string().uuid() })
  .strict()
  .refine((b) => b.text.trim() !== '');
/** Validade de uma pessoa devolvida pela busca (§4.1) e quantas ficam guardadas por aluno. */
const PERSON_TTL_MS = 3_600_000;
const MAX_ISSUED_PEOPLE = 200;

/** Chave de `issuedRefs` (§14.3). */
const refKey = (ref: ChatAttachmentRef) => JSON.stringify([ref.resourceName ?? null, ref.attachmentUploadToken ?? null]);

/** Rotas do Chat (design §7.4 e §10 da change add-google-workspace-integration). */
export function chatRoutes(ctx: AppContext) {
  const sub = async () => (await getMeta(ctx.db, 'google_sub')) ?? '';
  /** Conversas com PATCH de estado de leitura em voo (add-chat-read-sync §5.1); o app é montado por aluno. */
  const readStateInFlight = new Set<string>();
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

  /** Pessoas devolvidas a este aluno pela busca (add-chat-search §4.1): chave `userId`, nome e expiração em ms. */
  const issuedPeople = new Map<string, { displayName: string; expires: number }>();
  const issuePerson = (p: ChatPerson) => {
    const now = Date.now();
    for (const [key, v] of issuedPeople) if (v.expires <= now) issuedPeople.delete(key);
    issuedPeople.delete(p.userId);
    if (issuedPeople.size >= MAX_ISSUED_PEOPLE) issuedPeople.delete(issuedPeople.keys().next().value!);
    issuedPeople.set(p.userId, { displayName: p.displayName, expires: now + PERSON_TTL_MS });
  };
  /** Pessoa emitida e ainda válida, ou `null`. */
  const issuedPerson = (userId: string) => {
    const p = issuedPeople.get(userId);
    return p !== undefined && p.expires > Date.now() ? p : null;
  };
  const spaceIdOf = (name: string) => name.slice('spaces/'.length);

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
    .get('/api/chat/people', async (c) => {
      const parsed = PeopleQuery.safeParse(c.req.query());
      const q = parsed.success ? parsed.data.q.trim() : '';
      if (q.length < CHAT_PEOPLE_MIN_QUERY || q.length > CHAT_PEOPLE_MAX_QUERY) return c.json({ error: 'invalid_query' }, 400);
      if (!ctx.google.hasFeature('chat') || !ctx.google.hasFeature('pessoas')) return c.json({ error: 'feature_unavailable' }, 409);
      const client = ctx.google.apiClient();
      if (!client) return c.json({ error: 'google_unreachable' }, 502);
      let people: ChatPerson[];
      try {
        people = await searchChatPeople(ctx.db, client, q);
      } catch (err) {
        return unreachable(c, err, 'chat_people_failed');
      }
      for (const p of people) issuePerson(p);
      return c.json<ChatPerson[]>(people);
    })
    .post('/api/chat/direct-messages/lookup', async (c) => {
      const parsed = LookupBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
      if (!ctx.google.hasFeature('chat')) return c.json({ error: 'feature_unavailable' }, 409);
      const { userId } = parsed.data;
      const person = issuedPerson(userId);
      if (!person) return c.json({ error: 'not_found' }, 404);
      const googleSub = await sub();
      const local = await findLocalDirectMessage(ctx.db, `users/${userId}`, `users/${googleSub}`);
      if (local !== null) return c.json<DirectMessageLookup>({ spaceId: spaceIdOf(local) });
      const client = ctx.google.apiClient();
      if (!client) return c.json({ error: 'google_unreachable' }, 502);
      let name: string | null;
      try {
        name = await findDirectMessage(client, userId);
      } catch (err) {
        return unreachable(c, err, 'chat_lookup_failed');
      }
      if (name === null) return c.json<DirectMessageLookup>({ spaceId: null });
      const now = Math.floor(Date.now() / 1000);
      await adoptDirectMessage(ctx.db, name, { userId, displayName: person.displayName }, now);
      try {
        await refreshChatSpace(ctx.db, client, name, now);
      } catch (err) {
        // a conversa aberta tenta de novo pelo refresh=1; no log, só o evento e o nome do erro
        ctx.logger.warn({ event: 'chat_refresh_failed', error: err instanceof Error ? err.name : 'unknown' }, 'falha ao buscar as mensagens da conversa');
      }
      return c.json<DirectMessageLookup>({ spaceId: spaceIdOf(name) });
    })
    .post('/api/chat/direct-messages', async (c) => {
      const parsed = DirectMessageBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
      if (!ctx.google.hasFeature('chat') || !ctx.google.hasFeature('conversas')) return c.json({ error: 'feature_unavailable' }, 409);
      const { userId, text, clientId } = parsed.data;
      const person = issuedPerson(userId);
      if (!person) return c.json({ error: 'not_found' }, 404);
      const googleSub = await sub();
      // mesmo clientId já gravado: devolve a mesma conversa e mensagem, sem chamar o Google de novo
      const known = await getChatMessageByClientId(ctx.db, clientId);
      if (known) return c.json<DirectMessageSent>({ spaceId: spaceIdOf(known.space_name), message: toChatMessage(known, googleSub) }, 201);
      const client = ctx.google.apiClient();
      if (!client) return c.json({ error: 'google_unreachable' }, 502);
      let name = await findLocalDirectMessage(ctx.db, `users/${userId}`, `users/${googleSub}`);
      if (name === null) {
        try {
          name = await findDirectMessage(client, userId);
        } catch (err) {
          return unreachable(c, err, 'chat_dm_failed');
        }
      }
      if (name === null) {
        try {
          // requestId = clientId: o reenvio devolve o mesmo espaço
          name = await setupDirectMessage(client, userId, clientId);
        } catch (err) {
          if (err instanceof GoogleApiError && err.code === 'unexpected_status' && [400, 403, 404].includes(err.status)) {
            ctx.logger.warn({ event: 'chat_dm_refused', error: err.name, status: err.status }, 'o Google Chat recusou a conversa');
            return c.json({ error: 'dm_refused' }, 422);
          }
          return unreachable(c, err, 'chat_dm_failed');
        }
      }
      await adoptDirectMessage(ctx.db, name, { userId, displayName: person.displayName }, Math.floor(Date.now() / 1000));
      let created: Awaited<ReturnType<typeof createChatMessage>>;
      try {
        created = await createChatMessage(client, name, { text, attachment: null }, clientId);
      } catch (err) {
        return unreachable(c, err, 'chat_send_failed');
      }
      const row = await saveSentChatMessage(ctx.db, name, created, clientId);
      return c.json<DirectMessageSent>({ spaceId: spaceIdOf(name), message: toChatMessage(row, googleSub) }, 201);
    })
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
        // o navegador desistiu durante o backoff de 429: não é falha do Google
        if (err instanceof SyncAborted) return new Response(null, { status: 499 });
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
      const attachment = storedChatAttachments(row.attachments_json)[Number(n)];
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
        if (err instanceof SyncAborted) return new Response(null, { status: 499 });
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
      if (!space) return c.body(null, 204);
      await markChatSpaceSeen(ctx.db, space.name, Math.floor(Date.now() / 1000));
      // Marca como lida no Google também (add-chat-read-sync §5.1), sem a resposta esperar: falha só vai para o log.
      const client = ctx.google.apiClient();
      // a vaga é conferida e ocupada sem `await` entre as duas, para dois /seen juntos não mandarem dois PATCH
      if (client && ctx.google.hasFeature('leitura') && (await getChatMarkRead(ctx.db)) && !readStateInFlight.has(space.name)) {
        readStateInFlight.add(space.name);
        void pushSpaceReadState(ctx.db, client, space.name)
          .catch((err: unknown) => {
            ctx.logger.warn(
              { event: 'chat_read_state_failed', error: err instanceof Error ? err.name : 'unknown', status: err instanceof GoogleApiError ? err.status : undefined },
              'o Google Chat recusou o estado de leitura',
            );
          })
          .finally(() => readStateInFlight.delete(space.name));
      }
      return c.body(null, 204);
    });
}
