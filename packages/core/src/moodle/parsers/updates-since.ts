import { listAt, num, str } from './util';

/** `core_course_get_updates_since` → `Map<cmid, nomes das atualizações>`. */
export function parseUpdatesSince(json: unknown): Map<number, string[]> {
  const map = new Map<number, string[]>();
  for (const inst of listAt(json, 'instances', 'updates_since')) {
    if (inst.contextlevel !== 'module') continue;
    const updates = Array.isArray(inst.updates) ? (inst.updates as unknown[]) : [];
    map.set(
      num(inst.id, 'updates_since'),
      updates.map((u) => str((u as { name?: unknown } | null)?.name)).filter((n) => n !== ''),
    );
  }
  return map;
}
