import type { ActionEvent } from '../types';
import { isObj, listAt, num, optNum, optStr, str } from './util';

/** `id` da URL quando o caminho é `/mod/<x>/view.php`; senão `null`. */
export function cmidFromUrl(url: string): number | null {
  try {
    const u = new URL(url);
    if (!/\/mod\/[^/]+\/view\.php$/.test(u.pathname)) return null;
    return optNum(u.searchParams.get('id'));
  } catch {
    return null;
  }
}

/** `core_calendar_get_action_events_by_timesort` → prazos. */
export function parseActionEvents(json: unknown): ActionEvent[] {
  return listAt(json, 'events', 'action_events').map((e) => {
    const action = isObj(e.action) ? e.action : null;
    const url = str(e.url);
    return {
      eventId: num(e.id, 'action_events'),
      courseId: num(isObj(e.course) ? e.course.id : undefined, 'action_events'),
      instance: optNum(e.instance),
      name: str(e.name),
      modname: str(e.modulename),
      eventType: str(e.eventtype),
      dueAt: num(e.timesort, 'action_events'),
      overdue: e.overdue === true,
      actionName: action ? optStr(action.name) : null,
      actionable: action?.actionable === true,
      url,
      cmid: cmidFromUrl(url),
    };
  });
}
