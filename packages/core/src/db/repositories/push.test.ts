import { beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../../apps/server/src/db-node';
import { runMigrations } from '../migrations';
import { getMeta, setMeta } from './meta';
import {
  DEFAULT_PUSH_PREFS,
  getPushActive,
  getPushPrefs,
  hasPushMark,
  insertPushEvent,
  insertPushMark,
  isValidPushPrefs,
  markPushEventsHandled,
  pendingPushEvents,
  prunePushTables,
  setPushActive,
  setPushPrefs,
} from './push';

const DAY = 86400;
let db: NodeDb;
beforeEach(async () => {
  db = openNodeDb(':memory:');
  await runMigrations(db);
});

const ev = (key: string, at = 100, kind: 'new_activity' | 'grade' | 'chat_dm' = 'grade') => ({ kind, dedupe_key: key, data_json: '{}', created_at: at });

describe('push_events', () => {
  it('deduplica pela chave e lista os pendentes por tipo, na ordem de inserção', async () => {
    expect(await insertPushEvent(db, ev('grade:m:1:100'))).toBe(true);
    expect(await insertPushEvent(db, ev('grade:m:1:100'))).toBe(false);
    await insertPushEvent(db, ev('grade:m:2:100'));
    await insertPushEvent(db, ev('new:9', 100, 'new_activity'));
    const pending = await pendingPushEvents(db, 'grade');
    expect(pending.map((e) => e.dedupe_key)).toEqual(['grade:m:1:100', 'grade:m:2:100']);
    expect(pending[0]).toMatchObject({ kind: 'grade', handled_at: null, data_json: '{}', created_at: 100 });
  });

  it('marca como tratados só os ids passados', async () => {
    await insertPushEvent(db, ev('a'));
    await insertPushEvent(db, ev('b'));
    const [a] = await pendingPushEvents(db, 'grade');
    await markPushEventsHandled(db, [a!.id], 200);
    expect((await pendingPushEvents(db, 'grade')).map((e) => e.dedupe_key)).toEqual(['b']);
    await markPushEventsHandled(db, [], 200);
    expect(await pendingPushEvents(db, 'grade')).toHaveLength(1);
  });

  it('recusa tipo fora da lista', async () => {
    await expect(insertPushEvent(db, { ...ev('x'), kind: 'outro' as 'grade' })).rejects.toThrow();
  });
});

describe('push_marks', () => {
  it('insertPushMark devolve false na repetição', async () => {
    expect(await insertPushMark(db, 'resumo:2026-12-17', 100)).toBe(true);
    expect(await insertPushMark(db, 'resumo:2026-12-17', 200)).toBe(false);
    expect(await hasPushMark(db, 'resumo:2026-12-17')).toBe(true);
    expect(await hasPushMark(db, 'resumo:2026-12-18')).toBe(false);
  });
});

describe('prunePushTables', () => {
  it('apaga eventos tratados e marcas com mais de 30 dias, menos as marcas cx: e cxs:', async () => {
    const now = 100 * DAY;
    await insertPushEvent(db, ev('velho-tratado', now - 40 * DAY));
    await insertPushEvent(db, ev('novo-tratado', now - DAY));
    await insertPushEvent(db, ev('velho-pendente', now - 40 * DAY));
    const rows = await pendingPushEvents(db, 'grade');
    await markPushEventsHandled(db, [rows[0]!.id], now - 31 * DAY);
    await markPushEventsHandled(db, [rows[1]!.id], now - DAY);
    await insertPushMark(db, 'resumo:velho', now - 31 * DAY);
    await insertPushMark(db, 'resumo:novo', now - DAY);
    await insertPushMark(db, 'cx:google:auth:2026-01-01', now - 60 * DAY);
    await insertPushMark(db, 'cxs:google:auth', now - 60 * DAY);

    await prunePushTables(db, now);

    expect((await db.all<{ dedupe_key: string }>('SELECT dedupe_key FROM push_events ORDER BY id')).map((r) => r.dedupe_key)).toEqual([
      'novo-tratado',
      'velho-pendente',
    ]);
    expect((await db.all<{ key: string }>('SELECT key FROM push_marks ORDER BY key')).map((r) => r.key)).toEqual([
      'cx:google:auth:2026-01-01',
      'cxs:google:auth',
      'resumo:novo',
    ]);
  });
});

describe('push_active', () => {
  it('vem desligado e liga sem apagar nada', async () => {
    expect(await getPushActive(db)).toBe(false);
    await insertPushEvent(db, ev('a'));
    await setPushActive(db, true);
    expect(await getPushActive(db)).toBe(true);
    expect(await getMeta(db, 'push_active')).toBe('1');
    expect(await pendingPushEvents(db, 'grade')).toHaveLength(1);
  });

  it("setPushActive(false) grava '0' e apaga os eventos pendentes e as marcas cx: e cxs:", async () => {
    await setPushActive(db, true);
    await insertPushEvent(db, ev('pendente'));
    await insertPushEvent(db, ev('tratado'));
    const rows = await pendingPushEvents(db, 'grade');
    await markPushEventsHandled(db, [rows[1]!.id], 150);
    await insertPushMark(db, 'cx:moodle:auth:2026-12-17', 100);
    await insertPushMark(db, 'cxs:moodle:auth', 100);
    await insertPushMark(db, 'resumo:2026-12-17', 100);
    await insertPushMark(db, 'p24:1:100', 100);

    await setPushActive(db, false);

    expect(await getMeta(db, 'push_active')).toBe('0');
    expect(await getPushActive(db)).toBe(false);
    expect((await db.all<{ dedupe_key: string }>('SELECT dedupe_key FROM push_events')).map((r) => r.dedupe_key)).toEqual(['tratado']);
    expect((await db.all<{ key: string }>('SELECT key FROM push_marks ORDER BY key')).map((r) => r.key)).toEqual(['p24:1:100', 'resumo:2026-12-17']);
  });
});

describe('push_prefs', () => {
  it('ausente vale o padrão: tudo ligado, sem trecho, silêncio desligado 22:00–07:00', async () => {
    expect(await getPushPrefs(db)).toEqual(DEFAULT_PUSH_PREFS);
    expect(DEFAULT_PUSH_PREFS).toEqual({
      types: { deadline: true, new_activity: true, grade: true, library: true, chat_dm: true, morning: true, connection: true },
      chatExcerpt: false,
      quiet: { enabled: false, start: '22:00', end: '07:00' },
    });
  });

  it('grava e lê de volta', async () => {
    const prefs = { ...DEFAULT_PUSH_PREFS, types: { ...DEFAULT_PUSH_PREFS.types, grade: false }, quiet: { enabled: true, start: '23:00', end: '06:00' } };
    await setPushPrefs(db, prefs);
    expect(await getPushPrefs(db)).toEqual(prefs);
  });

  it.each([
    ['JSON quebrado', '{'],
    ['tipo faltando', JSON.stringify({ ...DEFAULT_PUSH_PREFS, types: { deadline: true } })],
    ['início igual ao fim', JSON.stringify({ ...DEFAULT_PUSH_PREFS, quiet: { enabled: true, start: '22:00', end: '22:00' } })],
    ['passo de 15 min', JSON.stringify({ ...DEFAULT_PUSH_PREFS, quiet: { enabled: true, start: '22:15', end: '07:00' } })],
    ['hora 24', JSON.stringify({ ...DEFAULT_PUSH_PREFS, quiet: { enabled: true, start: '24:00', end: '07:00' } })],
    ['trecho não booleano', JSON.stringify({ ...DEFAULT_PUSH_PREFS, chatExcerpt: 'sim' })],
    ['chave a mais', JSON.stringify({ ...DEFAULT_PUSH_PREFS, extra: 1 })],
  ])('preferência inválida (%s) volta ao padrão', async (_, raw) => {
    await setMeta(db, 'push_prefs', raw);
    expect(await getPushPrefs(db)).toEqual(DEFAULT_PUSH_PREFS);
  });

  it('isValidPushPrefs aceita janela que passa da meia-noite e recusa a igual', () => {
    expect(isValidPushPrefs({ ...DEFAULT_PUSH_PREFS, quiet: { enabled: false, start: '23:30', end: '00:00' } })).toBe(true);
    expect(isValidPushPrefs({ ...DEFAULT_PUSH_PREFS, quiet: { enabled: false, start: '00:00', end: '00:00' } })).toBe(false);
    expect(isValidPushPrefs(null)).toBe(false);
  });

  it('setPushPrefs recusa preferência inválida sem gravar', async () => {
    await expect(setPushPrefs(db, { ...DEFAULT_PUSH_PREFS, quiet: { enabled: true, start: '07:00', end: '07:00' } })).rejects.toThrow();
    expect(await getMeta(db, 'push_prefs')).toBeNull();
  });
});
