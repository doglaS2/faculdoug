// Estado do servidor na VPS (design §2 da change add-server-status): atualização automática, último backup, recursos e
// reinícios automáticos do app. Cada leitura acontece a cada chamada, sem cache, com as dependências injetáveis para
// os testes não tocarem em disco nem em systemd reais. Nenhum caminho ou mensagem de erro do sistema sai daqui.
import { execFile } from 'node:child_process';
import { readdir, readFile, stat, statfs } from 'node:fs/promises';
import { cpus, freemem, loadavg, totalmem } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { ServerStatus } from '@faculdoug/core';
import type { Config } from './config';

export type ServerStatusConfig = Pick<Config, 'dataDir' | 'deployStateFile' | 'backupDir' | 'systemdUnit'>;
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

/** Mesmo padrão de nome do `backup.ts`. */
const BACKUP_NAME = /^faculdoug-\d{4}-\d{2}-\d{2}\.db$/;
const SHA = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
/** 24 h do timer, mais a margem do `Persistent=true` e da duração do backup. */
const BACKUP_STALE_MS = 26 * 3_600_000;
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

/** Ativo quando pelo menos uma das três variáveis da VPS está definida (design §1). */
export function isServerStatusActive(config: ServerStatusConfig): boolean {
  return config.deployStateFile !== null || config.backupDir !== null || config.systemdUnit !== null;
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

/** Último backup pelo `mtime` mais novo dos arquivos no padrão (§2.2). */
async function readBackup(dir: string, deps: ServerStatusDeps): Promise<Enabled['backup']> {
  let latest: number | null = null;
  try {
    const names = (await deps.readdir(dir)).filter((name) => BACKUP_NAME.test(name));
    // Um arquivo podado pelo backup.ts entre o readdir e o stat não apaga os outros.
    const stats = await Promise.allSettled(names.map((name) => deps.stat(join(dir, name))));
    const mtimes = stats.flatMap((s) => (s.status === 'fulfilled' ? [s.value.mtimeMs] : []));
    if (mtimes.length > 0) latest = Math.max(...mtimes);
  } catch {
    latest = null;
  }
  if (latest === null) return { lastAt: null, stale: true };
  return { lastAt: new Date(latest).toISOString(), stale: deps.now() - latest > BACKUP_STALE_MS };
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

/** `ServerStatus` do §2.5, com as quatro leituras em paralelo. */
export async function readServerStatus(config: ServerStatusConfig, deps: ServerStatusDeps): Promise<ServerStatus> {
  if (!isServerStatusActive(config)) return { enabled: false };
  const [deploy, backup, resources, app] = await Promise.all([
    config.deployStateFile !== null ? readDeploy(config.deployStateFile, deps) : null,
    config.backupDir !== null ? readBackup(config.backupDir, deps) : null,
    readResources(config.dataDir, deps),
    config.systemdUnit !== null ? readApp(config.systemdUnit, deps) : null,
  ]);
  return { enabled: true, deploy, backup, resources, app };
}
