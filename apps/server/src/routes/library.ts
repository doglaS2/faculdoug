// Rotas da Biblioteca / Pergamum (design §4.3 da change add-library) e empréstimos do Meu Pergamum (design §16.4 e
// §16.6 da change add-push-notifications).
import {
  displayCourseName,
  getMeta,
  isRenewable,
  listLibraryLoans,
  localDate,
  HttpTransportError,
  isSameTerm,
  listGuriClasses,
  loadCurrentTerm,
  ParseError,
  PergamumStatusError,
  toTerm,
  type LibraryBibliographyResponse,
  type LibraryCopiesResponse,
  type LibraryError,
  type LibraryLoansResponse,
  type LibraryRenewError,
  type LibraryRenewResponse,
  type LibrarySearchResponse,
} from '@faculdoug/core';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context';
import { createRenewGuard } from '../renew-guard';
import { smallBody } from './small-body';

const SearchQuery = z
  .object({
    q: z
      .string()
      .transform((s) => s.trim())
      .refine((s) => s.length >= 3 && s.length <= 120),
    page: z
      .string()
      .regex(/^[1-9]\d*$/)
      .transform(Number)
      .refine((n) => n >= 1 && n <= 50)
      .optional(),
  })
  .strict();

const EmptyQuery = z.object({}).strict();

const LoanKey = z
  .object({ codExemplar: z.string().min(1).max(40), codBibliotecaExemplar: z.string().min(1).max(40) })
  .strict();
const RenewBody = z
  .object({ items: z.array(LoanKey).min(1).max(20) })
  .strict()
  // O mesmo exemplar duas vezes renovaria duas vezes.
  .refine(
    (b) =>
      new Set(b.items.map((i) => `${i.codExemplar}\u0000${i.codBibliotecaExemplar}`)).size === b.items.length,
  );
const renewError = (error: LibraryRenewError) => ({ error });
const TITLE_ID = /^\d{1,10}$/;

type LibraryRouteName = 'search' | 'copies' | 'bibliography';

/**
 * `pergamum_unreachable` só quando o Pergamum está fora do ar: rede, timeout, redirect (página de
 * manutenção), 5xx ou 200 sem JSON (página de manutenção em HTML). 4xx e resposta sem a estrutura
 * esperada são erro do lado do app e viram `pergamum_unexpected`, com mensagem genérica na web.
 */
function handleLibraryError(ctx: AppContext, c: Context, route: LibraryRouteName, err: unknown) {
  let error: Extract<LibraryError, 'pergamum_unreachable' | 'pergamum_unexpected'>;
  let reason: string;
  if (err instanceof PergamumStatusError) {
    error = err.status >= 500 || err.status === 200 ? 'pergamum_unreachable' : 'pergamum_unexpected';
    reason = `${err.name}:${err.status}`;
  } else if (err instanceof HttpTransportError) {
    error = 'pergamum_unreachable';
    reason = `${err.name}:${err.kind}`;
  } else if (err instanceof ParseError) {
    error = 'pergamum_unexpected';
    reason = err.name;
  } else {
    throw err;
  }
  // Sem texto buscado, código da disciplina nem corpo da resposta; chave `reason` porque LOG_REDACT mascara `code`.
  ctx.logger.warn({ event: 'library_failed', route, reason }, 'falha ao consultar o Pergamum');
  return c.json<{ error: LibraryError }>({ error }, 502);
}

export function libraryRoutes(ctx: AppContext) {
  // Trava de repetição da renovação, deste aluno (harden-delta-review-findings, D-6).
  const renewGuard = createRenewGuard();
  return new Hono()
    .get('/api/library/loans', async (c) => {
      if (!EmptyQuery.safeParse(c.req.query()).success)
        return c.json<{ error: LibraryError }>({ error: 'invalid_query' }, 400);
      if (ctx.pergamumTokens.load() === null) {
        const reconnect = (await getMeta(ctx.db, 'pergamum_auth_problem')) === 'reconnect_required';
        return c.json<LibraryLoansResponse>({
          status: reconnect ? 'reconnect_required' : 'not_connected',
          syncedAt: null,
          loans: [],
        });
      }
      const today = localDate(Math.floor(Date.now() / 1000));
      const syncedAt = Number(await getMeta(ctx.db, 'pergamum_loans_synced_at')) || null;
      const loans = (await listLibraryLoans(ctx.db)).map((l) => ({
        codExemplar: l.codExemplar,
        codBibliotecaExemplar: l.codBibliotecaExemplar,
        title: l.title,
        library: l.library,
        dueDate: l.dueDate,
        renewals: l.renewals,
        renewalsAllowed: l.renewalsAllowed,
        reserved: l.reserved,
        renewable: isRenewable(l, today),
      }));
      return c.json<LibraryLoansResponse>({ status: 'ok', syncedAt, loans });
    })
    .post('/api/library/loans/renew', smallBody(), async (c) => {
      const parsed = RenewBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json(renewError('invalid_body'), 400);
      const now = Math.floor(Date.now() / 1000);
      // Só o que está no retrato e é renovável, sem chamar o Pergamum (design §16.4).
      const today = localDate(now);
      const snapshot = await listLibraryLoans(ctx.db);
      const allowed = parsed.data.items.every((item) =>
        snapshot.some(
          (l) =>
            l.codExemplar === item.codExemplar &&
            l.codBibliotecaExemplar === item.codBibliotecaExemplar &&
            isRenewable(l, today),
        ),
      );
      if (!allowed) return c.json(renewError('not_renewable'), 400);
      const items = parsed.data.items;
      if (renewGuard.blocked(items, now)) return c.json(renewError('renew_too_soon'), 409);
      renewGuard.hold(items, now);
      const outcome = await ctx.pergamumLoans.renew(items, now);
      // Os 30 s contam do fim da renovação; o que não foi renovado sai da trava.
      const done = Math.floor(Date.now() / 1000);
      const renewed =
        outcome.kind === 'unknown'
          ? items
          : outcome.kind === 'ok'
            ? items.filter((i) => outcome.results.some((r) => r.ok && r.codExemplar === i.codExemplar))
            : [];
      renewGuard.release(items);
      renewGuard.hold(renewed, done);
      switch (outcome.kind) {
        case 'reconnect':
          return c.json(renewError('pergamum_reconnect'), 409);
        case 'unavailable':
          ctx.logger.warn(
            { event: 'pergamum_renew', items: parsed.data.items.length, ok: 0, outcome: 'unavailable' },
            'renovação não feita',
          );
          return c.json(renewError('pergamum_unavailable'), 502);
        case 'unknown':
          ctx.logger.warn(
            { event: 'pergamum_renew', items: parsed.data.items.length, ok: null, outcome: 'unknown' },
            'renovação sem confirmação',
          );
          return c.json(renewError('pergamum_renew_unknown'), 502);
        case 'ok':
          ctx.logger.info(
            {
              event: 'pergamum_renew',
              items: parsed.data.items.length,
              ok: outcome.results.filter((r) => r.ok).length,
            },
            'renovação',
          );
          return c.json<LibraryRenewResponse>({ results: outcome.results });
      }
    })
    .get('/api/library/search', async (c) => {
      const parsed = SearchQuery.safeParse(c.req.query());
      if (!parsed.success) return c.json<{ error: LibraryError }>({ error: 'invalid_query' }, 400);
      try {
        const res = await ctx.library.search(parsed.data.q, parsed.data.page ?? 1);
        return c.json<LibrarySearchResponse>(res);
      } catch (err) {
        return handleLibraryError(ctx, c, 'search', err);
      }
    })
    .get('/api/library/titles/:id/copies', async (c) => {
      if (!EmptyQuery.safeParse(c.req.query()).success) {
        return c.json<{ error: LibraryError }>({ error: 'invalid_query' }, 400);
      }
      const id = c.req.param('id');
      if (!TITLE_ID.test(id)) return c.json<{ error: LibraryError }>({ error: 'invalid_query' }, 400);
      try {
        const res = await ctx.library.copies(id);
        if (res === null) return c.json<{ error: LibraryError }>({ error: 'not_found' }, 404);
        return c.json<LibraryCopiesResponse>(res);
      } catch (err) {
        return handleLibraryError(ctx, c, 'copies', err);
      }
    })
    .get('/api/library/bibliography', async (c) => {
      if (!EmptyQuery.safeParse(c.req.query()).success) {
        return c.json<{ error: LibraryError }>({ error: 'invalid_query' }, 400);
      }
      const now = Math.floor(Date.now() / 1000);
      const current = await loadCurrentTerm(ctx.db, now);
      const classes = (await listGuriClasses(ctx.db)).filter((row) =>
        isSameTerm(toTerm(row.term_year, row.term_period), current),
      );
      if (classes.length === 0) return c.json<LibraryBibliographyResponse>({ courses: [], missing: [] });
      try {
        const res = await ctx.library.bibliography(
          classes.map((row) => ({ code: row.code, name: displayCourseName(row.name) })),
        );
        return c.json<LibraryBibliographyResponse>(res);
      } catch (err) {
        return handleLibraryError(ctx, c, 'bibliography', err);
      }
    });
}
