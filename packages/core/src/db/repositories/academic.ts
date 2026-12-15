// Tabelas da M9 (design.md §5 de add-academic-record): retrato da Integralização (componentes e
// totais) e do Histórico Escolar (tentativas). Cada relatório substitui o seu retrato numa transação.
import type { DbTx } from '../adapter';
import type {
  AcademicKind,
  AcademicTotalKey,
  GuriAcademicAttempt,
  GuriIntegralizacao,
} from '../../guri/types';
import { deleteMeta, getMeta, setMeta } from './meta';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

export interface AcademicComponentRow {
  code: string;
  name: string;
  kind: AcademicKind;
  ch: number;
  situation: string;
  term_label: string | null;
  ideal_sem: number | null;
  position: number;
}

export interface AcademicAttemptRow {
  id: number;
  code: string;
  name: string;
  situation: string;
  term_year: number;
  term_period: number;
  credits: number | null;
  ch: number;
  grade: number | null;
  position: number;
  teachers_json: string;
}

export interface AcademicTotalRow {
  position: number;
  key: AcademicTotalKey | null;
  label: string;
  required: number;
  completed: number;
}

export const ACADEMIC_COMPONENTS_SYNCED_AT = 'academic_components_synced_at';
export const ACADEMIC_ATTEMPTS_SYNCED_AT = 'academic_attempts_synced_at';
/** Cabeçalho da Integralização em `meta` (design.md §5.4 de add-multi-course-curricula). */
export const GURI_COURSE_NAME = 'guri_course_name';
export const GURI_CURRICULUM_VERSION = 'guri_curriculum_version';
export const GURI_COURSE_EMEC = 'guri_course_emec';

/**
 * Substitui componentes e totais pela Integralização. Código repetido: vale a primeira ocorrência
 * (`INSERT OR IGNORE` na ordem do relatório). Grava também o curso do cabeçalho em `meta`; campo
 * `null` (ou cabeçalho `null`) apaga a chave. `now` em segundos.
 */
export async function replaceAcademicComponents(
  db: Exec,
  integ: GuriIntegralizacao,
  now: number,
): Promise<void> {
  await db.run('DELETE FROM academic_components');
  await db.run('DELETE FROM academic_totals');
  for (const [i, c] of integ.components.entries()) {
    await db.run(
      `INSERT OR IGNORE INTO academic_components (code, name, kind, ch, situation, term_label, ideal_sem, position)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [c.code, c.name, c.kind, c.ch, c.situation, c.termLabel, c.idealSem, i],
    );
  }
  for (const [i, t] of integ.totals.entries()) {
    await db.run(
      'INSERT INTO academic_totals (position, key, label, required, completed) VALUES (?, ?, ?, ?, ?)',
      [i, t.key, t.label, t.required, t.completed],
    );
  }
  const course: [string, string | null][] = [
    [GURI_COURSE_NAME, integ.header?.name ?? null],
    [GURI_CURRICULUM_VERSION, integ.header?.curriculumVersion ?? null],
    [GURI_COURSE_EMEC, integ.header?.emec ?? null],
  ];
  for (const [key, value] of course) {
    if (value === null) await deleteMeta(db, key);
    else await setMeta(db, key, value);
  }
  await setMeta(db, ACADEMIC_COMPONENTS_SYNCED_AT, String(now));
}

/** Substitui as tentativas pelo Histórico Escolar. `now` em segundos. */
export async function replaceAcademicAttempts(
  db: Exec,
  attempts: GuriAcademicAttempt[],
  now: number,
): Promise<void> {
  await db.run('DELETE FROM academic_attempts');
  for (const [i, a] of attempts.entries()) {
    await db.run(
      `INSERT INTO academic_attempts (code, name, situation, term_year, term_period, credits, ch, grade, position, teachers_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [a.code, a.name, a.situation, a.termYear, a.termPeriod, a.credits, a.ch, a.grade, i, JSON.stringify(a.teachers)],
    );
  }
  await setMeta(db, ACADEMIC_ATTEMPTS_SYNCED_AT, String(now));
}

export function listAcademicComponents(db: Exec): Promise<AcademicComponentRow[]> {
  return db.all<AcademicComponentRow>('SELECT * FROM academic_components ORDER BY position');
}

export function listAcademicAttempts(db: Exec): Promise<AcademicAttemptRow[]> {
  return db.all<AcademicAttemptRow>('SELECT * FROM academic_attempts ORDER BY position');
}

export function listAcademicTotals(db: Exec): Promise<AcademicTotalRow[]> {
  return db.all<AcademicTotalRow>('SELECT * FROM academic_totals ORDER BY position');
}

/** Menor dos dois carimbos (segundos); `null` se algum relatório nunca foi gravado. */
export async function academicSyncedAt(db: Exec): Promise<number | null> {
  const [c, a] = await Promise.all([
    getMeta(db, ACADEMIC_COMPONENTS_SYNCED_AT),
    getMeta(db, ACADEMIC_ATTEMPTS_SYNCED_AT),
  ]);
  return c === null || a === null ? null : Math.min(Number(c), Number(a));
}
