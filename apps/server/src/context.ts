import { randomInt } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  createFetchHttpClient,
  createLock,
  GuriClient,
  isAuthCode,
  MoodleClient,
  getMeta,
  PergamumClient,
  reclassifyAllMail,
  runMigrations,
  runSync,
  setMeta,
  withThrottle,
  type AuthCode,
  type HttpClient,
  type RunSyncResult,
  type SourceResult,
  type UnipampaSource,
} from '@faculdoug/core';
import type { Logger } from 'pino';
import { userAgent, type Config } from './config';
import { removeLegacyPassword, SESSIONS_ENTRY, SessionStore, type EntryFactory } from './credentials';
import { openNodeDb, type NodeDb } from './db-node';
import { fileEntryFactory } from './file-vault';
import { GoogleAccount, type GoogleAccountOptions } from './google/account';
import type { GoogleEntryFactory } from './google/credentials';
import { LibraryService } from './library';
import { proxiedFetch } from './moodle-proxy';
import { createRuMenuScheduler } from './ru-menu';
import { Scheduler, type SyncRunner } from './scheduler';
import { checkServerAlerts, createServerWatch, nodeServerStatusDeps, readServerStatus, serverWatchActive, type ServerStatusDeps, type ServerWatch } from './server-status';

export type AuthProblem = { moodle: AuthCode | null; guri: AuthCode | null };

/** Gancho do agendador para `DELETE /api/session`: trava, aborta e espera a sincronização em curso. */
export interface SyncGate {
  lockAndWait(): Promise<void>;
  unlock(): void;
}

export interface AppContext {
  config: Config;
  logger: Logger;
  sessions: SessionStore;
  db: NodeDb;
  moodle: MoodleClient;
  guri: GuriClient;
  authProblem: AuthProblem;
  /** O `Scheduler` implementa o `SyncGate`; os testes podem trocar só o gate. */
  syncGate: SyncGate;
  scheduler: Scheduler;
  /** Conta Google (change add-google-workspace-integration), com agendador próprio. */
  google: GoogleAccount;
  /** Agendador público do cardápio do RU (design §4 da change add-ru-menu). */
  ruMenu: Scheduler;
  /** Biblioteca pública do Pergamum (design §4 da change add-library). */
  library: LibraryService;
  /** Leituras do estado do servidor (change add-server-status), com o `startedAt` deste processo. */
  serverStatusDeps: ServerStatusDeps;
  /** Vigia dos avisos do servidor (design §4 da change add-server-status); `main.ts` liga e desliga. */
  serverWatch: ServerWatch;
  createMoodleClient(): MoodleClient;
  createGuriClient(): GuriClient;
}

export const DB_FILES = ['faculdoug.db', 'faculdoug.db-wal', 'faculdoug.db-shm'];

export function deleteDbFiles(dataDir: string): void {
  for (const f of DB_FILES) rmSync(join(dataDir, f), { force: true });
}

export async function openDatabase(dataDir: string): Promise<NodeDb> {
  mkdirSync(dataDir, { recursive: true });
  const db = openNodeDb(join(dataDir, 'faculdoug.db'));
  await runMigrations(db);
  return db;
}

async function loadAuthProblem(db: NodeDb): Promise<AuthProblem> {
  const read = async (key: string) => {
    const v = await getMeta(db, key);
    return v && isAuthCode(v) ? v : null;
  };
  return { moodle: await read('auth_problem_moodle'), guri: await read('auth_problem_guri') };
}

export async function saveAuthProblem(ctx: AppContext): Promise<void> {
  await setMeta(ctx.db, 'auth_problem_moodle', ctx.authProblem.moodle ?? '');
  await setMeta(ctx.db, 'auth_problem_guri', ctx.authProblem.guri ?? '');
}

export interface ContextOptions {
  config: Config;
  logger: Logger;
  entryFactory?: EntryFactory;
  /** Só para testes: troca o executor da sincronização. */
  syncRunner?: SyncRunner;
  /** Só para testes: troca a fábrica do cliente Moodle (ex.: sem throttle). */
  createMoodleClient?: () => MoodleClient;
  /** Só para testes: troca o cliente GURI (ex.: sem throttle). */
  createGuriClient?: () => GuriClient;
  /** Só para testes: troca o cliente Pergamum (ex.: sem throttle ou cliente falso). */
  createPergamumClient?: () => PergamumClient;
  /** Chaveiro das entradas Google (`google-client`, `google-token`). */
  googleEntryFactory?: GoogleEntryFactory;
  /** Só para testes: HttpClients, listener e executor da conta Google. */
  google?: Pick<GoogleAccountOptions, 'http' | 'loopback' | 'syncRunner'>;
  /** Só para testes: leituras falsas do estado do servidor. */
  serverStatusDeps?: ServerStatusDeps;
}

/** Fábrica da entrada `unipampa-sessions` conforme o modo configurado. */
export function sessionEntryFactory(config: Config): EntryFactory | undefined {
  if (config.credentials !== 'file') return undefined;
  const vault = fileEntryFactory({ dir: join(config.dataDir, 'credentials'), keyFile: config.credentialsKeyFile ?? '' });
  return () => vault(SESSIONS_ENTRY);
}

/** Restaura os cookies salvos nos clientes atuais. Cookie inválido é tratado como ausente. */
export async function restoreSessions(ctx: AppContext): Promise<void> {
  const saved = ctx.sessions.load();
  if (!saved) return;
  if (saved.moodle !== null) await ctx.moodle.http.importCookies(saved.moodle).catch(() => undefined);
  if (saved.guri !== null) await ctx.guri.restore(saved.guri).catch(() => undefined);
}

/**
 * Regrava as sessões depois de uma execução. Execução abortada não grava. Por fonte:
 * pausou agora com `session_expired` → `null`; rodou (com ou sem erro) → cookies atuais do cliente; pulada → valor salvo antes.
 */
export async function persistSessions(ctx: AppContext, result: RunSyncResult): Promise<void> {
  const saved = ctx.sessions.load();
  if (!saved || result.aborted) return;
  const next = async (r: SourceResult, client: { http: HttpClient }, prev: string | null) =>
    r.authCode === 'session_expired' ? null : r.ran ? await client.http.exportCookies() : prev;
  ctx.sessions.save({
    username: saved.username,
    moodle: await next(result.moodle, ctx.moodle, saved.moodle),
    guri: await next(result.guri, ctx.guri, saved.guri),
    savedAt: Math.floor(Date.now() / 1000),
  });
}

/**
 * Uma execução de sincronização com o estado atual do contexto. Fonte pausada é pulada pelo core;
 * um novo código de pausa é aplicado só à fonte que o devolveu.
 */
export async function performSync(ctx: AppContext, opts: { sources?: UnipampaSource[]; signal: AbortSignal }): Promise<void> {
  if (!ctx.sessions.load()) return;
  const result = await runSync({
    db: ctx.db,
    moodle: ctx.moodle,
    guri: ctx.guri,
    now: Math.floor(Date.now() / 1000),
    authProblem: { ...ctx.authProblem },
    sources: opts.sources,
    signal: opts.signal,
  });
  if (result.aborted) return;
  await persistSessions(ctx, result);
  // Design §7.3 (G2): o fim de cada sincronização do Moodle reclassifica os e-mails guardados, sem rede.
  // O gancho fica aqui, e não no core do Moodle, para o sync do Moodle não depender do e-mail.
  if (result.moodle.ran) await reclassifyAllMail(ctx.db, Math.floor(Date.now() / 1000));
  // Design §4 da change add-vps-hosting: uma linha por sincronização com falha de rede no Moodle, sem a URL do proxy.
  if (ctx.config.moodleProxyUrl !== null && result.moodle.errorCode === 'network') {
    ctx.logger.warn({ event: 'moodle_proxy_error' }, 'Moodle inacessível pelo proxy');
  }
  if (result.moodle.authCode) ctx.authProblem = { ...ctx.authProblem, moodle: result.moodle.authCode };
  if (result.guri.authCode) ctx.authProblem = { ...ctx.authProblem, guri: result.guri.authCode };
  // design.md §16: count_mismatch vira warning no log, só com a contagem (sem dados pessoais).
  if (result.guri.countMismatches) ctx.logger.warn({ event: 'guri_count_mismatch', count: result.guri.countMismatches }, 'diário com contagem divergente');
  const outcome = (r: { ran: boolean; errorCode: string | null }) => (r.ran ? (r.errorCode ?? 'ok') : 'skipped');
  ctx.logger.info({ event: 'sync_finished', moodle: outcome(result.moodle), guri: outcome(result.guri) }, 'sincronização terminada');
}

/**
 * Fábrica padrão do cliente Moodle, chamada a cada login. Com `moodleProxyUrl` (design §4 da change add-vps-hosting),
 * todas as instâncias usam o mesmo `fetch` pelo proxy, criado uma vez por contexto.
 */
function defaultMoodleFactory(config: Config): () => MoodleClient {
  if (config.moodleProxyUrl === null) return () => new MoodleClient({ baseUrl: config.moodleBaseUrl, userAgent: userAgent() });
  const moodleFetch = proxiedFetch(config.moodleProxyUrl);
  return () =>
    new MoodleClient({
      baseUrl: config.moodleBaseUrl,
      http: withThrottle(createFetchHttpClient({ userAgent: userAgent(), fetch: moodleFetch }), { minIntervalMs: 400 }),
    });
}

/** Cliente Pergamum com HttpClient próprio e throttle de 300 ms (design §4.1 da change add-library). */
function defaultPergamumClient(config: Config): PergamumClient {
  return new PergamumClient({
    baseUrl: config.pergamumBaseUrl,
    http: withThrottle(createFetchHttpClient({ userAgent: userAgent(), timeoutMs: 15000 }), { minIntervalMs: 300 }),
    randomId: () => randomInt(1_000_000, 2_000_000_000),
  });
}

export async function createContext(opts: ContextOptions): Promise<AppContext> {
  const { config, logger, entryFactory } = opts;
  const db = await openDatabase(config.dataDir);
  const createMoodleClient = opts.createMoodleClient ?? defaultMoodleFactory(config);
  const createGuriClient = opts.createGuriClient ?? (() => new GuriClient({ baseUrl: config.guriBaseUrl, userAgent: userAgent() }));
  if (removeLegacyPassword(config, { touchKeyring: entryFactory === undefined })) {
    logger.info({ event: 'legacy_password_removed' }, 'senha antiga apagada');
  }
  // Modo `file` (design §5 da change add-vps-hosting): entradas no cofre em `<dataDir>/credentials`.
  const vault = config.credentials === 'file' ? fileEntryFactory({ dir: join(config.dataDir, 'credentials'), keyFile: config.credentialsKeyFile ?? '' }) : null;
  const sessions = new SessionStore(config.credentials, entryFactory ?? sessionEntryFactory(config));
  const ctx = {
    config,
    logger,
    sessions,
    db,
    moodle: createMoodleClient(),
    guri: createGuriClient(),
    authProblem: await loadAuthProblem(db),
    createMoodleClient,
    createGuriClient,
  } as AppContext;
  await restoreSessions(ctx);
  ctx.scheduler = new Scheduler({
    runner: opts.syncRunner ?? ((run) => performSync(ctx, run)),
    hasCredential: () => ctx.sessions.load() !== null,
    manualMinIntervalMs: config.manualSyncMinIntervalMs,
    onError: (err) =>
      logger.error({ err: { name: (err as Error).name, message: (err as Error).message } }, 'erro na sincronização'),
  });
  ctx.syncGate = ctx.scheduler;
  ctx.google = new GoogleAccount({ config, host: ctx, entryFactory: opts.googleEntryFactory ?? vault ?? undefined, ...opts.google });
  await ctx.google.loadProblem();
  ctx.ruMenu = createRuMenuScheduler(ctx);
  ctx.library = new LibraryService({
    client: opts.createPergamumClient?.() ?? defaultPergamumClient(config),
    baseUrl: config.pergamumBaseUrl,
  });
  // Design §2.4 da change add-server-status: o início do processo é calculado uma vez, e a chave do aviso de reinício não oscila.
  ctx.serverStatusDeps = opts.serverStatusDeps ?? nodeServerStatusDeps(Date.now() - process.uptime() * 1000);
  ctx.serverWatch = createServerWatch({ active: serverWatchActive(config), check: () => checkServer(ctx), logger });
  return ctx;
}

/** Bancos fechados ou em fechamento por `DELETE /api/session`: o vigia pula o ciclo em vez de gravar neles. */
const retiredDbs = new WeakSet<NodeDb>();

/** Uma checagem do vigia: lê o estado e grava os avisos no banco do momento. */
async function checkServer(ctx: AppContext): Promise<void> {
  const status = await readServerStatus(ctx.config, ctx.serverStatusDeps);
  const db = ctx.db;
  if (retiredDbs.has(db)) return;
  await checkServerAlerts(db, status, Math.floor(Date.now() / 1000));
}

/**
 * Rotina de `DELETE /api/session`, na ordem de design.md §7.4: trava os agendadores (Unipampa e Google),
 * fecha o banco, apaga os arquivos, apaga a credencial da Unipampa e as entradas Google (com revogação de
 * melhor esforço), apaga os cookies, zera `authProblem`, reabre e destrava.
 */
const wipeLock = createLock();

export function wipeData(ctx: AppContext): Promise<void> {
  // Dentro do exclusive da conta Google: nenhum callback OAuth em voo grava token ou meta durante a limpeza.
  return wipeLock(() => ctx.google.exclusive(() => wipeLocked(ctx)));
}

async function wipeLocked(ctx: AppContext): Promise<void> {
  await Promise.all([ctx.syncGate.lockAndWait(), ctx.google.scheduler.lockAndWait(), ctx.ruMenu.lockAndWait()]);
  let closed = false;
  let credentialError: Error | null = null;
  try {
    if (ctx.sessions.load() !== null) await Promise.all([ctx.moodle.logout(), ctx.guri.logout()]);
    retiredDbs.add(ctx.db);
    await ctx.db.closeQueued();
    closed = true;
    deleteDbFiles(ctx.config.dataDir);
    try {
      ctx.sessions.clear();
    } catch (err) {
      // Falha real do chaveiro: termina o resto da limpeza e só então relança (a rota não dá 204).
      credentialError = err instanceof Error ? err : new Error(String(err));
    }
    try {
      await ctx.google.forgetCredentials();
    } catch (err) {
      credentialError ??= err instanceof Error ? err : new Error(String(err));
    }
    ctx.moodle.forget();
    ctx.guri.forget();
    await ctx.moodle.http.clearCookies();
    await ctx.guri.http.clearCookies();
    await ctx.library.forget();
    ctx.authProblem = { moodle: null, guri: null };
    ctx.db = await openDatabase(ctx.config.dataDir);
    closed = false;
  } finally {
    try {
      // Falhou no meio: reabre o banco para o servidor não ficar sem conexão.
      if (closed) ctx.db = await openDatabase(ctx.config.dataDir);
      // O fechamento nem aconteceu: o banco segue em uso, e o vigia volta a gravar nele.
      else retiredDbs.delete(ctx.db);
    } finally {
      ctx.syncGate.unlock();
      ctx.google.scheduler.unlock();
      ctx.ruMenu.unlock();
    }
  }
  if (credentialError) throw credentialError;
  if (ctx.ruMenu.nextRunAt !== null) ctx.ruMenu.trigger('session');
}
