// Busca de pessoas e DMs do Chat (change add-chat-search, design §4 e §8.1), contra o mock.
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ChatPerson, ChatSpace, DirectMessageLookup, DirectMessageSent } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startMock, type RunningMock } from '../../../../packages/mock-unipampa/src/server';
import { TEST_STUDENT_2 } from '../../../../packages/mock-unipampa/src/scenarios';
import { loadConfig, REPO_ROOT } from '../config';
import { type AppContext } from '../context';
import { createTestApp, type TestApp } from '../test-support/context';
import { createLogger } from '../security';

const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}` };
const MUT = { ...API, Origin: ORIGIN, 'content-type': 'application/json' };
const CLIENT = { clientId: 'mock-client.apps.googleusercontent.com', clientSecret: 'mock-secret' };
const NOVO = '200000000000000000006';
const CONVERSA = '200000000000000000007';

let mock: RunningMock;
let dataDir: string;
let ctx: AppContext;
let app: TestApp['app'];
let t: TestApp;
let logs: string[];

const req = (path: string, init: RequestInit = {}) => app.request(`${ORIGIN}${path}`, init);
const people = async (q: string) => {
  const res = await req(`/api/chat/people?q=${encodeURIComponent(q)}`, { headers: API });
  return { status: res.status, body: (await res.json()) as ChatPerson[] & { error?: string } };
};
const lookup = async (userId: string) => {
  const res = await req('/api/chat/direct-messages/lookup', { method: 'POST', headers: MUT, body: JSON.stringify({ userId }) });
  return { status: res.status, body: (await res.json()) as DirectMessageLookup & { error?: string } };
};
const sendDm = async (body: Record<string, unknown>) => {
  const res = await req('/api/chat/direct-messages', { method: 'POST', headers: MUT, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as DirectMessageSent & { error?: string } };
};
const spaces = async () => (await (await req('/api/chat/spaces', { headers: API })).json()) as ChatSpace[];
const scenario = (name: string) => fetch(`${mock.url}/__scenario`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
const googleCalls = (part: string) => mock.state.google.requests.filter((r) => r.includes(part));

async function connect(student: AppContext = ctx) {
  t.server.googleClient.save(CLIENT);
  const { authUrl } = (await (await req('/api/google/connect', { method: 'POST', headers: MUT })).json()) as { authUrl: string };
  const res = await fetch(authUrl, { redirect: 'manual' });
  await app.request(res.headers.get('location')!, { headers: API });
  await student.google.scheduler.idle();
}

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-chat-people-'));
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
  vi.useRealTimers();
  await ctx.google.scheduler.stop();
  await ctx.scheduler.stop();
  await t.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('GET /api/chat/people', () => {
  it('400 invalid_query com 2 e com 101 caracteres (depois do trim)', async () => {
    await connect();
    expect(await people('  co  ')).toEqual({ status: 400, body: { error: 'invalid_query' } });
    expect(await people('a'.repeat(101))).toEqual({ status: 400, body: { error: 'invalid_query' } });
  });

  it('409 feature_unavailable sem pessoas, sem chamar o diretório', async () => {
    await scenario('google-no-people-scope');
    await connect();
    const before = googleCalls('searchDirectoryPeople').length;
    expect(await people('col')).toEqual({ status: 409, body: { error: 'feature_unavailable' } });
    expect(googleCalls('searchDirectoryPeople').length).toBe(before);
  });

  it('200 com a lista: as DMs guardadas vêm com spaceId', async () => {
    await connect();
    const { status, body } = await people('col');
    expect(status).toBe(200);
    expect(body.map((p) => [p.userId, p.spaceId])).toEqual([
      ['200000000000000000001', 'dm-colega'],
      ['200000000000000000002', 'dm-antiga'],
      [NOVO, null],
      [CONVERSA, null],
    ]);
    expect(body.find((p) => p.userId === NOVO)).toEqual({ userId: NOVO, displayName: 'Colega Novo Exemplo', email: 'colega.novo@unipampa.edu.br', avatar: null, spaceId: null });
  });

  it('502 google_unreachable com google-people-disabled', async () => {
    await connect();
    await scenario('google-people-disabled');
    expect(await people('col')).toEqual({ status: 502, body: { error: 'google_unreachable' } });
  });
});

describe('POST /api/chat/direct-messages/lookup', () => {
  it('404 not_found com userId não emitido; 400 com userId inválido', async () => {
    await connect();
    expect(await lookup(NOVO)).toEqual({ status: 404, body: { error: 'not_found' } });
    expect((await lookup('people/1')).status).toBe(400);
  });

  it('DM local responde sem chamar o Google', async () => {
    await connect();
    await people('col');
    expect(await lookup('200000000000000000001')).toEqual({ status: 200, body: { spaceId: 'dm-colega' } });
    expect(googleCalls('findDirectMessage')).toEqual([]);
  });

  it('DM remota (google-remote-dm): entra no banco com a mensagem do colega e aparece na lista', async () => {
    await connect();
    await scenario('google-remote-dm');
    await people('col');
    expect(await lookup(CONVERSA)).toEqual({ status: 200, body: { spaceId: 'dm-remota' } });
    const texts = (await ctx.db.all<{ text: string }>('SELECT text FROM chat_messages WHERE space_name = ?', ['spaces/dm-remota'])).map((r) => r.text);
    expect(texts).toEqual(['Oi, achei você pelo diretório.']);
    expect((await spaces()).find((s) => s.id === 'dm-remota')?.displayName).toBe('Colega Com Conversa');
  });

  it('sem DM: spaceId null, sem criar nada', async () => {
    await connect();
    await people('col');
    expect(await lookup(NOVO)).toEqual({ status: 200, body: { spaceId: null } });
    expect(mock.state.counters.chatSetupCalls).toBe(0);
  });

  it('502 google_unreachable com google-chat-find-down', async () => {
    await connect();
    await people('col');
    await scenario('google-chat-find-down');
    expect(await lookup(NOVO)).toEqual({ status: 502, body: { error: 'google_unreachable' } });
  });
});

describe('POST /api/chat/direct-messages', () => {
  it('409 feature_unavailable com google-no-conversas-scope', async () => {
    await scenario('google-no-conversas-scope');
    await connect();
    await people('col');
    expect(await sendDm({ userId: NOVO, text: 'Oi', clientId: randomUUID() })).toEqual({ status: 409, body: { error: 'feature_unavailable' } });
    expect(mock.state.counters.chatSetupCalls).toBe(0);
  });

  it('201: um setup e um create; o reenvio com o mesmo clientId devolve o mesmo, sem chamada nova', async () => {
    await connect();
    await people('col');
    const clientId = randomUUID();
    const first = await sendDm({ userId: NOVO, text: 'Oi! Você tem o material da monitoria?', clientId });
    expect(first.status).toBe(201);
    expect(first.body.spaceId).toBe('dm-criada-1');
    expect(first.body.message).toMatchObject({ text: 'Oi! Você tem o material da monitoria?', mine: true });
    expect([mock.state.counters.chatSetupCalls, mock.state.counters.chatCreateCalls]).toEqual([1, 1]);
    const again = await sendDm({ userId: NOVO, text: 'Oi! Você tem o material da monitoria?', clientId });
    expect(again).toEqual(first);
    expect([mock.state.counters.chatSetupCalls, mock.state.counters.chatCreateCalls]).toEqual([1, 1]);
    expect((await spaces()).find((s) => s.id === 'dm-criada-1')?.displayName).toBe('Colega Novo Exemplo');
  });

  it('422 dm_refused com google-chat-setup-reject, com log só do evento, nome do erro e status', async () => {
    await connect();
    await people('col');
    await scenario('google-chat-setup-reject');
    expect(await sendDm({ userId: NOVO, text: 'Oi', clientId: randomUUID() })).toEqual({ status: 422, body: { error: 'dm_refused' } });
    expect(mock.state.counters.chatCreateCalls).toBe(0);
    const line = logs.find((l) => l.includes('chat_dm_refused'))!;
    expect(JSON.parse(line)).toMatchObject({ event: 'chat_dm_refused', error: 'GoogleApiError', status: 403 });
  });

  it('400 invalid_body com texto só de espaços, clientId inválido ou campo a mais', async () => {
    await connect();
    await people('col');
    expect((await sendDm({ userId: NOVO, text: '   ', clientId: randomUUID() })).body).toEqual({ error: 'invalid_body' });
    expect((await sendDm({ userId: NOVO, text: 'Oi', clientId: 'x' })).status).toBe(400);
    expect((await sendDm({ userId: NOVO, text: 'Oi', clientId: randomUUID(), attachment: null })).status).toBe(400);
  });
});

describe('pessoas emitidas (§4.1)', () => {
  it('passada 1 h da busca, as duas rotas de DM respondem 404 not_found', async () => {
    await connect();
    vi.useFakeTimers({ toFake: ['Date'] });
    await people('col');
    vi.setSystemTime(Date.now() + 3_600_001);
    expect(await lookup(NOVO)).toEqual({ status: 404, body: { error: 'not_found' } });
    expect(await sendDm({ userId: NOVO, text: 'Oi', clientId: randomUUID() })).toEqual({ status: 404, body: { error: 'not_found' } });
  });

  it('isolamento: outro aluno recebe 404 com um userId emitido só para o primeiro', async () => {
    await connect();
    await people('col');
    const a = t.cookie();
    const b = await t.addStudent(TEST_STUDENT_2.username);
    t.setCookie(b.cookie);
    await scenario('google-other-account');
    await connect(b.ctx);
    const setups = mock.state.counters.chatSetupCalls;
    expect(await lookup(NOVO)).toEqual({ status: 404, body: { error: 'not_found' } });
    expect(await sendDm({ userId: NOVO, text: 'Oi', clientId: randomUUID() })).toEqual({ status: 404, body: { error: 'not_found' } });
    expect(mock.state.counters.chatSetupCalls).toBe(setups);
    t.setCookie(a);
    expect((await lookup(NOVO)).status).toBe(200);
  });

  it('nenhum log contém nome, e-mail, consulta ou texto', async () => {
    await connect();
    await scenario('google-remote-dm');
    await people('colega');
    await lookup(CONVERSA);
    // recusa do Google para uma pessoa emitida e sem DM: o log do 422 também passa pela checagem
    await scenario('google-chat-setup-reject');
    expect((await sendDm({ userId: NOVO, text: 'Outra mensagem', clientId: randomUUID() })).status).toBe(422);
    mock.state.google.chatSetupReject = false;
    expect((await sendDm({ userId: NOVO, text: 'Mensagem secreta de teste', clientId: randomUUID() })).status).toBe(201);
    // falha do Google na busca e na abertura
    await scenario('google-chat-find-down');
    await people('col');
    await lookup('200000000000000000002');
    await scenario('google-people-disabled');
    await people('colega novo');
    expect(logs.some((l) => l.includes('chat_dm_refused'))).toBe(true);
    expect(logs.some((l) => l.includes('chat_people_failed'))).toBe(true);
    const all = logs.join('\n');
    for (const bad of ['Colega', '@unipampa', 'colega', 'Mensagem secreta', 'Outra mensagem']) expect(all).not.toContain(bad);
  });
});
