// Orquestra a sincronização por fonte (design.md §6.11): Moodle e, a partir da Fase 2, GURI.
import type { DbAdapter } from '../db/adapter';
import { setMeta } from '../db/repositories/meta';
import { insertNotification } from '../db/repositories/notifications';
import { finishSyncRun, startSyncRun, type SyncSource } from '../db/repositories/sync-runs';
import { syncErrorNotification } from '../domain/notification-rules';
import { AuthError, MoodleAjaxError, ParseError, SessionExpired, type AuthCode } from '../errors';
import { HttpTransportError } from '../http/types';
import type { MoodleClient } from '../moodle/client';
import { syncMoodle, SyncAborted } from './moodle-sync';

export type AuthProblems = Record<SyncSource, AuthCode | null>;

export interface SourceResult {
  /** `false` quando a fonte foi pulada por estar pausada. */
  ran: boolean;
  errorCode: string | null;
  /** Código que passou a pausar a fonte nesta execução. */
  authCode: AuthCode | null;
}

export interface RunSyncOptions {
  db: DbAdapter;
  moodle: MoodleClient;
  /** Segundos Unix UTC. */
  now: number;
  credentials: { username: string; password: string };
  /** Pausas vigentes: a fonte pausada é pulada, sem nenhuma tentativa de login. */
  authProblem: AuthProblems;
  /** Só estas fontes (ex.: `POST /api/sync/resume {source:'guri'}`). Padrão: todas. */
  sources?: SyncSource[];
  signal?: AbortSignal;
}

export interface RunSyncResult {
  aborted: boolean;
  moodle: SourceResult;
  authProblem: AuthProblems;
}

/** Código de erro gravado em `sync_runs.error_code` (design.md §16). */
export function errorCodeFor(err: unknown): string {
  if (err instanceof AuthError) return err.code === 'login_unexpected' ? 'login_unexpected' : err.code;
  if (err instanceof HttpTransportError) return 'network';
  if (err instanceof ParseError) return `parse_${err.page}`;
  if (err instanceof SessionExpired) return 'session_expired';
  if (err instanceof MoodleAjaxError) return `ajax_${err.errorcode}`;
  return 'internal';
}

const SKIPPED: SourceResult = { ran: false, errorCode: null, authCode: null };

export async function runSync(opts: RunSyncOptions): Promise<RunSyncResult> {
  const { db, now, signal } = opts;
  const authProblem: AuthProblems = { ...opts.authProblem };
  const wanted = (s: SyncSource) => (opts.sources ?? ['moodle', 'guri']).includes(s);
  const result: RunSyncResult = { aborted: false, moodle: SKIPPED, authProblem };

  if (wanted('moodle') && authProblem.moodle === null) {
    const runId = await startSyncRun(db, 'moodle', now);
    try {
      const r = await syncMoodle({ db, moodle: opts.moodle, now, credentials: opts.credentials, signal });
      const code = r.partialParseError ? `parse_${r.partialParseError}` : null;
      await finishSyncRun(db, runId, Math.floor(Date.now() / 1000), code);
      result.moodle = { ran: true, errorCode: code, authCode: null };
    } catch (err) {
      if (err instanceof SyncAborted || signal?.aborted) {
        result.aborted = true;
        return result;
      }
      const code = errorCodeFor(err);
      const authCode = err instanceof AuthError && err.code !== 'login_unexpected' ? err.code : null;
      if (authCode) {
        authProblem.moodle = authCode;
        await setMeta(db, 'auth_problem_moodle', authCode);
        await insertNotification(db, syncErrorNotification('moodle', authCode, now));
      }
      await finishSyncRun(db, runId, Math.floor(Date.now() / 1000), code);
      result.moodle = { ran: true, errorCode: code, authCode };
    }
  }
  return result;
}
