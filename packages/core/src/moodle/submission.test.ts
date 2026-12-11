// F4.2 e F4.5: parser do formulário de entrega e fluxo de envio (design.md §12), contra o mock.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../mock-unipampa/src/server';
import { SessionExpired, SubmissionError } from '../errors';
import { HttpTransportError } from '../http/types';
import { createFetchHttpClient } from '../http/fetch-client';
import { MoodleClient } from './client';
import { hasSubmitAction, parseConfirmForm, parseSubmissionForm } from './parsers/submission-form';

// ---------- parser (marcação no formato do Moodle 4.5, dados fictícios) ----------
const options = {
  maxbytes: 1048576,
  areamaxbytes: -1,
  maxfiles: 1,
  client_id: 'cid000',
  itemid: 111222,
  accepted_types: ['.pdf', 'document', '.DOCX'],
  context: { id: 77, contextlevel: 70 },
  list: [{ filename: 'velho.pdf', filepath: '/' }],
  filepicker: {
    accepted_types: ['.pdf', '.odt'],
    repositories: { '4': { id: '4', type: 'upload' }, '9': { id: '9', type: 'user' } },
  },
};
const formHtml = (opts: object, extra = '') => `<html><body>
<form action="/login/index.php" method="post"><input type="hidden" name="logintoken" value="x"></form>
<form autocomplete="off" action="http://m.test/mod/assign/view.php" method="post" id="mform1">
  <input name="id" type="hidden" value="5011" />
  <input name="action" type="hidden" value="savesubmission" />
  <input name="sesskey" type="hidden" value="s3ss" />
  <input name="_qf__mod_assign_submission_form" type="hidden" value="1" />
  <input value="111222" name="files_filemanager" type="hidden" />
  ${extra}
  <input type="submit" name="submitbutton" value="Salvar mudanças" />
</form>
<script>M.form_filemanager.init(Y, ${JSON.stringify(opts).replace(/\//g, '\\/')});</script>
</body></html>`;

describe('parseSubmissionForm', () => {
  it('campos ocultos, itemid, opções do filepicker e arquivos do rascunho em options.list (array)', () => {
    const f = parseSubmissionForm(formHtml(options));
    expect(f.hidden).toEqual({ id: '5011', action: 'savesubmission', sesskey: 's3ss', _qf__mod_assign_submission_form: '1', files_filemanager: '111222' });
    expect(f.itemId).toBe(111222);
    expect(f.clientId).toBe('cid000');
    expect(f.maxFiles).toBe(1);
    expect(f.maxBytes).toBe(1048576);
    expect(f.acceptedTypes).toEqual(['.pdf', '.docx', '.odt']);
    expect(f.ctxId).toBe(77);
    expect(f.uploadRepoId).toBe(4);
    expect(f.existingFiles).toEqual(['velho.pdf']);
    expect(f.hasFilemanager).toBe(true);
    expect(f.onlineText).toBe(false);
    expect(f.statementOnSave).toBe(false);
    expect(f.statementText).toBeNull();
  });

  it('accepted_types vazio, ou com *, aceita qualquer tipo (lista vazia)', () => {
    expect(parseSubmissionForm(formHtml({ ...options, accepted_types: [], filepicker: { ...options.filepicker, accepted_types: [] } })).acceptedTypes).toEqual([]);
    expect(parseSubmissionForm(formHtml({ ...options, accepted_types: ['*', '.pdf'] })).acceptedTypes).toEqual([]);
  });

  // Marcação real (lib/form/templates/element-checkbox.mustache, Moodle 4.1 a 5.0): o label sai vazio
  // e o texto fica em <span id="<id>_description">.
  const realCheckbox = (text: string) => `<div class="form-check d-flex">
    <input type="checkbox" name="submissionstatement" class="form-check-input" value="1" id="id_submissionstatement" aria-describedby="id_submissionstatement_description">
    <label for="id_submissionstatement" class="d-inline word-break">
    </label>
    <span id="id_submissionstatement_description" class="ms-1">${text}</span>
  </div>`;

  it('declaração no formulário de edição: statementOnSave e o texto do span <id>_description (label vazio)', () => {
    const f = parseSubmissionForm(formHtml(options, realCheckbox('  Este trabalho é   de minha autoria. ')));
    expect(f.statementOnSave).toBe(true);
    expect(f.statementText).toBe('Este trabalho é de minha autoria.');
    expect(f.hidden.submissionstatement).toBeUndefined();
  });

  it('sem o span de descrição, usa o label só se ele tiver texto', () => {
    const withLabel = `<input type="checkbox" name="submissionstatement" id="id_submissionstatement" value="1">
      <label for="id_submissionstatement">Declaro no rótulo.</label>`;
    expect(parseSubmissionForm(formHtml(options, withLabel)).statementText).toBe('Declaro no rótulo.');
    const empty = `<input type="checkbox" name="submissionstatement" id="id_submissionstatement" value="1">
      <label for="id_submissionstatement"> </label>`;
    const f = parseSubmissionForm(formHtml(options, empty));
    expect(f.statementOnSave).toBe(true);
    expect(f.statementText).toBeNull();
  });

  it('texto online sem filemanager', () => {
    const html = `<form action="/mod/assign/view.php" method="post"><input type="hidden" name="id" value="1">
      <textarea name="onlinetext_editor[text]"></textarea></form>`;
    const f = parseSubmissionForm(html);
    expect(f.onlineText).toBe(true);
    expect(f.hasFilemanager).toBe(false);
    expect(f.uploadRepoId).toBeNull();
  });

  it('sem o formulário de view.php: ParseError', () => {
    expect(() => parseSubmissionForm('<html><body>nada</body></html>')).toThrow(/parse_submission_form/);
  });
});

describe('hasSubmitAction / parseConfirmForm', () => {
  it('botão (form GET) ou link com action=submit', () => {
    expect(hasSubmitAction('<form method="get" action="/mod/assign/view.php"><input type="hidden" name="action" value="submit"></form>')).toBe(true);
    expect(hasSubmitAction('<a href="/mod/assign/view.php?id=1&amp;action=submit">Enviar</a>')).toBe(true);
    expect(hasSubmitAction('<a href="/mod/assign/view.php?id=1&amp;action=editsubmission">Editar</a>')).toBe(false);
  });
  it('formulário de confirmação: campos ocultos, botão e declaração', () => {
    const c = parseConfirmForm(`<form action="/mod/assign/view.php" method="post">
      <input type="hidden" name="id" value="1"><input type="hidden" name="action" value="confirmsubmit"><input type="hidden" name="sesskey" value="k">
      <input type="checkbox" name="submissionstatement" id="id_ss" value="1" aria-describedby="id_ss_description"><label for="id_ss"></label>
      <span id="id_ss_description">Declaro.</span>
      <input type="submit" name="submitbutton" value="Continuar"></form>`);
    expect(c.hidden).toEqual({ id: '1', action: 'confirmsubmit', sesskey: 'k' });
    expect(c.submit).toEqual(['submitbutton', 'Continuar']);
    expect(c.requiresStatement).toBe(true);
    expect(c.statementText).toBe('Declaro.');
  });
});

// ---------- fluxo contra o mock ----------
let mock: RunningMock;
const control = createFetchHttpClient({ userAgent: 'test' });
beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await control.send({ method: 'POST', url: `${mock.url}/__reset` });
});

const scenario = (name: string) =>
  control.send({ method: 'POST', url: `${mock.url}/__scenario`, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });

const CMID = 5011;
const ONLINE_TEXT_CMID = 5031;
const pdf = (name: string, size = 200 * 1024) => ({ name, bytes: new Uint8Array(size), mime: 'application/pdf' });

async function logged() {
  const m = new MoodleClient({ baseUrl: `${mock.url}/moodle`, http: createFetchHttpClient({ userAgent: 'test' }) });
  await m.login('0000000000', 'senha-teste');
  return m;
}
const writes = () => {
  const c = mock.state.counters;
  return { writes: c.writes, uploads: c.uploads, draftDeletes: c.draftDeletes, saves: c.saves, confirmSubmits: c.confirmSubmits };
};
const NO_WRITES = { writes: 0, uploads: 0, draftDeletes: 0, saves: 0, confirmSubmits: 0 };

describe('cenário submission (F4.2)', () => {
  beforeEach(async () => {
    await scenario('submission');
  });

  it('getSubmissionForm: suportado, .pdf, 1 arquivo, rascunho vazio, sem envio para avaliação ainda', async () => {
    const m = await logged();
    expect(await m.getSubmissionForm(CMID)).toEqual({
      supported: true,
      acceptedTypes: ['.pdf'],
      maxBytes: 10485760,
      maxFiles: 1,
      existingFiles: [],
      requiresSubmitForGrading: false,
      requiresStatement: false,
      statementText: null,
      statementOnSave: false,
    });
  });

  it('envio OK: upload, salvar e o arquivo listado na releitura', async () => {
    const m = await logged();
    const view = await m.submitFile(CMID, pdf('trabalho.pdf'), { author: 'Aluno' });
    expect(view.files).toEqual(['trabalho.pdf']);
    expect(writes()).toEqual({ writes: 2, uploads: 1, draftDeletes: 0, saves: 1, confirmSubmits: 0 });
  });

  it('substituição com maxfiles=1 chama o delete do arquivo existente', async () => {
    const m = await logged();
    await m.submitFile(CMID, pdf('versao1.pdf'), { author: 'Aluno' });
    expect((await m.getSubmissionForm(CMID)).existingFiles).toEqual(['versao1.pdf']);
    const view = await m.submitFile(CMID, pdf('versao2.pdf'), { author: 'Aluno' });
    expect(view.files).toEqual(['versao2.pdf']);
    expect(writes()).toEqual({ writes: 5, uploads: 2, draftDeletes: 1, saves: 2, confirmSubmits: 0 });
    expect(mock.state.counters.lastDeleted).toBe('versao1.pdf');
  });

  it('tipo com dois sufixos (.tar.gz) casa pelo fim do nome, como o Moodle (filetypes_util.php)', async () => {
    const { fileProblem } = await import('./submission');
    const f = parseSubmissionForm(formHtml({ ...options, accepted_types: ['.tar.gz'], filepicker: { ...options.filepicker, accepted_types: [] } }));
    expect(fileProblem(f, { name: 'Codigo.TAR.GZ', size: 1 })).toBeNull();
    expect(fileProblem(f, { name: 'codigo.gz', size: 1 })).toBe('invalid_file');
  });

  it('.zip recusado antes de qualquer requisição de escrita', async () => {
    const m = await logged();
    const err = await m.submitFile(CMID, { name: 'trabalho.zip', bytes: new Uint8Array(10), mime: 'application/zip' }, { author: 'Aluno' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SubmissionError);
    expect((err as SubmissionError).code).toBe('invalid_file');
    expect(writes()).toEqual(NO_WRITES);
  });

  it('arquivo maior que maxbytes recusado antes de qualquer escrita', async () => {
    const m = await logged();
    const err = await m.submitFile(CMID, pdf('grande.pdf', 10485761), { author: 'Aluno' }).catch((e: unknown) => e);
    expect((err as SubmissionError).code).toBe('invalid_file');
    expect(writes()).toEqual(NO_WRITES);
  });

  it('envio para avaliação: botão aparece depois do rascunho; sem aceitar a declaração, nada é enviado; aceitando, submitted:true', async () => {
    const m = await logged();
    await m.submitFile(CMID, pdf('trabalho.pdf'), { author: 'Aluno' });
    expect((await m.getSubmissionForm(CMID)).requiresSubmitForGrading).toBe(true);
    const err = await m.submitForGrading(CMID, { acceptStatement: false }).catch((e: unknown) => e);
    expect((err as SubmissionError).code).toBe('statement_required');
    expect(mock.state.counters.confirmSubmits).toBe(0);
    const view = await m.submitForGrading(CMID, { acceptStatement: true });
    expect(view.submitted).toBe(true);
    expect(mock.state.counters.confirmSubmits).toBe(1);
  });

  it('envio para avaliação sem o botão na página de status: recusado sem escrita', async () => {
    const m = await logged();
    const err = await m.submitForGrading(CMID, { acceptStatement: true }).catch((e: unknown) => e);
    expect((err as SubmissionError).code).toBe('submit_unavailable');
    expect(writes()).toEqual(NO_WRITES);
  });

  it('tarefa só com texto online retorna supported:false e submitFile recusa sem escrita', async () => {
    const m = await logged();
    expect((await m.getSubmissionForm(ONLINE_TEXT_CMID)).supported).toBe(false);
    const err = await m.submitFile(ONLINE_TEXT_CMID, pdf('x.pdf'), { author: 'Aluno' }).catch((e: unknown) => e);
    expect((err as SubmissionError).code).toBe('unsupported');
    expect(writes()).toEqual(NO_WRITES);
  });
});

describe('leitura da declaração do envio para avaliação (F4.6, passo 6 de §12)', () => {
  it('com rascunho: requiresStatement e o texto da declaração do mock (span de descrição), só com GETs', async () => {
    await scenario('submission');
    const m = await logged();
    await m.submitFile(CMID, pdf('trabalho.pdf'), { author: 'Aluno' });
    const before = mock.state.counters.writes;
    expect(await m.getSubmitForGradingForm(CMID)).toEqual({
      requiresStatement: true,
      statementText: 'Este trabalho é de minha autoria, exceto onde reconheci o uso do trabalho de outras pessoas.',
    });
    expect(mock.state.counters.writes).toBe(before);
    expect(mock.state.counters.confirmSubmits).toBe(0);
  });

  it('sem declaração no formulário de confirmação (variante multi): requiresStatement false e texto nulo', async () => {
    await scenario('submission-multi');
    const m = await logged();
    await m.submitFile(CMID, pdf('b.pdf'), { author: 'Aluno' });
    expect(await m.getSubmitForGradingForm(CMID)).toEqual({ requiresStatement: false, statementText: null });
  });

  it('sem o botão action=submit na página de status: submit_unavailable e zero escrita', async () => {
    await scenario('submission');
    const m = await logged();
    const err = await m.getSubmitForGradingForm(CMID).catch((e: unknown) => e);
    expect((err as SubmissionError).code).toBe('submit_unavailable');
    expect(writes()).toEqual(NO_WRITES);
  });
});

describe('variante submission-not-persisted (F4.2)', () => {
  it('salva sem registrar o arquivo: not_persisted', async () => {
    await scenario('submission-not-persisted');
    const m = await logged();
    const err = await m.submitFile(CMID, pdf('trabalho.pdf'), { author: 'Aluno' }).catch((e: unknown) => e);
    expect((err as SubmissionError).code).toBe('not_persisted');
    expect((err as SubmissionError).step).toBe('verify');
  });
});

describe('variante submission-multi (F4.5)', () => {
  beforeEach(async () => {
    await scenario('submission-multi');
  });

  it('accepted_types vazio aceita qualquer extensão; maxfiles=20; a.pdf já no rascunho', async () => {
    const m = await logged();
    const form = await m.getSubmissionForm(CMID);
    expect(form).toMatchObject({ supported: true, acceptedTypes: [], maxFiles: 20, existingFiles: ['a.pdf'] });
    const view = await m.submitFile(CMID, { name: 'codigo.zip', bytes: new Uint8Array(50), mime: 'application/zip' }, { author: 'Aluno' });
    expect(view.files).toEqual(['a.pdf', 'codigo.zip']);
  });

  it('nome novo não chama o delete: o status lista a.pdf e b.pdf', async () => {
    const m = await logged();
    const view = await m.submitFile(CMID, pdf('b.pdf'), { author: 'Aluno' });
    expect(view.files).toEqual(['a.pdf', 'b.pdf']);
    expect(writes()).toEqual({ writes: 2, uploads: 1, draftDeletes: 0, saves: 1, confirmSubmits: 0 });
  });

  it('mesmo nome chama o delete só desse arquivo', async () => {
    const m = await logged();
    await m.submitFile(CMID, pdf('b.pdf'), { author: 'Aluno' });
    const view = await m.submitFile(CMID, pdf('a.pdf'), { author: 'Aluno' });
    expect(view.files).toEqual(['b.pdf', 'a.pdf']);
    expect(mock.state.counters.draftDeletes).toBe(1);
    expect(mock.state.counters.lastDeleted).toBe('a.pdf');
  });

  it('rascunho cheio sem mesmo nome: too_many_files antes de qualquer escrita', async () => {
    mock.state.submission.files.set(CMID, Array.from({ length: 20 }, (_, i) => `f${i}.pdf`));
    const m = await logged();
    const err = await m.submitFile(CMID, pdf('novo.pdf'), { author: 'Aluno' }).catch((e: unknown) => e);
    expect((err as SubmissionError).code).toBe('too_many_files');
    expect(writes()).toEqual(NO_WRITES);
    // com o rascunho cheio, o mesmo nome ainda substitui
    const view = await m.submitFile(CMID, pdf('f3.pdf'), { author: 'Aluno' });
    expect(view.files).toHaveLength(20);
  });
});

describe('variante submission-no-drafts (F4.5)', () => {
  beforeEach(async () => {
    await scenario('submission-no-drafts');
  });

  it('declaração no formulário de edição: statementOnSave, sem envio para avaliação', async () => {
    const m = await logged();
    const form = await m.getSubmissionForm(CMID);
    expect(form).toMatchObject({ supported: true, statementOnSave: true, requiresStatement: true, requiresSubmitForGrading: false });
    expect(form.statementText).toMatch(/minha autoria/);
  });

  it('sem aceitar a declaração: statement_required antes de qualquer escrita', async () => {
    const m = await logged();
    const err = await m.submitFile(CMID, pdf('t.pdf'), { author: 'Aluno' }).catch((e: unknown) => e);
    expect((err as SubmissionError).code).toBe('statement_required');
    expect(writes()).toEqual(NO_WRITES);
  });

  it('aceitando: o POST de salvar leva submissionstatement=1 e o envio já conta como entregue', async () => {
    const m = await logged();
    const view = await m.submitFile(CMID, pdf('t.pdf'), { author: 'Aluno', acceptStatement: true });
    expect(mock.state.counters.lastSaveStatement).toBe('1');
    expect(view.files).toEqual(['t.pdf']);
    expect(view.submitted).toBe(true);
    expect((await m.getSubmissionForm(CMID)).requiresSubmitForGrading).toBe(false);
  });
});

describe('falha de transporte no meio do fluxo (§16: erro com o passo)', () => {
  it('timeout no upload vira SubmissionError step_failed no passo upload, sem repetir o POST', async () => {
    await scenario('submission');
    const real = createFetchHttpClient({ userAgent: 'test' });
    let uploadPosts = 0;
    const http = {
      send: (req: Parameters<typeof real.send>[0]) => {
        if (req.url.includes('repository_ajax.php')) {
          uploadPosts++;
          return Promise.reject(new HttpTransportError('timeout', 'tempo esgotado'));
        }
        return real.send(req);
      },
      clearCookies: () => real.clearCookies(),
      exportCookies: () => real.exportCookies(),
      importCookies: (s: string) => real.importCookies(s),
    };
    const m = new MoodleClient({ baseUrl: `${mock.url}/moodle`, http });
    await m.login('0000000000', 'senha-teste');
    const err = await m.submitFile(CMID, pdf('t.pdf'), { author: 'Aluno' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SubmissionError);
    expect((err as SubmissionError).code).toBe('step_failed');
    expect((err as SubmissionError).step).toBe('upload');
    expect((err as SubmissionError).detail).toBe('timeout');
    expect(uploadPosts).toBe(1);
  });

  it('página de confirmação sem estrutura no passo 7 vira step_failed no passo submit', async () => {
    await scenario('submission');
    const real = createFetchHttpClient({ userAgent: 'test' });
    const http = {
      send: async (req: Parameters<typeof real.send>[0]) => {
        const res = await real.send(req);
        if (req.url.includes('action=submit')) return { ...res, text: () => '<html>outra coisa</html>' };
        return res;
      },
      clearCookies: () => real.clearCookies(),
      exportCookies: () => real.exportCookies(),
      importCookies: (s: string) => real.importCookies(s),
    };
    const m = new MoodleClient({ baseUrl: `${mock.url}/moodle`, http });
    await m.login('0000000000', 'senha-teste');
    await m.submitFile(CMID, pdf('t.pdf'), { author: 'Aluno' });
    const err = await m.submitForGrading(CMID, { acceptStatement: true }).catch((e: unknown) => e);
    expect((err as SubmissionError).code).toBe('step_failed');
    expect((err as SubmissionError).step).toBe('submit');
  });

  it('sessão morta no servidor durante submitFile sai como SessionExpired, não como step_failed', async () => {
    await scenario('submission');
    const m = new MoodleClient({ baseUrl: `${mock.url}/moodle`, http: createFetchHttpClient({ userAgent: 'test' }) });
    await m.login('0000000000', 'senha-teste');
    await scenario('expired-session');
    await scenario('submission');
    const err = await m.submitFile(CMID, pdf('t.pdf'), { author: 'Aluno' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SessionExpired);
  });
});
