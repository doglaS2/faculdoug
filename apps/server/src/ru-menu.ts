import { createFetchHttpClient, ParseError, parseRuMenu, replaceRuWeek } from '@faculdoug/core';
import { userAgent } from './config';
import { Scheduler } from './scheduler';
import type { ServerContext } from './server-context';

export const RU_CAMPUS = 'Alegrete';
export const RU_MENU_TIMEOUT_MS = 10_000;

/**
 * Baixa a página pública `<GURI_BASE_URL>run/publico/` sem sessão, lê a tabela de Alegrete e grava a semana publicada
 * na base de cada aluno aberto (design §1 e §4 de add-ru-menu; §11.1 de add-multi-user-sessions): uma busca para todos.
 * Nunca lança e nunca loga o HTML.
 */
export async function refreshRuMenu(server: ServerContext, signal: AbortSignal): Promise<void> {
  const { config, logger } = server;
  try {
    if (signal.aborted) return;
    const base = config.guriBaseUrl.endsWith('/') ? config.guriBaseUrl : `${config.guriBaseUrl}/`;
    const http = createFetchHttpClient({ userAgent: userAgent(), timeoutMs: RU_MENU_TIMEOUT_MS });
    let res: Awaited<ReturnType<typeof http.send>>;
    try {
      res = await http.send({ method: 'GET', url: `${base}run/publico/`, timeoutMs: RU_MENU_TIMEOUT_MS });
    } catch {
      logger.warn({ event: 'ru_menu_error', code: 'network' }, 'falha ao buscar o cardápio do RU');
      return;
    }
    if (res.status < 200 || res.status >= 300) {
      logger.warn({ event: 'ru_menu_error', code: 'network' }, 'falha ao buscar o cardápio do RU');
      return;
    }
    const html = res.text('iso-8859-1');

    if (signal.aborted) return;
    const week = parseRuMenu(html, RU_CAMPUS);
    if (week === null || week.meals.length === 0) {
      logger.warn({ event: 'ru_menu_empty' }, 'cardápio do RU sem refeições');
      return;
    }

    if (signal.aborted) return;
    server.ruWeek = week;
    const now = Math.floor(Date.now() / 1000);
    for (const ctx of server.students.open()) {
      // Um contexto fechado no meio do laço (exclusão, desligamento) já saiu do mapa e é pulado.
      if (!server.students.open().includes(ctx)) continue;
      try {
        await replaceRuWeek(ctx.db, week, now);
      } catch {
        logger.warn({ event: 'ru_menu_error', code: 'db' }, 'falha ao gravar o cardápio do RU');
      }
    }
    logger.info({ event: 'ru_menu_ok', meals: week.meals.length }, 'cardápio do RU atualizado');
  } catch (err) {
    const code = err instanceof ParseError ? 'parse_ru_menu' : 'unknown';
    logger.warn({ event: 'ru_menu_error', code }, 'falha ao processar o cardápio do RU');
  }
}

export function createRuMenuScheduler(server: ServerContext): Scheduler {
  return new Scheduler({
    runner: ({ signal }) => refreshRuMenu(server, signal),
    hasCredential: () => true,
    manualMinIntervalMs: 0,
    intervalMs: server.config.ruMenuSyncIntervalMs,
    onError: (err) =>
      server.logger.error({ err: { name: (err as Error).name, message: (err as Error).message } }, 'erro na sincronização do RU'),
  });
}
