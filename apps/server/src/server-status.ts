// Estado do servidor na VPS (design §2 da change add-server-status): atualização automática, recursos e reinícios
// automáticos do app. Só o admin vê (design §13.1 da change add-multi-user-sessions). Cada leitura acontece a cada chamada, sem cache, com as dependências injetáveis para
// os testes não tocarem em disco nem em systemd reais. Nenhum caminho ou mensagem de erro do sistema sai daqui.
import { execFile } from 'node:child_process';
import { readdir, readFile, stat, statfs } from 'node:fs/promises';
import { cpus, freemem, loadavg, totalmem } from 'node:os';
import { promisify } from 'node:util';
import { serverAlertNotifications, type DbAdapter, type ServerStatus } from '@faculdoug/core';
import type { Logger } from 'pino';
import type { Config } from './config';
import { insertServerAlert } from './registry/server-alerts';

export type ServerStatusConfig = Pick<Config, 'dataDir' | 'deployStateFile' | 'systemdUnit'>;
type Enabled = Extract<ServerStatus, { enabled: true }>;

export interface ServerStatusDeps {
  readFile(path: string): Promise<string>;
  readdir(path: string): Promise<string[]>;
  stat(path: string): Promise<{ mtimeMs: number }>;
  statfs(path: string): Promise<{ blocks: number; bfree: number; bavail: number; bsize: number }>;
  loadavg(): number[];
  cpus(): unknown[];
  totalmem(): number;
  freemem(): number;
  exec(file: string, args: string[], opts: { timeout: number; maxBuffer: number }): Promise<{ stdout: string }>;
  now(): number;
  /** Início do processo atual, em ms, calculado uma vez na inicialização. */
  startedAt: number;
}

const SHA = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const SYSTEMCTL = '/usr/bin/systemctl';

const execFileAsync = promisify(execFile);

/** Dependências reais. `execFile` não usa shell; a unidade vem validada do `loadConfig`. */
export function nodeServerStatusDeps(startedAt: number): ServerStatusDeps {
  return {
    readFile: (path) => readFile(path, 'utf8'),
    readdir: (path) => readdir(path),
    stat: (path) => stat(path),
    statfs: (path) => statfs(path),
    loadavg,
    cpus,
    totalmem,
    freemem,
    exec: async (file, args, opts) => ({ stdout: (await execFileAsync(file, args, { ...opts, encoding: 'utf8' })).stdout }),
    now: Date.now,
    startedAt,
  };
}

/** Ativo quando pelo menos uma das duas variáveis da VPS está definida (design §13.1 da change add-multi-user-sessions). */
export function isServerStatusActive(config: ServerStatusConfig): boolean {
  return config.deployStateFile !== null || config.systemdUnit !== null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const UNKNOWN: Enabled['deploy'] = { state: 'unknown', failedSha: null, step: null, at: null };

/** Mapeamento do §2.1. O parser é próprio (o servidor não importa o auto-deploy) e aceita campos a mais. */
async function readDeploy(path: string, deps: ServerStatusDeps): Promise<Enabled['deploy']> {
  let raw: unknown;
  try {
    raw = JSON.parse(await deps.readFile(path));
  } catch {
    return UNKNOWN;
  }
  if (!isRecord(raw) || typeof raw.at !== 'string') return UNKNOWN;
  const { at } = raw;
  if (raw.inProgress !== null && raw.inProgress !== undefined) return { state: 'deploying', failedSha: null, step: null, at };
  if (typeof raw.failedSha === 'string' && SHA.test(raw.failedSha)) {
    return { state: 'failed', failedSha: raw.failedSha, step: typeof raw.step === 'string' ? raw.step : null, at };
  }
  return { state: 'ok', failedSha: null, step: null, at };
}

/** Carga, RAM e disco do banco, na conta do `df` (§2.3). Qualquer falha devolve `null`. */
async function readResources(dataDir: string, deps: ServerStatusDeps): Promise<Enabled['resources']> {
  try {
    const cores = deps.cpus().length;
    if (cores < 1) return null;
    const cpuPercent = Math.round(Math.min(100, (deps.loadavg()[0]! / cores) * 100));
    const memTotal = deps.totalmem();
    const memUsed = memTotal - deps.freemem();
    const fs = await deps.statfs(dataDir);
    const diskUsed = (fs.blocks - fs.bfree) * fs.bsize;
    const diskTotal = diskUsed + fs.bavail * fs.bsize;
    if (!Number.isFinite(cpuPercent) || diskTotal <= 0) return null;
    return { cpuPercent, cores, memUsed, memTotal, diskUsed, diskTotal };
  } catch {
    return null;
  }
}

/** `NRestarts` e `LoadState` do `systemctl show` (§2.4). Falha, timeout ou unidade não carregada devolvem `null`. */
async function readApp(unit: string, deps: ServerStatusDeps): Promise<Enabled['app']> {
  let stdout: string;
  try {
    ({ stdout } = await deps.exec(SYSTEMCTL, ['show', unit, '--property=NRestarts', '--property=LoadState'], {
      timeout: 5000,
      maxBuffer: 64 * 1024,
    }));
  } catch {
    return null;
  }
  const restarts = /^NRestarts=(\d+)$/m.exec(stdout);
  const loaded = /^LoadState=loaded$/m.test(stdout);
  if (!restarts || !loaded) return null;
  return { restarts: Number(restarts[1]), startedAt: new Date(deps.startedAt).toISOString() };
}

/** `ServerStatus` do §2.5, com as três leituras em paralelo. */
export async function readServerStatus(config: ServerStatusConfig, deps: ServerStatusDeps): Promise<ServerStatus> {
  if (!isServerStatusActive(config)) return { enabled: false };
  const [deploy, resources, app] = await Promise.all([
    config.deployStateFile !== null ? readDeploy(config.deployStateFile, deps) : null,
    readResources(config.dataDir, deps),
    config.systemdUnit !== null ? readApp(config.systemdUnit, deps) : null,
  ]);
  return { enabled: true, deploy, resources, app };
}

// ---------- Avisos do servidor (design §13.1 da change add-multi-user-sessions) ----------

/** Grava no registro uma linha de `server_alerts` por aviso que o estado pede; a chave repetida é ignorada. Nada vai para base de aluno. */
export async function checkServerAlerts(registry: DbAdapter, status: ServerStatus, now: number): Promise<void> {
  for (const n of serverAlertNotifications(status, now)) {
    await insertServerAlert(registry, { dedupeKey: n.dedupe_key, title: n.title, body: n.body, createdAt: n.created_at });
  }
}

/** O vigia só liga com o estado ativo e sem `FACULDOUG_SERVER_WATCH=off`. */
export function serverWatchActive(config: ServerStatusConfig & Pick<Config, 'serverWatch'>): boolean {
  return config.serverWatch && isServerStatusActive(config);
}

export const SERVER_WATCH_INTERVAL_MS = 5 * 60_000;

export interface ServerWatch {
  start(): void;
  /** Limpa o timer e espera a checagem em curso. */
  stop(): Promise<void>;
}

/**
 * Vigia dos avisos: uma checagem na inicialização e outra a cada 5 minutos, uma por vez. Um erro só vira a linha
 * `server_watch_error` com o nome do erro, sem caminho nem mensagem do sistema, e o ciclo seguinte roda.
 */
export function createServerWatch(opts: {
  active: boolean;
  check: () => Promise<void>;
  logger: Pick<Logger, 'error'>;
  intervalMs?: number;
}): ServerWatch {
  let timer: ReturnType<typeof setInterval> | null = null;
  let running: Promise<void> | null = null;
  const tick = () => {
    if (running) return;
    // O executor roda o check na hora; até um check que lança de forma síncrona vira rejeição tratada.
    running = new Promise<void>((resolve) => resolve(opts.check()))
      .catch((err: unknown) => {
        opts.logger.error({ event: 'server_watch_error', error: err instanceof Error ? err.name : 'Error' }, 'server_watch_error');
      })
      .finally(() => {
        running = null;
      });
  };
  return {
    start() {
      if (!opts.active || timer !== null) return;
      timer = setInterval(tick, opts.intervalMs ?? SERVER_WATCH_INTERVAL_MS);
      tick();
    },
    async stop() {
      if (timer !== null) clearInterval(timer);
      timer = null;
      await running;
    },
  };
}
