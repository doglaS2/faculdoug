import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  createLock,
  GuriClient,
  isAuthCode,
  MoodleClient,
  getMeta,
  runMigrations,
  setMeta,
  type AuthCode,
} from '@faculdoug/core';
import type { Logger } from 'pino';
import { userAgent, type Config } from './config';
import { CredentialStore, type EntryFactory } from './credentials';
import { openNodeDb, type NodeDb } from './db-node';

export type AuthProblem = { moodle: AuthCode | null; guri: AuthCode | null };

/** Gancho do agendador para `DELETE /api/session` (o agendador real entra na F1.5). */
export interface SyncGate {
  lockAndWait(): Promise<void>;
  unlock(): void;
}

export interface AppContext {
  config: Config;
  logger: Logger;
  credentials: CredentialStore;
  db: NodeDb;
  moodle: MoodleClient;
  guri: GuriClient;
  authProblem: AuthProblem;
  syncGate: SyncGate;
  createMoodleClient(): MoodleClient;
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
}

export async function createContext({ config, logger, entryFactory }: ContextOptions): Promise<AppContext> {
  const db = await openDatabase(config.dataDir);
  const createMoodleClient = () => new MoodleClient({ baseUrl: config.moodleBaseUrl, userAgent: userAgent() });
  return {
    config,
    logger,
    credentials: new CredentialStore(config.credentials, entryFactory),
    db,
    moodle: createMoodleClient(),
    guri: new GuriClient({ baseUrl: config.guriBaseUrl, userAgent: userAgent() }),
    authProblem: await loadAuthProblem(db),
    syncGate: { lockAndWait: () => Promise.resolve(), unlock: () => undefined },
    createMoodleClient,
  };
}

/**
 * Rotina de `DELETE /api/session`, na ordem de design.md §7.4: trava o agendador, fecha o banco,
 * apaga os arquivos, apaga a credencial e os cookies, zera `authProblem`, reabre e destrava.
 */
const wipeLock = createLock();

export function wipeData(ctx: AppContext): Promise<void> {
  return wipeLock(async () => {
    await ctx.syncGate.lockAndWait();
    let closed = false;
    let credentialError: Error | null = null;
    try {
      await ctx.db.closeQueued();
      closed = true;
      deleteDbFiles(ctx.config.dataDir);
      try {
        ctx.credentials.clear();
      } catch (err) {
        // Falha real do chaveiro: termina o resto da limpeza e só então relança (a rota não dá 204).
        credentialError = err instanceof Error ? err : new Error(String(err));
      }
      ctx.moodle.forget();
      ctx.guri.forget();
      await ctx.moodle.http.clearCookies();
      await ctx.guri.http.clearCookies();
      ctx.authProblem = { moodle: null, guri: null };
      ctx.db = await openDatabase(ctx.config.dataDir);
      closed = false;
    } finally {
      try {
        // Falhou no meio: reabre o banco para o servidor não ficar sem conexão.
        if (closed) ctx.db = await openDatabase(ctx.config.dataDir);
      } finally {
        ctx.syncGate.unlock();
      }
    }
    if (credentialError) throw credentialError;
  });
}
