import type { LinksResponse } from '../api-types';
import type { DbAdapter } from '../db/adapter';
import { getCourse, listCourses } from '../db/repositories/courses';
import { getGuriClass, listCourseLinks, listGuriClasses, upsertCourseLink } from '../db/repositories/guri';
import { isSameTerm, toTerm } from '../domain/semester';
import { displayCourseName } from '../domain/text';
import { loadCurrentTerm, toApiTerm, type Reader } from './common';

/** `GET /api/links`: todos os vínculos; as listas de pendentes só do termo atual (design.md §7.4). */
export async function linksQuery(db: Reader, now: number): Promise<LinksResponse> {
  const term = await loadCurrentTerm(db, now);
  const courses = await listCourses(db);
  const classes = await listGuriClasses(db);
  const links = await listCourseLinks(db);
  const courseById = new Map(courses.map((c) => [c.id, c]));
  const classById = new Map(classes.map((g) => [g.plano_id, g]));
  const linkedPlanos = new Set(links.map((l) => l.guri_plano_id).filter((p): p is number => p !== null));
  const linkedCourses = new Set(links.map((l) => l.moodle_course_id));
  return {
    links: links.map((l) => {
      const c = courseById.get(l.moodle_course_id);
      const g = l.guri_plano_id !== null ? classById.get(l.guri_plano_id) : undefined;
      return {
        moodleCourseId: l.moodle_course_id,
        moodleName: c ? displayCourseName(c.shortname, c.fullname) : '',
        guriPlanoId: l.guri_plano_id,
        guriName: g ? displayCourseName(g.name) : null,
        source: l.source,
      };
    }),
    guriUnlinked: classes
      .filter((g) => !linkedPlanos.has(g.plano_id) && isSameTerm(toTerm(g.term_year, g.term_period), term))
      .map((g) => ({ planoId: g.plano_id, code: g.code, name: displayCourseName(g.name), term: toApiTerm(toTerm(g.term_year, g.term_period)) })),
    moodleUnlinked: courses
      .filter((c) => !linkedCourses.has(c.id) && isSameTerm(toTerm(c.term_year, c.term_period), term))
      .map((c) => ({ id: c.id, name: displayCourseName(c.shortname, c.fullname), term: toApiTerm(toTerm(c.term_year, c.term_period)) })),
  };
}

export type LinkUpdateError = 'course_not_found' | 'plano_not_found' | 'plano_already_linked';

/**
 * `PUT /api/links`: upsert por cadeira do Moodle, com `source='manual'`, ou `'none'` quando
 * `guriPlanoId` é `null`. Turma já ligada a outra cadeira: erro e nada muda.
 */
export async function updateLink(
  db: DbAdapter,
  input: { moodleCourseId: number; guriPlanoId: number | null },
): Promise<LinkUpdateError | null> {
  return db.transaction(async (tx) => {
    if (!(await getCourse(tx, input.moodleCourseId))) return 'course_not_found';
    if (input.guriPlanoId !== null) {
      if (!(await getGuriClass(tx, input.guriPlanoId))) return 'plano_not_found';
      const owner = (await listCourseLinks(tx)).find((l) => l.guri_plano_id === input.guriPlanoId);
      if (owner && owner.moodle_course_id !== input.moodleCourseId) return 'plano_already_linked';
    }
    await upsertCourseLink(tx, {
      moodle_course_id: input.moodleCourseId,
      guri_plano_id: input.guriPlanoId,
      source: input.guriPlanoId === null ? 'none' : 'manual',
    });
    return null;
  });
}
