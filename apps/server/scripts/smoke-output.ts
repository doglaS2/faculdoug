// Saída do smoke:live: só chaves de uma allowlist e valores number | boolean | 'ok' | 'fail'.
// Nunca imprime HTML, nome, matrícula, cookie ou mensagem de erro do servidor.

import { ACCEPTED_TYPE_RE, FIELD_NAME_RE } from './submission-form-probe';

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
  'moodle.session',
  'guri.session',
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

// Modo `--submission-form <cmid>` (spike F4.1, §12): estrutura do formulário de entrega.
// Além dos valores acima, aceita listas de nomes de campo e de tipos aceitos, item a item validados.
export const SUBMISSION_FORM_KEYS = [
  'moodle.session',
  'submission_form.page.read',
  'submission_form.form.found',
  'submission_form.form.hidden_fields',
  'submission_form.form.hidden_fields.unrecognized',
  'submission_form.form.action_is_savesubmission',
  'submission_form.form.files_filemanager',
  'submission_form.form.onlinetext',
  'submission_form.form.submissionstatement',
  'submission_form.form.submitbutton',
  'submission_form.filemanager_init.count',
  'submission_form.options.client_id',
  'submission_form.options.itemid',
  'submission_form.options.maxfiles',
  'submission_form.options.maxbytes',
  'submission_form.options.areamaxbytes',
  'submission_form.options.accepted_types',
  'submission_form.options.accepted_types.unrecognized',
  'submission_form.options.ctx_id',
  'submission_form.options.repositories',
  'submission_form.options.repository.upload',
  'submission_form.options.draft_files',
  'submission_form.status.read',
  'submission_form.status.submit.link',
  'submission_form.status.submit.form_get',
  'submission_form.status.submit.form_post',
] as const;
export type SubmissionFormKey = (typeof SUBMISSION_FORM_KEYS)[number];

const LIST_ITEM_RE: Partial<Record<SubmissionFormKey, RegExp>> = {
  'submission_form.form.hidden_fields': FIELD_NAME_RE,
  'submission_form.options.accepted_types': ACCEPTED_TYPE_RE,
};

export function formatSubmissionFormLine(key: string, value: unknown): string {
  if (!(SUBMISSION_FORM_KEYS as readonly string[]).includes(key)) throw new Error(`chave fora da allowlist: ${key}`);
  const itemRe = LIST_ITEM_RE[key as SubmissionFormKey];
  if (itemRe) {
    if (!Array.isArray(value) || !value.every((v) => typeof v === 'string' && itemRe.test(v))) {
      throw new Error(`valor não permitido para ${key}`);
    }
    return `${key}=${value.join(',')}`;
  }
  const valid = (typeof value === 'number' && Number.isFinite(value)) || typeof value === 'boolean' || value === 'ok' || value === 'fail';
  if (!valid) throw new Error(`valor não permitido para ${key}`);
  return `${key}=${String(value)}`;
}
