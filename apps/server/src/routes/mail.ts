import {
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
  normalizeName,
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

/** Falha ao falar com o Google na hora (leitura ou marcação): 502, sem reenvio. */
export function isGoogleFailure(err: unknown): boolean {
  return err instanceof GoogleApiError || err instanceof GoogleAuthError || err instanceof GoogleParseError || err instanceof HttpTransportError;
}

/** Rotas da caixa de entrada (design §7.2.1, §7.3 e §10 da change add-google-workspace-integration). */
export function mailRoutes(ctx: AppContext) {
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
