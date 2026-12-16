// Busca de pessoas e DMs do Chat (change add-chat-search, design §3.3 e §8.1), contra o mock e com respostas montadas.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../apps/server/src/db-node';
import { connectMockGoogle, MOCK_ACCOUNT } from '../../../mock-unipampa/src/google-data';
import { startMock, type RunningMock } from '../../../mock-unipampa/src/server';
import { runMigrations } from '../db/migrations';
import { listChatSpaceMembers, replaceChatSpaceMembers, upsertGooglePerson } from '../db/repositories/chat-people';
import { getChatSpace, upsertChatSpaces } from '../db/repositories/chat-spaces';
import { setMeta } from '../db/repositories/meta';
import { createFetchHttpClient } from '../http/fetch-client';
import type { HttpClient, HttpRequest } from '../http/types';
import { adoptDirectMessage, CHAT_PEOPLE_LIMIT, findDirectMessage, searchChatPeople, setupDirectMessage } from './chat-directory';
import { GoogleClient, singleGoogleHttp } from './client';
import { GoogleApiError, GoogleParseError } from './errors';
import { googleEndpoints, requestedScopes, type GoogleEndpoints } from './oauth';

let mock: RunningMock;
let db: NodeDb;
let endpoints: GoogleEndpoints;
const control = createFetchHttpClient({ userAgent: 'test' });
const SELF = `users/${MOCK_ACCOUNT.sub}`;

async function googleClient(): Promise<GoogleClient> {
  const { refreshToken } = await connectMockGoogle(mock.url, { scopes: requestedScopes() });
  return new GoogleClient({
    clientId: 'mock-client.apps.googleusercontent.com',
    clientSecret: 's',
    refreshToken,
    http: singleGoogleHttp(createFetchHttpClient({ userAgent: 'test' })),
    endpoints,
    sleep: () => Promise.resolve(),
  });
}

/** Cliente cujas chamadas de API devolvem `status`/`body` montados à mão; o OAuth vai ao mock. */
async function cannedClient(status: number, body: unknown): Promise<{ client: GoogleClient; sent: HttpRequest[] }> {
  const { refreshToken } = await connectMockGoogle(mock.url, { scopes: requestedScopes() });
  const real = createFetchHttpClient({ userAgent: 'test' });
  const sent: HttpRequest[] = [];
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  const canned: HttpClient = {
    send: (req) => {
      sent.push(req);
      return Promise.resolve({ status, url: req.url, headers: { 'content-type': 'application/json' }, bytes, text: () => new TextDecoder().decode(bytes) });
    },
    clearCookies: () => Promise.resolve(),
    exportCookies: () => Promise.resolve('[]'),
    importCookies: () => Promise.resolve(),
  };
  const client = new GoogleClient({
    clientId: 'mock-client.apps.googleusercontent.com',
    clientSecret: 's',
    refreshToken,
    http: { ...singleGoogleHttp(canned), oauth: real },
    endpoints,
    sleep: () => Promise.resolve(),
  });
  return { client, sent };
}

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
  await setMeta(db, 'google_sub', MOCK_ACCOUNT.sub);
});

const scenario = (name: string) => control.send({ method: 'POST', url: `${mock.url}/__scenario`, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });

/** As DMs `dm-colega` e `dm-antiga`, com os participantes que a sincronização gravaria. */
async function storeDms(): Promise<void> {
  await upsertChatSpaces(
    db,
    [
      { name: 'spaces/dm-colega', type: 'DIRECT_MESSAGE', displayName: '' },
      { name: 'spaces/dm-antiga', type: 'DIRECT_MESSAGE', displayName: '' },
    ],
    1,
  );
  await replaceChatSpaceMembers(db, 'spaces/dm-colega', [
    { user_id: SELF, display_name: 'Aluno Teste' },
    { user_id: 'users/200000000000000000001', display_name: 'Colega Fictício' },
  ]);
  await replaceChatSpaceMembers(db, 'spaces/dm-antiga', [
    { user_id: SELF, display_name: 'Aluno Teste' },
    { user_id: 'users/200000000000000000002', display_name: 'Colega Dois' },
  ]);
}

const directoryPerson = (id: string, name: string, email: string) => ({ resourceName: `people/${id}`, names: [{ displayName: name }], emailAddresses: [{ value: email }] });

describe('searchChatPeople (§3.3)', () => {
  it('"col" devolve 001, 002, 006 e 007 na ordem do diretório, com spaceId das DMs guardadas, nunca 008', async () => {
    await storeDms();
    const people = await searchChatPeople(db, await googleClient(), 'col');
    expect(people).toEqual([
      { userId: '200000000000000000001', displayName: 'Colega Fictício', email: 'colega.ficticio@unipampa.edu.br', avatar: null, spaceId: 'dm-colega' },
      { userId: '200000000000000000002', displayName: 'Colega Dois', email: 'colega.dois@unipampa.edu.br', avatar: null, spaceId: 'dm-antiga' },
      { userId: '200000000000000000006', displayName: 'Colega Novo Exemplo', email: 'colega.novo@unipampa.edu.br', avatar: null, spaceId: null },
      { userId: '200000000000000000007', displayName: 'Colega Com Conversa', email: 'colega.conversa@unipampa.edu.br', avatar: null, spaceId: null },
    ]);
    expect(mock.state.google.requests.filter((r) => r.startsWith('/google/people/v1/people:searchDirectoryPeople'))).toEqual([
      '/google/people/v1/people:searchDirectoryPeople?query=col&readMask=names,emailAddresses&sources=DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE&pageSize=10',
    ]);
  });

  it('"aluno" devolve []: o próprio aluno é pulado', async () => {
    expect(await searchChatPeople(db, await googleClient(), 'aluno')).toEqual([]);
  });

  it('avatar só vem com photo_status = photo', async () => {
    await upsertGooglePerson(db, { userId: 'users/200000000000000000006', status: 'photo', dataUrl: 'data:image/png;base64,AAAA', fetchedAt: 1 });
    await upsertGooglePerson(db, { userId: 'users/200000000000000000007', status: 'default', dataUrl: null, fetchedAt: 1 });
    const people = await searchChatPeople(db, await googleClient(), 'colega');
    const avatars = Object.fromEntries(people.map((p) => [p.userId, p.avatar]));
    expect(avatars['200000000000000000006']).toBe('data:image/png;base64,AAAA');
    expect(avatars['200000000000000000007']).toBeNull();
  });

  it('com 9 aceitos, só volta 8', async () => {
    const nine = Array.from({ length: 9 }, (_, i) => directoryPerson(`9${i}`, `Pessoa ${i}`, `pessoa.${i}@unipampa.edu.br`));
    const { client } = await cannedClient(200, { people: nine });
    const people = await searchChatPeople(db, client, 'pessoa');
    expect(CHAT_PEOPLE_LIMIT).toBe(8);
    expect(people.map((p) => p.userId)).toEqual(['90', '91', '92', '93', '94', '95', '96', '97']);
  });

  it('pula sem resourceName válido, sem nome, sem e-mail do domínio e repetido; e-mail em minúsculas', async () => {
    const { client } = await cannedClient(200, {
      people: [
        { names: [{ displayName: 'Sem Recurso' }], emailAddresses: [{ value: 'a@unipampa.edu.br' }] },
        directoryPerson('x1', 'Recurso Ruim', 'b@unipampa.edu.br'),
        { resourceName: 'people/11', names: [{ displayName: '  ' }], emailAddresses: [{ value: 'c@unipampa.edu.br' }] },
        directoryPerson('12', 'Fora', 'd@exemplo.org'),
        { resourceName: 'people/13', names: [{ displayName: ' Pessoa Treze ' }], emailAddresses: [{ value: 'x@exemplo.org' }, { value: ' Treze@UNIPAMPA.edu.br ' }] },
        directoryPerson('13', 'Repetida', 'r@unipampa.edu.br'),
      ],
    });
    expect(await searchChatPeople(db, client, 'pessoa')).toEqual([
      { userId: '13', displayName: 'Pessoa Treze', email: 'treze@unipampa.edu.br', avatar: null, spaceId: null },
    ]);
  });

  it('people que não é array lança GoogleParseError; sem people devolve []', async () => {
    await expect(searchChatPeople(db, (await cannedClient(200, { people: {} })).client, 'col')).rejects.toBeInstanceOf(GoogleParseError);
    expect(await searchChatPeople(db, (await cannedClient(200, {})).client, 'col')).toEqual([]);
  });

  it('400 do Google devolve []', async () => {
    const { client } = await cannedClient(400, { error: { code: 400, message: 'Bad', status: 'INVALID_ARGUMENT' } });
    expect(await searchChatPeople(db, client, 'col')).toEqual([]);
  });

  it('outro erro do Google sobe', async () => {
    await scenario('google-people-disabled');
    await expect(searchChatPeople(db, await googleClient(), 'col')).rejects.toMatchObject({ code: 'api_disabled' });
  });
});

describe('findDirectMessage e setupDirectMessage (§3.3)', () => {
  it('findDirectMessage devolve a DM existente e null no 404', async () => {
    const client = await googleClient();
    expect(await findDirectMessage(client, '200000000000000000001')).toBe('spaces/dm-colega');
    expect(await findDirectMessage(client, '200000000000000000006')).toBeNull();
    expect(mock.state.google.requests).toContain(`/google/chat/v1/spaces:findDirectMessage?name=${encodeURIComponent('users/200000000000000000001')}`);
  });

  it('findDirectMessage com spaceType errado ou nome inválido lança GoogleParseError', async () => {
    const wrong = await cannedClient(200, { name: 'spaces/grupo-es', spaceType: 'GROUP_CHAT' });
    await expect(findDirectMessage(wrong.client, '1')).rejects.toBeInstanceOf(GoogleParseError);
    const bad = await cannedClient(200, { name: 'grupo/x', spaceType: 'DIRECT_MESSAGE' });
    await expect(findDirectMessage(bad.client, '1')).rejects.toBeInstanceOf(GoogleParseError);
  });

  it('setupDirectMessage manda o corpo exato e o mesmo requestId dá o mesmo espaço', async () => {
    const { client, sent } = await cannedClient(200, { name: 'spaces/dm-criada-1', spaceType: 'DIRECT_MESSAGE' });
    expect(await setupDirectMessage(client, '200000000000000000006', 'req-1')).toBe('spaces/dm-criada-1');
    const req = sent.at(-1)!;
    expect(req.method).toBe('POST');
    expect(req.url).toBe(`${endpoints.chat}/spaces:setup`);
    expect(JSON.parse(req.body as string)).toEqual({
      space: { spaceType: 'DIRECT_MESSAGE' },
      requestId: 'req-1',
      memberships: [{ member: { name: 'users/200000000000000000006', type: 'HUMAN' } }],
    });
    const real = await googleClient();
    const first = await setupDirectMessage(real, '200000000000000000006', 'req-9');
    expect(await setupDirectMessage(real, '200000000000000000006', 'req-9')).toBe(first);
    expect(first).toBe('spaces/dm-criada-1');
  });

  it('o 403 do cenário sobe como GoogleApiError(unexpected_status, 403)', async () => {
    await scenario('google-chat-setup-reject');
    const err = await setupDirectMessage(await googleClient(), '200000000000000000006', 'req-1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GoogleApiError);
    expect(err).toMatchObject({ code: 'unexpected_status', status: 403 });
  });
});

describe('adoptDirectMessage (§3.3)', () => {
  it('insere sem apagar outras conversas, grava o participante e o nome vira o da pessoa; repetir não duplica', async () => {
    await storeDms();
    const person = { userId: '200000000000000000006', displayName: 'Colega Novo Exemplo' };
    await adoptDirectMessage(db, 'spaces/dm-criada-1', person, 10);
    expect(await getChatSpace(db, 'spaces/dm-colega')).toBeDefined();
    expect(await getChatSpace(db, 'spaces/dm-criada-1')).toMatchObject({ display_name: 'Colega Novo Exemplo', api_display_name: '', first_synced_at: 10, members_synced_at: 0 });
    expect(await listChatSpaceMembers(db, 'spaces/dm-criada-1')).toEqual([{ user_id: 'users/200000000000000000006', display_name: 'Colega Novo Exemplo' }]);
    await adoptDirectMessage(db, 'spaces/dm-criada-1', { userId: '200000000000000000006', displayName: 'Outro Nome' }, 20);
    expect(await listChatSpaceMembers(db, 'spaces/dm-criada-1')).toEqual([{ user_id: 'users/200000000000000000006', display_name: 'Colega Novo Exemplo' }]);
    expect(await getChatSpace(db, 'spaces/dm-criada-1')).toMatchObject({ display_name: 'Colega Novo Exemplo', first_synced_at: 10 });
    expect((await db.all('SELECT name FROM chat_spaces')).length).toBe(3);
  });
});
