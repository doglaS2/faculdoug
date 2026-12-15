// Sincronização `pessoas` contra o mock (change improve-chat-people, design §6 e §13).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../apps/server/src/db-node';
import { COLEGA, COLEGA_DOIS, DM_SPACE, GROUP_SPACE, OLD_DM_SPACE, SELF_USER, SPACE_SPACE } from '../../../mock-unipampa/src/chat-data';
import { connectMockGoogle, MOCK_ACCOUNT, MOCK_PHOTO_PNG } from '../../../mock-unipampa/src/google-data';
import { startMock, type RunningMock } from '../../../mock-unipampa/src/server';
import { runMigrations } from '../db/migrations';
import { googlePerson, listChatSpaceMembers } from '../db/repositories/chat-people';
import { listDirectoryEmails } from '../db/repositories/directory';
import { setMeta } from '../db/repositories/meta';
import { createFetchHttpClient } from '../http/fetch-client';
import { HttpTransportError, type HttpClient, type HttpRequest } from '../http/types';
import { SyncAborted } from '../sync/moodle-sync';
import { syncChat } from './chat';
import { GoogleClient, singleGoogleHttp, type GoogleHttp } from './client';
import { GoogleApiError, GoogleParseError } from './errors';
import { googleEndpoints, requestedScopes, type GoogleEndpoints } from './oauth';
import { DIRECTORY_LOOKUPS_PER_RUN, downloadPhoto, fetchDirectoryEmails, fetchPeoplePhotos, PHOTO_CANDIDATES_PER_RUN, photoUrlAllowed, resizedPhotoUrl, syncChatMembers, syncPeople } from './people';
import { runGoogleSync } from './sync';

let mock: RunningMock;
let db: NodeDb;
let endpoints: GoogleEndpoints;
const control = createFetchHttpClient({ userAgent: 'test' });
const NOW = Math.floor(Date.now() / 1000);
const FORBIDDEN = 'users/200000000000000000005';
const UNKNOWN = 'users/200000000000000000004';

/** Cliente das fotos que registra cada requisição, para provar o que foi (e o que não foi) pedido. */
function recordingPhotos(): HttpClient & { sent: HttpRequest[] } {
  const inner = createFetchHttpClient({ userAgent: 'test' });
  const sent: HttpRequest[] = [];
  return {
    sent,
    send: (req) => {
      sent.push(req);
      return inner.send(req);
    },
    clearCookies: () => inner.clearCookies(), exportCookies: () => inner.exportCookies(), importCookies: (s) => inner.importCookies(s),
  };
}

async function googleClient(http: Partial<GoogleHttp> = {}) {
  const { refreshToken } = await connectMockGoogle(mock.url, { scopes: requestedScopes() });
  return new GoogleClient({
    clientId: 'mock-client.apps.googleusercontent.com',
    clientSecret: 's',
    refreshToken,
    http: { ...singleGoogleHttp(createFetchHttpClient({ userAgent: 'test' })), ...http },
    endpoints,
    sleep: () => Promise.resolve(),
  });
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

const memberCalls = () => mock.state.google.requests.filter((r) => r.includes('/members'));
const peopleCalls = () => mock.state.google.requests.filter((r) => r.startsWith('/google/people/'));
const spaceName = async (name: string) => (await db.get<{ display_name: string }>('SELECT display_name FROM chat_spaces WHERE name = ?', [name]))!.display_name;
const scenario = (name: string) => control.send({ method: 'POST', url: `${mock.url}/__scenario`, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
const MOCK_PNG_DATA_URL = `data:image/png;base64,${btoa(String.fromCharCode(...MOCK_PHOTO_PNG))}`;

describe('participantes (§6.1)', () => {
  it('DM antiga: guarda o aluno e o Colega Dois, ignora o BOT, e a conversa se chama "Colega Dois"', async () => {
    const client = await googleClient();
    await syncChat(db, client, NOW);
    await syncChatMembers(db, client);
    expect(await listChatSpaceMembers(db, OLD_DM_SPACE)).toEqual([
      { user_id: SELF_USER, display_name: 'Aluno Teste' },
      { user_id: COLEGA_DOIS.name, display_name: 'Colega Dois' },
    ]);
    expect(await spaceName(OLD_DM_SPACE)).toBe('Colega Dois');
    expect(await listChatSpaceMembers(db, DM_SPACE)).toEqual([
      { user_id: SELF_USER, display_name: 'Aluno Teste' },
      { user_id: COLEGA.name, display_name: 'Colega Fictício' },
    ]);
    const synced = await db.get<{ members_synced_at: number; last_active_at: number }>('SELECT members_synced_at, last_active_at FROM chat_spaces WHERE name = ?', [OLD_DM_SPACE]);
    expect(synced!.members_synced_at).toBe(synced!.last_active_at);
  });

  it('o nome vem dos participantes mesmo sem mensagem guardada (DM vazia deixa de ser "Conversa")', async () => {
    const client = await googleClient();
    await scenario('google-chat-empty');
    await syncChat(db, client, NOW);
    expect(await spaceName(DM_SPACE)).toBe('Conversa');
    await syncChatMembers(db, client);
    expect(await spaceName(DM_SPACE)).toBe('Colega Fictício');
  });

  it('nenhuma chamada de participantes para SPACE nem para grupo com nome', async () => {
    const client = await googleClient();
    await syncChat(db, client, NOW);
    await syncChatMembers(db, client);
    expect(memberCalls().sort()).toEqual([`/google/chat/v1/${DM_SPACE}/members?pageSize=100`, `/google/chat/v1/${OLD_DM_SPACE}/members?pageSize=100`].sort());
    expect(memberCalls().some((c) => c.includes(GROUP_SPACE) || c.includes(SPACE_SPACE))).toBe(false);
    expect(await listChatSpaceMembers(db, GROUP_SPACE)).toEqual([]);
    expect(await spaceName(GROUP_SPACE)).toBe('Trabalho de ES');
    expect(await spaceName(SPACE_SPACE)).toBe('Monitoria de Cálculo');
  });

  it('espaço que sumiu entre a lista e a leitura (404) é pulado sem falhar', async () => {
    const client = await googleClient();
    await syncChat(db, client, NOW);
    mock.state.google.chatHidden.add(OLD_DM_SPACE);
    await syncChatMembers(db, client);
    expect(await listChatSpaceMembers(db, OLD_DM_SPACE)).toEqual([]);
    expect(await listChatSpaceMembers(db, DM_SPACE)).toHaveLength(2);
  });

  it('abort entre espaços lança SyncAborted', async () => {
    const client = await googleClient();
    await syncChat(db, client, NOW);
    const ac = new AbortController();
    ac.abort();
    await expect(syncChatMembers(db, client, ac.signal)).rejects.toBeInstanceOf(SyncAborted);
    expect(memberCalls()).toEqual([]);
  });

  it.each([
    ['lista que não é array', '{"memberships":{}}'],
    ['membership nula', '{"memberships":[null]}'],
    ['membro sem name', '{"memberships":[{"member":{"displayName":"X","type":"HUMAN"}}]}'],
  ])('formato inesperado (%s) vira GoogleParseError pessoas', async (_what, body) => {
    const inner = createFetchHttpClient({ userAgent: 'test' });
    const chat: HttpClient = {
      send: async (req) => {
        const res = await inner.send(req);
        if (!req.url.includes('/members')) return res;
        return { ...res, bytes: new TextEncoder().encode(body), text: () => body };
      },
      clearCookies: () => inner.clearCookies(), exportCookies: () => inner.exportCookies(), importCookies: (s) => inner.importCookies(s),
    };
    const client = await googleClient({ chat });
    await syncChat(db, client, NOW);
    await expect(syncChatMembers(db, client)).rejects.toThrow('parse_google_pessoas');
  });

  it('abort depois do primeiro espaço: SyncAborted, e só um espaço fica lido', async () => {
    const ac = new AbortController();
    const inner = createFetchHttpClient({ userAgent: 'test' });
    const chat: HttpClient = {
      send: async (req) => {
        const res = await inner.send(req);
        if (req.url.includes('/members')) ac.abort();
        return res;
      },
      clearCookies: () => inner.clearCookies(), exportCookies: () => inner.exportCookies(), importCookies: (s) => inner.importCookies(s),
    };
    const client = await googleClient({ chat });
    await syncChat(db, client, NOW);
    await expect(syncChatMembers(db, client, ac.signal)).rejects.toBeInstanceOf(SyncAborted);
    expect(memberCalls()).toHaveLength(1);
    expect(await db.get('SELECT COUNT(*) AS n FROM chat_spaces WHERE members_synced_at IS NOT NULL')).toEqual({ n: 0 });
  });
});

describe('fotos (§6.2)', () => {
  it('Colega Fictício fica com a foto como data URL PNG; Colega Dois fica default sem download (photoCalls 1)', async () => {
    const photos = recordingPhotos();
    const client = await googleClient();
    await syncChat(db, client, NOW);
    await syncPeople(db, client, photos, NOW);
    expect(await googlePerson(db, COLEGA.name)).toEqual({ user_id: COLEGA.name, photo_status: 'photo', photo_data_url: MOCK_PNG_DATA_URL, fetched_at: NOW });
    expect(MOCK_PNG_DATA_URL.startsWith('data:image/png;base64,')).toBe(true);
    expect(await googlePerson(db, COLEGA_DOIS.name)).toEqual({ user_id: COLEGA_DOIS.name, photo_status: 'default', photo_data_url: null, fetched_at: NOW });
    expect(mock.state.counters.photoCalls).toBe(1);
    expect(photos.sent.map((r) => r.url)).toEqual([`${mock.url}/google/photos/colega=s96-c`]);
    // o próprio aluno não é consultado
    expect(peopleCalls().some((c) => c.includes(MOCK_ACCOUNT.sub))).toBe(false);
    expect(await googlePerson(db, SELF_USER)).toBeUndefined();
  });

  it('o download vai sem Authorization e com redirect: error; state.google.photoAuth só tem null', async () => {
    const photos = recordingPhotos();
    const client = await googleClient();
    await syncChat(db, client, NOW);
    await syncPeople(db, client, photos, NOW);
    expect(photos.sent).toHaveLength(1);
    expect(photos.sent[0]!.redirect).toBe('error');
    expect(Object.keys(photos.sent[0]!.headers ?? {}).map((h) => h.toLowerCase())).not.toContain('authorization');
    expect(mock.state.google.photoAuth).toEqual([null]);
  });

  it('id 404 vira not_found, e um 403 sem razão também, sem interromper as outras fotos', async () => {
    const client = await googleClient();
    await fetchPeoplePhotos(db, client, recordingPhotos(), [UNKNOWN, FORBIDDEN, COLEGA.name], NOW);
    expect((await googlePerson(db, UNKNOWN))).toMatchObject({ photo_status: 'not_found', photo_data_url: null, fetched_at: NOW });
    expect((await googlePerson(db, FORBIDDEN))).toMatchObject({ photo_status: 'not_found', photo_data_url: null });
    expect((await googlePerson(db, COLEGA.name))).toMatchObject({ photo_status: 'photo', photo_data_url: MOCK_PNG_DATA_URL });
    expect(peopleCalls()).toEqual([
      '/google/people/v1/people/200000000000000000004?personFields=photos',
      '/google/people/v1/people/200000000000000000005?personFields=photos',
      '/google/people/v1/people/200000000000000000001?personFields=photos',
    ]);
  });

  it.each(['grande', 'html', 'redireciona'])('foto real recusada na validação (%s) deixa a pessoa como none, sem falhar', async (file) => {
    // a People API do mock passa a apontar a foto do colega para a resposta recusada
    const inner = createFetchHttpClient({ userAgent: 'test' });
    const people: HttpClient = {
      send: async (req) => {
        const res = await inner.send(req);
        const body = res.text().replace('colega=s200', `${file}=s200`);
        const bytes = new TextEncoder().encode(body);
        return { ...res, bytes, text: () => body };
      },
      clearCookies: () => inner.clearCookies(), exportCookies: () => inner.exportCookies(), importCookies: (s) => inner.importCookies(s),
    };
    const client = await googleClient({ people });
    await fetchPeoplePhotos(db, client, recordingPhotos(), [COLEGA.name, COLEGA_DOIS.name], NOW);
    expect(await googlePerson(db, COLEGA.name)).toEqual({ user_id: COLEGA.name, photo_status: 'none', photo_data_url: null, fetched_at: NOW });
    expect(await googlePerson(db, COLEGA_DOIS.name)).toMatchObject({ photo_status: 'default' });
    expect(mock.state.counters.photoCalls).toBe(1);
  });

  it('erro que sobe (People API desligada) interrompe as fotos e as pessoas já gravadas ficam', async () => {
    const client = await googleClient();
    await fetchPeoplePhotos(db, client, recordingPhotos(), [UNKNOWN], NOW);
    await scenario('google-people-disabled');
    const err = await fetchPeoplePhotos(db, client, recordingPhotos(), [COLEGA.name, COLEGA_DOIS.name], NOW + 1).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GoogleApiError);
    expect((err as GoogleApiError).code).toBe('api_disabled');
    expect(await googlePerson(db, UNKNOWN)).toMatchObject({ photo_status: 'not_found' });
    expect(await googlePerson(db, COLEGA.name)).toBeUndefined();
    expect(peopleCalls()).toHaveLength(2);
  });

  it(`no máximo ${30} candidatos por execução, pelo maior last_active_at; o resto fica para a próxima`, async () => {
    expect(PHOTO_CANDIDATES_PER_RUN).toBe(30);
    const client = await googleClient();
    await syncChat(db, client, NOW);
    await syncChatMembers(db, client);
    // um grupo antigo, já lido, com 40 participantes que a People API não conhece
    await db.run("INSERT INTO chat_spaces (name, space_type, display_name, last_active_at, first_synced_at, members_synced_at) VALUES ('spaces/grupo-grande', 'GROUP_CHAT', 'Conversa', 1, 1, 1)");
    for (let i = 0; i < 40; i++) {
      await db.run("INSERT INTO chat_space_members (space_name, user_id, display_name) VALUES ('spaces/grupo-grande', ?, ?)", [`users/9${String(i).padStart(4, '0')}`, `Pessoa ${i}`]);
    }
    mock.state.google.requests.length = 0;
    await syncPeople(db, client, recordingPhotos(), NOW);
    expect(peopleCalls()).toHaveLength(30);
    // os dois colegas, de conversas mais recentes, vêm primeiro
    expect(peopleCalls().slice(0, 2).sort()).toEqual([
      '/google/people/v1/people/200000000000000000001?personFields=photos',
      '/google/people/v1/people/200000000000000000002?personFields=photos',
    ]);
    mock.state.google.requests.length = 0;
    await syncPeople(db, client, recordingPhotos(), NOW);
    expect(peopleCalls()).toHaveLength(12);
    expect(await db.get('SELECT COUNT(*) AS n FROM google_people')).toEqual({ n: 42 });
  });

  it('abort entre pessoas lança SyncAborted', async () => {
    const client = await googleClient();
    const ac = new AbortController();
    ac.abort();
    await expect(fetchPeoplePhotos(db, client, recordingPhotos(), [COLEGA.name], NOW, ac.signal)).rejects.toBeInstanceOf(SyncAborted);
    expect(peopleCalls()).toEqual([]);
  });

  it('abort depois da primeira pessoa: SyncAborted, a primeira fica gravada e a segunda não é consultada', async () => {
    const ac = new AbortController();
    const inner = createFetchHttpClient({ userAgent: 'test' });
    const people: HttpClient = {
      send: async (req) => {
        const res = await inner.send(req);
        ac.abort();
        return res;
      },
      clearCookies: () => inner.clearCookies(), exportCookies: () => inner.exportCookies(), importCookies: (s) => inner.importCookies(s),
    };
    const client = await googleClient({ people });
    await expect(fetchPeoplePhotos(db, client, recordingPhotos(), [UNKNOWN, COLEGA_DOIS.name], NOW, ac.signal)).rejects.toBeInstanceOf(SyncAborted);
    expect(peopleCalls()).toHaveLength(1);
    expect(await googlePerson(db, COLEGA_DOIS.name)).toBeUndefined();
  });
});

describe('idempotência (§12)', () => {
  it('2ª execução sem atividade nova não chama participantes nem a People API', async () => {
    mock.state.clockNow = Date.parse('2026-12-01T12:00:00Z'); // relógio fixo do mock: lastActiveTime não anda
    const client = await googleClient();
    await syncChat(db, client, NOW);
    await syncPeople(db, client, recordingPhotos(), NOW);
    expect(memberCalls()).toHaveLength(2);
    expect(peopleCalls()).toHaveLength(2);
    mock.state.google.requests.length = 0;
    await syncChat(db, client, NOW + 300);
    await syncPeople(db, client, recordingPhotos(), NOW + 300);
    expect(memberCalls()).toEqual([]);
    expect(peopleCalls()).toEqual([]);
    expect(mock.state.counters.photoCalls).toBe(1);
  });

  it('atividade nova no espaço relê só os participantes daquele espaço; foto com mais de 7 dias é lida de novo', async () => {
    mock.state.clockNow = Date.parse('2026-12-01T12:00:00Z');
    const client = await googleClient();
    await syncChat(db, client, NOW);
    await syncPeople(db, client, recordingPhotos(), NOW);
    mock.state.google.requests.length = 0;
    await scenario('google-new-chat');
    await syncChat(db, client, NOW + 300);
    await syncPeople(db, client, recordingPhotos(), NOW + 8 * 86400);
    expect(memberCalls()).toEqual([`/google/chat/v1/${DM_SPACE}/members?pageSize=100`]);
    expect(peopleCalls()).toHaveLength(2);
  });
});

describe('download da foto (§6.3)', () => {
  const real = googleEndpoints();

  it('troca de sufixo: =s200 vira =s96-c, sem sufixo acrescenta; query e fragmento ficam', () => {
    expect(resizedPhotoUrl('https://lh3.googleusercontent.com/a/X=s200')).toBe('https://lh3.googleusercontent.com/a/X=s96-c');
    expect(resizedPhotoUrl('https://lh3.googleusercontent.com/a/X')).toBe('https://lh3.googleusercontent.com/a/X=s96-c');
    expect(resizedPhotoUrl('https://lh3.googleusercontent.com/a/X=s100-k-no?sz=1#f')).toBe('https://lh3.googleusercontent.com/a/X=s96-c?sz=1#f');
    expect(resizedPhotoUrl('https://lh3.googleusercontent.com/a/X?q=a=b')).toBe('https://lh3.googleusercontent.com/a/X=s96-c?q=a=b');
  });

  it('origem permitida: sem GOOGLE_BASE_URL só https em googleusercontent.com; com base só a origem de endpoints.people', () => {
    expect(photoUrlAllowed('https://lh3.googleusercontent.com/a/X=s200', real)).toBe(true);
    expect(photoUrlAllowed('https://googleusercontent.com/a/X', real)).toBe(true);
    expect(photoUrlAllowed('http://lh3.googleusercontent.com/a/X', real)).toBe(false);
    expect(photoUrlAllowed('https://lh3.googleusercontent.com.exemplo.org/a/X', real)).toBe(false);
    expect(photoUrlAllowed('https://exemplogoogleusercontent.com/a/X', real)).toBe(false);
    expect(photoUrlAllowed(`${mock.url}/google/photos/colega=s200`, real)).toBe(false);
    expect(photoUrlAllowed('não é url', real)).toBe(false);
    expect(photoUrlAllowed(`${mock.url}/google/photos/colega=s200`, endpoints)).toBe(true);
    expect(photoUrlAllowed('https://lh3.googleusercontent.com/a/X=s200', endpoints)).toBe(false);
    expect(photoUrlAllowed('http://127.0.0.1:1/google/photos/colega', endpoints)).toBe(false);
  });

  it('URL fora da origem permitida é recusada sem requisição (photoCalls não muda)', async () => {
    const photos = recordingPhotos();
    expect(await downloadPhoto(photos, endpoints, 'https://exemplo.org/x.png')).toBeNull();
    expect(await downloadPhoto(photos, endpoints, 'https://lh3.googleusercontent.com/a/X=s200')).toBeNull();
    expect(photos.sent).toEqual([]);
    expect(mock.state.counters.photoCalls).toBe(0);
  });

  it('foto válida vira data URL com o content-type e os bytes recebidos', async () => {
    expect(await downloadPhoto(recordingPhotos(), endpoints, `${mock.url}/google/photos/colega=s200`)).toBe(MOCK_PNG_DATA_URL);
  });

  it('grande (32 KB + 1), html e redireciona são recusadas; redireciona não chega a exemplo.org', async () => {
    const photos = recordingPhotos();
    for (const file of ['grande', 'html', 'redireciona']) {
      expect(await downloadPhoto(photos, endpoints, `${mock.url}/google/photos/${file}=s200`)).toBeNull();
    }
    expect(photos.sent.map((r) => r.url)).toEqual(['grande', 'html', 'redireciona'].map((f) => `${mock.url}/google/photos/${f}=s96-c`));
    expect(photos.sent.every((r) => r.redirect === 'error')).toBe(true);
    expect(mock.state.counters.photoCalls).toBe(3);
    expect(mock.state.google.photoAuth).toEqual([null, null, null]);
  });

  it('redireciona: o cliente lança unexpected_redirect e nunca pede exemplo.org', async () => {
    const inner = createFetchHttpClient({ userAgent: 'test' });
    const errors: unknown[] = [];
    const photos: HttpClient = {
      send: (req) =>
        inner.send(req).catch((e: unknown) => {
          errors.push(e);
          throw e;
        }),
      clearCookies: () => inner.clearCookies(), exportCookies: () => inner.exportCookies(), importCookies: (s) => inner.importCookies(s),
    };
    expect(await downloadPhoto(photos, endpoints, `${mock.url}/google/photos/redireciona=s200`)).toBeNull();
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(HttpTransportError);
    expect((errors[0] as HttpTransportError).kind).toBe('unexpected_redirect');
    expect(mock.state.counters.photoCalls).toBe(1);
  });

  it('404 e erro de rede também viram recusa, sem lançar', async () => {
    expect(await downloadPhoto(recordingPhotos(), endpoints, `${mock.url}/google/photos/outra=s200`)).toBeNull();
    const down: HttpClient = { send: () => Promise.reject(new Error('rede')), clearCookies: () => Promise.resolve(), exportCookies: async () => '{}', importCookies: async () => {} };
    expect(await downloadPhoto(down, endpoints, `${mock.url}/google/photos/colega=s200`)).toBeNull();
  });
});

describe('People API desligada pela runGoogleSync (§12)', () => {
  it('google-people-disabled: participantes e nomes gravados, execução termina com api_disabled:pessoas', async () => {
    await scenario('google-people-disabled');
    const client = await googleClient();
    const r = await runGoogleSync({ db, google: client, photos: recordingPhotos(), now: NOW, features: ['chat', 'pessoas'] });
    expect(r).toMatchObject({ ok: false, errorCode: 'api_disabled:pessoas' });
    expect(await listChatSpaceMembers(db, OLD_DM_SPACE)).toHaveLength(2);
    expect(await spaceName(DM_SPACE)).toBe('Colega Fictício');
    expect(await db.get('SELECT COUNT(*) AS n FROM google_people')).toEqual({ n: 0 });
    expect(mock.state.counters.photoCalls).toBe(0);
  });
});

describe('e-mail dos docentes pelo diretório (add-class-schedule §6.2)', () => {
  const directoryCalls = () => mock.state.google.requests.filter((r) => r.startsWith('/google/people/v1/people:searchDirectoryPeople'));
  const byKey = async () => Object.fromEntries((await listDirectoryEmails(db)).map((r) => [r.name_key, [r.status, r.email, r.fetched_at]]));
  /** Cliente falso que devolve sempre `body` para a busca no diretório. */
  const fakeClient = (body: unknown) =>
    ({ endpoints, getJson: () => Promise.resolve(body) }) as unknown as GoogleClient;

  it('contra o mock: DOIS found (e-mail em minúsculas), TRÊS ambiguous, UM not_found', async () => {
    const client = await googleClient();
    await fetchDirectoryEmails(db, client, ['DOCENTE FICTÍCIA DOIS', 'DOCENTE FICTÍCIO TRÊS', 'DOCENTE FICTÍCIO UM'], NOW);
    expect(await byKey()).toEqual({
      'DOCENTE FICTICIA DOIS': ['found', 'docente.ficticia.dois@unipampa.edu.br', NOW],
      'DOCENTE FICTICIO TRES': ['ambiguous', null, NOW],
      'DOCENTE FICTICIO UM': ['not_found', null, NOW],
    });
    expect(DIRECTORY_LOOKUPS_PER_RUN).toBe(30);
  });

  it('a URL tem people:searchDirectoryPeople literal, a consulta codificada, readMask, sources e pageSize=2', async () => {
    const client = await googleClient();
    await fetchDirectoryEmails(db, client, ['DOCENTE FICTÍCIA DOIS'], NOW);
    expect(directoryCalls()).toEqual([
      `/google/people/v1/people:searchDirectoryPeople?query=${encodeURIComponent('DOCENTE FICTÍCIA DOIS')}&readMask=names,emailAddresses&sources=DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE&pageSize=2`,
    ]);
  });

  it('e-mail em maiúsculas e com espaços é aceito e gravado em minúsculas', async () => {
    await fetchDirectoryEmails(
      db,
      fakeClient({ people: [{ names: [{ displayName: 'Docente Fictícia Dois' }], emailAddresses: [{ value: ' Docente.Ficticia.Dois@UNIPAMPA.edu.br ' }] }] }),
      ['DOCENTE FICTÍCIA DOIS'],
      NOW,
    );
    expect(await byKey()).toEqual({ 'DOCENTE FICTICIA DOIS': ['found', 'docente.ficticia.dois@unipampa.edu.br', NOW] });
  });

  it('1 resultado com domínio diferente dá not_found', async () => {
    await fetchDirectoryEmails(
      db,
      fakeClient({ people: [{ names: [{ displayName: 'Docente Fictícia Dois' }], emailAddresses: [{ value: 'docente.ficticia.dois@exemplo.com' }] }] }),
      ['DOCENTE FICTÍCIA DOIS'],
      NOW,
    );
    expect(await byKey()).toEqual({ 'DOCENTE FICTICIA DOIS': ['not_found', null, NOW] });
  });

  it('1 resultado com nome diferente dá not_found', async () => {
    await fetchDirectoryEmails(
      db,
      fakeClient({ people: [{ names: [{ displayName: 'Outra Pessoa Fictícia' }], emailAddresses: [{ value: 'outra.pessoa@unipampa.edu.br' }] }] }),
      ['DOCENTE FICTÍCIA DOIS'],
      NOW,
    );
    expect(await byKey()).toEqual({ 'DOCENTE FICTICIA DOIS': ['not_found', null, NOW] });
  });

  it('1 resultado com nextPageToken dá ambiguous', async () => {
    await fetchDirectoryEmails(
      db,
      fakeClient({ people: [{ names: [{ displayName: 'Docente Fictícia Dois' }], emailAddresses: [{ value: 'docente.ficticia.dois@unipampa.edu.br' }] }], nextPageToken: 'x' }),
      ['DOCENTE FICTÍCIA DOIS'],
      NOW,
    );
    expect(await byKey()).toEqual({ 'DOCENTE FICTICIA DOIS': ['ambiguous', null, NOW] });
  });

  it('people não array lança GoogleParseError', async () => {
    await expect(fetchDirectoryEmails(db, fakeClient({ people: {} }), ['DOCENTE FICTÍCIA DOIS'], NOW)).rejects.toBeInstanceOf(GoogleParseError);
  });

  it('unexpected_status vira not_found', async () => {
    const client = { endpoints, getJson: () => Promise.reject(new GoogleApiError('unexpected_status', 404)) } as unknown as GoogleClient;
    await fetchDirectoryEmails(db, client, ['DOCENTE FICTÍCIA DOIS'], NOW);
    expect(await byKey()).toEqual({ 'DOCENTE FICTICIA DOIS': ['not_found', null, NOW] });
  });

  it('peopleDisabled sobe api_disabled e o que já foi gravado fica', async () => {
    const client = await googleClient();
    await fetchDirectoryEmails(db, client, ['DOCENTE FICTÍCIA DOIS'], NOW);
    await scenario('google-people-disabled');
    const err = await fetchDirectoryEmails(db, client, ['DOCENTE FICTÍCIO UM'], NOW + 1).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GoogleApiError);
    expect((err as GoogleApiError).code).toBe('api_disabled');
    expect(Object.keys(await byKey())).toEqual(['DOCENTE FICTICIA DOIS']);
  });

  it('sinal abortado antes da chamada interrompe com SyncAborted', async () => {
    const ac = new AbortController();
    ac.abort();
    await expect(fetchDirectoryEmails(db, await googleClient(), ['DOCENTE FICTÍCIA DOIS'], NOW, ac.signal)).rejects.toBeInstanceOf(SyncAborted);
    expect(directoryCalls()).toEqual([]);
  });
});
