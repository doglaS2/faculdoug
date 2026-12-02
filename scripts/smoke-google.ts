// `pnpm smoke:google` (design §14 da change add-google-workspace-integration): só auditoria, manual, SOMENTE
// LEITURA. Lê `google-client` e `google-token` do chaveiro, faz refresh e lê a Agenda. Imprime apenas chaves de
// uma allowlist com contagens e booleanos: nenhum e-mail, título, link ou token. Nunca chama modify, send ou create.
// Sai com código ≠ 0 se o refresh falhar ou se a Agenda não estiver concedida.
import { fileURLToPath } from 'node:url';
import {
  createGoogleHttp,
  fetchAgendaSnapshot,
  GoogleClient,
  googleEndpoints,
  grantedFeatures,
  type GoogleEndpoints,
  type GoogleHttp,
} from '../packages/core/src/index';
import { loadConfig, userAgent } from '../apps/server/src/config';
import { GoogleCredentialStore } from '../apps/server/src/google/credentials';

export const SMOKE_GOOGLE_KEYS = [
  'refresh',
  'grantedFeatures.agenda',
  'grantedFeatures.email',
  'grantedFeatures.chat',
  'calendars',
  'events',
  'invitesPending',
  'withMeet',
] as const;
export type SmokeGoogleKey = (typeof SMOKE_GOOGLE_KEYS)[number];

export const NO_GOOGLE_MESSAGE = 'Sem cliente ou token Google no chaveiro. Conecte a conta Google no app primeiro.';

/** `chave=valor` só para chaves da allowlist e valores number | boolean | 'ok' | 'fail'. */
export function formatSmokeGoogleLine(key: SmokeGoogleKey, value: number | boolean | 'ok' | 'fail'): string {
  if (!(SMOKE_GOOGLE_KEYS as readonly string[]).includes(key)) throw new Error(`chave fora da allowlist: ${key}`);
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error(`valor não permitido para ${key}`);
  return `${key}=${String(value)}`;
}

export interface SmokeGoogleOptions {
  store: Pick<GoogleCredentialStore, 'client' | 'token'>;
  endpoints: GoogleEndpoints;
  http: GoogleHttp;
  print: (line: string) => void;
  /** Segundos Unix UTC. */
  now?: number;
}

/** Roda o smoke e devolve o código de saída. */
export async function runSmokeGoogle(opts: SmokeGoogleOptions): Promise<number> {
  const secret = opts.store.client.load();
  const token = opts.store.token.load();
  if (!secret || !token) {
    opts.print(NO_GOOGLE_MESSAGE);
    return 2;
  }
  const out = (key: SmokeGoogleKey, value: number | boolean | 'ok' | 'fail') => opts.print(formatSmokeGoogleLine(key, value));
  const granted = grantedFeatures(token.scopes);
  const client = new GoogleClient({ ...secret, refreshToken: token.refreshToken, http: opts.http, endpoints: opts.endpoints });
  let list: { items?: { selected?: boolean; hidden?: boolean }[] };
  try {
    list = await client.getJson('calendar', `${opts.endpoints.calendar}/users/me/calendarList?minAccessRole=reader&maxResults=250`);
  } catch {
    // Sem mensagem de erro na saída: ela pode trazer dados da conta.
    out('refresh', 'fail');
    return 1;
  }
  out('refresh', 'ok');
  out('grantedFeatures.agenda', granted.includes('agenda'));
  out('grantedFeatures.email', granted.includes('email'));
  out('grantedFeatures.chat', granted.includes('chat'));
  if (!granted.includes('agenda')) return 1;
  out('calendars', (list.items ?? []).filter((c) => c.selected === true && c.hidden !== true).length);
  try {
    const rows = await fetchAgendaSnapshot(client, opts.now ?? Math.floor(Date.now() / 1000));
    out('events', rows.length);
    out('invitesPending', rows.filter((r) => r.response_status === 'needsAction' && r.organizer_self === 0).length);
    out('withMeet', rows.filter((r) => r.meet_url !== null).length);
  } catch {
    out('events', 'fail');
    return 1;
  }
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const config = loadConfig();
  const code = await runSmokeGoogle({
    store: new GoogleCredentialStore(config.credentials),
    endpoints: googleEndpoints(config.googleBaseUrl || undefined),
    http: createGoogleHttp(userAgent()),
    print: (line) => console.log(line),
  });
  process.exit(code);
}
