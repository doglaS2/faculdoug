// Entrega de trabalho do mock (design.md §12, Fase 4). Dados 100% fictícios. Imita a marcação do
// Moodle 4.5: formulário `editsubmission` com `M.form_filemanager.init`, upload em
// `repository_ajax.php`, remoção em `draftfiles_ajax.php`, salvar e confirmar envio em `view.php`.
import { randomBytes } from 'node:crypto';
import { isSubmissionScenario, type MockState } from './scenarios';

/** Tarefa com gerenciador de arquivos nos cenários `submission*`. */
export const SUBMISSION_CMID = 5011;
/** Tarefa só com texto online (sempre `supported: false`). */
export const ONLINE_TEXT_CMID = 5031;
export const UPLOAD_REPO_ID = 5;
export const CONTEXT_ID = 9100;
export const STATEMENT_TEXT =
  'Este trabalho é de minha autoria, exceto onde reconheci o uso do trabalho de outras pessoas.';

export interface SubmissionConfig {
  maxFiles: number;
  maxBytes: number;
  acceptedTypes: string[];
  /** `true`: salvar deixa em rascunho e existe "Enviar tarefa"; `false`: salvar já é a entrega. */
  drafts: boolean;
  /** Declaração na página de confirmação (com rascunhos) ou no formulário de edição (sem). */
  statement: boolean;
  /** `false`: o checkbox da declaração sai sem texto (label e span vazios). */
  statementText: boolean;
  persist: boolean;
}

export function submissionConfig(state: MockState): SubmissionConfig | null {
  if (!isSubmissionScenario(state.scenario)) return null;
  const base: SubmissionConfig = {
    maxFiles: 1,
    maxBytes: 10485760,
    acceptedTypes: ['.pdf'],
    drafts: true,
    statement: true,
    statementText: true,
    persist: true,
  };
  switch (state.scenario) {
    case 'submission-not-persisted':
      return { ...base, persist: false };
    case 'submission-no-drafts':
      return { ...base, drafts: false };
    case 'submission-no-drafts-no-text':
      return { ...base, drafts: false, statementText: false };
    case 'submission-multi':
      return { ...base, maxFiles: 20, acceptedTypes: [], statement: false };
    default:
      return base;
  }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/**
 * Checkbox da declaração como o Moodle 4.1–5.0 renderiza (lib/form/templates/element-checkbox.mustache):
 * o label sai vazio e o texto fica em `<span id="<id>_description">`.
 */
const statementCheckbox = (text: string) => `<div class="form-check d-flex">
  <input type="checkbox" name="submissionstatement" class="form-check-input" value="1" id="id_submissionstatement" aria-describedby="id_submissionstatement_description" />
  <label for="id_submissionstatement" class="d-inline word-break">
  </label>
  <span id="id_submissionstatement_description" class="ms-1">${esc(text)}</span>
</div>`;

const hidden = (name: string, value: string | number) => `<input name="${name}" type="hidden" value="${esc(String(value))}" />`;

export function savedFiles(state: MockState, cmid: number, fixture: string[]): string[] {
  return state.submission.files.get(cmid) ?? fixture;
}

/** Página `view.php?id=<cmid>&action=editsubmission`, ou `null` se não é a tarefa da Fase 4. */
export function editSubmissionHtml(state: MockState, wwwroot: string, sesskey: string, cmid: number, fixtureFiles: string[]): string {
  const cfg = submissionConfig(state);
  const head = `<!DOCTYPE html><html dir="ltr" lang="pt-br"><head><title>Editar envio</title></head>
<body id="page-mod-assign-editsubmission"><div id="page-content">`;
  const common = [
    hidden('lastmodified', Math.floor(Date.now() / 1000)),
    hidden('id', cmid),
    hidden('userid', 2),
    hidden('action', 'savesubmission'),
    hidden('sesskey', sesskey),
    hidden('_qf__mod_assign_submission_form', 1),
  ].join('\n  ');
  if (!cfg || cmid !== SUBMISSION_CMID) {
    return `${head}
<form autocomplete="off" action="${wwwroot}/mod/assign/view.php" method="post" accept-charset="utf-8" id="mform1" class="mform">
  ${common}
  <div class="form-group"><label for="id_onlinetext_editor">Texto online</label>
  <textarea id="id_onlinetext_editor" name="onlinetext_editor[text]" rows="15" cols="80"></textarea>
  ${hidden('onlinetext_editor[format]', 1)}</div>
  <input type="submit" class="btn btn-primary" name="submitbutton" id="id_submitbutton" value="Salvar mudanças" />
</form></div></body></html>`;
  }
  const itemid = 100000 + Math.floor(Math.random() * 900000);
  const clientId = randomBytes(6).toString('hex');
  const files = [...savedFiles(state, cmid, fixtureFiles)];
  state.submission.drafts.set(itemid, { cmid, clientId, files });
  const options = {
    maxbytes: cfg.maxBytes,
    areamaxbytes: -1,
    maxfiles: cfg.maxFiles,
    client_id: clientId,
    itemid,
    subdirs: 0,
    target: 'id_files_filemanager',
    accepted_types: cfg.acceptedTypes,
    return_types: 15,
    context: { id: CONTEXT_ID, contextlevel: 70, instanceid: cmid },
    list: files.map((filename) => ({ filename, filepath: '/', type: 'file' })),
    filepicker: {
      client_id: clientId,
      accepted_types: cfg.acceptedTypes,
      context: { id: CONTEXT_ID },
      repositories: {
        [UPLOAD_REPO_ID]: { id: String(UPLOAD_REPO_ID), name: 'Enviar um arquivo', type: 'upload' },
        '7': { id: '7', name: 'Arquivos privados', type: 'user' },
      },
    },
  };
  const statement = !cfg.drafts && cfg.statement ? statementCheckbox(cfg.statementText ? STATEMENT_TEXT : '') : '';
  return `${head}
<form autocomplete="off" action="${wwwroot}/mod/assign/view.php" method="post" accept-charset="utf-8" id="mform1" class="mform">
  ${common}
  <div class="form-group fitem"><label>Envios de arquivo</label>
  <div id="filemanager-${clientId}" class="filemanager"></div>
  <input value="${itemid}" name="files_filemanager" type="hidden" /></div>
  ${statement}
  <input type="submit" class="btn btn-primary" name="submitbutton" id="id_submitbutton" value="Salvar mudanças" />
  <input type="submit" class="btn btn-secondary" name="cancel" id="id_cancel" value="Cancelar" />
</form></div>
<script>
//<![CDATA[
M.form_filemanager.init(Y, ${JSON.stringify(options).replace(/\//g, '\\/')});
//]]>
</script>
</body></html>`;
}

/** Página `view.php?id=<cmid>&action=submit`: formulário de confirmação do envio para avaliação. */
export function confirmSubmitHtml(state: MockState, wwwroot: string, sesskey: string, cmid: number): string {
  const cfg = submissionConfig(state);
  const statement = cfg?.statement ? statementCheckbox(cfg.statementText ? STATEMENT_TEXT : '') : '';
  return `<!DOCTYPE html><html><head><title>Enviar tarefa</title></head><body><div id="page-content">
<h3>Confirmar envio</h3><p>Tem certeza de que quer enviar seu trabalho para avaliação? Você não poderá mais fazer alterações.</p>
<form autocomplete="off" action="${wwwroot}/mod/assign/view.php" method="post" accept-charset="utf-8" id="mform2" class="mform">
  ${hidden('id', cmid)}
  ${hidden('action', 'confirmsubmit')}
  ${hidden('sesskey', sesskey)}
  ${hidden('_qf__mod_assign_confirm_submission_form', 1)}
  ${statement}
  <input type="submit" class="btn btn-primary" name="submitbutton" id="id_submitbutton" value="Continuar" />
  <input type="submit" class="btn btn-secondary" name="cancel" id="id_cancel" value="Cancelar" />
</form></div></body></html>`;
}

/** Botão "Enviar tarefa" da página de status (form GET com `action=submit`). */
export function statusActionsHtml(state: MockState, wwwroot: string, cmid: number): string {
  const cfg = submissionConfig(state);
  if (!cfg || !cfg.drafts || cmid !== SUBMISSION_CMID) return '';
  if (state.submission.status.get(cmid) !== 'draft' || (state.submission.files.get(cmid) ?? []).length === 0) return '';
  return `<div class="singlebutton"><form method="get" action="${wwwroot}/mod/assign/view.php">
  ${hidden('id', cmid)}${hidden('action', 'submit')}<button type="submit" class="btn btn-secondary">Enviar tarefa</button></form></div>`;
}

/** Status de envio exibido: "Rascunho (não enviado)" ou "Enviado para avaliação" depois de salvar. */
export function submissionStatusOverride(state: MockState, cmid: number): string | null {
  const st = state.submission.status.get(cmid);
  if (st === 'draft') return 'Rascunho (não enviado)';
  if (st === 'submitted') return 'Enviado para avaliação';
  return null;
}

/** Tipo aceito: o nome termina com a extensão, sem diferenciar maiúsculas (filetypes_util.php). */
const matchesType = (name: string, types: string[]) => types.some((t) => name.toLowerCase().endsWith(t.toLowerCase()));

/** `repository_ajax.php?action=upload`. Devolve o JSON da resposta. */
export function handleUpload(state: MockState, form: Record<string, string | File>, sesskey: string, wwwroot: string): unknown {
  state.counters.uploads++;
  const cfg = submissionConfig(state);
  const file = form.repo_upload_file;
  const draft = state.submission.drafts.get(Number(form.itemid));
  if (!cfg || form.sesskey !== sesskey || !draft || form.client_id !== draft.clientId) return { error: 'Sessão ou rascunho inválido.' };
  if (form.repo_id !== String(UPLOAD_REPO_ID) || typeof file === 'string' || file === undefined) return { error: 'Repositório inválido.' };
  const title = typeof form.title === 'string' && form.title !== '' ? form.title : file.name;
  if (cfg.acceptedTypes.length > 0 && !matchesType(title, cfg.acceptedTypes)) return { error: 'O tipo de arquivo não é aceito.' };
  if (file.size > cfg.maxBytes) return { error: 'O arquivo é maior que o tamanho máximo.' };
  if (draft.files.includes(title)) {
    return { event: 'fileexists', existingfile: { filename: title, filepath: '/' }, newfile: { filename: `${title} (1)`, filepath: '/' } };
  }
  if (draft.files.length >= cfg.maxFiles) return { error: 'Número máximo de arquivos atingido.' };
  draft.files.push(title);
  const itemid = Number(form.itemid);
  return { url: `${wwwroot}/draftfile.php/${CONTEXT_ID}/user/draft/${itemid}/${encodeURIComponent(title)}`, id: itemid, file: title };
}

/** `draftfiles_ajax.php?action=delete`. */
export function handleDraftDelete(state: MockState, form: Record<string, string | File>, sesskey: string): unknown {
  state.counters.draftDeletes++;
  const draft = state.submission.drafts.get(Number(form.itemid));
  if (form.sesskey !== sesskey || !draft || form.client_id !== draft.clientId || form.filepath !== '/') return { error: 'Rascunho inválido.' };
  const name = typeof form.filename === 'string' ? form.filename : '';
  state.counters.lastDeleted = name;
  draft.files = draft.files.filter((f) => f !== name);
  return { filepath: '/' };
}

/**
 * POST `view.php`: `savesubmission` ou `confirmsubmit`. Devolve `'redirect'` quando aceitou, ou o
 * HTML do formulário de novo quando a validação falhou (como o Moodle faz).
 */
export function handleAssignPost(
  state: MockState,
  form: Record<string, string | File>,
  sesskey: string,
  render: { edit: () => string; confirm: () => string },
): 'redirect' | { html: string } | { error: number } {
  const cfg = submissionConfig(state);
  const cmid = Number(form.id);
  if (form.sesskey !== sesskey || !cfg || cmid !== SUBMISSION_CMID) return { error: 400 };
  if (form.action === 'savesubmission') {
    state.counters.saves++;
    state.counters.lastSaveStatement = typeof form.submissionstatement === 'string' ? form.submissionstatement : null;
    const draft = state.submission.drafts.get(Number(form.files_filemanager));
    if (!draft || draft.cmid !== cmid) return { error: 400 };
    if (!cfg.drafts && cfg.statement && form.submissionstatement !== '1') return { html: render.edit() };
    if (cfg.persist) state.submission.files.set(cmid, [...draft.files]);
    state.submission.status.set(cmid, cfg.drafts ? 'draft' : 'submitted');
    if (!cfg.drafts) state.moodle.submittedCms.add(cmid);
    return 'redirect';
  }
  if (form.action === 'confirmsubmit') {
    state.counters.confirmSubmits++;
    if (cfg.statement && form.submissionstatement !== '1') return { html: render.confirm() };
    state.submission.status.set(cmid, 'submitted');
    state.moodle.submittedCms.add(cmid);
    return 'redirect';
  }
  return { error: 400 };
}
