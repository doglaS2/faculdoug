// Entrega de trabalho (design.md §12): leitura do formulário, envio do arquivo e envio para avaliação.
import type { SubmissionFormResponse, SubmitForGradingFormResponse } from '../api-types';
import { SessionExpired, SubmissionError, type SubmissionStep } from '../errors';
import { HttpTransportError, type HttpResponse } from '../http/types';
import type { MoodleClient } from './client';
import { parseAssignView } from './parsers/assign-view';
import { hasSubmitAction, parseConfirmForm, parseSubmissionForm, type SubmissionFormData } from './parsers/submission-form';
import type { AssignView } from './types';

/** §6.1: upload e `savesubmission` usam 300 s por requisição. */
const LONG_TIMEOUT_MS = 300_000;

export interface SubmissionFile {
  name: string;
  bytes: Uint8Array;
  mime: string;
}

export interface SubmitFileOptions {
  /** `author` do upload: o firstName do aluno. */
  author: string;
  /** O usuário aceitou a declaração no passo Revisar (obrigatório quando `statementOnSave`). */
  acceptStatement?: boolean;
}

const editPath = (cmid: number) => `/mod/assign/view.php?id=${cmid}&action=editsubmission`;
const statusPath = (cmid: number) => `/mod/assign/view.php?id=${cmid}`;

/** Tipo aceito: o nome termina com a extensão, sem diferenciar maiúsculas (filetypes_util.php). */
const matchesType = (name: string, types: string[]) => types.some((t) => name.toLowerCase().endsWith(t.toLowerCase()));

export const isSupported = (f: SubmissionFormData) =>
  f.hasFilemanager && !f.onlineText && f.uploadRepoId !== null && f.itemId !== null && f.clientId !== null;

/** Tipo e tamanho do arquivo contra o formulário (§12, passo 1). */
export function fileProblem(f: SubmissionFormData, file: { name: string; size: number }): 'invalid_file' | 'too_many_files' | null {
  if (f.acceptedTypes.length > 0 && !matchesType(file.name, f.acceptedTypes)) return 'invalid_file';
  if (f.maxBytes > 0 && file.size > f.maxBytes) return 'invalid_file';
  if (f.maxFiles > 1 && f.existingFiles.length >= f.maxFiles && !f.existingFiles.includes(file.name)) return 'too_many_files';
  return null;
}

/** Arquivo a remover antes do upload (§12, passo 2), ou `null`. */
export function fileToDelete(f: SubmissionFormData, name: string): string | null {
  if (f.maxFiles === 1) return f.existingFiles[0] ?? null;
  return f.existingFiles.includes(name) ? name : null;
}

async function readPage(moodle: MoodleClient, path: string): Promise<string> {
  const res = await moodle.withSession(() => moodle.page(path));
  return res.text();
}

export async function readSubmissionForm(moodle: MoodleClient, cmid: number): Promise<SubmissionFormData> {
  return parseSubmissionForm(await readPage(moodle, editPath(cmid)));
}

/** `GET /api/assignments/:cmid/submission-form`: o formulário de edição e a página de status (só GETs). */
export async function getSubmissionForm(moodle: MoodleClient, cmid: number): Promise<SubmissionFormResponse> {
  const form = await readSubmissionForm(moodle, cmid);
  const status = await readPage(moodle, statusPath(cmid));
  return {
    supported: isSupported(form),
    acceptedTypes: form.acceptedTypes,
    maxBytes: form.maxBytes,
    maxFiles: form.maxFiles,
    existingFiles: form.existingFiles,
    requiresSubmitForGrading: !form.statementOnSave && hasSubmitAction(status),
    requiresStatement: form.statementOnSave,
    statementText: form.statementText,
    statementOnSave: form.statementOnSave,
  };
}

/** POST de escrita: nunca repetido (§6.1); voltar à tela de login vira `SessionExpired`. */
async function post(moodle: MoodleClient, path: string, body: URLSearchParams | FormData, timeoutMs?: number): Promise<HttpResponse> {
  const res = await moodle.http.send({ method: 'POST', url: moodle.url(path), body, timeoutMs });
  if (new URL(res.url).pathname.endsWith('/login/index.php')) throw new SessionExpired();
  return res;
}

function jsonError(res: HttpResponse): string | null {
  try {
    const v = JSON.parse(res.text()) as unknown;
    if (v && typeof v === 'object' && 'error' in v) {
      const e = v.error;
      return typeof e === 'string' && e !== '' ? e : 'error';
    }
    if (v && typeof v === 'object' && 'event' in v && v.event === 'fileexists') return 'fileexists';
    return null;
  } catch {
    return 'invalid_response';
  }
}

/**
 * Qualquer falha que não seja já um `SubmissionError` (rede, timeout, sessão, página sem estrutura)
 * sai como `step_failed` com o passo em que aconteceu (§16). O detalhe é só o tipo do erro.
 */
function atStep(err: unknown, step: SubmissionStep): SubmissionError {
  if (err instanceof SessionExpired) throw err;
  if (err instanceof SubmissionError) return err;
  const detail = err instanceof HttpTransportError ? err.kind : err instanceof Error ? err.name : 'error';
  return new SubmissionError('step_failed', step, detail);
}

/** `MoodleClient.submitFile`: os passos 1 a 5 de §12. Devolve o status relido. */
export async function submitFile(moodle: MoodleClient, cmid: number, file: SubmissionFile, opts: SubmitFileOptions): Promise<AssignView> {
  let step: SubmissionStep = 'validate';
  try {
    return await runSubmitFile(moodle, cmid, file, opts, (s) => (step = s));
  } catch (err) {
    throw atStep(err, step);
  }
}

async function runSubmitFile(
  moodle: MoodleClient,
  cmid: number,
  file: SubmissionFile,
  opts: SubmitFileOptions,
  enter: (s: SubmissionStep) => void,
): Promise<AssignView> {
  // 1. Lê e valida, antes de qualquer escrita.
  const form = await readSubmissionForm(moodle, cmid);
  if (!isSupported(form)) throw new SubmissionError('unsupported', 'validate');
  const problem = fileProblem(form, { name: file.name, size: file.bytes.byteLength });
  if (problem) throw new SubmissionError(problem, 'validate');
  if (form.statementOnSave && opts.acceptStatement !== true) throw new SubmissionError('statement_required', 'validate');
  const sesskey = form.hidden.sesskey ?? moodle.currentSession?.sesskey ?? '';
  const itemid = String(form.itemId);
  const clientId = form.clientId!;

  // 2. Remoção do arquivo anterior, só nos casos de §12.
  enter('delete');
  const existing = fileToDelete(form, file.name);
  if (existing !== null) {
    const res = await post(
      moodle,
      '/repository/draftfiles_ajax.php?action=delete',
      new URLSearchParams({ sesskey, client_id: clientId, itemid, filepath: '/', filename: existing }),
    );
    const err = jsonError(res);
    if (err) throw new SubmissionError('upload_failed', 'delete', err);
  }

  // 3. Upload.
  enter('upload');
  const fd = new FormData();
  fd.append('repo_upload_file', new Blob([file.bytes.slice()], { type: file.mime }), file.name);
  const fields: [string, string][] = [
    ['sesskey', sesskey],
    ['repo_id', String(form.uploadRepoId)],
    ['itemid', itemid],
    ['author', opts.author],
    ['savepath', '/'],
    ['title', file.name],
    ['ctx_id', String(form.ctxId ?? '')],
    ['client_id', clientId],
    ['maxbytes', String(form.maxBytes)],
    ['areamaxbytes', '-1'],
    ['env', 'filemanager'],
  ];
  for (const [k, v] of fields) fd.append(k, v);
  const up = await post(moodle, '/repository/repository_ajax.php?action=upload', fd, LONG_TIMEOUT_MS);
  const upErr = jsonError(up);
  if (upErr) throw new SubmissionError('upload_failed', 'upload', upErr);

  // 4. Salvar.
  enter('save');
  const save = new URLSearchParams(form.hidden);
  save.set('action', 'savesubmission');
  save.set('files_filemanager', itemid);
  save.set('submitbutton', 'Salvar mudanças');
  if (form.statementOnSave) save.set('submissionstatement', '1');
  await post(moodle, '/mod/assign/view.php', save, LONG_TIMEOUT_MS);

  // 5. Verificar na releitura.
  enter('verify');
  const view = await parseAssignView(await readPage(moodle, statusPath(cmid)));
  if (!view.files.includes(file.name)) throw new SubmissionError('not_persisted', 'verify');
  return view;
}

/**
 * `MoodleClient.getSubmitForGradingForm`: o passo 6 de §12, só leitura. Confere o botão
 * `action=submit` na página de status e lê a declaração do formulário de confirmação.
 */
export async function getSubmitForGradingForm(moodle: MoodleClient, cmid: number): Promise<SubmitForGradingFormResponse> {
  try {
    if (!hasSubmitAction(await readPage(moodle, statusPath(cmid)))) throw new SubmissionError('submit_unavailable', 'submit');
    const confirm = parseConfirmForm(await readPage(moodle, `/mod/assign/view.php?id=${cmid}&action=submit`));
    return { requiresStatement: confirm.requiresStatement, statementText: confirm.statementText };
  } catch (err) {
    throw atStep(err, 'submit');
  }
}

/** `MoodleClient.submitForGrading`: o passo 7 de §12. Devolve o status relido. */
export async function submitForGrading(moodle: MoodleClient, cmid: number, opts: { acceptStatement: boolean }): Promise<AssignView> {
  try {
    return await runSubmitForGrading(moodle, cmid, opts);
  } catch (err) {
    throw atStep(err, 'submit');
  }
}

async function runSubmitForGrading(moodle: MoodleClient, cmid: number, opts: { acceptStatement: boolean }): Promise<AssignView> {
  if (!hasSubmitAction(await readPage(moodle, statusPath(cmid)))) throw new SubmissionError('submit_unavailable', 'submit');
  const confirm = parseConfirmForm(await readPage(moodle, `/mod/assign/view.php?id=${cmid}&action=submit`));
  if (confirm.requiresStatement && !opts.acceptStatement) throw new SubmissionError('statement_required', 'submit');
  const body = new URLSearchParams(confirm.hidden);
  if (confirm.submit) body.set(confirm.submit[0], confirm.submit[1]);
  if (confirm.requiresStatement) body.set('submissionstatement', '1');
  await post(moodle, '/mod/assign/view.php', body);
  const view = await parseAssignView(await readPage(moodle, statusPath(cmid)));
  if (!view.submitted) throw new SubmissionError('not_submitted', 'submit');
  return view;
}
