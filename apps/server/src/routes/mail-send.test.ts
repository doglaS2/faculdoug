// G3.1: envio de e-mail (design §10 e §11 da change add-google-workspace-integration).
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOCK_MAILS, parseSentRaw } from '../../../../packages/mock-unipampa/src/gmail-data';
import { MOCK_ACCOUNT, OTHER_ACCOUNT } from '../../../../packages/mock-unipampa/src/google-data';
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
const BRUNO = MOCK_MAILS[7]!;

let mock: RunningMock;
let dataDir: string;
let ctx: AppContext;
let app: TestApp['app'];
let t: TestApp;
let logs: string[];

const req = (path: string, init: RequestInit = {}) => app.request(`${ORIGIN}${path}`, init);
const send = (body: Record<string, unknown>) => req('/api/mail/send', { method: 'POST', headers: MUT, body: JSON.stringify(body) });
const scenario = (name: string) => fetch(`${mock.url}/__scenario`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
const base = (over: Record<string, unknown> = {}) => ({ to: ['ana.exemplo@unipampa.edu.br'], cc: [], subject: 'Olá', body: 'Oi!', replyToId: null, clientId: randomUUID(), ...over });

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
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-mail-send-'));
  logs = [];
  t = await createTestApp({
    config: { ...loadConfig({}), port: PORT, dataDir, moodleBaseUrl: `${mock.url}/moodle`, guriBaseUrl: `${mock.url}/guri/`, googleBaseUrl: `${mock.url}/google`, webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank') },
    logger: createLogger({ write: (s: string) => void logs.push(s) }),
    syncRunner: () => Promise.resolve(),
  });
  ctx = t.ctx;
  app = t.app;
});
afterEach(async () => {
  await ctx.google.scheduler.stop();
  await ctx.scheduler.stop();
  await t.close();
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

// ---------- envio com anexos (change add-chat-mail-attachments, design §7.6, §11.2 e §14.6) ----------

/** Corpo multipart como o navegador manda, com o content-length do corpo inteiro (§14.6). */
async function multipartBody(form: FormData) {
  const r = new Request('http://local/', { method: 'POST', body: form });
  const body = new Uint8Array(await r.arrayBuffer());
  return { body, headers: { 'content-type': r.headers.get('content-type') ?? '', 'content-length': String(body.length) } };
}
const formOf = (meta: Record<string, unknown>, files: { name: string; bytes: Uint8Array | string; type?: string }[] = []) => {
  const form = new FormData();
  form.set('meta', JSON.stringify(meta));
  for (const f of files) form.append('attachment', new File([f.bytes], f.name, { type: f.type ?? 'text/plain' }));
  return form;
};
const sendForm = async (form: FormData, extra: RequestInit = {}) => {
  const { body, headers } = await multipartBody(form);
  return req('/api/mail/send', { method: 'POST', headers: { ...API, Origin: ORIGIN, ...headers }, body, ...extra });
};
const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');
const NOTA = 'Nota fictícia.\n';
const PIXEL = new Uint8Array(68).fill(7);

describe('POST /api/mail/send multipart (add-chat-mail-attachments §7.6)', () => {
  it('dois arquivos vão pelo upload multipart do mock e parseSentRaw mostra os dois com sha256 certo', async () => {
    await connect();
    const res = await sendForm(formOf(base(), [{ name: 'nota.txt', bytes: NOTA }, { name: 'pixel.png', bytes: PIXEL, type: 'image/png' }]));
    expect([res.status, await res.json()]).toEqual([201, { id: 'sent-1' }]);
    expect(mock.state.google.requests).toContain('/google/gmail/upload/v1/users/me/messages/send?uploadType=multipart');
    const p = parseSentRaw(mock.state.google.sent[0]!.raw);
    expect(p.body).toBe('Oi!');
    expect(p.attachments).toEqual([
      { filename: 'nota.txt', contentType: 'text/plain', size: Buffer.byteLength(NOTA), sha256: sha(NOTA) },
      { filename: 'pixel.png', contentType: 'image/png', size: 68, sha256: sha(PIXEL) },
    ]);
    expect(logs.join('')).toContain('"attachments":2');
    expect(logs.join('')).not.toContain('nota.txt');
    expect(logs.join('')).not.toContain('pixel.png');
  });

  it('resposta com anexo grava o threadId e os mesmos In-Reply-To e References da resposta sem anexo', async () => {
    await connect();
    const to = [BRUNO.headers.From.match(/<(.+)>/)![1]];
    expect((await send(base({ to, subject: 'Re: x', body: 'a', replyToId: BRUNO.id }))).status).toBe(201);
    expect((await sendForm(formOf(base({ to, subject: 'Re: x', body: 'a', replyToId: BRUNO.id }), [{ name: 'nota.txt', bytes: NOTA }]))).status).toBe(201);
    const [plain, withFile] = mock.state.google.sent.map((s) => ({ threadId: s.threadId, p: parseSentRaw(s.raw) }));
    expect(withFile!.threadId).toBe(BRUNO.threadId);
    expect(withFile!.p.headers['In-Reply-To']).toBe(plain!.p.headers['In-Reply-To']);
    expect(withFile!.p.headers.References).toBe(plain!.p.headers.References);
    expect(withFile!.p.headers['In-Reply-To']).toBeTruthy();
  });

  it('corpo vazio com anexo 201; corpo vazio sem anexo 400', async () => {
    await connect();
    expect((await sendForm(formOf(base({ body: '' }), [{ name: 'nota.txt', bytes: NOTA }]))).status).toBe(201);
    const empty = await sendForm(formOf(base({ body: '  ' })));
    expect([empty.status, await empty.json()]).toEqual([400, { error: 'invalid_body' }]);
    expect(mock.state.google.sent).toHaveLength(1);
  });

  it('21 arquivos 400 too_many_attachments; 25 MiB + 1 byte 413 attachments_too_large; programa.exe 422', async () => {
    await connect();
    const many = await sendForm(formOf(base(), Array.from({ length: 21 }, (_, i) => ({ name: `a${i}.txt`, bytes: 'x' }))));
    expect([many.status, await many.json()]).toEqual([400, { error: 'too_many_attachments' }]);
    const big = await sendForm(formOf(base(), [{ name: 'a.bin', bytes: new Uint8Array(26_214_400) }, { name: 'b.bin', bytes: 'x' }]));
    expect([big.status, await big.json()]).toEqual([413, { error: 'attachments_too_large' }]);
    const exe = await sendForm(formOf(base(), [{ name: 'programa.exe', bytes: 'x' }]));
    expect([exe.status, await exe.json()]).toEqual([422, { error: 'blocked_file_type' }]);
    expect(mock.state.counters.gmailSendCalls).toBe(0);
  });

  it('google-gmail-send-reject: 422 attachment_rejected e o mesmo clientId pode tentar de novo', async () => {
    await connect();
    await scenario('google-gmail-send-reject');
    const meta = base();
    const first = await sendForm(formOf(meta, [{ name: 'nota.txt', bytes: NOTA }]));
    expect([first.status, await first.json()]).toEqual([422, { error: 'attachment_rejected' }]);
    expect(logs.join('')).toContain('mail_attachment_rejected');
    expect((await sendForm(formOf(meta, [{ name: 'nota.txt', bytes: NOTA }]))).status).toBe(201);
    expect(mock.state.google.sent).toHaveLength(1);
  });

  it('meta ausente ou inválido, item que não é arquivo e multipart malformado: 400 invalid_body', async () => {
    await connect();
    const noMeta = new FormData();
    noMeta.append('attachment', new File(['x'], 'a.txt'));
    expect((await sendForm(noMeta)).status).toBe(400);
    const badMeta = new FormData();
    badMeta.set('meta', '{');
    expect((await sendForm(badMeta)).status).toBe(400);
    const notFile = formOf(base());
    notFile.append('attachment', 'texto');
    expect((await sendForm(notFile)).status).toBe(400);
    const broken = new TextEncoder().encode('--x\r\nlixo');
    const res = await req('/api/mail/send', { method: 'POST', headers: { ...API, Origin: ORIGIN, 'content-type': 'multipart/form-data; boundary=y', 'content-length': String(broken.length) }, body: broken });
    expect([res.status, await res.json()]).toEqual([400, { error: 'invalid_body' }]);
  });

  it('nada novo em dataDir depois do envio com anexo', async () => {
    await connect();
    const tree = () => new Set(readdirSync(dataDir, { recursive: true, encoding: 'utf8' }));
    const before = tree();
    expect((await sendForm(formOf(base(), [{ name: 'nota.txt', bytes: NOTA }]))).status).toBe(201);
    expect([...tree()].filter((p) => !before.has(p))).toEqual([]);
  });
});

describe('anexos: isolamento entre alunos', () => {
  it('1. sem cookie: o envio multipart responde 401 e o Gmail não é chamado', async () => {
    await connect();
    t.setCookie(null);
    const res = await sendForm(formOf(base(), [{ name: 'nota.txt', bytes: NOTA }]));
    expect([res.status, await res.json()]).toEqual([401, { error: 'not_authenticated' }]);
    expect(mock.state.counters.gmailSendCalls).toBe(0);
  });

  it('2. A e B enviam com anexo, cada um com a própria conta', async () => {
    await connect();
    const b = await studentB();
    expect((await sendForm(formOf(base(), [{ name: 'nota.txt', bytes: NOTA }]))).status).toBe(201);
    expect((await asCookie(b.cookie, () => sendForm(formOf(base(), [{ name: 'nota.txt', bytes: NOTA }])))).status).toBe(201);
    expect(mock.state.google.sent.map((s) => s.sub)).toEqual([MOCK_ACCOUNT.sub, OTHER_ACCOUNT.sub]);
  });

  it('3. com a vaga do Gmail tomada o envio espera sem chamar o Gmail; ao liberar responde 201', async () => {
    await connect();
    const held = (await t.server.gmailAttachmentSlots.acquire())!;
    const pending = sendForm(formOf(base(), [{ name: 'nota.txt', bytes: NOTA }]));
    await pause(200);
    expect(mock.state.counters.gmailSendCalls).toBe(0);
    held();
    expect((await pending).status).toBe(201);
  });

  it('4. o mesmo clientId de A e de B: os dois 201, porque o mapa de envios é de cada aluno', async () => {
    await connect();
    const b = await studentB();
    const meta = base();
    expect((await sendForm(formOf(meta, [{ name: 'nota.txt', bytes: NOTA }]))).status).toBe(201);
    expect((await asCookie(b.cookie, () => sendForm(formOf(meta, [{ name: 'nota.txt', bytes: NOTA }])))).status).toBe(201);
  });

  it('5. sem content-length: 411 length_required sem ler o corpo nem tomar a vaga', async () => {
    await connect();
    const { body, headers } = await multipartBody(formOf(base(), [{ name: 'nota.txt', bytes: NOTA }]));
    const pull = vi.fn((c: ReadableStreamDefaultController<Uint8Array>) => {
      c.enqueue(body);
      c.close();
    });
    const stream = new ReadableStream<Uint8Array>({ pull }, { highWaterMark: 0 });
    const res = await req('/api/mail/send', { method: 'POST', headers: { ...API, Origin: ORIGIN, 'content-type': headers['content-type'] }, body: stream, duplex: 'half' });
    expect([res.status, await res.json()]).toEqual([411, { error: 'length_required' }]);
    expect(pull).not.toHaveBeenCalled();
    expect(mock.state.counters.gmailSendCalls).toBe(0);
    expect(await settlesNow(t.server.gmailAttachmentSlots.acquire().then((r) => r!()))).toBe(true);
  });

  it('6. corpo interrompido: 400 invalid_body, não 500, e a vaga volta', async () => {
    await connect();
    const { body, headers } = await multipartBody(formOf(base(), [{ name: 'nota.txt', bytes: NOTA }]));
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(body.slice(0, 100));
        c.error(new Error('rede'));
      },
    });
    const res = await req('/api/mail/send', { method: 'POST', headers: { ...API, Origin: ORIGIN, ...headers }, body: stream, duplex: 'half' });
    expect([res.status, await res.json()]).toEqual([400, { error: 'invalid_body' }]);
    expect(mock.state.counters.gmailSendCalls).toBe(0);
    expect(await settlesNow(t.server.gmailAttachmentSlots.acquire().then((r) => r!()))).toBe(true);
  });
});
