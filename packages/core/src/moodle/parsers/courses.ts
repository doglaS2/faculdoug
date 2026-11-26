import type { MoodleCourse } from '../types';
import { listAt, num, optStr, str } from './util';

/** `core_course_get_enrolled_courses_by_timeline_classification` → cadeiras. */
export function parseCourses(json: unknown): MoodleCourse[] {
  return listAt(json, 'courses', 'courses').map((c) => ({
    id: num(c.id, 'courses'),
    shortname: str(c.shortname),
    fullname: str(c.fullname),
    category: optStr(c.coursecategory),
    viewUrl: str(c.viewurl),
    startdate: Number(c.startdate ?? 0) || 0,
    enddate: Number(c.enddate ?? 0) || 0,
  }));
}
