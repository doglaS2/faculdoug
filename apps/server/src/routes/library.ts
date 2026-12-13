// Rotas da Biblioteca / Pergamum (design §4.3 da change add-library).
import {
  displayCourseName,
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
  type LibrarySearchResponse,
} from '@faculdoug/core';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context';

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
  return new Hono()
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
