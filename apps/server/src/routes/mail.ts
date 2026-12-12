import {
  attachmentDisposition,
  attachmentParts,
  fetchAttachmentBytes,
  fetchMailFull,
  getMailMessage,
  GoogleApiError,
  GoogleAuthError,
  GoogleParseError,
  HttpTransportError,
  mailListQuery,
  mailRulesQuery,
  mailSummaryById,
  markMailRead,
  markMailReadRemote,
  buildRawMessage,
  EMAIL_RE,
  cleanFilename,
  cleanMimeType,
  GMAIL_MAX_ATTACHMENT_COUNT,
  GMAIL_MAX_ATTACHMENTS_BYTES,
  isBlockedFilename,
  normalizeName,
  sendMail,
  sendMailWithAttachments,
  SyncAborted,
  parseMessageBody,
  reclassifyMailIn,
  replaceMailRules,
  toMailDetail,
  type MailDetail,
  type MailListResponse,
  type MailRule,
} from '@faculdoug/core';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { AppContext } from '../context';
import { guardBodyIdle, releaseWhenSettled } from '../release-stream';

const CATEGORIES = ['professores', 'coordenacao', 'secretaria', 'outros'] as const;
const FIELDS = ['from_email', 'from_contains', 'subject_contains', 'subject_mentions_course'] as const;

const ListQuery = z
  .object({
    category: z.enum(CATEGORIES).optional(),
    courseId: z.string().regex(/^\d{1,12}$/).transform(Number).optional(),
    unread: z.enum(['0', '1']).optional(),
    q: z.string().max(200).optional(),
  })
  .strict();

const Rule = z
  .object({ field: z.enum(FIELDS), pattern: z.string().max(200), category: z.enum(CATEGORIES), courseId: z.number().int().positive().nullable() })
  .strict()
  // padrão que some na normalização casaria com tudo: só a regra da cadeira dispensa o padrão
  .refine((r) => r.field === 'subject_mentions_course' || normalizeName(r.pattern) !== '');
const RulesBody = z.object({ rules: z.array(Rule).max(100) }).strict();

const Email = z.string().regex(EMAIL_RE);
const SendBody = z
  .object({
    to: z.array(Email).min(1).max(50),
    cc: z.array(Email).max(50),
    subject: z.string().min(1).max(300),
    body: z.string().min(1).max(50000),
    replyToId: z.string().min(1).max(200).nullable(),
    clientId: z.string().uuid(),
  })
  .strict();
/** `meta` do envio multipart (add-chat-mail-attachments §7.6): o corpo pode ficar vazio quando há anexo. */
const MultipartMeta = SendBody.extend({ body: z.string().max(50000) });

/** Limite do corpo multipart: a soma dos anexos e 1 MiB para o resto (§7.6). */
const mailBodyLimit = bodyLimit({ maxSize: GMAIL_MAX_ATTACHMENTS_BYTES + 1_048_576, onError: (c) => c.json({ error: 'file_too_large' }, 413) });
const isMultipart = (c: Context) => (c.req.header('content-type') ?? '').startsWith('multipart/form-data');

/** Falha ao falar com o Google na hora (leitura ou marcação): 502, sem reenvio. */
export function isGoogleFailure(err: unknown): boolean {
  return err instanceof GoogleApiError || err instanceof GoogleAuthError || err instanceof GoogleParseError || err instanceof HttpTransportError;
}

/** 400 do Google num envio com anexo: o Google recusou o conteúdo (tipo bloqueado dentro de arquivo compactado, etc.). */
export function isAttachmentRejected(err: unknown): boolean {
  return err instanceof GoogleApiError && err.code === 'unexpected_status' && err.status === 400;
}

/** Rotas da caixa de entrada (design §7.2.1, §7.3 e §10 da change add-google-workspace-integration). */
export function mailRoutes(ctx: AppContext) {
  /**
   * Envios por `clientId` desde o início do processo (design §11): reservado ao chegar, antes de chamar o Google;
   * liberado se o envio falha (reenvio manual), marcado como enviado se dá certo.
   */
  const sends = new Map<string, 'inflight' | 'sent'>();

  const unreachable = (c: Context, err: unknown, event: string) => {
    if (!isGoogleFailure(err)) throw err;
    // sem assunto, endereço nem corpo no log (design §10)
    ctx.logger.warn({ event, error: err instanceof Error ? err.name : 'unknown' }, 'falha ao falar com o Gmail');
    return c.json({ error: 'google_unreachable' }, 502);
  };

  /**
   * Envio multipart com anexos (add-chat-mail-attachments §7.6): feature e cliente antes da vaga; o corpo só é lido
   * com a vaga do Gmail, pela guarda de inatividade; anexos validados antes do Google.
   */
  const sendMultipart = async (c: Context): Promise<Response> => {
    if (!ctx.google.hasFeature('email')) return c.json({ error: 'feature_unavailable' }, 409);
    const client = ctx.google.apiClient();
    const from = ctx.google.email;
    if (!client || !from) return c.json({ error: 'google_unreachable' }, 502);
    const body = c.req.raw.body;
    if (body === null) return c.json({ error: 'invalid_body' }, 400);
    const release = await ctx.slots.gmailAttachment.acquire(c.req.raw.signal);
    if (release === null) return new Response(null, { status: 499 });
    try {
      c.req.raw = new Request(c.req.raw, { body: guardBodyIdle(body), duplex: 'half' });
      let form: Record<string, string | File | (string | File)[]>;
      try {
        form = await c.req.parseBody({ all: true });
      } catch {
        return c.json({ error: 'invalid_body' }, 400);
      }
      if (typeof form.meta !== 'string') return c.json({ error: 'invalid_body' }, 400);
      let metaJson: unknown;
      try {
        metaJson = JSON.parse(form.meta);
      } catch {
        return c.json({ error: 'invalid_body' }, 400);
      }
      const parsed = MultipartMeta.safeParse(metaJson);
      if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
      const input = parsed.data;
      const raw = form.attachment;
      const items = raw === undefined ? [] : Array.isArray(raw) ? raw : [raw];
      if (items.some((f) => !(f instanceof File))) return c.json({ error: 'invalid_body' }, 400);
      const files = items as File[];
      if (files.length > GMAIL_MAX_ATTACHMENT_COUNT) return c.json({ error: 'too_many_attachments' }, 400);
      if (files.length === 0 && input.body.trim() === '') return c.json({ error: 'invalid_body' }, 400);
      if (files.reduce((n, f) => n + f.size, 0) > GMAIL_MAX_ATTACHMENTS_BYTES) return c.json({ error: 'attachments_too_large' }, 413);
      const named = files.map((f) => ({ file: f, filename: cleanFilename(f.name) }));
      if (named.some((f) => isBlockedFilename(f.filename, 'gmail'))) return c.json({ error: 'blocked_file_type' }, 422);
      if (sends.has(input.clientId)) return c.json({ error: 'duplicate' }, 409);
      sends.set(input.clientId, 'inflight');
      let sent = false;
      try {
        const original = input.replyToId === null ? null : await getMailMessage(ctx.db, input.replyToId);
        if (input.replyToId !== null && !original) return c.json({ error: 'not_found' }, 404);
        const attachments = [];
        for (const f of named) attachments.push({ filename: f.filename, contentType: cleanMimeType(f.file.type), bytes: new Uint8Array(await f.file.arrayBuffer()) });
        const message = buildRawMessage({
          from,
          to: input.to,
          cc: input.cc,
          subject: input.subject,
          body: input.body,
          inReplyTo: original?.message_id_header ?? null,
          references: original?.references_header ?? null,
          attachments,
        });
        try {
          const threadId = original?.thread_id ?? null;
          const r = attachments.length > 0 ? await sendMailWithAttachments(client, message, threadId) : await sendMail(client, message, threadId);
          sent = true;
          ctx.logger.info({ event: 'mail_sent', reply: original !== null, attachments: attachments.length }, 'e-mail enviado');
          return c.json({ id: r.id }, 201);
        } catch (err) {
          if (attachments.length > 0 && isAttachmentRejected(err)) {
            ctx.logger.warn({ event: 'mail_attachment_rejected', error: err instanceof Error ? err.name : 'unknown' }, 'o Gmail recusou o e-mail com anexo');
            return c.json({ error: 'attachment_rejected' }, 422);
          }
          return unreachable(c, err, 'mail_send_failed');
        }
      } finally {
        if (sent) sends.set(input.clientId, 'sent');
        else sends.delete(input.clientId);
      }
    } finally {
      release();
    }
  };

  return new Hono()
    .get('/api/mail/messages', async (c) => {
      if (!ctx.google.hasFeature('email')) return c.json({ error: 'feature_unavailable' }, 409);
      const parsed = ListQuery.safeParse(c.req.query());
      if (!parsed.success) return c.json({ error: 'invalid_query' }, 400);
      const { category, courseId, unread, q } = parsed.data;
      return c.json<MailListResponse>(await mailListQuery(ctx.db, { category, courseId, unread: unread === '1', q }));
    })
    .get('/api/mail/messages/:id', async (c) => {
      const base = await mailSummaryById(ctx.db, c.req.param('id'));
      if (!base) return c.json({ error: 'not_found' }, 404);
      const client = ctx.google.apiClient();
      const email = ctx.google.email;
      if (!client || !email) return c.json({ error: 'google_unreachable' }, 502);
      try {
        const full = await fetchMailFull(client, base.id);
        return c.json<MailDetail>(toMailDetail(base, parseMessageBody(full.payload), email));
      } catch (err) {
        return unreachable(c, err, 'mail_read_failed');
      }
    })
    .get('/api/mail/messages/:id/attachments/:n', async (c) => {
      // Download de anexo (emenda da auditoria G2–G4): sempre como arquivo, nunca exibido; nada é gravado.
      if (!ctx.google.hasFeature('email')) return c.json({ error: 'feature_unavailable' }, 409);
      const n = Number(c.req.param('n'));
      const base = await mailSummaryById(ctx.db, c.req.param('id'));
      if (!base || !Number.isInteger(n) || n < 0) return c.json({ error: 'not_found' }, 404);
      const client = ctx.google.apiClient();
      if (!client) return c.json({ error: 'google_unreachable' }, 502);
      // uma operação pesada do Gmail por vez no servidor; a vaga volta quando o corpo da resposta sai (§14.2)
      const release = await ctx.slots.gmailAttachment.acquire(c.req.raw.signal);
      if (release === null) return new Response(null, { status: 499 });
      try {
        const full = await fetchMailFull(client, base.id, c.req.raw.signal);
        const part = attachmentParts(full.payload)[n];
        if (!part) {
          release();
          return c.json({ error: 'not_found' }, 404);
        }
        const bytes = await fetchAttachmentBytes(client, base.id, part, c.req.raw.signal);
        // o nome que a tela mostra (imagem embutida sem nome vira imagem-<n>.<ext>, §6.1)
        const filename = parseMessageBody(full.payload).attachments[n]?.filename ?? '';
        const body = new ReadableStream<Uint8Array>({
          start(ctrl) {
            ctrl.enqueue(bytes);
            ctrl.close();
          },
        });
        return new Response(releaseWhenSettled(body, release), {
          status: 200,
          headers: {
            'content-type': 'application/octet-stream',
            'content-disposition': attachmentDisposition(filename),
            'content-length': String(bytes.length),
            'x-content-type-options': 'nosniff',
            'cache-control': 'no-store',
          },
        });
      } catch (err) {
        release();
        // o navegador desistiu durante o backoff de 429: não é falha do Google
        if (err instanceof SyncAborted) return new Response(null, { status: 499 });
        return unreachable(c, err, 'mail_attachment_failed');
      }
    })
    .post('/api/mail/messages/:id/read', async (c) => {
      const row = await getMailMessage(ctx.db, c.req.param('id'));
      if (!row) return c.json({ error: 'not_found' }, 404);
      if (row.unread === 0) return c.body(null, 204);
      const client = ctx.google.apiClient();
      if (!client) return c.json({ error: 'google_unreachable' }, 502);
      try {
        await markMailReadRemote(client, row.id);
      } catch (err) {
        return unreachable(c, err, 'mail_mark_read_failed');
      }
      await markMailRead(ctx.db, row.id);
      return c.body(null, 204);
    })
    .post(
      '/api/mail/send',
      async (c, next) => {
        if (!isMultipart(c)) return next();
        // antes do bodyLimit: sem content-length, ele juntaria o corpo inteiro na memória antes do handler e fora da vaga
        if (!/^\d+$/.test(c.req.header('content-length') ?? '')) return c.json({ error: 'length_required' }, 411);
        return mailBodyLimit(c, next);
      },
      async (c) => {
        if (isMultipart(c)) return sendMultipart(c);
        const parsed = SendBody.safeParse(await c.req.json().catch(() => null));
        if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
        const input = parsed.data;
        if (!ctx.google.hasFeature('email')) return c.json({ error: 'feature_unavailable' }, 409);
        if (sends.has(input.clientId)) return c.json({ error: 'duplicate' }, 409);
        sends.set(input.clientId, 'inflight');
        let sent = false;
        try {
          const original = input.replyToId === null ? null : await getMailMessage(ctx.db, input.replyToId);
          if (input.replyToId !== null && !original) return c.json({ error: 'not_found' }, 404);
          const client = ctx.google.apiClient();
          const from = ctx.google.email;
          if (!client || !from) return c.json({ error: 'google_unreachable' }, 502);
          const raw = buildRawMessage({
            from,
            to: input.to,
            cc: input.cc,
            subject: input.subject,
            body: input.body,
            inReplyTo: original?.message_id_header ?? null,
            references: original?.references_header ?? null,
          });
          try {
            const r = await sendMail(client, raw, original?.thread_id ?? null);
            sent = true;
            ctx.logger.info({ event: 'mail_sent', reply: original !== null }, 'e-mail enviado');
            return c.json({ id: r.id }, 201);
          } catch (err) {
            return unreachable(c, err, 'mail_send_failed');
          }
        } finally {
          if (sent) sends.set(input.clientId, 'sent');
          else sends.delete(input.clientId);
        }
      },
    )
    .get('/api/mail/rules', async (c) => c.json<MailRule[]>(await mailRulesQuery(ctx.db)))
    .put('/api/mail/rules', async (c) => {
      const parsed = RulesBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
      const rules = parsed.data.rules;
      const now = Math.floor(Date.now() / 1000);
      const saved = await ctx.db.transaction(async (tx) => {
        const ids = [...new Set(rules.flatMap((r) => (r.courseId === null ? [] : [r.courseId])))];
        if (ids.length > 0) {
          const found = await tx.all<{ id: number }>(`SELECT id FROM courses WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
          if (found.length !== ids.length) return false;
        }
        await replaceMailRules(tx, rules.map((r) => ({ field: r.field, pattern: r.pattern, category: r.category, course_id: r.courseId })));
        await reclassifyMailIn(tx, now);
        return true;
      });
      if (!saved) return c.json({ error: 'invalid_body' }, 400);
      return c.json<MailRule[]>(await mailRulesQuery(ctx.db));
    });
}
