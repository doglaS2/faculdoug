import type { AcademicAttempt, AcademicRecordResponse } from '../api-types';
import {
  academicSyncedAt,
  GURI_COURSE_EMEC,
  GURI_COURSE_NAME,
  GURI_CURRICULUM_VERSION,
  listAcademicAttempts,
  listAcademicComponents,
  listAcademicTotals,
} from '../db/repositories/academic';
import { getMeta } from '../db/repositories/meta';
import {
  compareAttempts,
  componentStatus,
  courseSemester,
  type StatusAttempt,
} from '../domain/academic-status';
import type { Reader } from './common';

const termLabel = (year: number, period: number) =>
  period === 0 ? `Período especial ${year}` : `${year}/${period}`;

/**
 * `GET /api/academic` (design.md §7 de add-academic-record). Componentes na ordem da Integralização,
 * com a situação derivada no core e as tentativas do código; tentativa sem componente fica de fora.
 */
export async function academicQuery(db: Reader): Promise<AcademicRecordResponse> {
  const attempts = (await listAcademicAttempts(db)).map(
    (a): StatusAttempt & Pick<AcademicAttempt, 'grade' | 'ch'> => ({
      code: a.code,
      situation: a.situation,
      termYear: a.term_year,
      termPeriod: a.term_period,
      position: a.position,
      grade: a.grade,
      ch: a.ch,
    }),
  );
  const byCode = new Map<string, AcademicAttempt[]>();
  for (const a of [...attempts].sort(compareAttempts)) {
    const list = byCode.get(a.code) ?? [];
    list.push({
      termYear: a.termYear,
      termPeriod: a.termPeriod,
      termLabel: termLabel(a.termYear, a.termPeriod),
      courseSemester: courseSemester(a, attempts),
      situation: a.situation,
      grade: a.grade,
      ch: a.ch,
    });
    byCode.set(a.code, list);
  }
  const [courseName, curriculumVersion, emec] = await Promise.all([
    getMeta(db, GURI_COURSE_NAME),
    getMeta(db, GURI_CURRICULUM_VERSION),
    getMeta(db, GURI_COURSE_EMEC),
  ]);
  return {
    syncedAt: await academicSyncedAt(db),
    course: courseName === null ? null : { name: courseName, curriculumVersion, emec },
    components: (await listAcademicComponents(db)).map((c) => ({
      code: c.code,
      name: c.name,
      kind: c.kind,
      ch: c.ch,
      situation: c.situation,
      status: componentStatus(c, attempts),
      termLabel: c.term_label,
      idealSem: c.ideal_sem,
      attempts: byCode.get(c.code) ?? [],
    })),
    totals: (await listAcademicTotals(db)).map((t) => ({
      key: t.key,
      label: t.label,
      required: t.required,
      completed: t.completed,
    })),
  };
}
