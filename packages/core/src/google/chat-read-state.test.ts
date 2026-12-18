// Estado de leitura do Chat (change add-chat-read-sync, design §4.2, §4.3 e §8.1), com respostas montadas à mão.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../apps/server/src/db-node';
import { connectMockGoogle } from '../../../mock-unipampa/src/google-data';
import { startMock, type RunningMock } from '../../../mock-unipampa/src/server';
import { runMigrations } from '../db/migrations';
import { getChatSpace, upsertChatSpaces } from '../db/repositories/chat-spaces';
import { createFetchHttpClient } from '../http/fetch-client';
import type { HttpClient, HttpRequest } from '../http/types';
import { applySpaceReadTime, fetchSpaceReadTime, getChatMarkRead, pushSpaceReadState, setChatMarkRead } from './chat-read-state';
import { GoogleClient, singleGoogleHttp } from './client';
import { GoogleApiError, GoogleParseError } from './errors';
import { googleEndpoints, requestedScopes, type GoogleEndpoints } from './oauth';

let mock: RunningMock;
let db: NodeDb;
let endpoints: GoogleEndpoints;
const control = createFetchHttpClient({ userAgent: 'test' });
const SPACE = 'spaces/dm-a';

/** Cliente cujas chamadas de API devolvem as respostas montadas, em ordem; o OAuth vai ao mock. */
async function cannedClient(responses: { status: number; body: unknown }[]): Promise<{ client: GoogleClient; sent: HttpRequest[] }> {
  const { refreshToken } = await connectMockGoogle(mock.url, { scopes: requestedScopes() });
  const sent: HttpRequest[] = [];
  const canned: HttpClient = {
    send: (req) => {
      sent.push(req);
      const r = responses.shift() ?? { status: 500, body: {} };
      const bytes = new TextEncoder().encode(JSON.stringify(r.body));
      return Promise.resolve({ status: r.status, url: req.url, headers: { 'content-type': 'application/json' }, bytes, text: () => new TextDecoder().decode(bytes) });
    },
    clearCookies: () => Promise.resolve(),
    exportCookies: () => Promise.resolve('[]'),
    importCookies: () => Promise.resolve(),
  };
  const client = new GoogleClient({
    clientId: 'mock-client.apps.googleusercontent.com',
    clientSecret: 's',
    refreshToken,
    http: { ...singleGoogleHttp(canned), oauth: createFetchHttpClient({ userAgent: 'test' }) },
    endpoints,
    sleep: () => Promise.resolve(),
  });
  return { client, sent };
}

const addMessage = (id: string, createTime: number, sender = 'users/9') =>
  db.run("INSERT INTO chat_messages (name, space_name, sender_id, sender_name, text, create_time) VALUES (?, ?, ?, 'X', 't', ?)", [`${SPACE}/messages/${id}`, SPACE, sender, createTime]);
const row = async () => (await getChatSpace(db, SPACE))!;
const READ_URL = () => `${endpoints.chat}/users/me/${SPACE}/spaceReadState`;

beforeAll(async () => {
  mock = await startMock({ port: 0 });
  endpoints = googleEndpoints(`${mock.url}/google`);
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await control.send({ method: 'POST', url: `${mock.url}/__reset` });
  db = openNodeDb(':memory:');
  await runMigrations(db);
  await upsertChatSpaces(db, [{ name: SPACE, type: 'DIRECT_MESSAGE', displayName: 'A' }], 1000);
});

describe('fetchSpaceReadTime', () => {
  it('lê users/me/<espaço>/spaceReadState e trunca a fração para segundos', async () => {
    const { client, sent } = await cannedClient([{ status: 200, body: { name: 'x', lastReadTime: '2026-12-17T10:00:05.900Z' } }]);
    expect(await fetchSpaceReadTime(client, SPACE)).toBe(Date.parse('2026-12-17T10:00:05Z') / 1000);
    expect(sent[0]!.method).toBe('GET');
    expect(sent[0]!.url).toBe(READ_URL());
  });

  it('lastReadTime ausente ou vazio: null', async () => {
    const { client } = await cannedClient([
      { status: 200, body: { name: 'x' } },
      { status: 200, body: { name: 'x', lastReadTime: '' } },
    ]);
    expect(await fetchSpaceReadTime(client, SPACE)).toBeNull();
    expect(await fetchSpaceReadTime(client, SPACE)).toBeNull();
  });

  it('nome de espaço fora do formato: GoogleParseError, sem chamada', async () => {
    const { client, sent } = await cannedClient([]);
    await expect(fetchSpaceReadTime(client, 'spaces/../x')).rejects.toBeInstanceOf(GoogleParseError);
    await expect(pushSpaceReadState(db, client, 'spaces/a/b')).resolves.toBe('skipped');
    expect(sent).toHaveLength(0);
  });

  it('lastReadTime que não é data: GoogleParseError', async () => {
    const { client } = await cannedClient([{ status: 200, body: { lastReadTime: 'ontem' } }]);
    await expect(fetchSpaceReadTime(client, SPACE)).rejects.toBeInstanceOf(GoogleParseError);
  });
});

describe('applySpaceReadTime', () => {
  it('sobe o seen_at e o google_read_at, e nunca os desce', async () => {
    await applySpaceReadTime(db, SPACE, 2000);
    expect([(await row()).seen_at, (await row()).google_read_at]).toEqual([2000, 2000]);
    await applySpaceReadTime(db, SPACE, 1500);
    expect([(await row()).seen_at, (await row()).google_read_at]).toEqual([2000, 2000]);
    await db.run('UPDATE chat_spaces SET seen_at = 3000 WHERE name = ?', [SPACE]);
    await applySpaceReadTime(db, SPACE, 2500);
    expect([(await row()).seen_at, (await row()).google_read_at]).toEqual([3000, 2500]);
  });

  it('com seen_at nulo, um horário anterior a first_synced_at não mexe no seen_at', async () => {
    await applySpaceReadTime(db, SPACE, 900);
    expect([(await row()).seen_at, (await row()).google_read_at]).toEqual([null, 900]);
  });
});

describe('pushSpaceReadState', () => {
  it('sem mensagem guardada: skipped, sem chamada', async () => {
    const { client, sent } = await cannedClient([]);
    expect(await pushSpaceReadState(db, client, SPACE)).toBe('skipped');
    expect(sent).toHaveLength(0);
  });

  it('PATCH com updateMask=lastReadTime e newest + 1; sem mensagem nova, skipped; com mensagem nova, outro PATCH', async () => {
    await addMessage('m1', 2000);
    await addMessage('m2', 2010, 'users/self');
    const { client, sent } = await cannedClient([
      { status: 200, body: {} },
      { status: 200, body: {} },
    ]);
    expect(await pushSpaceReadState(db, client, SPACE)).toBe('sent');
    expect(sent[0]!.method).toBe('PATCH');
    expect(sent[0]!.url).toBe(`${READ_URL()}?updateMask=lastReadTime`);
    expect(JSON.parse(sent[0]!.body as string)).toEqual({ lastReadTime: new Date(2011 * 1000).toISOString() });
    expect((await row()).google_read_at).toBe(2011);
    expect(await pushSpaceReadState(db, client, SPACE)).toBe('skipped');
    expect(sent).toHaveLength(1);
    await addMessage('m3', 2020);
    expect(await pushSpaceReadState(db, client, SPACE)).toBe('sent');
    expect(sent).toHaveLength(2);
    expect((await row()).google_read_at).toBe(2021);
  });

  it('depois de um GET em dia (google_read_at = newest), manda 1 PATCH', async () => {
    await addMessage('m1', 2000);
    await applySpaceReadTime(db, SPACE, 2000);
    const { client, sent } = await cannedClient([{ status: 200, body: {} }]);
    expect(await pushSpaceReadState(db, client, SPACE)).toBe('sent');
    expect(sent).toHaveLength(1);
  });

  it('erro do Google sobe e não muda google_read_at', async () => {
    await addMessage('m1', 2000);
    const { client } = await cannedClient([{ status: 500, body: { error: { code: 500 } } }]);
    await expect(pushSpaceReadState(db, client, SPACE)).rejects.toBeInstanceOf(GoogleApiError);
    expect((await row()).google_read_at).toBeNull();
  });
});

describe('chave "Marcar como lida no Google"', () => {
  it('ligada por padrão; setChatMarkRead grava e desfaz', async () => {
    expect(await getChatMarkRead(db)).toBe(true);
    await setChatMarkRead(db, false);
    expect(await getChatMarkRead(db)).toBe(false);
    await setChatMarkRead(db, true);
    expect(await getChatMarkRead(db)).toBe(true);
  });
});
