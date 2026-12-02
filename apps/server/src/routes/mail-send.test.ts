// G3.1: envio de e-mail (design §10 e §11 da change add-google-workspace-integration).
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MOCK_MAILS, parseSentRaw } from '../../../../packages/mock-unipampa/src/gmail-data';
import { startMock, type RunningMock } from '../../../../packages/mock-unipampa/src/server';
import { createApp } from '../app';
import { loadConfig, REPO_ROOT } from '../config';
import { createContext, type AppContext } from '../context';
import { createLogger } from '../security';

const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}` };
const MUT = { ...API, Origin: ORIGIN, 'content-type': 'application/json' };
const CLIENT_JSON = JSON.stringify({ installed: { client_id: 'mock-client.apps.googleusercontent.com', client_secret: 'mock-secret' } });
const BRUNO = MOCK_MAILS[7]!;

let mock: RunningMock;
let dataDir: string;
let ctx: AppContext;
let app: ReturnType<typeof createApp>;
let logs: string[];

const req = (path: string, init: RequestInit = {}) => app.request(`${ORIGIN}${path}`, init);
const send = (body: Record<string, unknown>) => req('/api/mail/send', { method: 'POST', headers: MUT, body: JSON.stringify(body) });
const scenario = (name: string) => fetch(`${mock.url}/__scenario`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
const base = (over: Record<string, unknown> = {}) => ({ to: ['ana.exemplo@unipampa.edu.br'], cc: [], subject: 'Olá', body: 'Oi!', replyToId: null, clientId: randomUUID(), ...over });

async function connect() {
  await req('/api/google/client', { method: 'PUT', headers: MUT, body: JSON.stringify({ json: CLIENT_JSON }) });
  const { authUrl } = (await (await req('/api/google/connect', { method: 'POST', headers: MUT })).json()) as { authUrl: string };
  const res = await fetch(authUrl, { redirect: 'manual' });
  await (await fetch(res.headers.get('location')!)).text();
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
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-mail-send-'));
  logs = [];
  ctx = await createContext({
    config: { ...loadConfig({}), port: PORT, dataDir, moodleBaseUrl: `${mock.url}/moodle`, guriBaseUrl: `${mock.url}/guri/`, googleBaseUrl: `${mock.url}/google`, credentials: 'memory', webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank') },
    logger: createLogger({ write: (s: string) => void logs.push(s) }),
    syncRunner: () => Promise.resolve(),
  });
  app = createApp(ctx);
});
afterEach(async () => {
  await ctx.google.cancelConnect();
  await ctx.google.scheduler.stop();
  await ctx.scheduler.stop();
  ctx.db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('POST /api/mail/send', () => {
  it('mensagem nova: 201 {id}, um envio no mock, sem threadId, remetente = conta conectada', async () => {
    await connect();
    const res = await send(base({ to: ['ana.exemplo@unipampa.edu.br', 'colega@unipampa.edu.br'], cc: ['x@exemplo.org'], subject: 'Dúvida sobre a lista', body: 'Oi!\nTudo bem?' }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: 'sent-1' });
    expect(mock.state.counters.gmailSendCalls).toBe(1);
    const s = mock.state.google.sent[0]!;
    expect(s.threadId).toBeNull();
    const p = parseSentRaw(s.raw);
    expect(p.headers).toMatchObject({ From: 'aluno.teste@unipampa.edu.br', To: 'ana.exemplo@unipampa.edu.br, colega@unipampa.edu.br', Cc: 'x@exemplo.org' });
    expect(p.subject).toBe('Dúvida sobre a lista');
    expect(p.body).toBe('Oi!\r\nTudo bem?');
    expect(p.headers['In-Reply-To']).toBeUndefined();
    // nada do conteúdo no log
    expect(logs.join('')).not.toContain('Dúvida');
    expect(logs.join('')).not.toContain('ana.exemplo');
  });

  it('resposta: threadId da original, In-Reply-To e References', async () => {
    await connect();
    const res = await send(base({ to: [BRUNO.headers.From.match(/<(.+)>/)![1]], subject: 'Re: Dúvida sobre a prova', body: 'Obrigado!', replyToId: BRUNO.id }));
    expect(res.status).toBe(201);
    const s = mock.state.google.sent[0]!;
    expect(s.threadId).toBe(BRUNO.threadId);
    const p = parseSentRaw(s.raw);
    expect(p.subject).toBe('Re: Dúvida sobre a prova');
    expect(p.headers['In-Reply-To']).toBe('<duvida-8@mock.exemplo>');
    expect(p.headers.References).toBe('<anterior-8@mock.exemplo> <duvida-8@mock.exemplo>');
  });

  it('resposta a mensagem sem Message-ID: vai na thread, sem In-Reply-To nem References', async () => {
    await connect();
    await ctx.db.run('UPDATE mail_messages SET message_id_header = NULL, references_header = NULL WHERE id = ?', [BRUNO.id]);
    expect((await send(base({ to: ['bruno.exemplo@unipampa.edu.br'], subject: 'Re: Dúvida sobre a prova', replyToId: BRUNO.id }))).status).toBe(201);
    const s = mock.state.google.sent[0]!;
    expect(s.threadId).toBe(BRUNO.threadId);
    const p = parseSentRaw(s.raw);
    expect(p.headers['In-Reply-To']).toBeUndefined();
    expect(p.headers.References).toBeUndefined();
  });

  it('mesmo clientId de novo (clique duplo): 409 duplicate e um único envio', async () => {
    await connect();
    const body = base();
    expect((await send(body)).status).toBe(201);
    const again = await send(body);
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: 'duplicate' });
    expect(mock.state.counters.gmailSendCalls).toBe(1);
  });

  it('duas requisições simultâneas com o mesmo clientId: uma 201, outra 409, um único envio', async () => {
    await connect();
    const body = base();
    const statuses = (await Promise.all([send(body), send(body)])).map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409]);
    expect(mock.state.counters.gmailSendCalls).toBe(1);
  });

  it('falha de rede: 502 sem reenvio; a reserva é liberada e o reenvio manual com o mesmo clientId funciona', async () => {
    await connect();
    const body = base();
    await scenario('google-gmail-down');
    const res = await send(body);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'google_unreachable' });
    // O mock registra a requisição antes de derrubar a conexão: exatamente uma tentativa prova que não houve reenvio.
    expect(mock.state.google.requests.filter((r) => r.endsWith('/messages/send'))).toHaveLength(1);
    expect(mock.state.counters.gmailSendCalls).toBe(0);
    expect(mock.state.google.sent).toEqual([]);
    mock.state.google.gmailDown = false;
    expect((await send(body)).status).toBe(201);
    expect(mock.state.counters.gmailSendCalls).toBe(1);
  });

  it('destinatário com CR/LF, vírgula, <> ou aspas: 400 invalid_body e nada é enviado', async () => {
    await connect();
    for (const to of [['a@x.br\r\nBcc: b@x.br'], ['a@x.br, b@x.br'], ['<a@x.br>'], ['"a"@x.br'], ['fulano@'], []]) {
      const res = await send(base({ to }));
      expect(res.status, JSON.stringify(to)).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_body' });
    }
    expect((await send(base({ cc: ['ok@x.br;b@x.br'] }))).status).toBe(400);
    expect(mock.state.counters.gmailSendCalls).toBe(0);
  });

  it('corpo fora do contrato: 400 (assunto vazio ou > 300, corpo vazio ou > 50000, clientId não UUID, campo extra, > 50 destinatários)', async () => {
    await connect();
    const bad = [
      base({ subject: '' }),
      base({ subject: 'x'.repeat(301) }),
      base({ body: '' }),
      base({ body: 'x'.repeat(50001) }),
      base({ clientId: 'abc' }),
      base({ extra: 1 }),
      base({ to: Array.from({ length: 51 }, (_, i) => `a${i}@x.br`) }),
      base({ cc: Array.from({ length: 51 }, (_, i) => `a${i}@x.br`) }),
    ];
    for (const b of bad) expect((await send(b)).status).toBe(400);
    expect(mock.state.counters.gmailSendCalls).toBe(0);
  });

  it('sem o escopo email: 409 feature_unavailable', async () => {
    await scenario('google-narrow-scope');
    await connect();
    const res = await send(base());
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'feature_unavailable' });
    expect(mock.state.counters.gmailSendCalls).toBe(0);
  });

  it('replyToId desconhecido: 404, sem envio, e o clientId fica livre', async () => {
    await connect();
    const body = base({ replyToId: 'nao-existe' });
    const res = await send(body);
    expect(res.status).toBe(404);
    expect(mock.state.counters.gmailSendCalls).toBe(0);
    expect((await send({ ...body, replyToId: null })).status).toBe(201);
  });

  it('segue o MVP §7.2: sem Origin é 403', async () => {
    await connect();
    expect((await req('/api/mail/send', { method: 'POST', headers: { ...API, 'content-type': 'application/json' }, body: JSON.stringify(base()) })).status).toBe(403);
  });
});
