import { beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../../apps/server/src/db-node';
import { runMigrations } from '../migrations';
import {
  cachedPhotos,
  findLocalDirectMessage,
  googlePerson,
  listChatSpaceMembers,
  photoCandidates,
  replaceChatSpaceMembers,
  spacesNeedingMembers,
  upsertGooglePerson,
} from './chat-people';
import { getChatSpace, upsertChatSpaces } from './chat-spaces';
import { listDirectoryEmails, upsertDirectoryEmail } from './directory';
import { deleteGoogleData } from './google-events';

let db: NodeDb;
beforeEach(async () => {
  db = openNodeDb(':memory:');
  await runMigrations(db);
});

const setActive = (name: string, at: number | null) => db.run('UPDATE chat_spaces SET last_active_at = ? WHERE name = ?', [at, name]);

describe('upsertChatSpaces (improve-chat-people §3)', () => {
  it('grava api_display_name com o displayName da lista a cada sincronização, vazio inclusive', async () => {
    await upsertChatSpaces(
      db,
      [
        { name: 'spaces/dm', type: 'DIRECT_MESSAGE', displayName: '' },
        { name: 'spaces/grupo', type: 'GROUP_CHAT', displayName: 'Trabalho de ES' },
      ],
      1,
    );
    expect(await getChatSpace(db, 'spaces/dm')).toMatchObject({ display_name: 'Conversa', api_display_name: '', members_synced_at: null });
    expect(await getChatSpace(db, 'spaces/grupo')).toMatchObject({ display_name: 'Trabalho de ES', api_display_name: 'Trabalho de ES' });
    // o grupo perdeu o nome na API: api_display_name volta a vazio e o nome guardado fica
    await upsertChatSpaces(db, [{ name: 'spaces/grupo', type: 'GROUP_CHAT', displayName: '' }], 2);
    expect(await getChatSpace(db, 'spaces/grupo')).toMatchObject({ display_name: 'Trabalho de ES', api_display_name: '' });
    await upsertChatSpaces(db, [{ name: 'spaces/grupo', type: 'GROUP_CHAT', displayName: 'Novo nome' }], 3);
    expect(await getChatSpace(db, 'spaces/grupo')).toMatchObject({ display_name: 'Novo nome', api_display_name: 'Novo nome' });
  });
});

describe('participantes e pessoas (improve-chat-people §3 e §6)', () => {
  beforeEach(async () => {
    await upsertChatSpaces(
      db,
      [
        { name: 'spaces/dm', type: 'DIRECT_MESSAGE', displayName: '' },
        { name: 'spaces/dm2', type: 'DIRECT_MESSAGE', displayName: '' },
        { name: 'spaces/grupo-sem-nome', type: 'GROUP_CHAT', displayName: '' },
        { name: 'spaces/grupo', type: 'GROUP_CHAT', displayName: 'Trabalho de ES' },
        { name: 'spaces/espaco', type: 'SPACE', displayName: 'Monitoria' },
      ],
      1,
    );
  });

  it('spacesNeedingMembers: DMs e grupos sem nome nunca lidos, ou com lastActiveTime depois da última leitura', async () => {
    expect(await spacesNeedingMembers(db)).toEqual(['spaces/dm', 'spaces/dm2', 'spaces/grupo-sem-nome']);
    await setActive('spaces/dm', 100);
    await replaceChatSpaceMembers(db, 'spaces/dm', [{ user_id: 'users/1', display_name: 'Aluno Teste' }]);
    await replaceChatSpaceMembers(db, 'spaces/dm2', []);
    expect(await getChatSpace(db, 'spaces/dm')).toMatchObject({ members_synced_at: 100 });
    // sem last_active_at, grava 0
    expect(await getChatSpace(db, 'spaces/dm2')).toMatchObject({ members_synced_at: 0 });
    expect(await spacesNeedingMembers(db)).toEqual(['spaces/grupo-sem-nome']);
    await setActive('spaces/dm', 100);
    expect(await spacesNeedingMembers(db)).toEqual(['spaces/grupo-sem-nome']);
    await setActive('spaces/dm', 101);
    expect(await spacesNeedingMembers(db)).toEqual(['spaces/dm', 'spaces/grupo-sem-nome']);
  });

  it('replaceChatSpaceMembers troca os participantes do espaço; listChatSpaceMembers lê por espaço', async () => {
    await replaceChatSpaceMembers(db, 'spaces/dm', [
      { user_id: 'users/1', display_name: 'Aluno Teste' },
      { user_id: 'users/2', display_name: 'Colega Dois' },
    ]);
    await replaceChatSpaceMembers(db, 'spaces/dm2', [{ user_id: 'users/3', display_name: 'Outro' }]);
    await replaceChatSpaceMembers(db, 'spaces/dm', [{ user_id: 'users/4', display_name: 'Colega Novo' }]);
    expect(await listChatSpaceMembers(db, 'spaces/dm')).toEqual([{ user_id: 'users/4', display_name: 'Colega Novo' }]);
    expect(await listChatSpaceMembers(db, 'spaces/dm2')).toEqual([{ user_id: 'users/3', display_name: 'Outro' }]);
  });

  it('photoCandidates: distintos, sem o aluno, sem linha ou com fetched_at velho, por maior last_active_at e com limite', async () => {
    await setActive('spaces/dm', 300);
    await setActive('spaces/dm2', 100);
    await setActive('spaces/grupo-sem-nome', 200);
    await replaceChatSpaceMembers(db, 'spaces/dm', [
      { user_id: 'users/self', display_name: 'Aluno Teste' },
      { user_id: 'users/a', display_name: 'A' },
    ]);
    await replaceChatSpaceMembers(db, 'spaces/dm2', [
      { user_id: 'users/self', display_name: 'Aluno Teste' },
      { user_id: 'users/b', display_name: 'B' },
      { user_id: 'users/a', display_name: 'A' },
    ]);
    await replaceChatSpaceMembers(db, 'spaces/grupo-sem-nome', [
      { user_id: 'users/c', display_name: 'C' },
      { user_id: 'users/d', display_name: 'D' },
    ]);
    const NOW = 10_000_000;
    const week = 7 * 86400;
    expect(await photoCandidates(db, 'users/self', NOW, 30)).toEqual(['users/a', 'users/c', 'users/d', 'users/b']);
    expect(await photoCandidates(db, 'users/self', NOW, 2)).toEqual(['users/a', 'users/c']);
    await upsertGooglePerson(db, { userId: 'users/a', status: 'photo', dataUrl: 'data:image/png;base64,AA==', fetchedAt: NOW - week + 1 });
    await upsertGooglePerson(db, { userId: 'users/c', status: 'none', dataUrl: null, fetchedAt: NOW - week - 1 });
    expect(await photoCandidates(db, 'users/self', NOW, 30)).toEqual(['users/c', 'users/d', 'users/b']);
  });

  it('upsertGooglePerson grava e substitui; data URL só com photo', async () => {
    await upsertGooglePerson(db, { userId: 'users/a', status: 'photo', dataUrl: 'data:image/png;base64,AA==', fetchedAt: 1 });
    expect(await googlePerson(db, 'users/a')).toEqual({ user_id: 'users/a', photo_status: 'photo', photo_data_url: 'data:image/png;base64,AA==', fetched_at: 1 });
    await upsertGooglePerson(db, { userId: 'users/a', status: 'default', dataUrl: 'data:image/png;base64,AA==', fetchedAt: 2 });
    expect(await googlePerson(db, 'users/a')).toEqual({ user_id: 'users/a', photo_status: 'default', photo_data_url: null, fetched_at: 2 });
  });

  it('deleteGoogleData apaga google_people, google_directory_emails e, por cascata, chat_space_members', async () => {
    await replaceChatSpaceMembers(db, 'spaces/dm', [{ user_id: 'users/2', display_name: 'Colega Dois' }]);
    await upsertGooglePerson(db, { userId: 'users/2', status: 'photo', dataUrl: 'data:image/png;base64,AA==', fetchedAt: 1 });
    await upsertDirectoryEmail(db, { nameKey: 'DOCENTE FICTICIA DOIS', status: 'found', email: 'docente.ficticia.dois@unipampa.edu.br', fetchedAt: 1 });
    await db.transaction((tx) => deleteGoogleData(tx));
    expect(await listDirectoryEmails(db)).toEqual([]);
    expect(await db.all('SELECT * FROM google_people')).toEqual([]);
    expect(await db.all('SELECT * FROM chat_space_members')).toEqual([]);
    expect(await db.all('SELECT * FROM chat_spaces')).toEqual([]);
  });
});

describe('findLocalDirectMessage e cachedPhotos (add-chat-search §3.2)', () => {
  const SELF = 'users/1';
  beforeEach(async () => {
    await upsertChatSpaces(
      db,
      [
        { name: 'spaces/b-dm', type: 'DIRECT_MESSAGE', displayName: '' },
        { name: 'spaces/a-dm', type: 'DIRECT_MESSAGE', displayName: '' },
        { name: 'spaces/grupo', type: 'GROUP_CHAT', displayName: '' },
        { name: 'spaces/dm-tres', type: 'DIRECT_MESSAGE', displayName: '' },
      ],
      1,
    );
    await replaceChatSpaceMembers(db, 'spaces/b-dm', [
      { user_id: SELF, display_name: 'Aluno' },
      { user_id: 'users/7', display_name: 'Sete' },
    ]);
    await replaceChatSpaceMembers(db, 'spaces/a-dm', [{ user_id: 'users/7', display_name: 'Sete' }]);
    await replaceChatSpaceMembers(db, 'spaces/grupo', [
      { user_id: SELF, display_name: 'Aluno' },
      { user_id: 'users/8', display_name: 'Oito' },
    ]);
    await replaceChatSpaceMembers(db, 'spaces/dm-tres', [
      { user_id: SELF, display_name: 'Aluno' },
      { user_id: 'users/9', display_name: 'Nove' },
      { user_id: 'users/10', display_name: 'Dez' },
    ]);
  });

  it('acha a DM com 1 outro participante e, com mais de uma, a de menor name', async () => {
    expect(await findLocalDirectMessage(db, 'users/7', SELF)).toBe('spaces/a-dm');
  });

  it('ignora grupo, DM com 2 outros participantes e o próprio aluno', async () => {
    expect(await findLocalDirectMessage(db, 'users/8', SELF)).toBeNull();
    expect(await findLocalDirectMessage(db, 'users/9', SELF)).toBeNull();
    // o próprio aluno não conta como participante: a DM aluno + 7 tem 1 outro
    await db.run('DELETE FROM chat_space_members WHERE space_name = ?', ['spaces/a-dm']);
    expect(await findLocalDirectMessage(db, 'users/7', SELF)).toBe('spaces/b-dm');
    expect(await findLocalDirectMessage(db, 'users/404', SELF)).toBeNull();
  });

  it('cachedPhotos devolve só photo_status = photo dos ids pedidos', async () => {
    await upsertGooglePerson(db, { userId: 'users/7', status: 'photo', dataUrl: 'data:image/png;base64,AAAA', fetchedAt: 1 });
    await upsertGooglePerson(db, { userId: 'users/8', status: 'default', dataUrl: null, fetchedAt: 1 });
    await upsertGooglePerson(db, { userId: 'users/9', status: 'photo', dataUrl: 'data:image/png;base64,BBBB', fetchedAt: 1 });
    const map = await cachedPhotos(db, ['users/7', 'users/8', 'users/404']);
    expect([...map.entries()]).toEqual([['users/7', 'data:image/png;base64,AAAA']]);
  });

  it('cachedPhotos com lista vazia não consulta o banco', async () => {
    const calls: string[] = [];
    const spy = { all: async (sql: string) => (calls.push(sql), []), get: async () => undefined, run: async () => ({ changes: 0 }) };
    expect((await cachedPhotos(spy as never, [])).size).toBe(0);
    expect(calls).toEqual([]);
  });
});
