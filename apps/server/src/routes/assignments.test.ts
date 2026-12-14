// F4.3 e F4.5: rotas de entrega (design.md §12) contra o mock. Toda escrita conta nos contadores do mock.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFetchHttpClient, GuriClient, MoodleClient, setMeta } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startMock, type RunningMock } from '../../../../packages/mock-unipampa/src/server';
import { loadConfig, REPO_ROOT } from '../config';
import { type AppContext } from '../context';
import { createTestApp, type TestApp } from '../test-support/context';
import { createLogger } from '../security';
import { MAX_UPLOAD_BYTES, uploadLimit } from './assignments';

const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}` };
const MUT = { ...API, Origin: ORIGIN };
const CMID = 5011;

let mock: RunningMock;
let dataDir: string;
let ctx: AppContext;
let app: TestApp['app'];
let t: TestApp;

const req = (path: string, init: RequestInit = {}) => app.request(`${ORIGIN}${path}`, init);
const scenario = (name: string) =>
  fetch(`${mock.url}/__scenario`, { method: 'POST', body: JSON.stringify({ name }), headers: { 'content-type': 'application/json' } });
// O contador do mock conta todo POST em /moodle/* fora o login, inclusive o AJAX da sincronização
// do login. Cada teste mede a partir da linha de base gravada depois dela.
let writesBase = 0;
const writes = () => mock.state.counters.writes - writesBase;

function multipart(fields: Record<string, string>, file?: { name: string; size: number; type?: string }) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  if (file) fd.append('file', new File([new Uint8Array(file.size)], file.name, { type: file.type ?? 'application/pdf' }));
  return fd;
}
const submit = (cmid: number, fields: Record<string, string>, file?: { name: string; size: number; type?: string }) =>
  req(`/api/assignments/${cmid}/submission`, { method: 'POST', headers: MUT, body: multipart(fields, file) });
const grade = (cmid: number, body: unknown) =>
  req(`/api/assignments/${cmid}/submit-for-grading`, { method: 'POST', headers: { ...MUT, 'content-type': 'application/json' }, body: JSON.stringify(body) });

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-a-'));
  const config = {
    ...loadConfig({}),
    port: PORT,
    dataDir,
    moodleBaseUrl: `${mock.url}/moodle`,
    guriBaseUrl: `${mock.url}/guri/`,
    webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'),
  };
  t = await createTestApp({
    config,
    logger: createLogger({ write: () => undefined }),
    createMoodleClient: () => new MoodleClient({ baseUrl: config.moodleBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
    createGuriClient: () => new GuriClient({ baseUrl: config.guriBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
  });
  ctx = t.ctx;
  app = t.app;
  await setMeta(ctx.db, 'current_term', '2026-2');
  await setMeta(ctx.db, 'current_term_source', 'guri');
  const login = await req('/api/session', {
    method: 'POST',
    headers: { ...MUT, 'content-type': 'application/json' },
    body: JSON.stringify({ username: '0000000000', password: 'senha-teste' }),
  });
  expect(login.status).toBe(200);
  await ctx.scheduler.idle();
  await scenario('submission');
  writesBase = mock.state.counters.writes;
});
afterEach(async () => {
  await ctx.scheduler.stop();
  await t.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('cmid fora das atividades e dos prazos sincronizados (design §8.2 da change harden-pentest-findings)', () => {
  const UNKNOWN = 987654;

  it('as quatro rotas dão 404 not_found sem falar com o Moodle', async () => {
    const send = vi.spyOn(ctx.moodle.http, 'send');
    const restore = vi.spyOn(ctx.moodle, 'restore');
    const calls = [
      await req(`/api/assignments/${UNKNOWN}/submission-form`, { headers: API }),
      await submit(UNKNOWN, { confirm: 'true' }, { name: 'a.pdf', size: 10 }),
      await req(`/api/assignments/${UNKNOWN}/submit-for-grading-form`, { headers: API }),
      await grade(UNKNOWN, { confirm: true, acceptStatement: true }),
    ];
    for (const res of calls) {
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'not_found' });
    }
    expect(send).not.toHaveBeenCalled();
    expect(restore).not.toHaveBeenCalled();
    expect(writes()).toBe(0);
  });

  it('na rota de upload, o corpo nem é lido', async () => {
    let pulled = false;
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          pulled = true;
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );
    const res = await req(`/api/assignments/${UNKNOWN}/submission`, {
      method: 'POST',
      // Com Content-Length, como o navegador manda: o bodyLimit da rota só confere o cabeçalho.
      headers: { ...MUT, 'content-type': 'multipart/form-data; boundary=x', 'content-length': '100' },
      body,
      duplex: 'half',
    } as RequestInit);
    expect(res.status).toBe(404);
    expect(pulled).toBe(false);
  });
});

describe('uploadLimit', () => {
  it('min(maxBytes, 100 MB); maxBytes sem limite (≤ 0) fica em 100 MB', () => {
    expect(MAX_UPLOAD_BYTES).toBe(100 * 1024 * 1024);
    expect(uploadLimit(10485760)).toBe(10485760);
    expect(uploadLimit(500 * 1024 * 1024)).toBe(MAX_UPLOAD_BYTES);
    expect(uploadLimit(-1)).toBe(MAX_UPLOAD_BYTES);
    expect(uploadLimit(0)).toBe(MAX_UPLOAD_BYTES);
  });
});

describe('GET /api/assignments/:cmid/submission-form', () => {
  it('com expired-session no mock responde 401 session_expired e pausa o Moodle', async () => {
    await scenario('expired-session');
    const res = await req(`/api/assignments/${CMID}/submission-form`, { headers: API });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'session_expired', source: 'moodle' });
    expect(ctx.authProblem.moodle).toBe('session_expired');
  });

  it('formato de §12', async () => {
    const res = await req(`/api/assignments/${CMID}/submission-form`, { headers: API });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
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
    expect(writes()).toBe(0);
  });
  it('texto online: supported:false', async () => {
    const res = await req('/api/assignments/5031/submission-form', { headers: API });
    expect(((await res.json()) as { supported: boolean }).supported).toBe(false);
  });
  it('cmid inválido: 404', async () => {
    expect((await req('/api/assignments/abc/submission-form', { headers: API })).status).toBe(404);
  });
});

describe('POST /api/assignments/:cmid/submission', () => {
  it('sem confirm=true: 400 e zero requisições de escrita', async () => {
    for (const fields of [{}, { confirm: 'false' }, { confirm: '1' }] as Record<string, string>[]) {
      const res = await submit(CMID, fields, { name: 'trabalho.pdf', size: 1000 });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'confirm_required' });
    }
    expect(writes()).toBe(0);
  });

  it('exige Origin local', async () => {
    const res = await req(`/api/assignments/${CMID}/submission`, { method: 'POST', headers: API, body: multipart({ confirm: 'true' }, { name: 'a.pdf', size: 1 }) });
    expect(res.status).toBe(403);
    expect(writes()).toBe(0);
  });

  it('sem arquivo: 400', async () => {
    expect((await submit(CMID, { confirm: 'true' })).status).toBe(400);
    expect(writes()).toBe(0);
  });

  it('envio OK: status relido com o arquivo, gravado no banco', async () => {
    const res = await submit(CMID, { confirm: 'true' }, { name: 'trabalho.pdf', size: 200 * 1024 });
    expect(res.status).toBe(200);
    const { status } = (await res.json()) as { status: { cmid: number; files: string[]; name: string; submitted: boolean } };
    expect(status).toMatchObject({ cmid: CMID, files: ['trabalho.pdf'], name: 'Trabalho de Listas Encadeadas', submitted: false });
    const detail = (await (await req('/api/courses/m101', { headers: API })).json()) as { assignments: { cmid: number; files: string[] }[] };
    expect(detail.assignments.find((a) => a.cmid === CMID)?.files).toEqual(['trabalho.pdf']);
  });

  it('.zip: 400 invalid_file e zero escrita', async () => {
    const res = await submit(CMID, { confirm: 'true' }, { name: 'trabalho.zip', size: 100, type: 'application/zip' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_file', step: 'validate' });
    expect(writes()).toBe(0);
  });

  it('acima de min(maxBytes, 100 MB): 413 e zero escrita', async () => {
    const res = await submit(CMID, { confirm: 'true' }, { name: 'grande.pdf', size: 10485761 });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: 'file_too_large' });
    expect(writes()).toBe(0);
  });

  it('not_persisted: 502 com o passo', async () => {
    await scenario('submission-not-persisted');
    const res = await submit(CMID, { confirm: 'true' }, { name: 'trabalho.pdf', size: 1000 });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'not_persisted', step: 'verify' });
  });

  it('tarefa não suportada: 400 unsupported e zero escrita', async () => {
    const res = await submit(5031, { confirm: 'true' }, { name: 'trabalho.pdf', size: 1000 });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('unsupported');
    expect(writes()).toBe(0);
  });
});

describe('statementOnSave (F4.5, variante submission-no-drafts)', () => {
  beforeEach(async () => {
    await scenario('submission-no-drafts');
  });
  it('sem acceptStatement=true: 400 e zero requisições de escrita', async () => {
    for (const fields of [{ confirm: 'true' }, { confirm: 'true', acceptStatement: 'false' }] as Record<string, string>[]) {
      const res = await submit(CMID, fields, { name: 't.pdf', size: 1000 });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'statement_required' });
    }
    expect(writes()).toBe(0);
  });
  it('com acceptStatement=true: entregue', async () => {
    const res = await submit(CMID, { confirm: 'true', acceptStatement: 'true' }, { name: 't.pdf', size: 1000 });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { status: { submitted: boolean } }).status.submitted).toBe(true);
    expect(mock.state.counters.lastSaveStatement).toBe('1');
  });
});

describe('maxfiles > 1 (F4.5, variante submission-multi)', () => {
  it('rascunho cheio sem mesmo nome: 400 too_many_files e zero escrita', async () => {
    await scenario('submission-multi');
    mock.state.submission.files.set(CMID, Array.from({ length: 20 }, (_, i) => `f${i}.pdf`));
    const res = await submit(CMID, { confirm: 'true' }, { name: 'novo.pdf', size: 1000 });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'too_many_files', step: 'validate' });
    expect(writes()).toBe(0);
  });
});

describe('GET /api/assignments/:cmid/submit-for-grading-form (F4.6)', () => {
  it('devolve requiresStatement e o statementText do mock, com zero escrita ao mock', async () => {
    expect((await submit(CMID, { confirm: 'true' }, { name: 'trabalho.pdf', size: 1000 })).status).toBe(200);
    const before = writes();
    const res = await req(`/api/assignments/${CMID}/submit-for-grading-form`, { headers: API });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      requiresStatement: true,
      statementText: 'Este trabalho é de minha autoria, exceto onde reconheci o uso do trabalho de outras pessoas.',
    });
    expect(writes()).toBe(before);
  });
  it('sem o botão de envio para avaliação: 409 e zero escrita', async () => {
    const res = await req(`/api/assignments/${CMID}/submit-for-grading-form`, { headers: API });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'submit_unavailable', step: 'submit' });
    expect(writes()).toBe(0);
  });
  it('cmid inválido: 404', async () => {
    expect((await req('/api/assignments/0/submit-for-grading-form', { headers: API })).status).toBe(404);
  });
});

describe('POST /api/assignments/:cmid/submit-for-grading', () => {
  it('sem confirm:true: 400 e zero escrita', async () => {
    for (const body of [{ confirm: false, acceptStatement: true }, { confirm: 'true', acceptStatement: true }]) {
      const res = await grade(CMID, body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'confirm_required' });
    }
    for (const body of [{}, null, { confirm: true }, { confirm: true, acceptStatement: 'sim' }]) {
      const res = await grade(CMID, body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_body' });
    }
    expect(writes()).toBe(0);
  });

  it('sem o botão de envio para avaliação: 409 e zero escrita', async () => {
    const res = await grade(CMID, { confirm: true, acceptStatement: true });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'submit_unavailable', step: 'submit' });
    expect(writes()).toBe(0);
  });

  it('declaração recusada: 400 sem o POST de confirmação; aceita: submitted:true', async () => {
    expect((await submit(CMID, { confirm: 'true' }, { name: 'trabalho.pdf', size: 1000 })).status).toBe(200);
    const no = await grade(CMID, { confirm: true, acceptStatement: false });
    expect(no.status).toBe(400);
    expect(await no.json()).toEqual({ error: 'statement_required', step: 'submit' });
    expect(mock.state.counters.confirmSubmits).toBe(0);
    const yes = await grade(CMID, { confirm: true, acceptStatement: true });
    expect(yes.status).toBe(200);
    expect(((await yes.json()) as { status: { submitted: boolean } }).status.submitted).toBe(true);
    expect(mock.state.counters.confirmSubmits).toBe(1);
  });
});
