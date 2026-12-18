// G4.2: Chat por espaços com atividade nova (design D10 e §7.4 da change add-google-workspace-integration).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../apps/server/src/db-node';
import { COLEGA, DM_SPACE, GROUP_SPACE, OLD_DM_SPACE, SELF_USER, SPACE_SPACE, type MockChatMessage } from '../../../mock-unipampa/src/chat-data';
import { connectMockGoogle, MOCK_ACCOUNT } from '../../../mock-unipampa/src/google-data';
import { startMock, type RunningMock } from '../../../mock-unipampa/src/server';
import { runMigrations } from '../db/migrations';
import type { ChatSpaceRow } from '../db/repositories/chat-spaces';
import { setMeta } from '../db/repositories/meta';
import { createFetchHttpClient } from '../http/fetch-client';
import { AttachmentLengthMismatch } from '../errors';
import { CHAT_CHUNK_BYTES } from './attachments';
import {
  chatMessagesQuery,
  chatSpacesQuery,
  chatPreviewText,
  conversationName,
  createChatMessage,
  openChatMedia,
  parseChatAttachments,
  refreshChatSpace,
  storedChatAttachments,
  syncChat,
  toChatMessage,
  toChatMessageInput,
  uploadChatAttachment,
} from './chat';
import { GoogleClient, singleGoogleHttp } from './client';
import { GoogleApiError, GoogleAuthError, GoogleParseError } from './errors';
import { SyncAborted } from '../sync/moodle-sync';
import { googleEndpoints } from './oauth';

let mock: RunningMock;
let db: NodeDb;
let client: GoogleClient;
const control = createFetchHttpClient({ userAgent: 'test' });
const NOW = Math.floor(Date.now() / 1000);
const CHAT_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/chat.spaces.readonly',
  'https://www.googleapis.com/auth/chat.messages.readonly',
  'https://www.googleapis.com/auth/chat.messages.create',
];

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await control.send({ method: 'POST', url: `${mock.url}/__reset` });
  db = openNodeDb(':memory:');
  await runMigrations(db);
  await setMeta(db, 'google_sub', MOCK_ACCOUNT.sub);
  const { refreshToken } = await connectMockGoogle(mock.url, { scopes: CHAT_SCOPES });
  client = new GoogleClient({
    clientId: 'mock-client.apps.googleusercontent.com',
    clientSecret: 's',
    refreshToken,
    http: singleGoogleHttp(createFetchHttpClient({ userAgent: 'test' })),
    endpoints: googleEndpoints(`${mock.url}/google`),
    sleep: () => Promise.resolve(),
  });
});

const chatRequests = () => mock.state.google.requests.filter((r) => r.startsWith('/google/chat/'));
const listCalls = () => chatRequests().filter((r) => r.includes('/messages'));
const spaceRow = (name: string) => db.get<ChatSpaceRow>('SELECT * FROM chat_spaces WHERE name = ?', [name]);
const count = async (space: string) => (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM chat_messages WHERE space_name = ?', [space]))!.n;
const scenario = (name: string) => control.send({ method: 'POST', url: `${mock.url}/__scenario`, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });

/** Mensagens extras do colega na DM, a partir de agora, uma por segundo. */
function addDmMessages(n: number, startMs = Date.now() + 1000) {
  for (let i = 0; i < n; i++) {
    const message: MockChatMessage = {
      name: `${DM_SPACE}/messages/extra-${i}`,
      sender: { ...COLEGA, type: 'HUMAN' },
      text: `extra ${i}`,
      createdAtMs: startMs + i * 1000,
      thread: { name: `${DM_SPACE}/threads/extra-${i}` },
    };
    mock.state.google.chatCreated.push({ space: DM_SPACE, message });
  }
}

describe('syncChat', () => {
  it('lista os espaços com pageSize=1000 e, na primeira busca, pede as 50 mais novas em ordem decrescente, sem filter', async () => {
    await syncChat(db, client, NOW);
    const reqs = chatRequests();
    expect(reqs[0]).toBe('/google/chat/v1/spaces?pageSize=1000');
    const q = `pageSize=50&orderBy=${encodeURIComponent('createTime desc')}`;
    expect(listCalls().sort()).toEqual([DM_SPACE, GROUP_SPACE, SPACE_SPACE, OLD_DM_SPACE].map((s) => `/google/chat/v1/${s}/messages?${q}`).sort());
    for (const call of listCalls()) expect(call).not.toContain('filter');
    // a DM antiga (60 dias) entra na primeira busca, com nome pelos remetentes e sem notificação
    expect(await count(OLD_DM_SPACE)).toBe(1);
    expect((await spaceRow(OLD_DM_SPACE))!).toMatchObject({ display_name: 'Colega Dois', last_synced_create_time: expect.stringMatching(/Z$/) as unknown });
    expect(await db.all("SELECT * FROM notifications WHERE kind = 'chat_message'")).toEqual([]);
    expect(await count(DM_SPACE)).toBe(3);
    expect(await count(GROUP_SPACE)).toBe(4);
    expect(await count(SPACE_SPACE)).toBe(2);
    const dm = (await spaceRow(DM_SPACE))!;
    expect(dm).toMatchObject({ space_type: 'DIRECT_MESSAGE', display_name: 'Colega Fictício', first_synced_at: NOW, seen_at: null });
    expect(dm.last_synced_create_time).toMatch(/Z$/);
    expect(dm.last_active_at).toBeGreaterThan(0);
    expect((await spaceRow(GROUP_SPACE))!.display_name).toBe('Trabalho de ES');
    expect((await spaceRow(SPACE_SPACE))!.display_name).toBe('Monitoria de Cálculo');
  });

  it('remetente sem nome vira "Alguém", só anexo fica com texto vazio e os anexos guardados, e o texto é guardado como veio', async () => {
    await syncChat(db, client, NOW);
    const rows = await db.all<{ name: string; sender_name: string; text: string; thread_name: string; attachments_json: string }>(
      'SELECT name, sender_name, text, thread_name, attachments_json FROM chat_messages ORDER BY name',
    );
    const by = (n: string) => rows.find((r) => r.name.endsWith(`/messages/${n}`))!;
    expect(by('s2').sender_name).toBe('Alguém');
    expect(by('g4').text).toBe('');
    expect(JSON.parse(by('g4').attachments_json)).toEqual([
      { contentName: 'rascunho.pdf', contentType: 'application/pdf', source: 'uploaded', resourceName: 'mock-media-g4-pdf', driveFileId: null },
      { contentName: 'foto.png', contentType: 'image/png', source: 'uploaded', resourceName: 'mock-media-g4-png', driveFileId: null },
      { contentName: 'planilha.xlsx', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', source: 'drive', resourceName: null, driveFileId: 'mock-drive-1' },
    ]);
    expect(by('g1').attachments_json).toBe('[]');
    expect(by('g2').text).toBe('<b>oi</b>');
    expect(by('dm1').thread_name).toBe(`${DM_SPACE}/threads/dm1`);
  });

  it('primeira busca vazia mantém o cursor nulo: a próxima continua sendo a primeira', async () => {
    await scenario('google-chat-empty'); // a DM do colega devolve lista vazia
    await syncChat(db, client, NOW);
    expect(await count(DM_SPACE)).toBe(0);
    expect((await spaceRow(DM_SPACE))!.last_synced_create_time).toBeNull();
  });

  it('espaço conhecido com cursor nulo e lastActiveTime inalterado é buscado de novo, sem filter, e não notifica', async () => {
    await scenario('google-chat-empty');
    await syncChat(db, client, NOW);
    const before = (await spaceRow(DM_SPACE))!;
    expect(before.last_synced_create_time).toBeNull();
    mock.state.google.chatEmpty = false; // as mensagens aparecem, sem atividade nova no espaço
    mock.state.google.requests.length = 0;
    expect(await syncChat(db, client, NOW + 300)).toBe(0);
    // só a DM sem cursor é buscada (os outros espaços já têm cursor e não tiveram atividade nova)
    expect(listCalls()).toEqual([`/google/chat/v1/${DM_SPACE}/messages?pageSize=50&orderBy=${encodeURIComponent('createTime desc')}`]);
    expect(await count(DM_SPACE)).toBe(3);
    const after = (await spaceRow(DM_SPACE))!;
    expect(after.last_active_at).toBe(before.last_active_at);
    expect(after.last_synced_create_time).toMatch(/Z$/);
    expect(after.display_name).toBe('Colega Fictício');
    expect(await db.all("SELECT * FROM notifications WHERE kind = 'chat_message'")).toEqual([]);
    // a seguinte já é incremental: nada a buscar
    mock.state.google.requests.length = 0;
    await syncChat(db, client, NOW + 600);
    expect(listCalls()).toEqual([]);
  });

  it('espaço sem atividade nova não chama messages.list', async () => {
    await syncChat(db, client, NOW);
    mock.state.google.requests.length = 0;
    await syncChat(db, client, NOW + 300);
    expect(chatRequests()).toEqual(['/google/chat/v1/spaces?pageSize=1000']);
  });

  it('incremental pelo createTime, em ordem crescente, paginando por nextPageToken (pageSize 200)', async () => {
    await syncChat(db, client, NOW);
    const cursor = (await spaceRow(DM_SPACE))!.last_synced_create_time!;
    addDmMessages(250);
    mock.state.google.requests.length = 0;
    await syncChat(db, client, NOW + 300);
    const q = `pageSize=200&orderBy=${encodeURIComponent('createTime asc')}&filter=${encodeURIComponent(`createTime > "${cursor}"`)}`;
    expect(listCalls()).toEqual([`/google/chat/v1/${DM_SPACE}/messages?${q}`, `/google/chat/v1/${DM_SPACE}/messages?${q}&pageToken=200`]);
    expect(await count(DM_SPACE)).toBe(253);
    expect((await spaceRow(DM_SPACE))!.last_synced_create_time).not.toBe(cursor);
  });

  it('guarda no máximo 500 mensagens por espaço, apagando as mais antigas', async () => {
    await syncChat(db, client, NOW);
    addDmMessages(600);
    await syncChat(db, client, NOW + 300);
    expect(await count(DM_SPACE)).toBe(500);
    const oldest = await db.get<{ name: string }>('SELECT name FROM chat_messages WHERE space_name = ? ORDER BY create_time, name LIMIT 1', [DM_SPACE]);
    expect(oldest!.name).toBe(`${DM_SPACE}/messages/extra-100`);
  });

  it('espaço que some da lista é apagado com as mensagens', async () => {
    await syncChat(db, client, NOW);
    mock.state.google.chatHidden.add(GROUP_SPACE);
    await syncChat(db, client, NOW + 300);
    expect(await spaceRow(GROUP_SPACE)).toBeUndefined();
    expect(await count(GROUP_SPACE)).toBe(0);
  });

  it('chat_message: uma por conversa e por execução, nunca na primeira busca', async () => {
    expect(await syncChat(db, client, NOW)).toBe(0);
    await scenario('google-new-chat');
    expect(await syncChat(db, client, NOW + 300)).toBe(1);
    const n = await db.all<{ title: string; body: string; url: string; dedupe_key: string }>("SELECT title, body, url, dedupe_key FROM notifications WHERE kind = 'chat_message'");
    expect(n).toEqual([{ title: 'Colega Fictício no Chat', body: 'Chegou a nota da prova!', url: '/app/caixa/chat?space=dm-colega', dedupe_key: `chat:${DM_SPACE}/messages/dm-nova` }]);
    // duas mensagens novas na mesma conversa: uma notificação com a contagem
    addDmMessages(2);
    expect(await syncChat(db, client, NOW + 600)).toBe(1);
    const last = await db.get<{ title: string; body: string }>("SELECT title, body FROM notifications WHERE kind = 'chat_message' ORDER BY id DESC LIMIT 1");
    expect(last).toEqual({ title: 'Colega Fictício no Chat', body: '2 mensagens novas em Colega Fictício' });
    expect(await syncChat(db, client, NOW + 900)).toBe(0);
  });

  it('chat_message de uma mensagem só com anexo diz "Anexo: <nome>" (add-chat-mail-attachments §5.3)', async () => {
    await syncChat(db, client, NOW);
    const message: MockChatMessage = {
      name: `${DM_SPACE}/messages/so-anexo`,
      sender: { ...COLEGA, type: 'HUMAN' },
      attachment: [{ name: `${DM_SPACE}/messages/so-anexo/attachments/a1`, contentName: 'foto.png', contentType: 'image/png', source: 'UPLOADED_CONTENT', attachmentDataRef: { resourceName: 'mock-media-g4-png' } }],
      createdAtMs: Date.now() + 1000,
      thread: { name: `${DM_SPACE}/threads/so-anexo` },
    };
    mock.state.google.chatCreated.push({ space: DM_SPACE, message });
    expect(await syncChat(db, client, NOW + 300)).toBe(1);
    const n = await db.get<{ title: string; body: string }>("SELECT title, body FROM notifications WHERE kind = 'chat_message'");
    expect(n).toEqual({ title: 'Colega Fictício no Chat', body: 'Anexo: foto.png' });
  });

  describe('eventos de push chat_dm (add-push-notifications §6.4)', () => {
    const pushEvents = () => db.all<{ kind: string; dedupe_key: string; data_json: string }>('SELECT kind, dedupe_key, data_json FROM push_events ORDER BY id');

    it('DM nova grava um evento por conversa e por execução, sem o texto; nunca na primeira busca', async () => {
      await setMeta(db, 'push_active', '1');
      await syncChat(db, client, NOW);
      expect(await pushEvents()).toEqual([]);
      await scenario('google-new-chat');
      await syncChat(db, client, NOW + 300);
      addDmMessages(2);
      await syncChat(db, client, NOW + 600);
      await syncChat(db, client, NOW + 900);
      const events = await pushEvents();
      expect(events).toHaveLength(2);
      expect(events[0]!.kind).toBe('chat_dm');
      expect(events[0]!.dedupe_key).toBe(`dm:${DM_SPACE}/messages/dm-nova`);
      const first = JSON.parse(events[0]!.data_json) as Record<string, unknown>;
      expect(first).toEqual({
        space: 'dm-colega',
        sender: 'Colega Fictício',
        count: 1,
        lastCreateTime: expect.any(Number) as unknown,
        lastMessage: `${DM_SPACE}/messages/dm-nova`,
      });
      expect(events[0]!.data_json).not.toContain('Chegou a nota');
      expect(events[1]!.dedupe_key).toBe(`dm:${DM_SPACE}/messages/extra-1`);
      expect(JSON.parse(events[1]!.data_json)).toMatchObject({ count: 2, lastMessage: `${DM_SPACE}/messages/extra-1` });
      expect(events[1]!.data_json).not.toContain('extra 1');
    });

    it('grupo, SPACE e mensagem do próprio aluno não geram chat_dm', async () => {
      await setMeta(db, 'push_active', '1');
      await syncChat(db, client, NOW);
      const msg = (space: string, name: string, sender: { name: string; displayName?: string }) =>
        mock.state.google.chatCreated.push({ space, message: { name: `${space}/messages/${name}`, sender: { ...sender, type: 'HUMAN' }, text: 'oi', createdAtMs: Date.now() + 1000, thread: { name: 't' } } });
      msg(GROUP_SPACE, 'g1', COLEGA);
      msg(SPACE_SPACE, 's1', COLEGA);
      msg(DM_SPACE, 'minha', { name: SELF_USER });
      await syncChat(db, client, NOW + 300);
      expect(await pushEvents()).toEqual([]);
    });

    it("sem meta.push_active = '1', nenhum evento", async () => {
      await syncChat(db, client, NOW);
      await scenario('google-new-chat');
      await syncChat(db, client, NOW + 300);
      expect(await pushEvents()).toEqual([]);
    });
  });

  it('mensagem nova do próprio aluno ou num SPACE não notifica', async () => {
    await syncChat(db, client, NOW);
    mock.state.google.chatCreated.push({ space: DM_SPACE, message: { name: `${DM_SPACE}/messages/minha`, sender: { name: SELF_USER, type: 'HUMAN' }, text: 'minha', createdAtMs: Date.now() + 1000, thread: { name: 't' } } });
    mock.state.google.chatCreated.push({ space: SPACE_SPACE, message: { name: `${SPACE_SPACE}/messages/nova`, sender: { ...COLEGA, type: 'HUMAN' }, text: 'no espaço', createdAtMs: Date.now() + 1000, thread: { name: 't' } } });
    expect(await syncChat(db, client, NOW + 300)).toBe(0);
  });
});

describe('syncChat com o estado de leitura do Google (add-chat-read-sync §4.4)', () => {
  const readCalls = () => chatRequests().filter((r) => r.endsWith('/spaceReadState'));
  const pushEvents = () => db.all<{ data_json: string }>('SELECT data_json FROM push_events ORDER BY id');
  const chatNotifications = () => db.all<{ body: string }>("SELECT body FROM notifications WHERE kind = 'chat_message' ORDER BY id");
  const unseen = async () => (await chatSpacesQuery(db, MOCK_ACCOUNT.sub)).find((s) => s.id === 'dm-colega')!.unseenCount;

  it('lido no Google até a última mensagem: seen_at = lastReadTime, contagem 0, sem notificação nem evento de push', async () => {
    await setMeta(db, 'push_active', '1');
    await syncChat(db, client, NOW, undefined, { readState: true });
    expect(readCalls()).toEqual([]);
    addDmMessages(1, (NOW + 5) * 1000); // depois de first_synced_at, para o seen_at poder subir
    await scenario('google-chat-read-elsewhere');
    expect(await syncChat(db, client, NOW + 300, undefined, { readState: true })).toBe(0);
    expect(readCalls()).toEqual([`/google/chat/v1/users/me/${DM_SPACE}/spaceReadState`]);
    const readAt = Math.floor(mock.state.google.readStates.get(DM_SPACE)! / 1000);
    expect((await spaceRow(DM_SPACE))!.seen_at).toBe(readAt);
    expect((await spaceRow(DM_SPACE))!.google_read_at).toBe(readAt);
    expect(await unseen()).toBe(0);
    expect(await chatNotifications()).toEqual([]);
    expect(await pushEvents()).toEqual([]);
  });

  it('lido só até a primeira de duas mensagens novas: notificação e evento contam uma', async () => {
    await setMeta(db, 'push_active', '1');
    await syncChat(db, client, NOW, undefined, { readState: true });
    const start = (Math.floor(Date.now() / 1000) + 2) * 1000; // segundo cheio: a leitura cai entre as duas
    addDmMessages(2, start);
    mock.state.google.readStates.set(DM_SPACE, start + 200);
    expect(await syncChat(db, client, NOW + 300, undefined, { readState: true })).toBe(1);
    expect(await chatNotifications()).toEqual([{ body: 'extra 1' }]);
    const events = await pushEvents();
    expect(events).toHaveLength(1);
    expect((JSON.parse(events[0]!.data_json) as { count: number }).count).toBe(1);
    expect(await unseen()).toBe(1);
  });

  it('readState desligado: nenhum GET de estado de leitura, e notifica como hoje', async () => {
    await syncChat(db, client, NOW);
    await scenario('google-new-chat');
    await scenario('google-chat-read-elsewhere');
    expect(await syncChat(db, client, NOW + 300)).toBe(1);
    expect(readCalls()).toEqual([]);
  });

  it('primeira busca, espaço sem atividade e mensagem nova só do aluno: nenhum GET', async () => {
    await syncChat(db, client, NOW, undefined, { readState: true });
    await syncChat(db, client, NOW + 300, undefined, { readState: true });
    mock.state.google.chatCreated.push({ space: DM_SPACE, message: { name: `${DM_SPACE}/messages/minha`, sender: { name: SELF_USER, type: 'HUMAN' }, text: 'minha', createdAtMs: Date.now() + 1000, thread: { name: 't' } } });
    await syncChat(db, client, NOW + 600, undefined, { readState: true });
    expect(listCalls().length).toBeGreaterThan(0);
    expect(readCalls()).toEqual([]);
  });

  it('GET com 500: a sincronização segue, com notificação e evento como hoje', async () => {
    await setMeta(db, 'push_active', '1');
    await syncChat(db, client, NOW, undefined, { readState: true });
    await scenario('google-new-chat');
    await scenario('google-chat-readstate-down');
    expect(await syncChat(db, client, NOW + 300, undefined, { readState: true })).toBe(1);
    expect(readCalls()).toHaveLength(1);
    expect(await pushEvents()).toHaveLength(1);
    expect((await spaceRow(DM_SPACE))!.google_read_at).toBeNull();
  });

  it('SyncAborted e GoogleAuthError do GET sobem', async () => {
    await syncChat(db, client, NOW, undefined, { readState: true });
    await scenario('google-new-chat');
    const real = client.getJson.bind(client);
    const spy = vi.spyOn(client, 'getJson').mockImplementation((service, url, signal) =>
      url.endsWith('/spaceReadState') ? Promise.reject(new SyncAborted()) : real(service, url, signal),
    );
    await expect(syncChat(db, client, NOW + 300, undefined, { readState: true })).rejects.toBeInstanceOf(SyncAborted);
    addDmMessages(1);
    spy.mockImplementation((service, url, signal) => (url.endsWith('/spaceReadState') ? Promise.reject(new GoogleAuthError('reconnect_required')) : real(service, url, signal)));
    await expect(syncChat(db, client, NOW + 600, undefined, { readState: true })).rejects.toBeInstanceOf(GoogleAuthError);
    spy.mockRestore();
  });
});

describe('refreshChatSpace e a consulta da conversa', () => {
  it('busca só aquele espaço, sem mover last_active_at, e devolve as mensagens em ordem crescente com mine', async () => {
    await syncChat(db, client, NOW);
    const before = (await spaceRow(DM_SPACE))!;
    await scenario('google-new-chat');
    mock.state.google.requests.length = 0;
    await refreshChatSpace(db, client, DM_SPACE, NOW + 10);
    expect(listCalls()).toHaveLength(1);
    expect(listCalls()[0]).toContain(`/google/chat/v1/${DM_SPACE}/messages?pageSize=200`);
    const after = (await spaceRow(DM_SPACE))!;
    expect(after.last_active_at).toBe(before.last_active_at);
    expect(after.last_synced_create_time).not.toBe(before.last_synced_create_time);
    const msgs = await chatMessagesQuery(db, DM_SPACE, MOCK_ACCOUNT.sub);
    expect(msgs.map((m) => [m.senderName, m.mine, m.text])).toEqual([
      ['Colega Fictício', false, 'Oi! Vamos revisar a lista amanhã?'],
      ['Aluno Teste', true, 'Pode ser às 10h.'],
      ['Colega Fictício', false, 'Fechado, te vejo na biblioteca.'],
      ['Colega Fictício', false, 'Chegou a nota da prova!'],
    ]);
  });

  it('refresh de grupo e espaço com nome mantém o nome do Google (achado da auditoria G4)', async () => {
    await syncChat(db, client, NOW);
    mock.state.google.chatCreated.push({ space: GROUP_SPACE, message: { name: `${GROUP_SPACE}/messages/nova`, sender: { ...COLEGA, type: 'HUMAN' }, text: 'nova', createdAtMs: Date.now() + 1000, thread: { name: 't' } } });
    await refreshChatSpace(db, client, GROUP_SPACE, NOW + 10);
    await refreshChatSpace(db, client, SPACE_SPACE, NOW + 10);
    expect((await spaceRow(GROUP_SPACE))!.display_name).toBe('Trabalho de ES');
    expect((await spaceRow(SPACE_SPACE))!.display_name).toBe('Monitoria de Cálculo');
    expect(await count(GROUP_SPACE)).toBe(5);
  });

  it('refresh=1 usa api_display_name e os participantes do banco: grupo sem nome na API é renomeado, com nome não', async () => {
    await syncChat(db, client, NOW);
    await db.run("UPDATE chat_spaces SET api_display_name = '' WHERE name = ?", [GROUP_SPACE]);
    await refreshChatSpace(db, client, GROUP_SPACE, NOW + 10);
    expect((await spaceRow(GROUP_SPACE))!.display_name).toBe('Colega Dois, Colega Fictício');
    await db.run("INSERT INTO chat_space_members (space_name, user_id, display_name) VALUES (?, ?, 'Zeca'), (?, ?, 'Aluno Teste')", [GROUP_SPACE, 'users/7', GROUP_SPACE, SELF_USER]);
    await refreshChatSpace(db, client, GROUP_SPACE, NOW + 20);
    expect((await spaceRow(GROUP_SPACE))!.display_name).toBe('Zeca');
    await db.run('UPDATE chat_spaces SET api_display_name = ? WHERE name = ?', ['Trabalho de ES', GROUP_SPACE]);
    await refreshChatSpace(db, client, GROUP_SPACE, NOW + 30);
    expect((await spaceRow(GROUP_SPACE))!.display_name).toBe('Trabalho de ES');
    // DM: participantes guardados vencem os remetentes
    await db.run("INSERT INTO chat_space_members (space_name, user_id, display_name) VALUES (?, ?, 'Colega Renomeado')", [DM_SPACE, COLEGA.name]);
    await refreshChatSpace(db, client, DM_SPACE, NOW + 30);
    expect((await spaceRow(DM_SPACE))!.display_name).toBe('Colega Renomeado');
  });

  it('duas atualizações do mesmo espaço em paralelo são serializadas (sem duplicar nem perder o cursor)', async () => {
    await syncChat(db, client, NOW);
    addDmMessages(3);
    await Promise.all([refreshChatSpace(db, client, DM_SPACE, NOW + 1), refreshChatSpace(db, client, DM_SPACE, NOW + 1)]);
    expect(await count(DM_SPACE)).toBe(6);
    // a segunda rodou depois da primeira: já usou o cursor novo e não trouxe nada de novo
    const calls = listCalls().slice(-2);
    expect(calls[0]).not.toBe(calls[1]);
  });
});

describe('conversationName e toChatMessageInput', () => {
  const senders = [
    { sender_id: 'users/2', sender_name: 'Ana' },
    { sender_id: SELF_USER, sender_name: 'Aluno Teste' },
    { sender_id: 'users/9', sender_name: 'Alguém' },
    { sender_id: 'users/3', sender_name: 'Bruno' },
    { sender_id: 'users/2', sender_name: 'Ana' },
  ];
  const members = [
    { user_id: 'users/5', display_name: 'Zé' },
    { user_id: SELF_USER, display_name: 'Aluno Teste' },
    { user_id: 'users/6', display_name: 'Érica' },
    { user_id: 'users/7', display_name: 'ana' },
    { user_id: 'users/8', display_name: 'Eduardo' },
    { user_id: 'users/9', display_name: 'Érica' },
  ];

  it('passo 1: SPACE e GROUP_CHAT com apiDisplayName não vazio (depois de trim) usam esse valor; DM nunca', () => {
    expect(conversationName('GROUP_CHAT', 'Trabalho', members, senders, SELF_USER)).toBe('Trabalho');
    expect(conversationName('SPACE', 'Monitoria', [], [], SELF_USER)).toBe('Monitoria');
    expect(conversationName('GROUP_CHAT', '   ', members, senders, SELF_USER)).toBe('ana, Eduardo, Érica, Zé');
    expect(conversationName('DIRECT_MESSAGE', 'Nome da API', members, senders, SELF_USER)).toBe('ana, Eduardo, Érica, Zé');
  });

  it('passo 2: nomes distintos dos participantes, sem o aluno, na ordem pt-BR, unidos por ", "', () => {
    // ordem por código de caractere seria "Eduardo, Zé, ana, Érica"
    expect(conversationName('DIRECT_MESSAGE', '', members, senders, SELF_USER)).toBe('ana, Eduardo, Érica, Zé');
    expect(conversationName('GROUP_CHAT', '', members, senders, SELF_USER)).toBe('ana, Eduardo, Érica, Zé');
    expect(conversationName('DIRECT_MESSAGE', '', [{ user_id: SELF_USER, display_name: 'Aluno Teste' }, { user_id: 'users/2', display_name: 'Colega Dois' }], senders, SELF_USER)).toBe('Colega Dois');
  });

  it('passo 3: sem participantes guardados, os remetentes distintos sem o aluno e sem "Alguém"', () => {
    expect(conversationName('DIRECT_MESSAGE', '', [], senders, SELF_USER)).toBe('Ana, Bruno');
    expect(conversationName('GROUP_CHAT', '', [], senders, SELF_USER)).toBe('Ana, Bruno');
  });

  it('passo 4: sem participantes nem remetentes conhecidos, "Conversa"', () => {
    expect(conversationName('DIRECT_MESSAGE', '', [], [], SELF_USER)).toBe('Conversa');
    expect(conversationName('DIRECT_MESSAGE', '', [], [{ sender_id: 'users/9', sender_name: 'Alguém' }, { sender_id: SELF_USER, sender_name: 'Aluno Teste' }], SELF_USER)).toBe('Conversa');
    expect(conversationName('GROUP_CHAT', '', [], [], SELF_USER)).toBe('Conversa');
  });

  it('chatPreviewText: texto, um anexo, três anexos e vazio', () => {
    const one = JSON.stringify([{ contentName: 'a.pdf', contentType: 'application/pdf', source: 'uploaded', resourceName: 'r', driveFileId: null }]);
    const three = JSON.stringify(parseChatAttachments([
      { contentName: 'rascunho.pdf', attachmentDataRef: { resourceName: 'r1' } },
      { contentName: 'b.png', source: 'UPLOADED_CONTENT', attachmentDataRef: { resourceName: 'r2' } },
      { contentName: 'c.xlsx', source: 'DRIVE_FILE', driveDataRef: { driveFileId: 'd' } },
    ]));
    expect(chatPreviewText('Oi', one)).toBe('Oi');
    expect(chatPreviewText('', one)).toBe('Anexo: a.pdf');
    expect(chatPreviewText('  ', three)).toBe('Anexo: rascunho.pdf e mais 2');
    expect(chatPreviewText('', '[]')).toBe('');
    expect(chatPreviewText('', 'lixo')).toBe('');
  });

  it('parseChatAttachments: não array, item que não é objeto e fontes desconhecidas', () => {
    expect(parseChatAttachments(undefined)).toEqual([]);
    expect(parseChatAttachments({})).toEqual([]);
    expect(
      parseChatAttachments([
        null,
        'x',
        { contentName: 'a"b\r\n.txt', contentType: 'Text/Plain; charset=utf-8', attachmentDataRef: { resourceName: 'r' } },
        { contentName: '', source: 'DRIVE_FILE', driveDataRef: { driveFileId: '' } },
        { contentName: 'x', source: 'UPLOADED_CONTENT' },
        { source: 'OUTRA', attachmentDataRef: { resourceName: 'r' } },
      ]),
    ).toEqual([
      { contentName: 'a_b__.txt', contentType: 'text/plain', source: 'uploaded', resourceName: 'r', driveFileId: null },
      { contentName: 'anexo', contentType: 'application/octet-stream', source: 'other', resourceName: null, driveFileId: null },
      { contentName: 'x', contentType: 'application/octet-stream', source: 'other', resourceName: null, driveFileId: null },
      { contentName: 'anexo', contentType: 'application/octet-stream', source: 'other', resourceName: null, driveFileId: null },
    ]);
  });

  it('storedChatAttachments: item que não é objeto no meio vira null e o seguinte mantém o índice de attachments_json (§5.2)', () => {
    const a = { contentName: 'a.pdf', contentType: 'application/pdf', source: 'uploaded', resourceName: 'r1', driveFileId: null };
    const c = { contentName: 'c.png', contentType: 'image/png', source: 'uploaded', resourceName: 'r3', driveFileId: null };
    const json = JSON.stringify([a, 7, c]);
    expect(storedChatAttachments(json)).toEqual([a, null, c]);
    expect(storedChatAttachments(null)).toEqual([]);
    expect(storedChatAttachments('lixo')).toEqual([]);
    expect(storedChatAttachments('{}')).toEqual([]);
    const row = { name: 'spaces/x/messages/m', sender_id: 'users/1', sender_name: 'Ana', text: '', create_time: 0, thread_name: null, attachments_json: json };
    expect(toChatMessage(row, '1').attachments.map((x) => [x.index, x.name])).toEqual([
      [0, 'a.pdf'],
      [2, 'c.png'],
    ]);
    expect(chatPreviewText('', json)).toBe('Anexo: a.pdf e mais 1');
  });

  it('formato inesperado vira GoogleParseError chat', () => {
    expect(() => toChatMessageInput(DM_SPACE, { name: 'x', createTime: 'nada', sender: { name: 'users/1' } })).toThrow('parse_google_chat');
    expect(() => toChatMessageInput(DM_SPACE, { createTime: '2026-01-01T00:00:00Z', sender: { name: 'users/1' } })).toThrow('parse_google_chat');
  });
});

describe('anexos do Chat: upload, criação e download (add-chat-mail-attachments §5.4 a §5.6)', () => {
  const BIG = 20 * 1024 * 1024 + 5;
  const bytesOf = (n: number) => {
    const b = new Uint8Array(n);
    for (let i = 0; i < n; i++) b[i] = (i * 31 + 7) % 256;
    return b;
  };
  /** Stream com pedaços de tamanhos irregulares (um pedaço atravessa o fim de cada bloco). */
  const streamOf = (bytes: Uint8Array, piece = 3_000_001) =>
    new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < bytes.length; i += piece) c.enqueue(bytes.slice(i, i + piece));
        c.close();
      },
    });
  const upload = (bytes: Uint8Array, length = bytes.length, source = streamOf(bytes)) =>
    uploadChatAttachment(client, GROUP_SPACE, { filename: 'grande.bin', contentType: 'application/octet-stream', length, source });

  it('20 MiB + 5 bytes sobem em 3 blocos e o mock guarda os bytes exatos', async () => {
    const bytes = bytesOf(BIG);
    const ref = await upload(bytes);
    expect(ref).toEqual({ resourceName: 'mock-upload-1', attachmentUploadToken: 'mock-token-1' });
    expect(mock.state.counters.chatUploadChunks).toBe(3);
    const stored = mock.state.google.chatUploads.get('mock-upload-1')!;
    expect(stored.bytes.length).toBe(BIG);
    expect(Buffer.from(stored.bytes).equals(Buffer.from(bytes))).toBe(true);
    expect(stored).toMatchObject({ filename: 'grande.bin', contentType: 'application/octet-stream' });
    expect(mock.state.google.chatUploadSessions.get('up-1')!.space).toBe('grupo-es');
  });

  it('comprimento menor ou maior que o declarado lança AttachmentLengthMismatch sem concluir o upload', async () => {
    const bytes = bytesOf(10);
    expect(await upload(bytes.slice(0, 5), 10).catch((e: unknown) => e)).toBeInstanceOf(AttachmentLengthMismatch);
    expect(await upload(bytesOf(15), 10).catch((e: unknown) => e)).toBeInstanceOf(AttachmentLengthMismatch);
    // o excedente chega num pedaço separado, depois do último bloco já completo
    const extra = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(bytes);
        c.enqueue(new Uint8Array([1]));
        c.close();
      },
    });
    const err = await upload(bytes, 10, extra).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AttachmentLengthMismatch);
    expect((err as Error).message).toBe('attachment_length_mismatch');
    expect(mock.state.google.chatUploads.size).toBe(0);
  });

  it('erro da leitura do source é relançado sem troca de classe e o bloco em montagem não é enviado', async () => {
    class Leitura extends Error {}
    const source = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array(3));
        c.error(new Leitura('x'));
      },
    });
    expect(await upload(new Uint8Array(0), 10, source).catch((e: unknown) => e)).toBeInstanceOf(Leitura);
    expect(mock.state.counters.chatUploadChunks).toBe(0);
  });

  it('createChatMessage: texto sem anexo, texto com anexo e anexo sem texto', async () => {
    const ref = await upload(bytesOf(4));
    const bodies = () => mock.state.google.chatCreated.map((c) => ({ text: c.message.text, attachment: c.message.attachment?.length ?? 0 }));
    await createChatMessage(client, GROUP_SPACE, { text: 'Oi', attachment: null }, 'r-1');
    await createChatMessage(client, GROUP_SPACE, { text: 'Com anexo', attachment: ref }, 'r-2');
    const only = await createChatMessage(client, GROUP_SPACE, { text: '  ', attachment: ref }, 'r-3');
    expect(bodies()).toEqual([
      { text: 'Oi', attachment: 0 },
      { text: 'Com anexo', attachment: 1 },
      { text: '', attachment: 1 },
    ]);
    expect(only).toMatchObject({ text: '', attachment: [{ contentName: 'grande.bin', attachmentDataRef: { resourceName: ref.resourceName } }] });
  });

  it('createChatMessage manda exatamente os corpos da tabela de §5.5', async () => {
    const sent: unknown[] = [];
    const fake = { endpoints: googleEndpoints('http://g.test'), postJson: (_s: string, _u: string, body: unknown) => (sent.push(body), Promise.resolve({})) } as unknown as GoogleClient;
    const ref = { resourceName: 'r' };
    await createChatMessage(fake, GROUP_SPACE, { text: 'a', attachment: null }, 'x');
    await createChatMessage(fake, GROUP_SPACE, { text: 'a', attachment: ref }, 'x');
    await createChatMessage(fake, GROUP_SPACE, { text: ' ', attachment: ref }, 'x');
    expect(sent).toEqual([{ text: 'a' }, { text: 'a', attachment: [{ attachmentDataRef: ref }] }, { attachment: [{ attachmentDataRef: ref }] }]);
  });

  it('openChatMedia de 20 MiB + 5 bytes entrega os bytes exatos em 3 faixas e foto.png em 1', async () => {
    const bytes = bytesOf(BIG);
    const ref = await upload(bytes);
    const read = async (stream: ReadableStream<Uint8Array>) => {
      const parts: Uint8Array[] = [];
      const reader = stream.getReader();
      for (let r = await reader.read(); !r.done; r = await reader.read()) parts.push(r.value);
      return Buffer.concat(parts);
    };
    const media = await openChatMedia(client, ref.resourceName!);
    expect(media.total).toBe(BIG);
    expect((await read(media.stream)).equals(Buffer.from(bytes))).toBe(true);
    expect(mock.state.counters.chatMediaCalls).toBe(3);
    const ranges = mock.state.google.requests.filter((r) => r.startsWith('/google/chat/v1/media/'));
    expect(ranges).toHaveLength(3);

    const png = await openChatMedia(client, 'mock-media-g4-png');
    expect(png.total).toBe(68);
    expect((await read(png.stream)).length).toBe(68);
    expect(mock.state.counters.chatMediaCalls).toBe(4);
    expect(CHAT_CHUNK_BYTES).toBe(8_388_608);
  });

  it('openChatMedia: cancelar o stream impede as faixas seguintes', async () => {
    const ref = await upload(bytesOf(BIG));
    const media = await openChatMedia(client, ref.resourceName!);
    const reader = media.stream.getReader();
    expect((await reader.read()).value!.length).toBe(CHAT_CHUNK_BYTES);
    await reader.cancel();
    await new Promise((r) => setTimeout(r, 50));
    expect(mock.state.counters.chatMediaCalls).toBeLessThanOrEqual(2);
  });
});

describe('anexos do Chat: ramos de erro com um GoogleClient falso', () => {
  const src = (n: number) =>
    new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array(n));
        c.close();
      },
    });
  const fakeUploader = (results: unknown[]) =>
    ({
      endpoints: googleEndpoints('http://g.test'),
      startResumableUpload: () => Promise.resolve('http://g.test/s'),
      uploadChunk: () => Promise.resolve(results.shift()),
    }) as unknown as GoogleClient;
  const up = (client: GoogleClient, n: number) => uploadChatAttachment(client, GROUP_SPACE, { filename: 'a.bin', contentType: 'application/octet-stream', length: n, source: src(n) }).catch((e: unknown) => e);

  it('done antes do último bloco ou done: false no último: unexpected_status 200', async () => {
    const early = (await up(fakeUploader([{ done: true, json: {} }]), CHAT_CHUNK_BYTES + 1)) as GoogleApiError;
    expect(early).toBeInstanceOf(GoogleApiError);
    expect([early.code, early.status]).toEqual(['unexpected_status', 200]);
    const late = (await up(fakeUploader([{ done: false }]), 3)) as GoogleApiError;
    expect([late.code, late.status]).toEqual(['unexpected_status', 200]);
  });

  it('resposta final sem attachmentDataRef ou sem campos string: GoogleParseError chat; só os campos string voltam', async () => {
    expect(await up(fakeUploader([{ done: true, json: {} }]), 3)).toBeInstanceOf(GoogleParseError);
    expect(await up(fakeUploader([{ done: true, json: { attachmentDataRef: { resourceName: 1 } } }]), 3)).toBeInstanceOf(GoogleParseError);
    expect(await up(fakeUploader([{ done: true, json: { attachmentDataRef: { attachmentUploadToken: 't', resourceName: 2 } } }]), 3)).toEqual({ attachmentUploadToken: 't' });
  });

  it('erro no upload cancela o resto do corpo', async () => {
    const cancel = vi.fn();
    const source = new ReadableStream<Uint8Array>({ pull: (c) => c.enqueue(new Uint8Array(1)), cancel });
    const client = { endpoints: googleEndpoints('http://g.test'), startResumableUpload: () => Promise.resolve('x'), uploadChunk: () => Promise.reject(new GoogleApiError('server_error', 503)) } as unknown as GoogleClient;
    await uploadChatAttachment(client, GROUP_SPACE, { filename: 'a', contentType: 'a/b', length: 1, source }).catch(() => undefined);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  const fakeRanges = (results: { status: 200 | 206; bytes: Uint8Array; total: number }[]) =>
    ({ endpoints: googleEndpoints('http://g.test'), getRange: () => Promise.resolve(results.shift()) }) as unknown as GoogleClient;
  const readAll = async (stream: ReadableStream<Uint8Array>) => {
    const reader = stream.getReader();
    for (let r = await reader.read(); !r.done; r = await reader.read());
  };

  it('primeira faixa 206 com tamanho errado: unexpected_status 206', async () => {
    const err = (await openChatMedia(fakeRanges([{ status: 206, bytes: new Uint8Array(5), total: 10 }]), 'r').catch((e: unknown) => e)) as GoogleApiError;
    expect([err.code, err.status]).toEqual(['unexpected_status', 206]);
  });

  it('faixa seguinte com 200, com total diferente ou com tamanho errado falha o stream', async () => {
    const total = CHAT_CHUNK_BYTES + 10;
    const first = () => ({ status: 206 as const, bytes: new Uint8Array(CHAT_CHUNK_BYTES), total });
    for (const [next, status] of [
      [{ status: 200 as const, bytes: new Uint8Array(10), total: 10 }, 200],
      [{ status: 206 as const, bytes: new Uint8Array(10), total: total + 1 }, 206],
      [{ status: 206 as const, bytes: new Uint8Array(9), total }, 206],
    ] as const) {
      const media = await openChatMedia(fakeRanges([first(), next]), 'r');
      const err = (await readAll(media.stream).catch((e: unknown) => e)) as GoogleApiError;
      expect(err).toBeInstanceOf(GoogleApiError);
      expect([err.code, err.status]).toEqual(['unexpected_status', status]);
    }
  });

  it('primeira faixa 200: entrega os bytes e fecha', async () => {
    const media = await openChatMedia(fakeRanges([{ status: 200, bytes: new Uint8Array([1, 2]), total: 2 }]), 'spaces/x/a b');
    expect(media.total).toBe(2);
    await readAll(media.stream);
  });
});
