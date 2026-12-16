import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Server } from 'node:http';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import type { Logger } from 'pino';
import { createApp } from './app';
import { loadConfig, type Config } from './config';
import { migrateLegacy } from './legacy';
import { loadMasterKey } from './master-key';
import { loadVapidKey } from './push/vapid';
import { startDailyJob } from './registry/daily';
import { createLogger } from './security';
import { closeServerContext, createServerContext, type ServerContext } from './server-context';

export interface StartOptions {
  config?: Config;
  open?: boolean;
  logger?: Logger;
  /** Só para testes: a chave mestra pronta, sem ler `FACULDOUG_MASTER_KEY_FILE`. */
  masterKey?: Buffer;
  print?: (line: string) => void;
  openBrowser?: (url: string) => void;
  /** Só para testes: prazo do corpo do `requestGuard`, em ms (design §5.1 da change harden-pentest-findings). */
  bodyDeadlineMs?: number;
}

/**
 * `requestTimeout` do servidor HTTP, para todos os alunos (add-chat-mail-attachments §7.1): o padrão do Node (300 s)
 * cortaria um upload de 200 MB numa conexão lenta. O corpo parado é cortado pela guarda de `release-stream.ts`.
 * Fora das rotas de upload de aluno autenticado, o corpo tem 30 s para chegar (request-guard.ts).
 */
export const SERVER_REQUEST_TIMEOUT_MS = 3_600_000;

export interface RunningServer {
  url: string;
  /** Endereço real do socket em escuta. */
  address: { address: string; port: number };
  server: ServerContext;
  /** `requestTimeout` do servidor HTTP em escuta. */
  requestTimeoutMs: number;
  close(): Promise<void>;
}

export function openBrowser(url: string): void {
  const child =
    process.platform === 'win32'
      ? spawn('cmd', ['/c', 'start', '""', url], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true })
      : spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
  child.on('error', () => undefined);
  child.unref();
}

/** `GET /api/health` com os headers de §7.2: responde `true` se já há um faculdoug na porta. */
export async function isFaculdougRunning(port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, {
      headers: { 'X-Faculdoug': '1', Host: `127.0.0.1:${port}` },
      signal: AbortSignal.timeout(3000),
    });
    const body = (await res.json()) as { app?: string };
    return body.app === 'faculdoug';
  } catch {
    return false;
  }
}

function listen(app: ReturnType<typeof createApp>, port: number): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port, serverOptions: { requestTimeout: SERVER_REQUEST_TIMEOUT_MS } }) as Server;
    server.once('listening', () => resolve(server));
    server.once('error', reject);
  });
}

/**
 * Inicia o servidor. Devolve o código de saída (1 sem front buildado; 0 se já houver uma
 * instância rodando) ou o servidor em execução.
 */
export async function startServer(opts: StartOptions = {}): Promise<number | RunningServer> {
  const config = opts.config ?? loadConfig();
  const print = opts.print ?? ((line: string) => console.log(line));
  const open = opts.openBrowser ?? openBrowser;
  const url = `http://127.0.0.1:${config.port}`;

  if (!existsSync(join(config.webDist, 'index.html'))) {
    print('Rode `pnpm build` primeiro.');
    return 1;
  }

  if (await isFaculdougRunning(config.port)) {
    print(`faculdoug já está rodando em ${url}`);
    if (opts.open) open(url);
    return 0;
  }

  const logger = opts.logger ?? createLogger();
  // Design §6.5 da change add-multi-user-sessions: chave mestra, migração da instalação antiga e o contexto global.
  let masterKey = opts.masterKey;
  if (masterKey === undefined) {
    if (config.masterKeyFile === null) throw new Error('FACULDOUG_MASTER_KEY_FILE ausente');
    masterKey = loadMasterKey(config.masterKeyFile);
  }
  // Chave VAPID junto da chave mestra (add-push-notifications §4.2): arquivo ilegível derruba a subida com mensagem fixa.
  const vapid = config.vapidKeyFile === null ? null : await loadVapidKey(config.vapidKeyFile);
  await migrateLegacy(config, masterKey, logger);
  const serverCtx = await createServerContext({ config, logger, masterKey, startSchedulers: true, vapid });
  const app = createApp(serverCtx, { bodyDeadlineMs: opts.bodyDeadlineMs });
  let server: Server;
  try {
    server = await listen(app, config.port);
  } catch (err) {
    await closeServerContext(serverCtx);
    if ((err as NodeJS.ErrnoException).code === 'EADDRINUSE' && (await isFaculdougRunning(config.port))) {
      print(`faculdoug já está rodando em ${url}`);
      if (opts.open) open(url);
      return 0;
    }
    throw err;
  }
  await serverCtx.students.openAllAtStartup();
  serverCtx.ruMenu.start();
  serverCtx.serverWatch.start();
  serverCtx.push?.startClock();
  const daily = startDailyJob(serverCtx);
  print(`faculdoug rodando em ${url}`);
  if (opts.open) open(url);
  const bound = server.address() as { address: string; port: number };
  return {
    url,
    address: { address: bound.address, port: bound.port },
    server: serverCtx,
    requestTimeoutMs: server.requestTimeout,
    close: async () => {
      daily.stop();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await closeServerContext(serverCtx);
    },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const result = await startServer({ open: process.argv.includes('--open') });
  if (typeof result === 'number') process.exit(result);
  // Design §6.5: o systemd para o serviço com SIGTERM; os contextos fecham antes de sair.
  const stop = () => void result.close().then(() => process.exit(0), () => process.exit(1));
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}
