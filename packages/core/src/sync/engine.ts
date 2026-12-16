// Orquestra a sincronização por fonte (design.md §6.11): Moodle e depois GURI. As fontes são
// independentes: a falha de uma não impede a outra, e cada uma grava a sua linha em `sync_runs`.
import type { DbAdapter } from '../db/adapter';
import { getMeta, setMeta } from '../db/repositories/meta';
import { insertNotification } from '../db/repositories/notifications';
import { finishSyncRun, startSyncRun, type UnipampaSource } from '../db/repositories/sync-runs';
import { syncErrorNotification } from '../domain/notification-rules';
import { currentTerm, isSameTerm, type TermValue } from '../domain/semester';
import { AuthError, GuriUnavailable, MoodleAjaxError, ParseError, SessionExpired, type AuthCode } from '../errors';
import type { GuriClient } from '../guri/client';
import type { GuriCourseHeader } from '../guri/types';
import { HttpTransportError } from '../http/types';
import type { MoodleClient } from '../moodle/client';
import { syncGuri, type GuriCurriculumMatch, type GuriUnknownLabelsResult } from './guri-sync';
import { resyncMoodleContents, syncMoodle, SyncAborted } from './moodle-sync';

export type AuthProblems = Record<UnipampaSource, AuthCode | null>;

export interface SourceResult {
  /** `false` quando a fonte foi pulada por estar pausada (ou sem cliente). */
  ran: boolean;
  errorCode: string | null;
  /** Código que passou a pausar a fonte nesta execução. */
  authCode: AuthCode | null;
  /** GURI: diários com `count_mismatch` (o resumo usou o cabeçalho). */
  countMismatches?: number;
  /** GURI: curso, currículo casado e rótulos não reconhecidos (design.md §5.6 de add-multi-course-curricula). */
  course?: GuriCourseHeader | null;
  curriculum?: GuriCurriculumMatch | null;
  unknownLabels?: GuriUnknownLabelsResult;
}

export interface RunSyncOptions {
  db: DbAdapter;
  moodle: MoodleClient;
  /** Cliente do GURI (a partir da Fase 2). Sem ele, a fonte é pulada. */
  guri?: GuriClient;
  /** Segundos Unix UTC. */
  now: number;
  /** Pausas vigentes: a fonte pausada é pulada, sem nenhuma tentativa de login. */
  authProblem: AuthProblems;
  /** Só estas fontes. Padrão: todas. */
  sources?: UnipampaSource[];
  signal?: AbortSignal;
}

export interface RunSyncResult {
  aborted: boolean;
  moodle: SourceResult;
  guri: SourceResult;
  authProblem: AuthProblems;
}

/** Código de erro gravado em `sync_runs.error_code` (design.md §16). */
export function errorCodeFor(err: unknown): string {
  if (err instanceof AuthError) return err.code === 'login_unexpected' ? 'login_unexpected' : err.code;
  // Antes de `HttpTransportError`, da qual é subclasse.
  if (err instanceof GuriUnavailable) return 'guri_unavailable';
  if (err instanceof HttpTransportError) return 'network';
  if (err instanceof ParseError) return `parse_${err.page}`;
  if (err instanceof SessionExpired) return 'session_expired';
  if (err instanceof MoodleAjaxError) return `ajax_${err.errorcode}`;
  return 'internal';
}

const SKIPPED: SourceResult = { ran: false, errorCode: null, authCode: null };

/** Roda uma fonte: abre e fecha o `sync_run`, traduz o erro e aplica a pausa só a ela. */
async function runSource(
  source: UnipampaSource,
  opts: RunSyncOptions,
  authProblem: AuthProblems,
  fn: () => Promise<{
    partialParseError?: string | null;
    partialErrorCode?: string | null;
    countMismatches?: number;
    course?: GuriCourseHeader | null;
    curriculum?: GuriCurriculumMatch | null;
    unknownLabels?: GuriUnknownLabelsResult;
  }>,
): Promise<SourceResult | 'aborted'> {
  const { db, now, signal } = opts;
  const runId = await startSyncRun(db, source, now);
  try {
    const r = await fn();
    const code = r.partialErrorCode ?? (r.partialParseError ? `parse_${r.partialParseError}` : null);
    await finishSyncRun(db, runId, Math.floor(Date.now() / 1000), code);
    return {
      ran: true,
      errorCode: code,
      authCode: null,
      ...(r.countMismatches !== undefined ? { countMismatches: r.countMismatches } : {}),
      ...(r.course !== undefined ? { course: r.course } : {}),
      ...(r.curriculum !== undefined ? { curriculum: r.curriculum } : {}),
      ...(r.unknownLabels !== undefined ? { unknownLabels: r.unknownLabels } : {}),
    };
  } catch (err) {
    if (err instanceof SyncAborted || signal?.aborted) return 'aborted';
    const code = errorCodeFor(err);
    const authCode: AuthCode | null =
      err instanceof SessionExpired ? 'session_expired'
      : err instanceof AuthError && err.code !== 'login_unexpected' ? err.code
      : null;
    if (authCode) {
      authProblem[source] = authCode;
      await setMeta(db, `auth_problem_${source}`, authCode);
      await insertNotification(db, syncErrorNotification(source, authCode, now));
    }
    await finishSyncRun(db, runId, Math.floor(Date.now() / 1000), code);
    return { ran: true, errorCode: code, authCode };
  }
}

export async function runSync(opts: RunSyncOptions): Promise<RunSyncResult> {
  const { db, now, signal } = opts;
  const authProblem: AuthProblems = { ...opts.authProblem };
  const wanted = (s: UnipampaSource) => (opts.sources ?? ['moodle', 'guri']).includes(s);
  const result: RunSyncResult = { aborted: false, moodle: SKIPPED, guri: SKIPPED, authProblem };

  // Termo usado pelo Moodle nesta execução; só é preenchido se ele rodou sem erro (nem parcial).
  let moodleTerm: TermValue | null = null;
  if (wanted('moodle') && authProblem.moodle === null) {
    const r = await runSource('moodle', opts, authProblem, async () => {
      const m = await syncMoodle({ db, moodle: opts.moodle, now, signal });
      if (m.partialParseError === null) moodleTerm = m.term;
      return m;
    });
    if (r === 'aborted') return { ...result, aborted: true };
    result.moodle = r;
  }
  const guri = opts.guri;
  if (guri && wanted('guri') && authProblem.guri === null) {
    const r = await runSource('guri', opts, authProblem, () => syncGuri({ db, guri, now, signal }));
    if (r === 'aborted') return { ...result, aborted: true };
    result.guri = r;

    // F2.7 (§6.11, passo 8 do GURI): o GURI mudou o termo depois que o Moodle já tinha lido o conteúdo.
    const term = currentTerm({ currentTerm: await getMeta(db, 'current_term'), source: await getMeta(db, 'current_term_source') }, now * 1000);
    const usedTerm: TermValue | null = moodleTerm;
    if (usedTerm !== null && !isSameTerm(usedTerm, term) && authProblem.moodle === null) {
      const again = await runSource('moodle', opts, authProblem, () => resyncMoodleContents({ db, moodle: opts.moodle, now, signal }, term));
      if (again === 'aborted') return { ...result, aborted: true };
      // Um erro ou pausa da releitura prevalece no resultado do Moodle (sync_runs já tem as duas linhas).
      if (again.errorCode !== null) result.moodle = again;
    }
  }
  return result;
}
