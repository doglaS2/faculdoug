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
  normalizeName,
  sendMail,
  parseMessageBody,
  reclassifyMailIn,
  replaceMailRules,
  toMailDetail,
  type MailDetail,
  type MailListResponse,
  type MailRule,
} from '@faculdoug/core';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context';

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
      try {
        const full = await fetchMailFull(client, base.id);
        const part = attachmentParts(full.payload)[n];
        if (!part) return c.json({ error: 'not_found' }, 404);
        const bytes = await fetchAttachmentBytes(client, base.id, part);
        return new Response(bytes, {
          status: 200,
          headers: {
            'content-type': 'application/octet-stream',
            'content-disposition': attachmentDisposition(part.filename ?? ''),
            'content-length': String(bytes.length),
            'x-content-type-options': 'nosniff',
            'cache-control': 'no-store',
          },
        });
      } catch (err) {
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
    .post('/api/mail/send', async (c) => {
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
    })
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
