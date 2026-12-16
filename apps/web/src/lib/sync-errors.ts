// Texto humano do `error_code` de uma sincronização (design.md §16). O código cru nunca aparece na tela.

export type SyncSource = 'moodle' | 'guri' | 'google';

export interface SyncErrorText {
  /** `warning` quando a falha é de fora (o GURI caiu) e os dados anteriores seguem valendo; `error` no resto. */
  tone: 'warning' | 'error';
  /** Rótulo curto (pill, bandeja Mais). */
  title: string;
  /** Frase completa (tooltip, linha de detalhe). */
  detail: string;
  /** Estado curto da linha da fonte nas Configurações. */
  short: string;
}

const SOURCE_NAME: Record<SyncSource, string> = { moodle: 'Moodle', guri: 'GURI', google: 'Google' };

export const GURI_UNAVAILABLE_DETAIL =
  'O GURI costuma ficar indisponível de madrugada e em alguns fins de semana. Tentamos de novo sozinhos.';

/** Traduz o `error_code` gravado em `sync_runs`. Código desconhecido (ou nulo) vira texto genérico. */
export function syncErrorText(code: string | null | undefined, source: SyncSource): SyncErrorText {
  const name = SOURCE_NAME[source];
  const c = code ?? '';
  if (c === 'guri_unavailable') {
    return { tone: 'warning', title: 'GURI fora do ar', detail: GURI_UNAVAILABLE_DETAIL, short: 'Fora do ar' };
  }
  const error = (detail: string, short = 'Com erro'): SyncErrorText => ({ tone: 'error', title: 'Erro ao sincronizar', detail, short });
  if (c === 'session_expired' || c === 'invalid_credentials' || c === 'captcha_required' || c === 'reconnect_required') {
    return error(`A sessão do ${name} expirou. Entre de novo para voltar a sincronizar.`, 'Sessão expirada');
  }
  if (c === 'network' || c === 'login_unexpected') {
    return error(`Não conseguimos falar com o ${name}. Tentamos de novo sozinhos.`);
  }
  if (c === 'google_rate_limited') return error('O Google pediu uma pausa. Tentamos de novo sozinhos.');
  if (c.startsWith('api_disabled:') || c.startsWith('scope_missing:')) {
    return error('Uma parte do Google não está liberada para o app. Veja o card do Google.');
  }
  if (c.startsWith('parse_') || c.startsWith('ajax_')) {
    return error(`Não conseguimos ler uma página do ${name}. Os dados anteriores continuam valendo.`);
  }
  return error(`Algo deu errado ao sincronizar o ${name}. Tentamos de novo sozinhos.`);
}
