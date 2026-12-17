// G4.3: rotas do Chat (design §7.4 e §10 da change add-google-workspace-integration).
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ChatMessage, ChatSpace } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { COLEGA, DM_SPACE, MOCK_CHAT_MEDIA } from '../../../../packages/mock-unipampa/src/chat-data';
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

let mock: RunningMock;
let dataDir: string;
let ctx: AppContext;
let app: TestApp['app'];
let t: TestApp;
let logs: string[];

const req = (path: string, init: RequestInit = {}) => app.request(`${ORIGIN}${path}`, init);
const spaces = async () => {
  const res = await req('/api/chat/spaces', { headers: API });
  return { status: res.status, body: (await res.json()) as ChatSpace[] & { error?: string } };
};
const messages = async (id: string, refresh = false) => {
  const res = await req(`/api/chat/spaces/${id}/messages${refresh ? '?refresh=1' : ''}`, { headers: API });
  return { status: res.status, body: (await res.json()) as ChatMessage[] };
};
const send = (id: string, body: Record<string, unknown>) => req(`/api/chat/spaces/${id}/messages`, { method: 'POST', headers: MUT, body: JSON.stringify(body) });
const scenario = (name: string) => fetch(`${mock.url}/__scenario`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
const listCalls = () => mock.state.google.requests.filter((r) => r.startsWith('/google/chat/') && r.includes('/messages'));
const cursor = async () => (await ctx.db.get<{ c: string | null }>('SELECT last_synced_create_time AS c FROM chat_spaces WHERE name = ?', [DM_SPACE]))!.c;

/** Mensagem do colega na DM, no mock, ainda não buscada pelo app. */
function colegaSays(text: string, atMs = Date.now() + 1000) {
  mock.state.google.chatCreated.push({ space: DM_SPACE, message: { name: `${DM_SPACE}/messages/${text.replace(/\W/g, '')}`, sender: { ...COLEGA, type: 'HUMAN' }, text, createdAtMs: atMs, thread: { name: 't' } } });
}

async function connect(student: AppContext = ctx) {
  t.server.googleClient.save(CLIENT);
  const { authUrl } = (await (await req('/api/google/connect', { method: 'POST', headers: MUT })).json()) as { authUrl: string };
  const res = await fetch(authUrl, { redirect: 'manual' });
  // O mock devolve para /api/google/callback; a volta passa pelo app com o cookie do aluno.
  await app.request(res.headers.get('location')!, { headers: API });
  await student.google.scheduler.idle();
}

/** Opções do app de teste (usadas também para reabrir o app com o mesmo `dataDir`, §14.6 caso 4). */
const appOptions = () => ({
  config: { ...loadConfig({}), port: PORT, dataDir, moodleBaseUrl: `${mock.url}/moodle`, guriBaseUrl: `${mock.url}/guri/`, googleBaseUrl: `${mock.url}/google`, webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank') },
  logger: createLogger({ write: (s: string) => void logs.push(s) }),
  syncRunner: () => Promise.resolve(),
});

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-chat-routes-'));
  logs = [];
  t = await createTestApp(appOptions());
  ctx = t.ctx;
  app = t.app;
});
afterEach(async () => {
  await ctx.google.scheduler.stop();
  await ctx.scheduler.stop();
  await t.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('GET /api/chat/spaces', () => {
  it('avatar (G5): a foto da DM do Colega Fictício; null na DM antiga (foto padrão), no grupo e no espaço; o download foi sem Authorization', async () => {
    await connect();
    const { status, body } = await spaces();
    expect(status).toBe(200);
    expect(body).toHaveLength(4);
    const by = (id: string) => body.find((s) => s.id === id)!;
    expect(by('dm-colega').avatar).toMatch(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/);
    expect(by('dm-antiga')).toMatchObject({ displayName: 'Colega Dois', avatar: null });
    expect(by('grupo-es').avatar).toBeNull();
    expect(by('monitoria-calc').avatar).toBeNull();
    expect(mock.state.google.photoAuth).toEqual([null]);
    // a URL da foto não vai para o log
    expect(logs.join('')).not.toContain('/google/photos/');
  });

  it('avatar (G5): DM sem participantes guardados, ou com mais de uma outra pessoa, fica null', async () => {
    await connect();
    await ctx.db.run("DELETE FROM chat_space_members WHERE space_name = 'spaces/dm-colega'");
    expect((await spaces()).body.find((s) => s.id === 'dm-colega')!.avatar).toBeNull();
    await ctx.db.run("INSERT INTO chat_space_members (space_name, user_id, display_name) VALUES ('spaces/dm-colega', 'users/200000000000000000001', 'Colega Fictício'), ('spaces/dm-colega', 'users/200000000000000000002', 'Colega Dois')");
    expect((await spaces()).body.find((s) => s.id === 'dm-colega')!.avatar).toBeNull();
    await ctx.db.run("DELETE FROM chat_space_members WHERE user_id = 'users/200000000000000000002' AND space_name = 'spaces/dm-colega'");
    expect((await spaces()).body.find((s) => s.id === 'dm-colega')!.avatar).toMatch(/^data:image\/png;base64,/);
  });

  it('lastMessage.mine vem do id do remetente, não do nome: vale para o que já está gravado, sem novo sync', async () => {
    await connect();
    const last = async (id: string) => (await spaces()).body.find((s) => s.id === id)!.lastMessage!;
    const self = `users/${MOCK_ACCOUNT.sub}`;
    const newest = (space: string) => `(SELECT name FROM chat_messages WHERE space_name = '${space}' ORDER BY create_time DESC, name DESC LIMIT 1)`;
    // linha antiga gravada com o nome do aluno (ou "Alguém"): o id decide
    await ctx.db.run(`UPDATE chat_messages SET sender_id = ?, sender_name = 'Alguém' WHERE name = ${newest('spaces/dm-colega')}`, [self]);
    expect(await last('dm-colega')).toMatchObject({ mine: true, senderName: 'Alguém' });
    // grupo, só com anexo: a prévia do anexo continua, agora como minha
    await ctx.db.run(`UPDATE chat_messages SET sender_id = ? WHERE name = ${newest('spaces/grupo-es')}`, [self]);
    expect(await last('grupo-es')).toMatchObject({ mine: true, text: 'Anexo: rascunho.pdf e mais 2' });
    // outra pessoa com o mesmo nome do aluno não vira "Você"
    await ctx.db.run(`UPDATE chat_messages SET sender_name = 'Aluno Teste' WHERE name = ${newest('spaces/dm-antiga')}`);
    expect(await last('dm-antiga')).toMatchObject({ mine: false, senderName: 'Aluno Teste' });
  });

  it('sem conta, ou sem o escopo do chat: 409 feature_unavailable', async () => {
    expect(await spaces()).toEqual({ status: 409, body: { error: 'feature_unavailable' } });
    await scenario('google-narrow-scope');
    await connect();
    expect((await spaces()).status).toBe(409);
    expect(mock.state.google.requests.some((r) => r.startsWith('/google/chat/'))).toBe(false);
  });

  it('as quatro conversas por última atividade, com nome, última mensagem e unseenCount', async () => {
    await connect();
    const { status, body } = await spaces();
    expect(status).toBe(200);
    expect(body.map((s) => [s.id, s.type, s.displayName, s.unseenCount])).toEqual([
      ['dm-colega', 'DIRECT_MESSAGE', 'Colega Fictício', 0],
      ['grupo-es', 'GROUP_CHAT', 'Trabalho de ES', 0],
      ['monitoria-calc', 'SPACE', 'Monitoria de Cálculo', 0],
      ['dm-antiga', 'DIRECT_MESSAGE', 'Colega Dois', 0],
    ]);
    expect(body[0]!.lastMessage).toMatchObject({ senderName: 'Colega Fictício', mine: false, text: 'Fechado, te vejo na biblioteca.' });
    expect(body[3]!.lastMessage).toMatchObject({ senderName: 'Colega Dois', mine: false, text: 'Mandei o relatório por e-mail.' });
    // mensagem nova de outra pessoa depois da primeira sincronização conta como não vista
    const tick = () => new Promise((r) => setTimeout(r, 1100)); // timestamps em segundos
    await tick();
    colegaSays('Chegou a nota!', Date.now());
    expect((await req('/api/google/sync', { method: 'POST', headers: MUT })).status).toBe(202);
    await ctx.google.scheduler.idle();
    expect((await spaces()).body[0]).toMatchObject({ id: 'dm-colega', unseenCount: 1 });
    await tick();
    expect((await req('/api/chat/spaces/dm-colega/seen', { method: 'POST', headers: MUT })).status).toBe(204);
    expect((await spaces()).body[0]!.unseenCount).toBe(0);
  });
});

describe('GET /api/chat/spaces/:id/messages', () => {
  it('mensagens em ordem crescente com mine; refresh=1 busca no mock; 404 para id desconhecido ou inválido', async () => {
    await connect();
    const { body } = await messages('dm-colega');
    expect(body.map((m) => [m.senderName, m.mine])).toEqual([
      ['Colega Fictício', false],
      ['Aluno Teste', true],
      ['Colega Fictício', false],
    ]);
    colegaSays('Nova!');
    mock.state.google.requests.length = 0;
    expect((await messages('dm-colega')).body).toHaveLength(3);
    expect(listCalls()).toEqual([]);
    const fresh = await messages('dm-colega', true);
    expect(listCalls()).toHaveLength(1);
    expect(fresh.body.at(-1)).toMatchObject({ text: 'Nova!', mine: false });
    // abrir um grupo com nome (refresh=1) não troca o nome dele
    await messages('grupo-es', true);
    expect((await spaces()).body.find((s) => s.id === 'grupo-es')!.displayName).toBe('Trabalho de ES');
    expect((await messages('nao-existe')).status).toBe(404);
    expect((await messages('a%2Fb')).status).toBe(404);
    expect((await req('/api/chat/spaces/dm-colega/messages?refresh=sim', { headers: API })).status).toBe(400);
  });

  it('refresh=1 com o Chat fora do ar: 502 sem texto no log', async () => {
    await connect();
    await mock.close();
    try {
      const res = await req('/api/chat/spaces/dm-colega/messages?refresh=1', { headers: API });
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: 'google_unreachable' });
    } finally {
      mock = await startMock({ port: Number(new URL(mock.url).port) });
    }
    expect(logs.join('')).toContain('chat_refresh_failed');
    expect(logs.join('')).not.toContain('biblioteca');
  });

  it('mutex por espaço: dois refresh=1 simultâneos não duplicam mensagens', async () => {
    await connect();
    colegaSays('um');
    colegaSays('dois', Date.now() + 2000);
    const [a, b] = await Promise.all([messages('dm-colega', true), messages('dm-colega', true)]);
    expect(a.body).toHaveLength(5);
    expect(b.body).toHaveLength(5);
    const calls = listCalls().slice(-2);
    // a segunda busca já partiu do cursor novo
    expect(calls[0]).not.toBe(calls[1]);
  });
});

describe('POST /api/chat/spaces/:id/messages', () => {
  it('create com requestId = clientId; 201 com mine; repetir o clientId devolve a mesma mensagem', async () => {
    await connect();
    const clientId = randomUUID();
    const res = await send('dm-colega', { text: 'Chego em 5 min', clientId });
    expect(res.status).toBe(201);
    const m = (await res.json()) as ChatMessage;
    expect(m).toMatchObject({ text: 'Chego em 5 min', mine: true });
    const create = mock.state.google.requests.filter((r) => r.includes('/messages?requestId='));
    expect(create).toEqual([`/google/chat/v1/${DM_SPACE}/messages?requestId=${clientId}`]);
    const again = (await (await send('dm-colega', { text: 'Chego em 5 min', clientId })).json()) as ChatMessage;
    expect(again.name).toBe(m.name);
    expect(mock.state.google.chatCreated).toHaveLength(1);
  });

  it('reenvio manual depois de chegar ao Google (sem a linha local): o mock devolve a mesma mensagem pelo requestId', async () => {
    await connect();
    const clientId = randomUUID();
    const first = (await (await send('dm-colega', { text: 'oi', clientId })).json()) as ChatMessage;
    await ctx.db.run('DELETE FROM chat_messages WHERE client_id = ?', [clientId]);
    const second = (await (await send('dm-colega', { text: 'oi', clientId })).json()) as ChatMessage;
    expect(second.name).toBe(first.name);
    expect(mock.state.google.chatCreated).toHaveLength(1);
  });

  it('o envio não move o cursor: a mensagem do colega anterior ao envio aparece na busca seguinte, antes da do aluno', async () => {
    await connect();
    const before = await cursor();
    colegaSays('Estou chegando', Date.now() - 500);
    await new Promise((r) => setTimeout(r, 1100)); // o envio cai num segundo depois da mensagem do colega
    expect((await send('dm-colega', { text: 'Te espero', clientId: randomUUID() })).status).toBe(201);
    expect(await cursor()).toBe(before);
    const after = (await messages('dm-colega', true)).body.map((m) => m.text);
    expect(after.slice(-2)).toEqual(['Estou chegando', 'Te espero']);
  });

  it('a conversa para a qual o aluno enviou sobe para o topo na hora, sem mover o last_active_at do sync', async () => {
    await connect();
    expect((await spaces()).body.at(-1)!.id).toBe('dm-antiga');
    const stored = async () => (await ctx.db.get<{ a: number | null }>("SELECT last_active_at AS a FROM chat_spaces WHERE name = 'spaces/dm-antiga'"))!.a;
    const before = await stored();
    const res = await send('dm-antiga', { text: 'Recebi, obrigado', clientId: randomUUID() });
    expect(res.status).toBe(201);
    const sent = (await res.json()) as ChatMessage;
    const top = (await spaces()).body[0]!;
    expect(top).toMatchObject({ id: 'dm-antiga', lastActiveAt: sent.createdAt, lastMessage: { mine: true, text: 'Recebi, obrigado' } });
    expect(await stored()).toBe(before);
  });

  it('404 para espaço desconhecido; 400 fora do contrato; 502 sem reenvio quando o Chat cai', async () => {
    await connect();
    expect((await send('nao-existe', { text: 'x', clientId: randomUUID() })).status).toBe(404);
    for (const body of [{ text: '', clientId: randomUUID() }, { text: 'x'.repeat(4097), clientId: randomUUID() }, { text: 'x', clientId: 'abc' }, { text: 'x', clientId: randomUUID(), extra: 1 }]) {
      expect((await send('dm-colega', body)).status).toBe(400);
    }
    await mock.close();
    try {
      expect((await send('dm-colega', { text: 'x', clientId: randomUUID() })).status).toBe(502);
    } finally {
      mock = await startMock({ port: Number(new URL(mock.url).port) });
    }
    expect(mock.state.google.chatCreated).toEqual([]);
  });

  it('segue o MVP §7.2: sem Origin é 403', async () => {
    await connect();
    expect((await req('/api/chat/spaces/dm-colega/seen', { method: 'POST', headers: API })).status).toBe(403);
  });
});

// ---------- anexos (change add-chat-mail-attachments, design §7.3 a §7.5, §10, §11.2 e §14.6) ----------

const NOTA = new TextEncoder().encode('Nota fictícia de teste.\n');
const UPLOAD = (id: string) => `/api/chat/spaces/${id}/attachments`;
/** Upload com `content-length` explícito (o Request de `app.request` não o acrescenta). */
const upload = (id: string, bytes: Uint8Array = NOTA, opts: { name?: string | null; type?: string; headers?: Record<string, string>; signal?: AbortSignal } = {}) =>
  req(UPLOAD(id), {
    method: 'POST',
    headers: {
      ...API,
      Origin: ORIGIN,
      'content-type': opts.type ?? 'text/plain',
      'content-length': String(bytes.length),
      ...(opts.name === null ? {} : { 'x-file-name': encodeURIComponent(opts.name ?? 'nota.txt') }),
      ...opts.headers,
    },
    body: bytes,
    signal: opts.signal,
  });
/** Upload com corpo em stream controlado pelo teste. */
const streamUpload = (id: string, body: ReadableStream<Uint8Array>, length: number) =>
  req(UPLOAD(id), {
    method: 'POST',
    headers: { ...API, Origin: ORIGIN, 'content-type': 'text/plain', 'content-length': String(length), 'x-file-name': 'nota.txt' },
    body,
    duplex: 'half',
  });
const refOf = async (res: Response) => ((await res.json()) as { ref: { resourceName?: string; attachmentUploadToken?: string } }).ref;
const download = (space: string, msg: string, n: number | string, init: RequestInit = {}) => req(`/api/chat/spaces/${space}/messages/${msg}/attachments/${n}`, { headers: API, ...init });
const tree = () => new Set(readdirSync(dataDir, { recursive: true, encoding: 'utf8' }));
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean) {
  for (let i = 0; i < 200 && !cond(); i++) await pause(10);
  expect(cond()).toBe(true);
}
/** Resolve na hora (`true`) ou continua pendente depois de 50 ms (`false`). */
const settlesNow = (p: Promise<unknown>) => Promise.race([p.then(() => true), pause(50).then(() => false)]);

describe('anexos do Chat: rotas (add-chat-mail-attachments §7.3 a §7.5)', () => {
  it('upload 201 devolve o ref; o mock guarda os bytes e o nome', async () => {
    await connect();
    const res = await upload('grupo-es');
    expect(res.status).toBe(201);
    expect(await refOf(res)).toEqual({ resourceName: 'mock-upload-1', attachmentUploadToken: 'mock-token-1' });
    const stored = mock.state.google.chatUploads.get('mock-upload-1')!;
    expect(Buffer.from(stored.bytes).equals(Buffer.from(NOTA))).toBe(true);
    expect(stored).toMatchObject({ filename: 'nota.txt', contentType: 'text/plain' });
  });

  it('409 sem a função chat, 404, 411, 400, 413 pelo content-length, 422 blocked_file_type e 403 sem Origin', async () => {
    expect((await upload('grupo-es')).status).toBe(409);
    await connect();
    expect((await upload('nao-existe')).status).toBe(404);
    const noLength = await req(UPLOAD('grupo-es'), { method: 'POST', headers: { ...API, Origin: ORIGIN, 'x-file-name': 'a.txt' }, body: NOTA });
    expect([noLength.status, await noLength.json()]).toEqual([411, { error: 'length_required' }]);
    expect((await upload('grupo-es', NOTA, { headers: { 'content-length': '1e3' } })).status).toBe(411);
    expect((await upload('grupo-es', new Uint8Array(0))).status).toBe(400);
    expect((await upload('grupo-es', NOTA, { name: null })).status).toBe(400);
    const badName = await req(UPLOAD('grupo-es'), { method: 'POST', headers: { ...API, Origin: ORIGIN, 'content-length': String(NOTA.length), 'x-file-name': '%E0%A4%A' }, body: NOTA });
    expect([badName.status, await badName.json()]).toEqual([400, { error: 'invalid_body' }]);
    const big = await upload('grupo-es', NOTA, { headers: { 'content-length': '209715201' } });
    expect([big.status, await big.json()]).toEqual([413, { error: 'file_too_large' }]);
    const exe = await upload('grupo-es', NOTA, { name: 'virus.exe' });
    expect([exe.status, await exe.json()]).toEqual([422, { error: 'blocked_file_type' }]);
    const noOrigin = await req(UPLOAD('grupo-es'), { method: 'POST', headers: { ...API, 'content-length': String(NOTA.length), 'x-file-name': 'nota.txt' }, body: NOTA });
    expect(noOrigin.status).toBe(403);
    expect(mock.state.counters.chatUploadStarts).toBe(0);
  });

  it('422 attachment_rejected quando o Google recusa o upload, com log só do evento', async () => {
    await connect();
    await scenario('google-chat-upload-reject');
    const res = await upload('grupo-es');
    expect([res.status, await res.json()]).toEqual([422, { error: 'attachment_rejected' }]);
    expect(logs.join('')).toContain('chat_attachment_rejected');
    expect(logs.join('')).not.toContain('nota.txt');
  });

  it('a rota de upload nunca junta o corpo: chat.ts não usa arrayBuffer, blob, parseBody, formData nem bodyLimit', () => {
    const source = readFileSync(join(REPO_ROOT, 'apps/server/src/routes/chat.ts'), 'utf8');
    for (const forbidden of ['arrayBuffer(', '.blob(', 'parseBody(', 'formData(', 'bodyLimit']) expect(source).not.toContain(forbidden);
    expect(source.match(/ctx\.slots\.chatTransfer\.acquire/g)).toHaveLength(1);
  });

  it('envio com anexo e texto vazio cria a mensagem com o anexo; vazio sem anexo 400; corpo antigo continua 201', async () => {
    await connect();
    const ref = await refOf(await upload('grupo-es'));
    const res = await send('grupo-es', { text: '', clientId: randomUUID(), attachment: ref });
    expect(res.status).toBe(201);
    const m = (await res.json()) as ChatMessage;
    expect(m).toMatchObject({ text: '', mine: true, attachments: [{ index: 0, name: 'nota.txt', mimeType: 'text/plain', kind: 'uploaded', driveUrl: null }] });
    expect(mock.state.google.chatCreated.at(-1)!.message.attachment).toHaveLength(1);
    expect((await send('grupo-es', { text: '  ', clientId: randomUUID() })).status).toBe(400);
    expect((await send('grupo-es', { text: '', clientId: randomUUID(), attachment: null })).status).toBe(400);
    expect((await send('grupo-es', { text: 'oi', clientId: randomUUID() })).status).toBe(201);
    // o ref foi consumido pelo envio aceito
    expect((await send('grupo-es', { text: '', clientId: randomUUID(), attachment: ref })).status).toBe(409);
  });

  it('download de g4: índice 0 devolve os bytes como arquivo; Drive (2) e índice 9 são 404', async () => {
    await connect();
    const res = await download('grupo-es', 'g4', 0);
    expect(res.status).toBe(200);
    const bytes = Buffer.from(await res.arrayBuffer());
    expect(bytes.equals(Buffer.from(MOCK_CHAT_MEDIA['mock-media-g4-pdf']!))).toBe(true);
    expect(res.headers.get('content-type')).toBe('application/octet-stream');
    expect(res.headers.get('content-disposition')).toBe(`attachment; filename="rascunho.pdf"; filename*=UTF-8''rascunho.pdf`);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('content-length')).toBe(String(bytes.length));
    expect((await download('grupo-es', 'g4', 2)).status).toBe(404);
    expect((await download('grupo-es', 'g4', 9)).status).toBe(404);
    expect((await download('grupo-es', 'nao-existe', 0)).status).toBe(404);
    expect((await download('grupo-es', 'g4', 'x')).status).toBe(404);
    expect((await download('grupo-es', 'g%2E4', '1234')).status).toBe(404);
  });

  it('item que não é objeto no meio de attachments_json: a API e o download usam o índice original (§5.2)', async () => {
    await connect();
    const row = (await ctx.db.get<{ a: string }>('SELECT attachments_json AS a FROM chat_messages WHERE name = ?', ['spaces/grupo-es/messages/g4']))!;
    const [pdf, ...rest] = JSON.parse(row.a) as unknown[];
    await ctx.db.run('UPDATE chat_messages SET attachments_json = ? WHERE name = ?', [JSON.stringify([pdf, 7, ...rest]), 'spaces/grupo-es/messages/g4']);
    const g4 = (await messages('grupo-es')).body.find((m) => m.name.endsWith('/g4'))!;
    expect(g4.attachments.map((a) => [a.index, a.name])).toEqual([
      [0, 'rascunho.pdf'],
      [2, 'foto.png'],
      [3, 'planilha.xlsx'],
    ]);
    const res = await download('grupo-es', 'g4', 2);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe(`attachment; filename="foto.png"; filename*=UTF-8''foto.png`);
    expect(Buffer.from(await res.arrayBuffer()).equals(Buffer.from(MOCK_CHAT_MEDIA['mock-media-g4-png']!))).toBe(true);
    expect((await download('grupo-es', 'g4', 1)).status).toBe(404);
  });

  it('a prévia do grupo diz "Anexo: rascunho.pdf e mais 2" e a mensagem traz os três anexos', async () => {
    await connect();
    expect((await spaces()).body.find((s) => s.id === 'grupo-es')!.lastMessage).toMatchObject({ text: 'Anexo: rascunho.pdf e mais 2' });
    const g4 = (await messages('grupo-es')).body.find((m) => m.name.endsWith('/g4'))!;
    expect(g4.attachments).toEqual([
      { index: 0, name: 'rascunho.pdf', mimeType: 'application/pdf', kind: 'uploaded', driveUrl: null },
      { index: 1, name: 'foto.png', mimeType: 'image/png', kind: 'uploaded', driveUrl: null },
      { index: 2, name: 'planilha.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', kind: 'drive', driveUrl: 'https://drive.google.com/file/d/mock-drive-1/view' },
    ]);
    expect(JSON.stringify(g4)).not.toContain('mock-media');
  });

  it('nada novo em dataDir (árvore inteira) depois de upload e download, e o log não tem o nome do arquivo', async () => {
    await connect();
    const before = tree();
    const ref = await refOf(await upload('grupo-es', NOTA, { name: 'segredo-do-aluno.txt' }));
    const sent = (await (await send('grupo-es', { text: '', clientId: randomUUID(), attachment: ref })).json()) as ChatMessage;
    await (await download('grupo-es', sent.name.split('/').at(-1)!, 0)).arrayBuffer();
    await (await download('grupo-es', 'g4', 0)).arrayBuffer();
    const after = tree();
    expect([...after].filter((p) => !before.has(p))).toEqual([]);
    expect(logs.join('')).not.toContain('segredo-do-aluno');
    expect(logs.join('')).not.toContain('rascunho.pdf');
  });

  it('corpo menor ou maior que o content-length: 400 invalid_body e nenhum upload concluído', async () => {
    await connect();
    for (const size of [5, 15]) {
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(new Uint8Array(size));
          c.close();
        },
      });
      const res = await streamUpload('grupo-es', body, 10);
      expect([res.status, await res.json()]).toEqual([400, { error: 'invalid_body' }]);
    }
    expect(mock.state.google.chatUploads.size).toBe(0);
  });
});

describe('anexos: isolamento entre alunos', () => {
  /** Aluno B (0000000001) com o Google conectado como OTHER_ACCOUNT; deixa o cookie de A no pote. */
  async function studentB() {
    const a = t.cookie();
    const b = await t.addStudent('0000000001');
    t.setCookie(b.cookie);
    await scenario('google-other-account');
    await connect(b.ctx);
    t.setCookie(a);
    return { ...b, as: <T>(fn: () => Promise<T>) => withCookie(b.cookie, fn) };
  }
  async function withCookie<T>(cookie: string, fn: () => Promise<T>): Promise<T> {
    const previous = t.cookie();
    t.setCookie(cookie);
    try {
      return await fn();
    } finally {
      t.setCookie(previous);
    }
  }

  it('1. sem cookie: upload, envio com anexo e download respondem 401 sem chamar o Google', async () => {
    await connect();
    const calls = mock.state.google.requests.length;
    t.setCookie(null);
    for (const res of [
      await upload('grupo-es'),
      await send('grupo-es', { text: '', clientId: randomUUID(), attachment: { resourceName: 'x' } }),
      await download('grupo-es', 'x', 0),
    ]) {
      expect([res.status, await res.json()]).toEqual([401, { error: 'not_authenticated' }]);
    }
    expect(mock.state.google.requests.length).toBe(calls);
  });

  it('2. a mensagem com anexo de A não está na base de B: 404 e nenhuma chamada de mídia', async () => {
    await connect();
    const b = await studentB();
    const ref = await refOf(await upload('grupo-es'));
    const sent = (await (await send('grupo-es', { text: '', clientId: randomUUID(), attachment: ref })).json()) as ChatMessage;
    const media = mock.state.counters.chatMediaCalls;
    const res = await b.as(() => download('grupo-es', sent.name.split('/').at(-1)!, 0));
    expect(res.status).toBe(404);
    expect(mock.state.counters.chatMediaCalls).toBe(media);
  });

  it('3. o ref de A enviado por B é 409 attachment_expired sem chamar o Google; A usa o mesmo ref', async () => {
    await connect();
    const b = await studentB();
    const ref = await refOf(await upload('grupo-es'));
    const creates = mock.state.counters.chatCreateCalls;
    const res = await b.as(() => send('grupo-es', { text: '', clientId: randomUUID(), attachment: ref }));
    expect([res.status, await res.json()]).toEqual([409, { error: 'attachment_expired' }]);
    expect(mock.state.counters.chatCreateCalls).toBe(creates);
    expect((await send('grupo-es', { text: '', clientId: randomUUID(), attachment: ref })).status).toBe(201);
  });

  it('4. um ref de antes de reabrir o app é 409 attachment_expired', async () => {
    await connect();
    const ref = await refOf(await upload('grupo-es'));
    await ctx.google.scheduler.stop();
    await ctx.scheduler.stop();
    const masterKey = t.masterKey;
    await t.close();
    t = await createTestApp({ ...appOptions(), masterKey });
    ctx = t.ctx;
    app = t.app;
    const res = await send('grupo-es', { text: '', clientId: randomUUID(), attachment: ref });
    expect([res.status, await res.json()]).toEqual([409, { error: 'attachment_expired' }]);
  });

  it('5. a resposta do upload tem só a chave ref, sem a URL da sessão', async () => {
    await connect();
    const text = await (await upload('grupo-es')).text();
    expect(Object.keys(JSON.parse(text) as object)).toEqual(['ref']);
    expect(text).not.toContain('upload_id');
    expect(text).not.toContain('/upload/');
  });

  it('6. cada sessão de upload no mock guarda o sub de quem a abriu', async () => {
    await connect();
    const b = await studentB();
    expect((await upload('grupo-es')).status).toBe(201);
    expect((await b.as(() => upload('grupo-es'))).status).toBe(201);
    expect([...mock.state.google.chatUploadSessions.values()].map((s) => s.sub)).toEqual([MOCK_ACCOUNT.sub, OTHER_ACCOUNT.sub]);
  });

  it('7. vagas: a quinta transferência espera; download completo ou cancelado libera; desistir na fila dá 499', async () => {
    await connect();
    const slots = t.server.chatTransferSlots;
    const held = await Promise.all([1, 2, 3, 4].map(() => slots.acquire()));
    const pending = upload('grupo-es');
    await pause(200);
    expect(mock.state.counters.chatUploadStarts).toBe(0);
    held.pop()!();
    expect((await pending).status).toBe(201);

    // download completo libera a vaga
    await (await download('grupo-es', 'g4', 0)).arrayBuffer();
    const fourth = slots.acquire();
    expect(await settlesNow(fourth)).toBe(true);
    (await fourth)!();

    // download cancelado pelo leitor depois do primeiro pedaço também libera
    const res = await download('grupo-es', 'g4', 0);
    const reader = res.body!.getReader();
    await reader.read();
    await reader.cancel();
    const again = slots.acquire();
    expect(await settlesNow(again)).toBe(true);

    // com as 4 tomadas, o navegador que desiste na fila recebe 499 sem corpo
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 100);
    const starts = mock.state.counters.chatUploadStarts;
    const aborted = await upload('grupo-es', NOTA, { signal: ac.signal });
    expect(aborted.status).toBe(499);
    expect(await aborted.text()).toBe('');
    expect(mock.state.counters.chatUploadStarts).toBe(starts);
    (await again)!();
    for (const release of held) release!();
  });

  it('9. uma transferência por aluno: a segunda de A é 429, a de B segue; depois A volta a subir', async () => {
    await connect();
    const b = await studentB();
    let ctrl!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        ctrl = c;
        c.enqueue(new Uint8Array([1]));
      },
    });
    const first = streamUpload('grupo-es', body, 2);
    await until(() => mock.state.counters.chatUploadStarts === 1);
    for (const res of [await upload('grupo-es'), await download('grupo-es', 'g4', 0)]) {
      expect([res.status, await res.json()]).toEqual([429, { error: 'chat_transfer_busy' }]);
    }
    expect(mock.state.counters.chatUploadStarts).toBe(1);
    expect((await b.as(() => upload('grupo-es'))).status).toBe(201);
    ctrl.enqueue(new Uint8Array([2]));
    ctrl.close();
    expect((await first).status).toBe(201);
    expect((await upload('grupo-es')).status).toBe(201);
  });

  it('11. navegador desiste durante o backoff de 429: upload e download respondem 499, sem log de erro, e a vaga volta', async () => {
    await connect();
    // as 4 vagas seguradas juntas: se uma tivesse vazado, a quarta ficaria na fila
    const slotsFree = async () => {
      const held = Promise.all([1, 2, 3, 4].map(() => t.server.chatTransferSlots.acquire()));
      expect(await settlesNow(held)).toBe(true);
      for (const release of await held) release!();
    };
    for (const start of [(signal: AbortSignal) => upload('grupo-es', NOTA, { signal }), (signal: AbortSignal) => download('grupo-es', 'g4', 0, { signal })]) {
      mock.state.google.rateLimitLeft = 2;
      const ac = new AbortController();
      const pending = start(ac.signal);
      await until(() => mock.state.google.rateLimitLeft === 1);
      ac.abort();
      const res = await pending;
      expect(res.status).toBe(499);
      expect(await res.text()).toBe('');
      expect(mock.state.google.rateLimitLeft).toBe(1);
      mock.state.google.rateLimitLeft = 0;
      await slotsFree();
    }
    expect(logs.join('')).not.toMatch(/chat_upload_failed|chat_attachment_failed/);
    expect(mock.state.counters.chatUploadStarts).toBe(0);
    expect((await upload('grupo-es')).status).toBe(201);
  });

  it('10. corpo interrompido: 400 invalid_body, não 500, e a vaga volta', async () => {
    await connect();
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array(3));
        c.error(new Error('rede'));
      },
    });
    const res = await streamUpload('grupo-es', body, 10);
    expect([res.status, await res.json()]).toEqual([400, { error: 'invalid_body' }]);
    const all = await Promise.all([1, 2, 3, 4].map(() => settlesNow(t.server.chatTransferSlots.acquire().then((r) => r!()))));
    expect(all).toEqual([true, true, true, true]);
    expect((await upload('grupo-es')).status).toBe(201);
  });
});

describe('POST /api/chat/spaces/:id/seen e o estado de leitura do Google (add-chat-read-sync §5.1)', () => {
  const seen = (id = 'dm-colega') => req(`/api/chat/spaces/${id}/seen`, { method: 'POST', headers: MUT });
  const updates = () => mock.state.google.readStateUpdates;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  /** O PATCH sai depois da resposta: espera até 2 s pelo número esperado e confere que não passa dele. */
  async function expectUpdates(n: number) {
    for (let i = 0; i < 40 && updates().length < n; i++) await sleep(50);
    await sleep(150);
    expect(updates()).toHaveLength(n);
  }
  const seenAt = async () => (await ctx.db.get<{ s: number | null }>('SELECT seen_at AS s FROM chat_spaces WHERE name = ?', [DM_SPACE]))!.s;

  it('com leitura e chave ligada: 204 e 1 PATCH com newest + 1; de novo sem mensagem nova, nenhum; com mensagem nova, outro', async () => {
    await connect();
    const newest = (await ctx.db.get<{ n: number }>('SELECT MAX(create_time) AS n FROM chat_messages WHERE space_name = ?', [DM_SPACE]))!.n;
    expect((await seen()).status).toBe(204);
    await expectUpdates(1);
    expect(updates()[0]).toEqual({ space: DM_SPACE, lastReadTime: new Date((newest + 1) * 1000).toISOString() });
    expect((await seen()).status).toBe(204);
    await expectUpdates(1);
    colegaSays('Mais uma', Date.now() + 2000);
    await messages('dm-colega', true);
    expect((await seen()).status).toBe(204);
    await expectUpdates(2);
  });

  it('dois /seen simultâneos na mesma conversa: 1 PATCH', async () => {
    await connect();
    const [a, b] = await Promise.all([seen(), seen()]);
    expect([a.status, b.status]).toEqual([204, 204]);
    await expectUpdates(1);
  });

  it('chave desligada pelo PUT: 204, seen_at gravado e nenhum PATCH', async () => {
    await connect();
    expect((await req('/api/google/chat-mark-read', { method: 'PUT', headers: MUT, body: JSON.stringify({ enabled: false }) })).status).toBe(204);
    expect((await seen()).status).toBe(204);
    expect(await seenAt()).not.toBeNull();
    await expectUpdates(0);
  });

  it('conexão sem leitura (google-no-leitura-scope): 204 e nenhum PATCH', async () => {
    await scenario('google-no-leitura-scope');
    await connect();
    expect((await seen()).status).toBe(204);
    await expectUpdates(0);
  });

  it('google-chat-readstate-down: 204, a conversa sai das não vistas e o log não leva espaço nem horário', async () => {
    await connect();
    await new Promise((r) => setTimeout(r, 1100));
    colegaSays('Chegou a nota!', Date.now());
    await req('/api/google/sync', { method: 'POST', headers: MUT });
    await ctx.google.scheduler.idle();
    expect((await spaces()).body[0]).toMatchObject({ id: 'dm-colega', unseenCount: 1 });
    await scenario('google-chat-readstate-down');
    await new Promise((r) => setTimeout(r, 1100));
    expect((await seen()).status).toBe(204);
    expect((await spaces()).body[0]!.unseenCount).toBe(0);
    for (let i = 0; i < 40 && !logs.join('').includes('chat_read_state_failed'); i++) await sleep(50);
    const log = logs.join('');
    expect(log).toContain('chat_read_state_failed');
    expect(log).not.toContain('dm-colega');
    expect(updates()).toEqual([]);
  });
});
