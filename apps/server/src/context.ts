// Contexto de um aluno (design §6.2 da change add-multi-user-sessions): base em `users/<id>/faculdoug.db`, cofre em
// `users/<id>/vault/`, clientes da Unipampa, agendadores e conta Google daquele aluno. As rotas de aluno recebem só ele.
import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  capLabel,
  createLock,
  GuriClient,
  isAuthCode,
  MoodleClient,
  getMeta,
  getPushActive,
  reclassifyAllMail,
  replaceRuWeek,
  runMigrations,
  runSync,
  setMeta,
  setPushActive,
  type AuthCode,
  type HttpClient,
  type RunSyncResult,
  type SourceResult,
  type UnipampaSource,
} from '@faculdoug/core';
import type { Logger } from 'pino';
import type { Config } from './config';
import { PERGAMUM_TOKEN_ENTRY, PergamumTokenStore, SESSIONS_ENTRY, SessionStore } from './credentials';
import { openNodeDb, type NodeDb } from './db-node';
import { createVault } from './file-vault';
import { GoogleAccount, type GoogleAccountOptions } from './google/account';
import { tokenSlot } from './google/credentials';
import type { LibraryService } from './library';
import { deriveKey } from './master-key';
import { PergamumLoans, type Lock } from './pergamum-loans';
import { studentPush, type StudentPush } from './push/active';
import type { PushDispatcher } from './push/dispatcher';
import { studentSubscriptions, type StudentSubscriptions } from './push/subscriptions';
import { Scheduler, type SyncRunner } from './scheduler';
import type { Semaphore } from './semaphore';
import type { ServerContext } from './server-context';
import { errorForLog } from './security';

export type AuthProblem = { moodle: AuthCode | null; guri: AuthCode | null };

/** Gancho do agendador para login, "Sair" e exclusão: trava, aborta e espera a sincronização em curso. */
export interface SyncGate {
  lockAndWait(): Promise<void>;
  unlock(): void;
}

export interface AppContext {
  config: Config;
  logger: Logger;
  userId: string;
  matricula: string;
  /** `<dataDir>/users/<userId>`. */
  dataDir: string;
  /** Vagas globais de sincronização (design §6.6), as instâncias do `ServerContext`. */
  slots: { unipampa: Semaphore; google: Semaphore; chatTransfer: Semaphore; gmailAttachment: Semaphore };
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
  /** Biblioteca pública do Pergamum, a instância global (design §11.2). */
  library: LibraryService;
  /** Trava de tudo que lê ou grava o refresh token do Meu Pergamum (add-push-notifications §16.2). */
  pergamumLock: Lock;
  pergamumTokens: PergamumTokenStore;
  /** Empréstimos do Meu Pergamum, lidos na carona da sincronização da Unipampa (§16.3). */
  pergamumLoans: PergamumLoans;
  /** Despachante de push do aluno (add-push-notifications §8), ou `null` com o push desligado no servidor. */
  push: PushDispatcher | null;
  /** Inscrições de push só deste aluno (§9.2): o app dele não tem acesso ao registro. */
  pushSubscriptions: StudentSubscriptions;
  /** O push do servidor preso a este aluno (config, teste, presença), ou `null` com o push desligado. */
  pushStudent: StudentPush | null;
  createMoodleClient(): MoodleClient;
  createGuriClient(): GuriClient;
}

/** Pastas de dados só do dono (design §10 da change harden-pentest-findings); no Windows o `chmod` não faz sentido. */
function privateDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') chmodSync(dir, 0o700);
}

export async function openDatabase(dataDir: string): Promise<NodeDb> {
  // Só a pasta recebida: o pai dela pode não ser do app.
  privateDir(dataDir);
  const db = openNodeDb(join(dataDir, 'faculdoug.db'));
  try {
    await runMigrations(db);
  } catch (err) {
    db.close();
    throw err;
  }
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

export interface StudentContextOptions {
  syncRunner?: SyncRunner;
  createMoodleClient: () => MoodleClient;
  createGuriClient: () => GuriClient;
  google?: Pick<GoogleAccountOptions, 'http' | 'syncRunner'>;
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
  const release = await ctx.slots.unipampa.acquire(opts.signal);
  if (release === null) return;
  try {
    await syncWithSlot(ctx, opts);
  } finally {
    release();
  }
  // Empréstimos do Meu Pergamum (add-push-notifications §16.3): só no caminho que pegou a vaga, depois de soltá-la,
  // e não com a execução abortada ("Sair", exclusão). `maybeRun` nunca lança.
  if (!opts.signal.aborted) await ctx.pergamumLoans.maybeRun(Math.floor(Date.now() / 1000));
}

async function syncWithSlot(ctx: AppContext, opts: { sources?: UnipampaSource[]; signal: AbortSignal }): Promise<void> {
  // Requisições lógicas ao Moodle nesta execução, inclusive a releitura de termo (add-task-board §4.3).
  const moodleStart = ctx.moodle.requestCount;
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
  // Sessão do Moodle perdida no meio da execução: as últimas requisições (só caminho, status, destino do redirect e
  // código de erro do Moodle; nunca query, sesskey ou cookie) mostram onde ela caiu.
  if (result.moodle.ran && result.moodle.authCode === 'session_expired') {
    ctx.logger.warn({ event: 'moodle_session_lost', trail: ctx.moodle.recentRequests }, 'sessão do Moodle perdida na sincronização');
  }
  if (result.moodle.authCode) ctx.authProblem = { ...ctx.authProblem, moodle: result.moodle.authCode };
  if (result.guri.authCode) ctx.authProblem = { ...ctx.authProblem, guri: result.guri.authCode };
  // design.md §16: count_mismatch vira warning no log, só com a contagem (sem dados pessoais).
  if (result.guri.countMismatches) ctx.logger.warn({ event: 'guri_count_mismatch', count: result.guri.countMismatches }, 'diário com contagem divergente');
  // Design §5.7 da change add-multi-course-curricula: curso lido, currículo casado e rótulos do GURI não
  // reconhecidos. Só texto institucional; nunca matrícula, nome, id do aluno, situação, nota nem horas.
  if (result.guri.course) {
    ctx.logger.info(
      {
        event: 'guri_course',
        course: capLabel(result.guri.course.name),
        curriculumVersion: result.guri.course.curriculumVersion === null ? null : capLabel(result.guri.course.curriculumVersion),
        emec: result.guri.course.emec === null ? null : capLabel(result.guri.course.emec),
        curriculum: result.guri.curriculum?.slug ?? null,
        matchedBy: result.guri.curriculum?.matchedBy ?? null,
      },
      'curso lido da Integralização',
    );
  }
  const unknown = result.guri.unknownLabels;
  if (unknown && (unknown.categories.length || unknown.totals.length || unknown.hourGroups.length || unknown.missingHeader)) {
    ctx.logger.warn(
      { event: 'guri_unknown_labels', categories: unknown.categories, totals: unknown.totals, hourGroups: unknown.hourGroups, missingHeader: unknown.missingHeader },
      'rótulos do GURI não reconhecidos',
    );
  }
  const outcome = (r: { ran: boolean; errorCode: string | null }) => (r.ran ? (r.errorCode ?? 'ok') : 'skipped');
  ctx.logger.info(
    { event: 'sync_finished', moodle: outcome(result.moodle), guri: outcome(result.guri), moodleRequests: ctx.moodle.requestCount - moodleStart },
    'sincronização terminada',
  );
  // Push (add-push-notifications §4.2): depois de atualizar `ctx.authProblem`, sem esperar a rede de push dentro da vaga.
  void ctx.push?.dispatch();
}

/** Abre o contexto do aluno: base em `users/<id>/faculdoug.db`, cofre em `users/<id>/vault/`, sessões restauradas. Não inicia agendadores. */
export async function openStudentContext(server: ServerContext, user: { id: string; matricula: string }, opts: StudentContextOptions): Promise<AppContext> {
  const dataDir = join(server.config.dataDir, 'users', user.id);
  privateDir(join(server.config.dataDir, 'users'));
  const db = await openDatabase(dataDir);
  try {
    return await buildStudentContext(server, user, opts, dataDir, db);
  } catch (err) {
    // Falha depois de abrir a base: a conexão não fica presa ao arquivo do aluno.
    db.close();
    throw err;
  }
}

async function buildStudentContext(
  server: ServerContext,
  user: { id: string; matricula: string },
  opts: StudentContextOptions,
  dataDir: string,
  db: NodeDb,
): Promise<AppContext> {
  const { config, logger } = server;
  const vault = createVault({ dir: join(dataDir, 'vault'), key: deriveKey(server.masterKey, `user:${user.id}`) });
  const sessions = new SessionStore(vault(SESSIONS_ENTRY));
  const ctx = {
    config,
    logger,
    userId: user.id,
    matricula: user.matricula,
    dataDir,
    slots: { unipampa: server.unipampaSlots, google: server.googleSlots, chatTransfer: server.chatTransferSlots, gmailAttachment: server.gmailAttachmentSlots },
    sessions,
    db,
    moodle: opts.createMoodleClient(),
    guri: opts.createGuriClient(),
    authProblem: await loadAuthProblem(db),
    library: server.library,
    pergamumLock: createLock(),
    pergamumTokens: new PergamumTokenStore(vault(PERGAMUM_TOKEN_ENTRY)),
    push: null,
    pushSubscriptions: studentSubscriptions(server.registry, user.id, (previous) => server.push?.refreshActive(previous) ?? Promise.resolve()),
    pushStudent: server.push === null ? null : studentPush(server.push, user.id),
    createMoodleClient: opts.createMoodleClient,
    createGuriClient: opts.createGuriClient,
  } as AppContext;
  ctx.pergamumLoans = new PergamumLoans({ db, tokens: ctx.pergamumTokens, lock: ctx.pergamumLock, client: () => server.createPergamumAccountClient(), logger });
  await restoreSessions(ctx);
  ctx.scheduler = new Scheduler({
    runner: opts.syncRunner ?? ((run) => performSync(ctx, run)),
    hasCredential: () => ctx.sessions.load() !== null,
    manualMinIntervalMs: config.manualSyncMinIntervalMs,
    onError: (err) =>
      logger.error({ err: errorForLog(err) }, 'erro na sincronização'),
  });
  ctx.syncGate = ctx.scheduler;
  ctx.google = new GoogleAccount({
    config,
    host: ctx,
    client: server.googleClient,
    token: tokenSlot(vault('google-token')),
    slot: server.googleSlots,
    ...opts.google,
  });
  await ctx.google.loadProblem();
  // Conjunto ativo (§17): a abertura reconcilia `meta.push_active` com o calculado; sem push no servidor, fica desligado.
  if (server.push !== null) {
    ctx.push = server.push.dispatcherFor(ctx);
    await server.push.reconcile(ctx);
  } else if (await getPushActive(db)) {
    await setPushActive(db, false);
  }
  if (server.ruWeek !== null) {
    try {
      await replaceRuWeek(db, server.ruWeek, Math.floor(Date.now() / 1000));
    } catch {
      logger.warn({ event: 'ru_menu_error', code: 'db' }, 'falha ao gravar o cardápio do RU');
    }
  }
  return ctx;
}

/** Para os agendadores do aluno e fecha a base pela fila. */
export async function closeStudentContext(ctx: AppContext): Promise<void> {
  await ctx.scheduler.stop();
  await ctx.google.scheduler.stop();
  // Rodada de push em curso termina antes; a reavaliação pós-rodada não é esperada (§8.1).
  await ctx.push?.close();
  // Leitura ou renovação do Meu Pergamum em curso termina antes de a base fechar (§16.3).
  await ctx.pergamumLock(() => Promise.resolve());
  await ctx.db.closeQueued();
}

/** "Sair" (design §8.6): logout remoto, apaga as sessões guardadas e pausa as duas fontes, sob o `syncGate`. */
export async function signOutStudent(ctx: AppContext): Promise<void> {
  await ctx.syncGate.lockAndWait();
  try {
    if (ctx.sessions.load() !== null) await Promise.all([ctx.moodle.logout(), ctx.guri.logout()]);
    ctx.sessions.clear();
    ctx.authProblem = { moodle: 'session_expired', guri: 'session_expired' };
    await saveAuthProblem(ctx);
    try {
      await ctx.pergamumLoans.forget();
    } catch {
      ctx.logger.warn({ event: 'pergamum_forget_failed' }, 'falha ao apagar o token da biblioteca');
    }
  } finally {
    ctx.syncGate.unlock();
  }
}
