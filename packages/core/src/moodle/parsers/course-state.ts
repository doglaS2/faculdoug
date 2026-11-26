import { ParseError } from '../../errors';
import type { CourseState } from '../types';
import { listAt, num, optNum, optStr, str } from './util';

/** `core_courseformat_get_state` (`data` é string JSON) → seções e atividades, sem `label`. */
export function parseCourseState(data: string): CourseState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    throw new ParseError('course_state');
  }
  const sections = listAt(parsed, 'section', 'course_state').map((s) => ({
    id: num(s.id, 'course_state'),
    number: num(s.number ?? s.section, 'course_state'),
    title: str(s.title),
  }));
  const activities = listAt(parsed, 'cm', 'course_state')
    .filter((cm) => cm.module !== 'label')
    .map((cm) => ({
      cmid: num(cm.id, 'course_state'),
      name: str(cm.name),
      modname: str(cm.module),
      url: optStr(cm.url),
      sectionId: optNum(cm.sectionid),
      visible: cm.uservisible === true,
    }));
  return { sections, activities };
}
