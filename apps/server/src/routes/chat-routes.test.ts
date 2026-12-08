// G4.3: rotas do Chat (design §7.4 e §10 da change add-google-workspace-integration).
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ChatMessage, ChatSpace } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { COLEGA, DM_SPACE } from '../../../../packages/mock-unipampa/src/chat-data';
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

let mock: RunningMock;
let dataDir: string;
let ctx: AppContext;
let app: ReturnType<typeof createApp>;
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
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-chat-routes-'));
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
    expect(body[0]!.lastMessage).toMatchObject({ senderName: 'Colega Fictício', text: 'Fechado, te vejo na biblioteca.' });
    expect(body[3]!.lastMessage).toMatchObject({ senderName: 'Colega Dois', text: 'Mandei o relatório por e-mail.' });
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
    expect(top).toMatchObject({ id: 'dm-antiga', lastActiveAt: sent.createdAt, lastMessage: { text: 'Recebi, obrigado' } });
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
