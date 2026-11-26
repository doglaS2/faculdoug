// Vínculo automático GURI↔Moodle, só entre turmas e cadeiras do termo atual (design.md §6.9).
import { normalizeName } from './text';

export interface LinkGuriClass {
  planoId: number;
  name: string;
}
export interface LinkMoodleCourse {
  id: number;
  shortname: string;
  fullname: string;
}
export interface ExistingLink {
  moodleCourseId: number;
  guriPlanoId: number | null;
  source: 'auto' | 'manual' | 'none';
}

/**
 * Vínculos `auto` novos. Vínculo existente (inclusive `manual` e `none`) é preservado; a cadeira com
 * qualquer linha em `course_links` não é candidata. Só cria o vínculo com exatamente uma cadeira
 * de mesmo nome normalizado, e nunca quando duas turmas casariam com a mesma cadeira.
 */
export function autoLinks(
  guri: LinkGuriClass[],
  moodle: LinkMoodleCourse[],
  existing: ExistingLink[],
): { moodleCourseId: number; guriPlanoId: number }[] {
  const linkedPlanos = new Set(existing.map((l) => l.guriPlanoId).filter((p): p is number => p !== null));
  const linkedCourses = new Set(existing.map((l) => l.moodleCourseId));
  const candidates = moodle.filter((c) => !linkedCourses.has(c.id));
  const proposals: { moodleCourseId: number; guriPlanoId: number }[] = [];
  /** Quantas turmas casariam com cada cadeira (inclusive as ambíguas). */
  const perCourse = new Map<number, number>();
  for (const g of guri) {
    if (linkedPlanos.has(g.planoId)) continue;
    const key = normalizeName(g.name);
    if (key === '') continue;
    const matches = candidates.filter((c) => normalizeName(c.shortname) === key || normalizeName(c.fullname) === key);
    for (const m of matches) perCourse.set(m.id, (perCourse.get(m.id) ?? 0) + 1);
    if (matches.length === 1) proposals.push({ moodleCourseId: matches[0]!.id, guriPlanoId: g.planoId });
  }
  return proposals.filter((p) => perCourse.get(p.moodleCourseId) === 1);
}
