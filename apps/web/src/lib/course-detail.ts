// Mapeamento da API para o Detalhe da cadeira copiado de cadeira_detalhe.html (design.md §13.4 item 11).
import type { AssignmentStatus, AttendanceSummary, CourseCard, Deadline } from '@faculdoug/core';
import { dateKey } from './format';

export type TaskState = 'submitted' | 'overdue' | 'urgent' | 'pending';

/** Prazos de `upcoming` que vencem hoje (fuso de §6), nesta cadeira. */
export function dueToday(
  upcoming: Deadline[],
  moodleCourseId: number | null,
  now: Date = new Date(),
): Deadline[] {
  if (moodleCourseId === null) return [];
  const today = dateKey(now);
  return upcoming.filter((d) => d.courseId === moodleCourseId && dateKey(new Date(d.dueAt)) === today);
}

/** Estado da tarefa: enviada, atrasada, vence hoje ou pendente. */
export function taskState(
  a: Pick<AssignmentStatus, 'cmid' | 'submitted' | 'timeRemainingText'>,
  todayCmids: ReadonlySet<number>,
): TaskState {
  if (a.submitted) return 'submitted';
  if (a.timeRemainingText?.startsWith('A tarefa está atrasada')) return 'overdue';
  if (todayCmids.has(a.cmid)) return 'urgent';
  return 'pending';
}

/** "{n} entrega vence hoje" / "{n} entregas vencem hoje". */
export const dueTodayLabel = (n: number): string =>
  n === 1 ? '1 entrega vence hoje' : `${n} entregas vencem hoje`;

export type ResourceType = 'forum' | 'folder' | 'link' | 'file';

/** Tipo do recurso do .html pelo `modname` do Moodle. */
export function resourceType(modname: string): ResourceType {
  if (modname === 'forum') return 'forum';
  if (modname === 'folder') return 'folder';
  if (['url', 'page', 'lti', 'quiz'].includes(modname)) return 'link';
  return 'file';
}

export type RecordKind = 'presente' | 'falta' | 'justificada';

/** Rótulo do status de um registro de aula (§8.5). Desconhecido conta como falta. */
export function recordStatus(status: string): { kind: RecordKind; label: string } {
  if (status === 'presente') return { kind: 'presente', label: 'Presença' };
  if (status === 'justificada') return { kind: 'justificada', label: 'Justificada' };
  return { kind: 'falta', label: 'Falta' };
}

/** "2026-08-17" → "17/08/2026". */
export const isoToBr = (iso: string): string => iso.slice(0, 10).split('-').reverse().join('/');

export const ATTENDANCE_LABEL: Record<AttendanceSummary['status'], string> = {
  ok: 'Em dia',
  atencao: 'Atenção',
  risco: 'Em risco',
};

/** Margem sobre o mínimo de 75 % (`null` sem frequência). */
export const attendanceMargin = (frequencia: number | null): number | null =>
  frequencia === null ? null : Math.round((frequencia - 75) * 10) / 10;

/** Fontes da cadeira no chip "GURI · Moodle". */
export function sourcesLabel(course: Pick<CourseCard, 'moodleCourseId' | 'guriPlanoId'>): string {
  const parts = [
    course.guriPlanoId !== null ? 'GURI' : null,
    course.moodleCourseId !== null ? 'Moodle' : null,
  ].filter(Boolean);
  return parts.join(' · ');
}
