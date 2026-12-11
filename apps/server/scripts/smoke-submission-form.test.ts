import { createFetchHttpClient, MoodleClient, type HttpClient, type HttpRequest, type HttpResponse } from '@faculdoug/core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../packages/mock-unipampa/src/server';
import type { UnipampaSessions } from '../src/credentials';
import { NO_SESSION_MESSAGE, parseSmokeArgs, runSubmissionFormSmoke } from './smoke-live';
import { formatSubmissionFormLine, SUBMISSION_FORM_KEYS } from './smoke-output';
import { probeStatusPage, probeSubmissionForm } from './submission-form-probe';

// Tudo aqui é fictício. Os valores "sensíveis" existem só para provar que nunca aparecem na saída.
const SESSKEY = 'FAKESESSKEY0000';
const ITEMID = '987654321';
const CLIENT_ID = 'cidfake00000';
const USERID = '9001';
const DRAFT_FILE = 'rascunho-aluno-teste.pdf';
const CTX_ID = 4242;

const filemanagerOptions = {
  maxbytes: 20971520,
  areamaxbytes: -1,
  maxfiles: 1,
  client_id: CLIENT_ID,
  itemid: Number(ITEMID),
  subdirs: 0,
  target: 'id_files_filemanager',
  accepted_types: ['.pdf', '.docx'],
  return_types: 15,
  context: { id: CTX_ID, contextlevel: 70 },
  author: 'ALUNO TESTE',
  // No Moodle real (lib/filelib.php, 4.5), `list` é o array de arquivos do rascunho.
  list: [{ filename: DRAFT_FILE, filepath: '/' }],
  filepicker: {
    client_id: CLIENT_ID,
    accepted_types: ['.pdf', '.docx'],
    context: { id: CTX_ID },
    repositories: {
      '4': { id: '4', name: 'Enviar um arquivo', type: 'upload' },
      '7': { id: '7', name: 'Arquivos privados', type: 'user' },
    },
  },
};

export const EDIT_HTML = `<!DOCTYPE html><html><head><title>Lista 1</title></head><body>
<div class="usertext">ALUNO TESTE</div>
<form autocomplete="off" action="http://moodle.test/mod/assign/view.php" method="post" accept-charset="utf-8" id="mform1" class="mform">
  <input name="lastmodified" type="hidden" value="1764200000" />
  <input name="id" type="hidden" value="5011" />
  <input name="userid" type="hidden" value="${USERID}" />
  <input name="action" type="hidden" value="savesubmission" />
  <input name="sesskey" type="hidden" value="${SESSKEY}" />
  <input name="_qf__mod_assign_submission_form" type="hidden" value="1" />
  <input value="${ITEMID}" name="files_filemanager" type="hidden" />
  <input type="checkbox" name="submissionstatement" value="1" />
  <input type="submit" name="submitbutton" value="Salvar mudanças" />
  <input type="submit" name="cancel" value="Cancelar" />
</form>
<script>
//<![CDATA[
M.form_filemanager.init(Y, ${JSON.stringify(filemanagerOptions).replace(/\//g, '\\/')});
//]]>
</script>
</body></html>`;

const ONLINE_TEXT_HTML = `<html><body>
<form action="http://moodle.test/mod/assign/view.php" method="post">
  <input name="id" type="hidden" value="5011" />
  <input name="action" type="hidden" value="savesubmission" />
  <textarea name="onlinetext_editor[text]">segredo do aluno</textarea>
  <input type="hidden" name="onlinetext_editor[format]" value="1" />
</form></body></html>`;

const STATUS_WITH_SUBMIT = `<html><body>
<div class="submissionstatustable"><table><tr><th>Status de envio</th><td>Rascunho (não enviado)</td></tr>
<tr><th>Envios de arquivo</th><td><a href="#">${DRAFT_FILE}</a></td></tr></table></div>
<form method="get" action="http://moodle.test/mod/assign/view.php"><input type="hidden" name="id" value="5011"><input type="hidden" name="action" value="submit"><button type="submit">Enviar tarefa</button></form>
</body></html>`;

function htmlResponse(url: string, html: string): HttpResponse {
  const bytes = new TextEncoder().encode(html);
  return { status: 200, url, headers: { 'content-type': 'text/html; charset=utf-8' }, bytes, text: () => html };
}

/** Transporte espião: registra cada requisição e serve as páginas fictícias da Fase 4 por cima do mock. */
function spyTransport(pages: { edit?: string; status?: string }) {
  const real = createFetchHttpClient({ userAgent: 't' });
  const log: { method: HttpRequest['method']; path: string }[] = [];
  const http: HttpClient = {
    send: (req) => {
      const u = new URL(req.url);
      log.push({ method: req.method, path: u.pathname + u.search });
      if (u.pathname.endsWith('/mod/assign/view.php') && u.searchParams.get('action') === 'editsubmission' && pages.edit) {
        return Promise.resolve(htmlResponse(req.url, pages.edit));
      }
      if (u.pathname.endsWith('/mod/assign/view.php') && !u.searchParams.has('action') && pages.status) {
        return Promise.resolve(htmlResponse(req.url, pages.status));
      }
      return real.send(req);
    },
    clearCookies: () => real.clearCookies(),
    exportCookies: () => real.exportCookies(),
    importCookies: (s) => real.importCookies(s),
  };
  return { http, log };
}

describe('parseSmokeArgs', () => {
  const U = ['--user', '0000000000'];
  it('só --user: modo da fase', () => {
    expect(parseSmokeArgs(U)).toEqual({ mode: 'phase', user: '0000000000', keyStdin: false });
  });
  it('--submission-form <cmid> numérico', () => {
    expect(parseSmokeArgs([...U, '--submission-form', '5011'])).toEqual({ mode: 'submission-form', user: '0000000000', keyStdin: false, cmid: 5011 });
  });
  it('cmid ausente, não numérico, zero ou argumento desconhecido: erro de uso', () => {
    for (const bad of [['--submission-form'], ['--submission-form', 'abc'], ['--submission-form', '0'], ['--submission-form', '1e3'], ['--x']]) {
      expect(parseSmokeArgs([...U, ...bad])).toEqual({ mode: 'usage' });
    }
  });
});

describe('formatSubmissionFormLine (allowlist do --submission-form)', () => {
  it('rejeita chave fora da allowlist e valor de texto livre', () => {
    expect(() => formatSubmissionFormLine('submission_form.sesskey', 'x')).toThrow(/allowlist/);
    expect(() => formatSubmissionFormLine('submission_form.options.maxfiles', 'ALUNO TESTE')).toThrow(/não permitido/);
    expect(() => formatSubmissionFormLine('submission_form.form.hidden_fields', ['id', 'ALUNO TESTE'])).toThrow(/não permitido/);
    expect(() => formatSubmissionFormLine('submission_form.options.accepted_types', ['.pdf', DRAFT_FILE])).toThrow(/não permitido/);
  });
  it('listas: nomes de campo e tipos aceitos, separados por vírgula', () => {
    expect(formatSubmissionFormLine('submission_form.form.hidden_fields', ['id', '_qf__x', 'a[b]'])).toBe(
      'submission_form.form.hidden_fields=id,_qf__x,a[b]',
    );
    expect(formatSubmissionFormLine('submission_form.options.accepted_types', ['.pdf', '*', 'document', 'application/pdf'])).toBe(
      'submission_form.options.accepted_types=.pdf,*,document,application/pdf',
    );
    expect(formatSubmissionFormLine('submission_form.options.maxbytes', 20971520)).toBe('submission_form.options.maxbytes=20971520');
  });
});

describe('probeSubmissionForm / probeStatusPage (só estrutura)', () => {
  it('formulário com filemanager: campos, limites, tipos, upload e rascunho, sem valores', () => {
    const p = probeSubmissionForm(EDIT_HTML);
    expect(p).toEqual({
      formFound: true,
      hiddenFields: ['lastmodified', 'id', 'userid', 'action', 'sesskey', '_qf__mod_assign_submission_form', 'files_filemanager'],
      hiddenFieldsUnrecognized: 0,
      actionIsSavesubmission: true,
      filesFilemanager: true,
      onlineText: false,
      submissionStatement: true,
      submitButton: true,
      filemanagerInitCount: 1,
      clientId: true,
      itemId: true,
      maxFiles: 1,
      maxBytes: 20971520,
      areaMaxBytes: -1,
      acceptedTypes: ['.pdf', '.docx'],
      acceptedTypesUnrecognized: 0,
      ctxId: true,
      repositories: 2,
      uploadRepository: true,
      draftFiles: 1,
    });
  });
  it('texto online sem filemanager', () => {
    const p = probeSubmissionForm(ONLINE_TEXT_HTML);
    expect(p.formFound).toBe(true);
    expect(p.onlineText).toBe(true);
    expect(p.filesFilemanager).toBe(false);
    expect(p.filemanagerInitCount).toBe(0);
    expect(p.hiddenFields).toEqual(['id', 'action', 'onlinetext_editor[format]']);
  });
  it('nome de campo e tipo fora do padrão viram só contagem; .PDF e .tar.gz são aceitos', () => {
    const html = `<form action="/mod/assign/view.php" method="post">
      <input type="hidden" name="id" value="1"><input type="hidden" name="nome do aluno" value="x"></form>
      <script>M.form_filemanager.init(Y, {"accepted_types":[".PDF",".tar.gz","rascunho aluno.pdf"]});</script>`;
    const p = probeSubmissionForm(html);
    expect(p.hiddenFields).toEqual(['id']);
    expect(p.hiddenFieldsUnrecognized).toBe(1);
    expect(p.acceptedTypes).toEqual(['.PDF', '.tar.gz']);
    expect(p.acceptedTypesUnrecognized).toBe(1);
  });
  it('página sem o formulário de view.php', () => {
    expect(probeSubmissionForm('<html><form action="/login/index.php" method="post"></form></html>').formFound).toBe(false);
  });
  it('status: botão de envio para avaliação por form GET, link ou ausente', () => {
    expect(probeStatusPage(STATUS_WITH_SUBMIT)).toEqual({ submitLink: false, submitFormGet: true, submitFormPost: false });
    expect(probeStatusPage('<a href="http://m/mod/assign/view.php?id=1&amp;action=submit">Enviar</a>')).toEqual({
      submitLink: true,
      submitFormGet: false,
      submitFormPost: false,
    });
    expect(probeStatusPage('<html></html>')).toEqual({ submitLink: false, submitFormGet: false, submitFormPost: false });
  });
});

describe('runSubmissionFormSmoke (contra o mock, nunca contra o Moodle real)', () => {
  let mock: RunningMock;
  beforeAll(async () => {
    mock = await startMock({ port: 0 });
  });
  afterAll(async () => {
    await mock.close();
  });
  beforeEach(async () => {
    await fetch(`${mock.url}/__reset`, { method: 'POST' });
  });

  const mockSessions = async (): Promise<UnipampaSessions> => {
    const m = new MoodleClient({ baseUrl: `${mock.url}/moodle`, http: createFetchHttpClient({ userAgent: 't' }) });
    await m.login('0000000000', 'senha-teste');
    return { username: '0000000000', moodle: await m.http.exportCookies(), guri: null, savedAt: 0 };
  };

  const run = async (pages: { edit?: string; status?: string }, sessions?: UnipampaSessions | null) => {
    const resolved = sessions === undefined ? await mockSessions() : sessions;
    const spy = spyTransport(pages);
    const lines: string[] = [];
    const code = await runSubmissionFormSmoke({
      sessions: resolved,
      moodleBaseUrl: `${mock.url}/moodle`,
      cmid: 5011,
      print: (l) => lines.push(l),
      http: spy.http,
    });
    return { code, lines, log: spy.log };
  };

  it('só GETs: nenhuma escrita e nenhum POST de login', async () => {
    const sessions = await mockSessions();
    const loginPostsAfter = mock.state.counters.moodleLoginPosts;
    const writesAfter = mock.state.counters.writes;
    const { code, log } = await run({ edit: EDIT_HTML, status: STATUS_WITH_SUBMIT }, sessions);
    expect(code).toBe(0);
    expect(mock.state.counters.moodleLoginPosts).toBe(loginPostsAfter);
    expect(mock.state.counters.writes).toBe(writesAfter);
    expect(log.filter((r) => r.method !== 'GET')).toEqual([]);
    expect(log.map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /moodle/my/',
      'GET /moodle/mod/assign/view.php?id=5011&action=editsubmission',
      'GET /moodle/mod/assign/view.php?id=5011',
    ]);
  });

  it('imprime só a estrutura de §12, sem nome, matrícula, sesskey, itemid, client_id ou arquivo do aluno', async () => {
    const { lines } = await run({ edit: EDIT_HTML, status: STATUS_WITH_SUBMIT });
    expect(lines).toEqual([
      'moodle.session=ok',
      'submission_form.page.read=true',
      'submission_form.form.found=true',
      'submission_form.form.hidden_fields=lastmodified,id,userid,action,sesskey,_qf__mod_assign_submission_form,files_filemanager',
      'submission_form.form.hidden_fields.unrecognized=0',
      'submission_form.form.action_is_savesubmission=true',
      'submission_form.form.files_filemanager=true',
      'submission_form.form.onlinetext=false',
      'submission_form.form.submissionstatement=true',
      'submission_form.form.submitbutton=true',
      'submission_form.filemanager_init.count=1',
      'submission_form.options.client_id=true',
      'submission_form.options.itemid=true',
      'submission_form.options.maxfiles=1',
      'submission_form.options.maxbytes=20971520',
      'submission_form.options.areamaxbytes=-1',
      'submission_form.options.accepted_types=.pdf,.docx',
      'submission_form.options.accepted_types.unrecognized=0',
      'submission_form.options.ctx_id=true',
      'submission_form.options.repositories=2',
      'submission_form.options.repository.upload=true',
      'submission_form.options.draft_files=1',
      'submission_form.status.read=true',
      'submission_form.status.submit.link=false',
      'submission_form.status.submit.form_get=true',
      'submission_form.status.submit.form_post=false',
    ]);
    for (const l of lines) expect(l.split('=')[0]).toSatisfy((k: string) => (SUBMISSION_FORM_KEYS as readonly string[]).includes(k));
    const out = lines.join('\n');
    for (const leak of ['ALUNO TESTE', 'Aluno', '0000000000', 'senha-teste', SESSKEY, ITEMID, CLIENT_ID, USERID, DRAFT_FILE, String(CTX_ID), 'Lista 1', '<']) {
      expect(out).not.toContain(leak);
    }
  });

  it('página sem formulário de view.php: form.found=false e sai com 1', async () => {
    const { code, lines, log } = await run({ edit: '<html><body>Sem formulário</body></html>' });
    expect(lines).toContain('submission_form.form.found=false');
    expect(code).toBe(1);
    expect(log.filter((r) => r.method !== 'GET')).toEqual([]);
  });

  it('sessão morta: moodle.session=fail, sai com 1, nenhuma página da tarefa lida', async () => {
    const sessions = await mockSessions();
    await fetch(`${mock.url}/__scenario`, { method: 'POST', body: JSON.stringify({ name: 'expired-session' }), headers: { 'content-type': 'application/json' } });
    const { code, lines, log } = await run({ edit: EDIT_HTML }, sessions);
    expect(lines).toEqual(['moodle.session=fail']);
    expect(code).toBe(1);
    expect(log.some((r) => r.path.includes('/mod/assign/'))).toBe(false);
  });

  it('sem sessões: mensagem "Sem sessão salva. Entre no app primeiro." e sai com 2, sem nenhuma requisição', async () => {
    const spy = spyTransport({});
    const lines: string[] = [];
    const code = await runSubmissionFormSmoke({ sessions: null, moodleBaseUrl: `${mock.url}/moodle`, cmid: 5011, print: (l) => lines.push(l), http: spy.http });
    expect(code).toBe(2);
    expect(lines).toEqual([NO_SESSION_MESSAGE]);
    expect(spy.log).toEqual([]);
  });
});
