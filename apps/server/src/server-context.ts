// Contexto global do servidor (design §6.1 da change add-multi-user-sessions): registro, chave mestra, cliente Google
// Web, dados públicos (RU e biblioteca), estado do servidor, vagas de sincronização e os contextos abertos dos alunos.
import { randomInt } from 'node:crypto';
import { join } from 'node:path';
import {
  createFetchHttpClient,
  GuriClient,
  MoodleClient,
  PergamumAccountClient,
  PergamumClient,
  withThrottle,
  type HttpClient,
  type RuMenuWeek,
  type VapidKeys,
} from '@faculdoug/core';
import type { Logger } from 'pino';
import { userAgent, type Config } from './config';
import type { NodeDb } from './db-node';
import { createVault } from './file-vault';
import type { GoogleAccountOptions } from './google/account';
import { clientSlot, type GoogleClientSecret, type JsonSlot } from './google/credentials';
import { LibraryService } from './library';
import { deriveKey } from './master-key';
import { proxiedFetch } from './moodle-proxy';
import { openRegistry } from './registry/db';
import { createRuMenuScheduler } from './ru-menu';
import type { Scheduler, SyncRunner } from './scheduler';
import { createSemaphore, type Semaphore } from './semaphore';
import { ServerPush } from './push/active';
import { checkServerAlerts, createServerWatch, nodeServerStatusDeps, readServerStatus, serverWatchActive, type ServerStatusDeps, type ServerWatch } from './server-status';
import { Students } from './students';

export interface ServerContext {
  config: Config;
  logger: Logger;
  masterKey: Buffer;
  registry: NodeDb;
  students: Students;
  library: LibraryService;
  /** Agendador global do cardápio do RU (seção 11.1). */
  ruMenu: Scheduler;
  /** Última semana do RU buscada, para contextos abertos depois (seção 11.1). */
  ruWeek: RuMenuWeek | null;
  /** Cliente OAuth Web do servidor, na entrada `google-client` do cofre global (seção 10.1). */
  googleClient: JsonSlot<GoogleClientSecret>;
  serverStatusDeps: ServerStatusDeps;
  serverWatch: ServerWatch;
  unipampaSlots: Semaphore;
  googleSlots: Semaphore;
  /** Transferências de anexo do Chat ao mesmo tempo, de todos os alunos (add-chat-mail-attachments §14.2). */
  chatTransferSlots: Semaphore;
  /** Envio com anexos e download de anexo do Gmail, um por vez no servidor (add-chat-mail-attachments §14.2). */
  gmailAttachmentSlots: Semaphore;
  /** Fábricas dos clientes, uma por servidor, usadas pelo login e pelos contextos de aluno. */
  createMoodleClient(): MoodleClient;
  createGuriClient(): GuriClient;
  /**
   * Chave VAPID (add-push-notifications §4.2): o push só fica ligado com ela e `publicOrigin`. A chave privada nunca
   * sai do processo.
   */
  vapid: VapidKeys | null;
  /** Push do servidor (envio, presença, conjunto ativo, relógio); `null` sem chave VAPID ou sem origem pública. */
  push: ServerPush | null;
  /** Cliente do Meu Pergamum (add-push-notifications §16.2), sem cookie e com o throttle de 300 ms do servidor. */
  createPergamumAccountClient(): PergamumAccountClient;
}

export interface ServerContextOptions {
  config: Config;
  logger: Logger;
  masterKey: Buffer;
  /** `true` só em `startServer`: abrir um contexto inicia os agendadores dele (seção 6.4). */
  startSchedulers: boolean;
  syncRunner?: SyncRunner;
  createMoodleClient?: () => MoodleClient;
  createGuriClient?: () => GuriClient;
  createPergamumClient?: () => PergamumClient;
  createPergamumAccountClient?: () => PergamumAccountClient;
  /** Chave VAPID carregada por `startServer` (ou pelos testes); ausente, o push fica desligado. */
  vapid?: VapidKeys | null;
  google?: Pick<GoogleAccountOptions, 'http' | 'syncRunner'>;
  serverStatusDeps?: ServerStatusDeps;
}

/**
 * Fábrica padrão do cliente Moodle, chamada a cada login. Com `moodleProxyUrl` (design §4 da change add-vps-hosting),
 * todas as instâncias usam o mesmo `fetch` pelo proxy, criado uma vez por servidor.
 */
function defaultMoodleFactory(config: Config): () => MoodleClient {
  if (config.moodleProxyUrl === null) return () => new MoodleClient({ baseUrl: config.moodleBaseUrl, userAgent: userAgent() });
  const moodleFetch = proxiedFetch(config.moodleProxyUrl);
  return () =>
    new MoodleClient({
      baseUrl: config.moodleBaseUrl,
      http: withThrottle(createFetchHttpClient({ userAgent: userAgent(), fetch: moodleFetch, redirects: 'same-origin' }), { minIntervalMs: 400 }),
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

/**
 * Fábrica do cliente do Meu Pergamum (design §16.2 da change add-push-notifications): um HTTP novo por requisição (sem
 * pote de cookies compartilhado entre alunos), timeout de 15 s e um throttle de 300 ms comum ao servidor.
 */
function defaultPergamumAccountFactory(config: Config): () => PergamumAccountClient {
  // Um cliente por requisição é a garantia de que nenhum cookie passa de um aluno para outro; criar é barato (pote vazio).
  const cookieless: HttpClient = {
    send: (req) => createFetchHttpClient({ userAgent: userAgent(), timeoutMs: 15000 }).send(req),
    clearCookies: () => Promise.resolve(),
    exportCookies: () => Promise.resolve('[]'),
    importCookies: () => Promise.resolve(),
  };
  const http = withThrottle(cookieless, { minIntervalMs: 300 });
  return () => new PergamumAccountClient({ http, baseUrl: config.pergamumBaseUrl });
}

export async function createServerContext(opts: ServerContextOptions): Promise<ServerContext> {
  const { config, logger, masterKey } = opts;
  const registry = await openRegistry(config.dataDir);
  const googleClient = clientSlot(createVault({ dir: join(config.dataDir, 'vault'), key: deriveKey(masterKey, 'global') })('google-client'));
  const library = new LibraryService({
    client: opts.createPergamumClient?.() ?? defaultPergamumClient(config),
    baseUrl: config.pergamumBaseUrl,
  });
  const server = {
    config,
    logger,
    masterKey,
    registry,
    library,
    ruWeek: null,
    vapid: config.publicOrigin === null ? null : (opts.vapid ?? null),
    googleClient,
    unipampaSlots: createSemaphore(2),
    googleSlots: createSemaphore(2),
    chatTransferSlots: createSemaphore(4),
    gmailAttachmentSlots: createSemaphore(1),
    createMoodleClient: opts.createMoodleClient ?? defaultMoodleFactory(config),
    createGuriClient: opts.createGuriClient ?? (() => new GuriClient({ baseUrl: config.guriBaseUrl, userAgent: userAgent() })),
    createPergamumAccountClient: opts.createPergamumAccountClient ?? defaultPergamumAccountFactory(config),
  } as unknown as ServerContext;
  server.ruMenu = createRuMenuScheduler(server);
  // Design §2.4 da change add-server-status: o início do processo é calculado uma vez, e a chave do aviso de reinício não oscila.
  server.serverStatusDeps = opts.serverStatusDeps ?? nodeServerStatusDeps(Date.now() - process.uptime() * 1000);
  server.serverWatch = createServerWatch({
    active: serverWatchActive(config),
    check: async () => {
      await checkServerAlerts(registry, await readServerStatus(config, server.serverStatusDeps), Math.floor(Date.now() / 1000));
    },
    logger,
  });
  server.students = new Students(server, opts);
  server.push =
    server.vapid === null || config.publicOrigin === null
      ? null
      : new ServerPush({ registry, keys: server.vapid, subject: config.publicOrigin, testOrigin: config.pushTestOrigin, logger, contexts: () => server.students });
  return server;
}

export async function closeServerContext(server: ServerContext): Promise<void> {
  server.push?.stopClock();
  await server.students.closeAll();
  await server.ruMenu.stop();
  await server.serverWatch.stop();
  server.registry.close();
}
