// G2.3: rotas da caixa de entrada (design §7.2.1, §7.3 e §10 da change add-google-workspace-integration).
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setMeta, type MailDetail, type MailListResponse, type MailRule } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MOCK_MAILS } from '../../../../packages/mock-unipampa/src/gmail-data';
import { startMock, type RunningMock } from '../../../../packages/mock-unipampa/src/server';
import { loadConfig, REPO_ROOT } from '../config';
import { type AppContext } from '../context';
import { createTestApp, type TestApp } from '../test-support/context';
import { createLogger } from '../security';

const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}` };
const MUT = { ...API, Origin: ORIGIN, 'content-type': 'application/json' };
const CLIENT = { clientId: 'mock-client.apps.googleusercontent.com', clientSecret: 'mock-secret' };
const M = (n: number) => MOCK_MAILS[n - 1]!.id;

let mock: RunningMock;
let dataDir: string;
let ctx: AppContext;
let app: TestApp['app'];
let t: TestApp;
let logs: string[];

const req = (path: string, init: RequestInit = {}) => app.request(`${ORIGIN}${path}`, init);
const list = async (query = '') => {
  const res = await req(`/api/mail/messages${query}`, { headers: API });
  return { status: res.status, body: (await res.json()) as MailListResponse & { error?: string } };
};
const scenario = (name: string) => fetch(`${mock.url}/__scenario`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
const putRules = (rules: unknown) => req('/api/mail/rules', { method: 'PUT', headers: MUT, body: JSON.stringify({ rules }) });
const unreadOf = async (id: string) => (await ctx.db.get<{ unread: number }>('SELECT unread FROM mail_messages WHERE id = ?', [id]))?.unread;

/** Conecta pela rota (mock + /api/google/callback) e espera a sincronização Google disparada pelo retorno. */
async function connect() {
  t.server.googleClient.save(CLIENT);
  const { authUrl } = (await (await req('/api/google/connect', { method: 'POST', headers: MUT })).json()) as { authUrl: string };
  const res = await fetch(authUrl, { redirect: 'manual' });
  // O mock devolve para /api/google/callback; a volta passa pelo app com o cookie do aluno.
  await app.request(res.headers.get('location')!, { headers: API });
  await ctx.google.scheduler.idle();
}

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-mail-routes-'));
  logs = [];
  t = await createTestApp({
    config: { ...loadConfig({}), port: PORT, dataDir, moodleBaseUrl: `${mock.url}/moodle`, guriBaseUrl: `${mock.url}/guri/`, googleBaseUrl: `${mock.url}/google`, webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank') },
    logger: createLogger({ write: (s: string) => void logs.push(s) }),
    syncRunner: () => Promise.resolve(),
  });
  ctx = t.ctx;
  app = t.app;
  // cadeiras do termo atual, para "assunto cita uma cadeira" casar como no design §9
  await setMeta(ctx.db, 'current_term', '2026-2');
  await setMeta(ctx.db, 'current_term_source', 'guri');
  for (const [id, name] of [[101, '447001-ESTRUTURAS DE DADOS II'], [102, '447002-CALCULO NUMERICO'], [103, '447003-ENGENHARIA DE SOFTWARE I']] as const) {
    await ctx.db.run('INSERT INTO courses (id, shortname, fullname, term_year, term_period, view_url, updated_at) VALUES (?, ?, ?, 2026, 2, ?, 1)', [id, name, name, 'https://exemplo.org']);
  }
});
afterEach(async () => {
  await ctx.google.scheduler.stop();
  await ctx.scheduler.stop();
  await t.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('GET /api/mail/messages', () => {
  it('sem conta, ou com conta sem o escopo email: 409 feature_unavailable', async () => {
    expect(await list()).toEqual({ status: 409, body: { error: 'feature_unavailable' } });
    await scenario('google-narrow-scope');
    await connect();
    expect((await list()).status).toBe(409);
    // a sincronização não chamou o Gmail
    expect(mock.state.google.requests.some((r) => r.startsWith('/google/gmail/'))).toBe(false);
  });

  it('9 mensagens da mais nova para a mais antiga, com as categorias e cadeiras do design §9 e counts da caixa inteira', async () => {
    await connect();
    const { status, body } = await list();
    expect(status).toBe(200);
    expect(body.messages.map((m) => m.id)).toEqual(MOCK_MAILS.map((m) => m.id));
    expect(body.messages.map((m) => [m.category, m.courseId])).toEqual([
      ['professores', 101],
      ['coordenacao', null],
      ['secretaria', null],
      ['outros', null],
      ['outros', null],
      ['outros', null],
      ['coordenacao', null],
      ['outros', null],
      ['professores', 103],
    ]);
    expect(body.messages[0]).toMatchObject({ fromName: 'Prof. Ana Exemplo', fromEmail: 'ana.exemplo@unipampa.edu.br', unread: true, courseName: 'Estruturas de Dados II', threadId: M(1) });
    expect(body.counts).toEqual({ todas: 9, naoLidas: 4, professores: 2, coordenacao: 2, secretaria: 1, outros: 4 });
  });

  it('filtros combinam com AND e counts ignora os filtros', async () => {
    await connect();
    const prof = await list('?category=professores');
    expect(prof.body.messages.map((m) => m.id)).toEqual([M(1), M(9)]);
    expect(prof.body.counts.todas).toBe(9);
    expect((await list('?category=professores&courseId=101')).body.messages.map((m) => m.subject)).toEqual(['[447001] Lista 3 de Estruturas de Dados II']);
    expect((await list('?category=coordenacao&unread=1')).body.messages.map((m) => m.id)).toEqual([M(2)]);
    expect((await list('?unread=1')).body.messages.map((m) => m.id)).toEqual([M(1), M(2), M(3), M(9)]);
    expect((await list('?category=outros&q=prova')).body.messages.map((m) => m.id)).toEqual([M(8)]);
    expect((await list('?category=secretaria&q=prova')).body.messages).toEqual([]);
  });

  it('q sem acento nem maiúscula, em assunto, remetente, e-mail e snippet', async () => {
    await connect();
    expect((await list('?q=matricula')).body.messages.map((m) => m.subject)).toEqual(['Ajuste de matrícula']);
    expect((await list('?q=COORDENAÇÃO')).body.messages.map((m) => m.id)).toEqual([M(2)]);
    expect((await list('?q=boletim%40exemplo')).body.messages.map((m) => m.id)).toEqual([M(6)]);
    expect((await list('?q=capitulos')).body.messages.map((m) => m.id)).toEqual([M(8)]);
  });

  it('query fora do contrato: 400 invalid_query', async () => {
    await connect();
    for (const q of ['?category=x', '?courseId=abc', '?unread=sim', `?q=${'x'.repeat(201)}`, '?outro=1']) expect((await list(q)).status, q).toBe(400);
  });
});

describe('GET /api/mail/messages/:id', () => {
  it('detalhe com texto, anexos e gmailUrl; o corpo não é gravado', async () => {
    await connect();
    const res = await req(`/api/mail/messages/${M(3)}`, { headers: API });
    expect(res.status).toBe(200);
    const d = (await res.json()) as MailDetail;
    expect(d).toMatchObject({
      id: M(3),
      subject: 'Documentos pendentes',
      to: ['aluno.teste@unipampa.edu.br'],
      cc: [],
      text: 'Faltam documentos no seu cadastro. Veja o anexo.',
      html: null,
      attachments: [{ filename: 'documentos.pdf', size: 48213, mimeType: 'application/pdf', contentId: null }],
      gmailUrl: `https://mail.google.com/mail/?authuser=aluno.teste%40unipampa.edu.br#inbox/${M(3)}`,
    });
    const cols = await ctx.db.all<{ name: string }>("SELECT name FROM pragma_table_info('mail_messages')");
    expect(cols.map((c) => c.name)).not.toContain('body');
    expect(JSON.stringify(await ctx.db.all('SELECT * FROM mail_messages'))).not.toContain('Veja o anexo');
  });

  it('download de anexo: bytes do Gmail como arquivo, nunca exibido; 404 para anexo ou mensagem inexistente; nada gravado', async () => {
    await connect();
    const res = await req(`/api/mail/messages/${M(3)}/attachments/0`, { headers: API });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/octet-stream');
    expect(res.headers.get('content-disposition')).toBe(`attachment; filename="documentos.pdf"; filename*=UTF-8''documentos.pdf`);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(new TextDecoder().decode(await res.arrayBuffer())).toBe(['%PDF-1.4', '% documento fictício do mock', '%%EOF', ''].join('\n'));
    expect(mock.state.counters.gmailAttachmentCalls).toBe(1);
    expect((await req(`/api/mail/messages/${M(3)}/attachments/1`, { headers: API })).status).toBe(404);
    expect((await req(`/api/mail/messages/${M(3)}/attachments/-1`, { headers: API })).status).toBe(404);
    expect((await req(`/api/mail/messages/${M(1)}/attachments/0`, { headers: API })).status).toBe(404);
    expect((await req('/api/mail/messages/desconhecida/attachments/0', { headers: API })).status).toBe(404);
    expect(JSON.stringify(await ctx.db.all('SELECT * FROM mail_messages'))).not.toContain('documento fictício');
    expect(logs.join('\n')).not.toContain('documento fictício');
    expect(readdirSync(dataDir, { withFileTypes: true }).some((f) => f.isFile() && readFileSync(join(dataDir, f.name)).includes('documento fict'))).toBe(false);
  });

  it('download de anexo sem o escopo email: 409 feature_unavailable', async () => {
    expect((await req(`/api/mail/messages/${M(3)}/attachments/0`, { headers: API })).status).toBe(409);
  });

  it('mensagem só com HTML e cc da mensagem 8; charset iso-8859-1 da 5', async () => {
    await connect();
    const d8 = (await (await req(`/api/mail/messages/${M(8)}`, { headers: API })).json()) as MailDetail;
    expect(d8).toMatchObject({ text: null, cc: ['colega@unipampa.edu.br', 'aluno.teste@unipampa.edu.br'] });
    expect(d8.html).toContain('capítulos 1 a 4');
    const d5 = (await (await req(`/api/mail/messages/${M(5)}`, { headers: API })).json()) as MailDetail;
    expect(d5.text).toBe('Reunião amanhã às 10h no laboratório.');
  });

  it('id desconhecido localmente: 404; Gmail fora do ar: 502 google_unreachable sem dados no log', async () => {
    await connect();
    const nf = await req('/api/mail/messages/nao-existe', { headers: API });
    expect(nf.status).toBe(404);
    expect(await nf.json()).toEqual({ error: 'not_found' });
    await scenario('google-gmail-down');
    const down = await req(`/api/mail/messages/${M(1)}`, { headers: API });
    expect(down.status).toBe(502);
    expect(await down.json()).toEqual({ error: 'google_unreachable' });
    const all = logs.join('');
    expect(all).toContain('mail_read_failed');
    expect(all).not.toContain('Lista 3');
    expect(all).not.toContain('ana.exemplo');
  });
});

describe('POST /api/mail/messages/:id/read', () => {
  it('não lida: chama modify uma vez e marca local; já lida: 204 sem chamar o Gmail', async () => {
    await connect();
    expect((await req(`/api/mail/messages/${M(1)}/read`, { method: 'POST', headers: MUT })).status).toBe(204);
    expect(mock.state.counters.gmailModifyCalls).toBe(1);
    expect(await unreadOf(M(1))).toBe(0);
    expect((await list()).body.counts.naoLidas).toBe(3);
    expect((await req(`/api/mail/messages/${M(1)}/read`, { method: 'POST', headers: MUT })).status).toBe(204);
    expect((await req(`/api/mail/messages/${M(4)}/read`, { method: 'POST', headers: MUT })).status).toBe(204);
    expect(mock.state.counters.gmailModifyCalls).toBe(1);
  });

  it('404 para id desconhecido; 502 se o Gmail falha, e a mensagem continua não lida', async () => {
    await connect();
    expect((await req('/api/mail/messages/nao-existe/read', { method: 'POST', headers: MUT })).status).toBe(404);
    await scenario('google-gmail-down');
    const res = await req(`/api/mail/messages/${M(2)}/read`, { method: 'POST', headers: MUT });
    expect(res.status).toBe(502);
    expect(await unreadOf(M(2))).toBe(1);
  });

  it('segue o MVP §7.2: sem Origin é 403', async () => {
    await connect();
    expect((await req(`/api/mail/messages/${M(1)}/read`, { method: 'POST', headers: API })).status).toBe(403);
  });
});

describe('regras', () => {
  it('GET devolve as 7 regras-semente por position', async () => {
    const rules = (await (await req('/api/mail/rules', { headers: API })).json()) as MailRule[];
    expect(rules.map((r) => [r.position, r.field, r.pattern, r.category, r.courseId])).toEqual([
      [1, 'from_contains', 'moodle', 'outros', null],
      [2, 'subject_mentions_course', '', 'professores', null],
      [3, 'from_contains', 'coord', 'coordenacao', null],
      [4, 'from_contains', 'direcao', 'coordenacao', null],
      [5, 'from_contains', 'diretor', 'coordenacao', null],
      [6, 'from_contains', 'secretaria', 'secretaria', null],
      [7, 'from_contains', 'prograd', 'secretaria', null],
    ]);
  });

  it('PUT inválido: 400 invalid_body e nada muda', async () => {
    const before = await (await req('/api/mail/rules', { headers: API })).json();
    const ok = { field: 'from_contains', pattern: 'x', category: 'outros', courseId: null };
    const bad = [
      [{ ...ok, pattern: '' }],
      [{ ...ok, pattern: '  @ ' }],
      [{ ...ok, field: 'outro' }],
      [{ ...ok, category: 'x' }],
      [{ ...ok, pattern: 'x'.repeat(201) }],
      [{ ...ok, courseId: 999 }],
      [{ ...ok, extra: 1 }],
      Array.from({ length: 101 }, () => ok),
    ];
    for (const rules of bad) {
      const res = await putRules(rules);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_body' });
    }
    expect(await (await req('/api/mail/rules', { headers: API })).json()).toEqual(before);
  });
});
