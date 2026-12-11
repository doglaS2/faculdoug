// `pnpm smoke:google -- --user <matrícula> [--key-stdin]` (design §14 da change add-google-workspace-integration e
// §15 da change add-multi-user-sessions): só auditoria, manual, SOMENTE LEITURA. Lê `google-client` do cofre global e
// `google-token` do cofre do aluno, faz refresh e lê a Agenda. Imprime apenas chaves de
// uma allowlist com contagens e booleanos: nenhum e-mail, título, link ou token. Nunca chama modify, send ou create.
// Desde a G2, com o e-mail concedido, lê a janela da caixa de entrada (só metadata) e conta por categoria com as
// regras e as cadeiras do termo atual do banco do app, lido SOMENTE LEITURA (sem banco: as regras-semente).
// Desde a G4, com o Chat concedido, lista os espaços e lê uma amostra de mensagens (só GETs) para contar por tipo
// e conferir se o `sub` da conta aparece como remetente (`users/<sub>`).
// Sai com código ≠ 0 se o refresh falhar ou se a Agenda não estiver concedida.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createGoogleHttp,
  fetchAgendaSnapshot,
  fetchMailSnapshot,
  listChatSpaces,
  GoogleClient,
  googleEndpoints,
  grantedFeatures,
  loadClassifier,
  runMigrations,
  type GoogleEndpoints,
  type GoogleHttp,
} from '../packages/core/src/index';
import { loadConfig, userAgent } from '../apps/server/src/config';
import { openNodeDb, openReadonlyDb } from '../apps/server/src/db-node';
import { createVault } from '../apps/server/src/file-vault';
import { clientSlot, tokenSlot, type GoogleClientSecret, type GoogleTokenRecord, type JsonSlot } from '../apps/server/src/google/credentials';
import { deriveKey, readMasterKeyForCli } from '../apps/server/src/master-key';
import { openRegistry } from '../apps/server/src/registry/db';
import { findUserByMatricula } from '../apps/server/src/registry/users';

export const SMOKE_GOOGLE_KEYS = [
  'refresh',
  'grantedFeatures.agenda',
  'grantedFeatures.email',
  'grantedFeatures.chat',
  'calendars',
  'events',
  'invitesPending',
  'withMeet',
  'inboxWindow',
  'unread',
  'byCategory.professores',
  'byCategory.coordenacao',
  'byCategory.secretaria',
  'byCategory.outros',
  'spaces',
  'byType.dm',
  'byType.group',
  'byType.space',
  'messagesSample',
  'selfIdMatches',
] as const;

/** Espaços mais recentes lidos na amostra do Chat (uma página cada). */
export const CHAT_SAMPLE_SPACES = 5;
export type SmokeGoogleKey = (typeof SMOKE_GOOGLE_KEYS)[number];

export const NO_GOOGLE_MESSAGE = 'Sem cliente ou token Google no chaveiro. Conecte a conta Google no app primeiro.';

/** `chave=valor` só para chaves da allowlist e valores number | boolean | 'ok' | 'fail'. */
export function formatSmokeGoogleLine(key: SmokeGoogleKey, value: number | boolean | 'ok' | 'fail'): string {
  if (!(SMOKE_GOOGLE_KEYS as readonly string[]).includes(key)) throw new Error(`chave fora da allowlist: ${key}`);
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error(`valor não permitido para ${key}`);
  return `${key}=${String(value)}`;
}

export interface SmokeGoogleOptions {
  store: { client: JsonSlot<GoogleClientSecret>; token: JsonSlot<GoogleTokenRecord> };
  endpoints: GoogleEndpoints;
  http: GoogleHttp;
  print: (line: string) => void;
  /** Segundos Unix UTC. */
  now?: number;
  /** Banco do app, aberto só para leitura das regras e das cadeiras; `null` ou inexistente: regras-semente. */
  appDbPath?: string | null;
}

/**
 * Classificador do smoke: um banco em memória com as migrations (regras-semente) e, se o banco do app existir,
 * as regras, as cadeiras e o termo atual copiados dele em modo somente leitura.
 */
async function smokeClassifier(appDbPath: string | null | undefined, now: number) {
  const mem = openNodeDb(':memory:');
  await runMigrations(mem);
  if (appDbPath && existsSync(appDbPath)) {
    const ro = openReadonlyDb(appDbPath);
    try {
      type Row = Record<string, unknown>;
      const rules = ro.all<Row>('SELECT position, field, pattern, category, course_id FROM mail_rules ORDER BY position, id');
      const courses = ro.all<Row>('SELECT id, shortname, fullname, term_year, term_period FROM courses');
      const meta = ro.all<{ key: string; value: string }>("SELECT key, value FROM meta WHERE key IN ('current_term', 'current_term_source')");
      await mem.run('DELETE FROM mail_rules');
      for (const c of courses) {
        await mem.run('INSERT INTO courses (id, shortname, fullname, term_year, term_period, view_url, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0)', [c.id, c.shortname, c.fullname, c.term_year, c.term_period, '']);
      }
      for (const r of rules) {
        await mem.run('INSERT INTO mail_rules (position, field, pattern, category, course_id) VALUES (?, ?, ?, ?, ?)', [r.position, r.field, r.pattern, r.category, r.course_id]);
      }
      for (const m of meta) await mem.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [m.key, m.value]);
    } finally {
      ro.close();
    }
  }
  const classify = await loadClassifier(mem, now);
  mem.close();
  return classify;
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
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  try {
    const rows = await fetchAgendaSnapshot(client, now);
    out('events', rows.length);
    out('invitesPending', rows.filter((r) => r.response_status === 'needsAction' && r.organizer_self === 0).length);
    out('withMeet', rows.filter((r) => r.meet_url !== null).length);
  } catch {
    out('events', 'fail');
    return 1;
  }
  if (granted.includes('email')) {
    try {
      // só GETs: messages.list (janela e não lidas) e messages.get com format=metadata
      const snap = await fetchMailSnapshot(client, new Set());
      out('inboxWindow', snap.windowIds.size);
      out('unread', [...snap.windowIds].filter((id) => snap.unreadIds.has(id)).length);
      const classify = await smokeClassifier(opts.appDbPath, now);
      const by = { professores: 0, coordenacao: 0, secretaria: 0, outros: 0 };
      for (const m of snap.metas) by[classify({ from_name: m.fromName, from_email: m.fromEmail, subject: m.subject }).category]++;
      out('byCategory.professores', by.professores);
      out('byCategory.coordenacao', by.coordenacao);
      out('byCategory.secretaria', by.secretaria);
      out('byCategory.outros', by.outros);
    } catch {
      out('inboxWindow', 'fail');
      return 1;
    }
  }
  if (granted.includes('chat')) {
    try {
      const spaces = await listChatSpaces(client);
      out('spaces', spaces.length);
      out('byType.dm', spaces.filter((s) => s.type === 'DIRECT_MESSAGE').length);
      out('byType.group', spaces.filter((s) => s.type === 'GROUP_CHAT').length);
      out('byType.space', spaces.filter((s) => s.type === 'SPACE').length);
      // amostra: uma página das conversas mais recentes, só leitura
      const recent = [...spaces].sort((a, b) => (b.lastActiveAt ?? 0) - (a.lastActiveAt ?? 0)).slice(0, CHAT_SAMPLE_SPACES);
      const self = `users/${token.sub}`;
      let sample = 0;
      let matches = false;
      for (const s of recent) {
        const res = await client.getJson<{ messages?: { sender?: { name?: unknown } }[] }>(
          'chat',
          `${opts.endpoints.chat}/${s.name}/messages?pageSize=50&orderBy=${encodeURIComponent('createTime desc')}`,
        );
        const msgs = Array.isArray(res.messages) ? res.messages : [];
        sample += msgs.length;
        if (msgs.some((m) => m.sender?.name === self)) matches = true;
      }
      out('messagesSample', sample);
      out('selfIdMatches', matches);
    } catch {
      out('spaces', 'fail');
      return 1;
    }
  }
  return 0;
}

export const SMOKE_GOOGLE_USAGE = 'Uso: pnpm smoke:google -- --user <matrícula> [--key-stdin]';

/** `--user <matrícula>` (obrigatória) e `--key-stdin`, em qualquer ordem; repetida, desconhecida ou sem valor: `null`. */
export function parseSmokeGoogleArgs(argv: string[]): { user: string; keyStdin: boolean } | null {
  let user: string | null = null;
  let keyStdin = false;
  const seen = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const opt = argv[i]!;
    if (seen.has(opt)) return null;
    seen.add(opt);
    if (opt === '--key-stdin') {
      keyStdin = true;
    } else if (opt === '--user') {
      const value = argv[++i];
      if (value === undefined || !/^\d{6,12}$/.test(value)) return null;
      user = value;
    } else {
      return null;
    }
  }
  return user === null ? null : { user, keyStdin };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = parseSmokeGoogleArgs(process.argv.slice(2));
  if (args === null) {
    console.error(SMOKE_GOOGLE_USAGE);
    process.exit(3);
  }
  const config = loadConfig();
  const masterKey = await readMasterKeyForCli(args.keyStdin ? ['--key-stdin'] : [], process.env);
  const registry = await openRegistry(config.dataDir);
  const user = await findUserByMatricula(registry, args.user);
  registry.close();
  if (user === null) {
    console.log(NO_GOOGLE_MESSAGE);
    process.exit(2);
  }
  const code = await runSmokeGoogle({
    store: {
      client: clientSlot(createVault({ dir: join(config.dataDir, 'vault'), key: deriveKey(masterKey, 'global') })('google-client')),
      token: tokenSlot(createVault({ dir: join(config.dataDir, 'users', user.id, 'vault'), key: deriveKey(masterKey, `user:${user.id}`) })('google-token')),
    },
    endpoints: googleEndpoints(config.googleBaseUrl || undefined),
    http: createGoogleHttp(userAgent()),
    print: (line) => console.log(line),
    appDbPath: join(config.dataDir, 'users', user.id, 'faculdoug.db'),
  });
  process.exit(code);
}
