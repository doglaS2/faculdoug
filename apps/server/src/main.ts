import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Server } from 'node:http';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import type { Logger } from 'pino';
import { createApp } from './app';
import { loadConfig, type Config } from './config';
import { createContext, type AppContext } from './context';
import type { EntryFactory } from './credentials';
import type { GoogleEntryFactory } from './google/credentials';
import { createLogger } from './security';

export interface StartOptions {
  config?: Config;
  open?: boolean;
  logger?: Logger;
  entryFactory?: EntryFactory;
  googleEntryFactory?: GoogleEntryFactory;
  print?: (line: string) => void;
  openBrowser?: (url: string) => void;
}

export interface RunningServer {
  url: string;
  /** Endereço real do socket em escuta. */
  address: { address: string; port: number };
  ctx: AppContext;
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
    const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port }) as Server;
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
  const ctx = await createContext({ config, logger, entryFactory: opts.entryFactory, googleEntryFactory: opts.googleEntryFactory });
  const app = createApp(ctx);
  let server: Server;
  try {
    server = await listen(app, config.port);
  } catch (err) {
    ctx.db.close();
    if ((err as NodeJS.ErrnoException).code === 'EADDRINUSE' && (await isFaculdougRunning(config.port))) {
      print(`faculdoug já está rodando em ${url}`);
      if (opts.open) open(url);
      return 0;
    }
    throw err;
  }
  ctx.scheduler.start();
  ctx.google.scheduler.start();
  ctx.ruMenu.start();
  ctx.serverWatch.start();
  print(`faculdoug rodando em ${url}`);
  if (opts.open) open(url);
  const bound = server.address() as { address: string; port: number };
  return {
    url,
    address: { address: bound.address, port: bound.port },
    ctx,
    close: async () => {
      await ctx.scheduler.stop();
      await ctx.google.scheduler.stop();
      await ctx.ruMenu.stop();
      await ctx.serverWatch.stop();
      await ctx.google.cancelConnect();
      await new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          ctx.db.close();
          resolve();
        });
      });
    },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const result = await startServer({ open: process.argv.includes('--open') });
  if (typeof result === 'number') process.exit(result);
}
