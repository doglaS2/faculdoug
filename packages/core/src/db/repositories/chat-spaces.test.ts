import { beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../../apps/server/src/db-node';
import { runMigrations } from '../migrations';
import { getChatSpace, insertChatSpace, setChatSpaceCursor, upsertChatSpaces } from './chat-spaces';

let db: NodeDb;
beforeEach(async () => {
  db = openNodeDb(':memory:');
  await runMigrations(db);
});

describe('insertChatSpace (add-chat-search §3.2)', () => {
  it('cria a linha com api_display_name vazio, first_synced_at = now e cursores nulos', async () => {
    await insertChatSpace(db, { name: 'spaces/dm-nova', type: 'DIRECT_MESSAGE', displayName: 'Colega Novo Exemplo' }, 50);
    expect(await getChatSpace(db, 'spaces/dm-nova')).toEqual({
      name: 'spaces/dm-nova',
      space_type: 'DIRECT_MESSAGE',
      display_name: 'Colega Novo Exemplo',
      last_active_at: null,
      last_synced_create_time: null,
      seen_at: null,
      first_synced_at: 50,
      api_display_name: '',
      members_synced_at: null,
      google_read_at: null,
    });
  });

  it('não altera uma linha que já existe nem apaga outras conversas', async () => {
    await upsertChatSpaces(
      db,
      [
        { name: 'spaces/dm', type: 'DIRECT_MESSAGE', displayName: '' },
        { name: 'spaces/grupo', type: 'GROUP_CHAT', displayName: 'Trabalho de ES' },
      ],
      1,
    );
    await setChatSpaceCursor(db, 'spaces/dm', { lastSyncedCreateTime: '2026-01-01T00:00:00Z', lastActiveAt: 10 });
    const before = await getChatSpace(db, 'spaces/dm');
    await insertChatSpace(db, { name: 'spaces/dm', type: 'DIRECT_MESSAGE', displayName: 'Outro nome' }, 99);
    expect(await getChatSpace(db, 'spaces/dm')).toEqual(before);
    expect(await getChatSpace(db, 'spaces/grupo')).toMatchObject({ display_name: 'Trabalho de ES' });
  });
});
