// Saída do smoke:live: só chaves de uma allowlist e valores number | boolean | 'ok' | 'fail'.
// Nunca imprime HTML, nome, matrícula, cookie ou mensagem de erro do servidor.

export const ASSIGN_FIELDS = [
  'submissionStatus',
  'gradingStatus',
  'dueText',
  'timeRemainingText',
  'files',
  'grade',
  'feedbackText',
] as const;

export const SMOKE_KEYS = [
  'moodle.login',
  'guri.login',
  'moodle.courses.all',
  'moodle.courses.current',
  'moodle.deadlines',
  'moodle.notifications',
  'moodle.contents.current_with_sections',
  'moodle.assign.read',
  'moodle.assign.with_submission_status',
  ...ASSIGN_FIELDS.map((f) => `moodle.assign.matchedLabels.${f}` as const),
  'moodle.firstName.found',
  // Fase 2
  'guri.term.found',
  'guri.classes.all',
  'guri.classes.current',
  'guri.diary.parsed',
  'guri.diary.count_mismatch',
  'guri.hours.groups',
  'links.auto',
  'links.pending',
] as const;
export type SmokeKey = (typeof SMOKE_KEYS)[number];
export type SmokeValue = number | boolean | 'ok' | 'fail';

export function formatSmokeLine(key: string, value: unknown): string {
  if (!(SMOKE_KEYS as readonly string[]).includes(key)) throw new Error(`chave fora da allowlist: ${key}`);
  const valid =
    (typeof value === 'number' && Number.isFinite(value)) ||
    typeof value === 'boolean' ||
    value === 'ok' ||
    value === 'fail';
  if (!valid) throw new Error(`valor não permitido para ${key}`);
  return `${key}=${String(value)}`;
}
