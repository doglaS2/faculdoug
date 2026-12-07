import { createFetchHttpClient, ParseError, parseRuMenu, replaceRuWeek } from '@faculdoug/core';
import { userAgent } from './config';
import type { AppContext } from './context';
import { Scheduler } from './scheduler';

export const RU_CAMPUS = 'Alegrete';
export const RU_MENU_TIMEOUT_MS = 10_000;

/**
 * Baixa a página pública `<GURI_BASE_URL>run/publico/` sem sessão, lê a tabela de Alegrete e substitui
 * a semana publicada em `ctx.db` (design §1 e §4 de add-ru-menu). Nunca lança e nunca loga o HTML.
 */
export async function refreshRuMenu(ctx: AppContext, signal: AbortSignal): Promise<void> {
  try {
    if (signal.aborted) return;
    const base = ctx.config.guriBaseUrl.endsWith('/') ? ctx.config.guriBaseUrl : `${ctx.config.guriBaseUrl}/`;
    const http = createFetchHttpClient({ userAgent: userAgent(), timeoutMs: RU_MENU_TIMEOUT_MS });
    let res: Awaited<ReturnType<typeof http.send>>;
    try {
      res = await http.send({ method: 'GET', url: `${base}run/publico/`, timeoutMs: RU_MENU_TIMEOUT_MS });
    } catch {
      ctx.logger.warn({ event: 'ru_menu_error', code: 'network' }, 'falha ao buscar o cardápio do RU');
      return;
    }
    if (res.status < 200 || res.status >= 300) {
      ctx.logger.warn({ event: 'ru_menu_error', code: 'network' }, 'falha ao buscar o cardápio do RU');
      return;
    }
    const html = res.text('iso-8859-1');

    if (signal.aborted) return;
    const week = parseRuMenu(html, RU_CAMPUS);
    if (week === null || week.meals.length === 0) {
      ctx.logger.warn({ event: 'ru_menu_empty' }, 'cardápio do RU sem refeições');
      return;
    }

    if (signal.aborted) return;
    try {
      await replaceRuWeek(ctx.db, week, Math.floor(Date.now() / 1000));
    } catch {
      ctx.logger.warn({ event: 'ru_menu_error', code: 'db' }, 'falha ao gravar o cardápio do RU');
      return;
    }
    ctx.logger.info({ event: 'ru_menu_ok', meals: week.meals.length }, 'cardápio do RU atualizado');
  } catch (err) {
    const code = err instanceof ParseError ? 'parse_ru_menu' : 'unknown';
    ctx.logger.warn({ event: 'ru_menu_error', code }, 'falha ao processar o cardápio do RU');
  }
}

export function createRuMenuScheduler(ctx: AppContext): Scheduler {
  return new Scheduler({
    runner: ({ signal }) => refreshRuMenu(ctx, signal),
    hasCredential: () => true,
    manualMinIntervalMs: 0,
    intervalMs: ctx.config.ruMenuSyncIntervalMs,
    onError: (err) =>
      ctx.logger.error({ err: { name: (err as Error).name, message: (err as Error).message } }, 'erro na sincronização do RU'),
  });
}
