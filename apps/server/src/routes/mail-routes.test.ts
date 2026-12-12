// G2.3: rotas da caixa de entrada (design §7.2.1, §7.3 e §10 da change add-google-workspace-integration).
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setMeta, type MailDetail, type MailListResponse, type MailRule } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MOCK_ATTACHMENTS, MOCK_MAILS } from '../../../../packages/mock-unipampa/src/gmail-data';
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
async function connect(student: AppContext = ctx) {
  t.server.googleClient.save(CLIENT);
  const { authUrl } = (await (await req('/api/google/connect', { method: 'POST', headers: MUT })).json()) as { authUrl: string };
  const res = await fetch(authUrl, { redirect: 'manual' });
  // O mock devolve para /api/google/callback; a volta passa pelo app com o cookie do aluno.
  await app.request(res.headers.get('location')!, { headers: API });
  await student.google.scheduler.idle();
}

/** Aluno B (0000000001) com o Google conectado como OTHER_ACCOUNT (add-chat-mail-attachments §14.6); o pote volta ao cookie de A. */
async function studentB() {
  const a = t.cookie();
  const b = await t.addStudent('0000000001');
  t.setCookie(b.cookie);
  await fetch(`${mock.url}/__scenario`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'google-other-account' }) });
  await connect(b.ctx);
  t.setCookie(a);
  return b;
}
async function asCookie<T>(cookie: string, fn: () => Promise<T>): Promise<T> {
  const previous = t.cookie();
  t.setCookie(cookie);
  try {
    return await fn();
  } finally {
    t.setCookie(previous);
  }
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Resolve na hora (`true`) ou continua pendente depois de 50 ms (`false`). */
const settlesNow = (p: Promise<unknown>) => Promise.race([p.then(() => true), pause(50).then(() => false)]);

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

describe('anexos do Gmail: teto e vaga (add-chat-mail-attachments §6.1, §7.7)', () => {
  it('25 MiB baixa com content-length 26214400; 25 MiB + 1 byte é 502 google_unreachable', async () => {
    await connect();
    const original = MOCK_ATTACHMENTS['anexo-docs-3']!;
    try {
      MOCK_ATTACHMENTS['anexo-docs-3'] = new Uint8Array(26_214_400);
      const ok = await req(`/api/mail/messages/${M(3)}/attachments/0`, { headers: API });
      expect(ok.status).toBe(200);
      expect(ok.headers.get('content-length')).toBe('26214400');
      expect((await ok.arrayBuffer()).byteLength).toBe(26_214_400);
      MOCK_ATTACHMENTS['anexo-docs-3'] = new Uint8Array(26_214_401);
      const big = await req(`/api/mail/messages/${M(3)}/attachments/0`, { headers: API });
      expect([big.status, await big.json()]).toEqual([502, { error: 'google_unreachable' }]);
    } finally {
      MOCK_ATTACHMENTS['anexo-docs-3'] = original;
    }
  });

  it('imagem embutida sem nome é baixada com o nome imagem-<n>.png que a tela mostra', async () => {
    await fetch(`${mock.url}/__scenario`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'google-mail-inline-image' }) });
    await connect();
    const detail = (await (await req(`/api/mail/messages/${M(2)}`, { headers: API })).json()) as MailDetail;
    expect(detail.attachments).toEqual([{ filename: 'imagem-1.png', size: 68, mimeType: 'image/png', contentId: 'logo-mock' }]);
    const res = await req(`/api/mail/messages/${M(2)}/attachments/0`, { headers: API });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe(`attachment; filename="imagem-1.png"; filename*=UTF-8''imagem-1.png`);
    expect((await res.arrayBuffer()).byteLength).toBe(68);
  });
});

describe('anexos do Gmail: cancelamento (add-chat-mail-attachments §7.7)', () => {
  it('navegador desiste durante o backoff de 429: 499 sem corpo, sem log de erro, e a vaga do Gmail volta', async () => {
    await connect();
    mock.state.google.rateLimitLeft = 2;
    const ac = new AbortController();
    const pending = req(`/api/mail/messages/${M(3)}/attachments/0`, { headers: API, signal: ac.signal });
    for (let i = 0; i < 200 && mock.state.google.rateLimitLeft !== 1; i++) await pause(10);
    expect(mock.state.google.rateLimitLeft).toBe(1);
    ac.abort();
    const res = await pending;
    expect(res.status).toBe(499);
    expect(await res.text()).toBe('');
    expect(mock.state.google.rateLimitLeft).toBe(1);
    expect(logs.join('')).not.toContain('mail_attachment_failed');
    const slot = ctx.slots.gmailAttachment.acquire();
    expect(await settlesNow(slot)).toBe(true);
    (await slot)!();
    mock.state.google.rateLimitLeft = 0;
    expect((await req(`/api/mail/messages/${M(3)}/attachments/0`, { headers: API })).status).toBe(200);
  });
});

describe('anexos: isolamento entre alunos', () => {
  it('1. sem cookie: o download responde 401 not_authenticated sem chamar o Gmail', async () => {
    await connect();
    const calls = mock.state.google.requests.length;
    t.setCookie(null);
    const res = await req(`/api/mail/messages/${M(3)}/attachments/0`, { headers: API });
    expect([res.status, await res.json()]).toEqual([401, { error: 'not_authenticated' }]);
    expect(mock.state.google.requests.length).toBe(calls);
  });

  it('2. mensagem fora da base de B: 404 sem chamar o Gmail; A recebe os bytes', async () => {
    await connect();
    const b = await studentB();
    await b.ctx.db.run('DELETE FROM mail_messages WHERE id = ?', [M(3)]);
    const before = mock.state.counters.gmailAttachmentCalls;
    const res = await asCookie(b.cookie, () => req(`/api/mail/messages/${M(3)}/attachments/0`, { headers: API }));
    expect(res.status).toBe(404);
    expect(mock.state.counters.gmailAttachmentCalls).toBe(before);
    const own = await req(`/api/mail/messages/${M(3)}/attachments/0`, { headers: API });
    expect(own.status).toBe(200);
    expect(Buffer.from(await own.arrayBuffer()).equals(Buffer.from(MOCK_ATTACHMENTS['anexo-docs-3']!))).toBe(true);
  });

  it('3. com a vaga do Gmail tomada o download espera sem chamar o Gmail; ao liberar responde 200', async () => {
    await connect();
    const held = (await t.server.gmailAttachmentSlots.acquire())!;
    const before = mock.state.counters.gmailAttachmentCalls;
    const pending = req(`/api/mail/messages/${M(3)}/attachments/0`, { headers: API });
    await pause(200);
    expect(mock.state.counters.gmailAttachmentCalls).toBe(before);
    held();
    const res = await pending;
    expect(res.status).toBe(200);
    await res.arrayBuffer();
  });

  it('4. a vaga só volta depois que o corpo é lido', async () => {
    await connect();
    const res = await req(`/api/mail/messages/${M(3)}/attachments/0`, { headers: API });
    expect(res.status).toBe(200);
    const next = t.server.gmailAttachmentSlots.acquire();
    await pause(200);
    expect(await settlesNow(next)).toBe(false);
    const bytes = await res.arrayBuffer();
    expect(await settlesNow(next)).toBe(true);
    (await next)!();
    expect(res.headers.get('content-length')).toBe(String(bytes.byteLength));
  });
});
