import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openNodeDb } from '../../../../apps/server/src/db-node';
import { createLock } from './adapter';
import { getSchemaVersion, MIGRATIONS, runMigrations } from './migrations';
import { academicSyncedAt, listAcademicComponents, listAcademicTotals, replaceAcademicComponents } from './repositories/academic';
import { getMeta, setMeta } from './repositories/meta';

describe('migrations', () => {
  it('aplica M1 a M16 e grava schema_version = 16', async () => {
    const db = openNodeDb(':memory:');
    expect(await getSchemaVersion(db)).toBe(0);
    expect(await runMigrations(db)).toBe(16);
    expect(MIGRATIONS).toHaveLength(16);
    expect(await getMeta(db, 'schema_version')).toBe('16');
    const tables = await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name");
    expect(tables.map((t) => t.name)).toEqual(expect.arrayContaining(['meta', 'sync_runs', 'courses', 'sections', 'activities', 'deadlines', 'assignment_status', 'notifications', 'guri_classes', 'guri_attendance', 'course_links', 'hour_groups', 'hour_requests', 'notes', 'ru_meals']));
    db.close();
  });

  it('rodar de novo não reaplica', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db);
    await db.run("INSERT INTO sync_runs (source, started_at) VALUES ('moodle', 1)");
    expect(await runMigrations(db)).toBe(16);
    expect(await db.all('SELECT * FROM sync_runs')).toHaveLength(1);
    db.close();
  });

  it('aplica só as pendentes e reverte migration com erro', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db);
    const extra = [...MIGRATIONS, 'CREATE TABLE x (a INTEGER);\nCREATE TABLE x (a INTEGER);'];
    await expect(runMigrations(db, extra)).rejects.toThrow();
    expect(await getSchemaVersion(db)).toBe(16);
    expect(await db.get("SELECT name FROM sqlite_master WHERE name = 'x'")).toBeUndefined();
    db.close();
  });

  it('M1 sozinha num banco da Fase 0 é atualizada até M12 sem perder dados', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db, MIGRATIONS.slice(0, 1));
    await db.run("INSERT INTO meta (key, value) VALUES ('username', '0000000000')");
    expect(await runMigrations(db)).toBe(16);
    expect(await getMeta(db, 'username')).toBe('0000000000');
    db.close();
  });

  it('aplica o CHECK de sync_runs.source', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db);
    await expect(db.run("INSERT INTO sync_runs (source, started_at) VALUES ('outro', 1)")).rejects.toThrow();
    db.close();
  });

  it('M4: CHECK de texto e cor em notes, e excluir a cadeira zera course_id', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db);
    await db.run("INSERT INTO courses (id, shortname, fullname, view_url, updated_at) VALUES (9001, 'C', 'Cadeira Fictícia', 'u', 1)");
    const ins = (text: string, color: string, courseId: number | null) =>
      db.run('INSERT INTO notes (text, color, x, y, z, course_id, created_at, updated_at) VALUES (?, ?, 0, 0, 1, ?, 1, 1)', [text, color, courseId]);
    await ins('x'.repeat(2000), 'amarelo', 9001);
    await expect(ins('x'.repeat(2001), 'amarelo', null)).rejects.toThrow();
    await expect(ins('a', 'vermelho', null)).rejects.toThrow();
    await db.run('DELETE FROM courses WHERE id = 9001');
    expect(await db.get('SELECT course_id, pinned FROM notes')).toEqual({ course_id: null, pinned: 0 });
    db.close();
  });

  it('banco da Fase 2 (M3) ganha a tabela notes sem perder dados', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db, MIGRATIONS.slice(0, 3));
    await db.run("INSERT INTO meta (key, value) VALUES ('username', '0000000000')");
    expect(await runMigrations(db)).toBe(16);
    expect(await getMeta(db, 'username')).toBe('0000000000');
    expect(await db.all('SELECT * FROM notes')).toEqual([]);
    db.close();
  });
  it('banco da Fase 3 (M4) com post-its sobe para M12 com done = 0 em todos', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db, MIGRATIONS.slice(0, 4));
    for (const text of ['a', 'b'])
      await db.run("INSERT INTO notes (text, color, x, y, z, created_at, updated_at) VALUES (?, 'amarelo', 0, 0, 1, 1, 1)", [text]);
    expect(await runMigrations(db)).toBe(16);
    expect(await db.all('SELECT text, done FROM notes ORDER BY id')).toEqual([
      { text: 'a', done: 0 },
      { text: 'b', done: 0 },
    ]);
    db.close();
  });
});

describe('M6 (G1, conta Google)', () => {
  it('banco M5 com linhas em sync_runs sobe para M6 com as mesmas linhas e ids, e aceita source google', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db, MIGRATIONS.slice(0, 5));
    await db.run("INSERT INTO sync_runs (source, started_at, finished_at, ok, error_code) VALUES ('moodle', 10, 20, 1, NULL)");
    await db.run("INSERT INTO sync_runs (source, started_at, finished_at, ok, error_code) VALUES ('guri', 30, 40, 0, 'network')");
    await db.run("INSERT INTO sync_runs (source, started_at) VALUES ('moodle', 50)");
    await db.run('DELETE FROM sync_runs WHERE id = 2');
    const before = await db.all('SELECT * FROM sync_runs ORDER BY id');
    expect(await runMigrations(db)).toBe(16);
    expect(await db.all('SELECT * FROM sync_runs ORDER BY id')).toEqual(before);
    await db.run("INSERT INTO sync_runs (source, started_at) VALUES ('google', 60)");
    // AUTOINCREMENT continua depois do maior id copiado
    expect(await db.get("SELECT id, source FROM sync_runs WHERE source = 'google'")).toEqual({ id: 4, source: 'google' });
    await expect(db.run("INSERT INTO sync_runs (source, started_at) VALUES ('outro', 1)")).rejects.toThrow();
    db.close();
  });

  it('cria google_events com os CHECKs e índices de design §6.1', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db);
    const idx = await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='google_events' ORDER BY name");
    expect(idx.map((i) => i.name)).toEqual(expect.arrayContaining(['idx_google_events_start', 'idx_google_events_start_date']));
    const ins = (status: string | null) =>
      db.run(
        `INSERT INTO google_events (id, calendar_id, calendar_name, title, all_day, organizer_self, series_key, response_status, first_seen_at)
         VALUES (?, 'c', 'Agenda', 'T', 0, 0, 's', ?, 1)`,
        [`c|${status ?? 'null'}`, status],
      );
    for (const s of ['needsAction', 'declined', 'tentative', 'accepted', null]) await ins(s);
    await expect(ins('maybe')).rejects.toThrow();
    db.close();
  });
});

describe('M10 (improve-chat-people)', () => {
  it('banco M9 com conversas sobe para M10 sem perder linhas; grupos e espaços com nome ganham api_display_name, DMs e "Conversa" ficam vazias', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db, MIGRATIONS.slice(0, 9));
    const space = (name: string, type: string, display: string) =>
      db.run('INSERT INTO chat_spaces (name, space_type, display_name, last_active_at, first_synced_at) VALUES (?, ?, ?, 50, 1)', [name, type, display]);
    await space('spaces/dm', 'DIRECT_MESSAGE', 'Colega Fictício');
    await space('spaces/grupo', 'GROUP_CHAT', 'Trabalho de ES');
    await space('spaces/grupo-sem-nome', 'GROUP_CHAT', 'Conversa');
    await space('spaces/espaco', 'SPACE', 'Monitoria de Cálculo');
    await db.run("INSERT INTO chat_messages (name, space_name, sender_id, sender_name, text, create_time) VALUES ('spaces/dm/messages/1', 'spaces/dm', 'users/2', 'Colega Fictício', 'oi', 10)");
    await db.run("INSERT INTO meta (key, value) VALUES ('google_sub', '100000000000000000001')");
    expect(await runMigrations(db)).toBe(16);
    expect(await db.all('SELECT name, display_name, api_display_name, members_synced_at FROM chat_spaces ORDER BY name')).toEqual([
      { name: 'spaces/dm', display_name: 'Colega Fictício', api_display_name: '', members_synced_at: null },
      { name: 'spaces/espaco', display_name: 'Monitoria de Cálculo', api_display_name: 'Monitoria de Cálculo', members_synced_at: null },
      { name: 'spaces/grupo', display_name: 'Trabalho de ES', api_display_name: 'Trabalho de ES', members_synced_at: null },
      { name: 'spaces/grupo-sem-nome', display_name: 'Conversa', api_display_name: '', members_synced_at: null },
    ]);
    expect(await db.all('SELECT name FROM chat_messages')).toEqual([{ name: 'spaces/dm/messages/1' }]);
    expect(await getMeta(db, 'google_sub')).toBe('100000000000000000001');
    db.close();
  });

  it('cria chat_space_members (cascata a partir de chat_spaces) e google_people com o CHECK de photo_status', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db);
    await db.run("INSERT INTO chat_spaces (name, space_type, display_name, first_synced_at) VALUES ('spaces/dm', 'DIRECT_MESSAGE', 'Conversa', 1)");
    await db.run("INSERT INTO chat_space_members (space_name, user_id, display_name) VALUES ('spaces/dm', 'users/2', 'Colega Dois')");
    await expect(db.run("INSERT INTO chat_space_members (space_name, user_id, display_name) VALUES ('spaces/dm', 'users/2', 'Repetido')")).rejects.toThrow();
    await expect(db.run("INSERT INTO chat_space_members (space_name, user_id, display_name) VALUES ('spaces/nao-existe', 'users/2', 'X')")).rejects.toThrow();
    await db.run("DELETE FROM chat_spaces WHERE name = 'spaces/dm'");
    expect(await db.all('SELECT * FROM chat_space_members')).toEqual([]);
    const person = (status: string) => db.run('INSERT INTO google_people (user_id, photo_status, fetched_at) VALUES (?, ?, 1)', [`users/${status}`, status]);
    for (const st of ['photo', 'default', 'none', 'not_found']) await person(st);
    await expect(person('outro')).rejects.toThrow();
    expect(await db.get("SELECT photo_data_url FROM google_people WHERE user_id = 'users/none'")).toEqual({ photo_data_url: null });
    db.close();
  });
});

describe('M9 (add-academic-record)', () => {
  it('banco M8 com dados sobe para M9 sem perder linhas, e cria as três tabelas com o CHECK de kind', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db, MIGRATIONS.slice(0, 8));
    await db.run("INSERT INTO meta (key, value) VALUES ('username', '0000000000')");
    await db.run("INSERT INTO hour_groups (grupo, periodo, ch_solicitada, ch_aprovada) VALUES ('ACEE', '2026/1', 60, 60)");
    await db.run("INSERT INTO sync_runs (source, started_at) VALUES ('guri', 1)");
    expect(await runMigrations(db)).toBe(16);
    expect(await getMeta(db, 'username')).toBe('0000000000');
    expect(await db.all('SELECT grupo FROM hour_groups')).toEqual([{ grupo: 'ACEE' }]);
    expect(await db.all('SELECT source FROM sync_runs')).toEqual([{ source: 'guri' }]);
    const comp = (kind: string) =>
      db.run("INSERT INTO academic_components (code, name, kind, ch, situation, position) VALUES (?, 'X', ?, 60, 'Vencido', 0)", [kind, kind]);
    for (const k of ['cccg', 'obrigatoria', 'estagio', 'tcc', 'acee', 'outro']) await comp(k);
    await expect(comp('livre')).rejects.toThrow();
    await db.run("INSERT INTO academic_attempts (code, name, situation, term_year, term_period, ch, position) VALUES ('X', 'X', 'Matrícula', 2026, 2, 60, 0)");
    await db.run("INSERT INTO academic_totals (position, key, label, required, completed) VALUES (0, NULL, 'Total', 3300, 0)");
    db.close();
  });

  it('replaceAcademicComponents: código repetido fica com a primeira ocorrência, substitui o retrato e grava o carimbo', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db);
    const comp = (code: string, situation: string) => ({ code, name: code, kind: 'obrigatoria' as const, ch: 60, situation, termLabel: null, idealSem: 1 });
    const total = { key: 'acg' as const, label: 'ACG', required: 360, completed: 0 };
    await db.transaction((tx) => replaceAcademicComponents(tx, { header: null, components: [comp('OLD', 'Vencido')], totals: [total, total], unknown: { categories: [], totals: [] } }, 5));
    await db.transaction((tx) =>
      replaceAcademicComponents(tx, { header: null, components: [comp('A', 'Matrícula'), comp('B', 'Vencido'), comp('A', 'Vencido')], totals: [total], unknown: { categories: [], totals: [] } }, 10),
    );
    expect((await listAcademicComponents(db)).map((c) => [c.code, c.situation, c.position])).toEqual([
      ['A', 'Matrícula', 0],
      ['B', 'Vencido', 1],
    ]);
    expect(await listAcademicTotals(db)).toEqual([{ position: 0, key: 'acg', label: 'ACG', required: 360, completed: 0 }]);
    expect(await getMeta(db, 'academic_components_synced_at')).toBe('10');
    // syncedAt é o menor dos dois carimbos, e null enquanto falta o do Histórico.
    expect(await academicSyncedAt(db)).toBeNull();
    await setMeta(db, 'academic_attempts_synced_at', '7');
    expect(await academicSyncedAt(db)).toBe(7);
    db.close();
  });
});

describe('M11 (add-ru-menu)', () => {
  it('banco M10 sobe para M12 preservando dados e cria ru_meals com PK (date, meal) e CHECK de meal', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db, MIGRATIONS.slice(0, 10));
    await db.run("INSERT INTO meta (key, value) VALUES ('username', '0000000000')");
    expect(await runMigrations(db)).toBe(16);
    expect(await getMeta(db, 'username')).toBe('0000000000');
    await db.run("INSERT INTO ru_meals (date, meal, main, fetched_at) VALUES ('2026-12-07', 'lunch', 'Arroz', 100)");
    await db.run("INSERT INTO ru_meals (date, meal, main, fetched_at) VALUES ('2026-12-07', 'dinner', 'Sopa', 100)");
    await expect(db.run("INSERT INTO ru_meals (date, meal, fetched_at) VALUES ('2026-12-07', 'lunch', 101)")).rejects.toThrow();
    await expect(db.run("INSERT INTO ru_meals (date, meal, fetched_at) VALUES ('2026-12-07', 'snack', 101)")).rejects.toThrow();
    db.close();
  });
});

describe('M12 (add-chat-mail-attachments)', () => {
  it('banco M11 sobe para M12 com chat_messages.attachments_json de padrão \'[]\'', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db, MIGRATIONS.slice(0, 11));
    await db.run("INSERT INTO chat_spaces (name, space_type, display_name, first_synced_at) VALUES ('spaces/a', 'GROUP_CHAT', 'A', 1)");
    await db.run("INSERT INTO chat_messages (name, space_name, sender_id, sender_name, text, create_time) VALUES ('spaces/a/messages/1', 'spaces/a', 'users/1', 'X', '[anexo]', 1)");
    expect(await runMigrations(db)).toBe(16);
    expect(await db.get('SELECT text, attachments_json FROM chat_messages')).toEqual({ text: '[anexo]', attachments_json: '[]' });
    const col = (await db.all<{ name: string; dflt_value: string | null; notnull: number }>('PRAGMA table_info(chat_messages)')).find((c) => c.name === 'attachments_json');
    expect(col).toMatchObject({ dflt_value: "'[]'", notnull: 1 });
    db.close();
  });
});

describe('adaptador better-sqlite3', () => {
  it('liga foreign_keys e usa WAL em arquivo', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'faculdoug-pragma-'));
    const db = openNodeDb(join(dir, 'faculdoug.db'));
    expect(await db.get('PRAGMA foreign_keys')).toEqual({ foreign_keys: 1 });
    expect(await db.get('PRAGMA journal_mode')).toEqual({ journal_mode: 'wal' });
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('M14 cria push_events, push_marks, library_loans e os índices de leveza (add-push-notifications §6.1, §16.3, §17)', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db, MIGRATIONS.slice(0, 13));
    expect(await runMigrations(db)).toBe(16);
    const objects = await db.all<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE name IN ('push_events','push_marks','library_loans','idx_push_events_pending','idx_push_events_handled','idx_push_marks_created') ORDER BY name",
    );
    expect(objects.map((o) => o.name)).toEqual(['idx_push_events_handled', 'idx_push_events_pending', 'idx_push_marks_created', 'library_loans', 'push_events', 'push_marks']);
    await expect(db.run("INSERT INTO push_events (kind, dedupe_key, data_json, created_at) VALUES ('mail', 'k', '{}', 1)")).rejects.toThrow();
    db.close();
  });

  it('M15 cria board_moodle_items e board_cards e preserva os dados da M14 (add-task-board §2)', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db, MIGRATIONS.slice(0, 14));
    await db.run("INSERT INTO courses (id, shortname, fullname, view_url, updated_at) VALUES (104, 'X', 'X', 'u', 1)");
    await db.run("INSERT INTO push_events (kind, dedupe_key, data_json, created_at) VALUES ('grade', 'k1', '{}', 5)");
    await db.run(
      "INSERT INTO library_loans VALUES ('1', '7', 'Livro', 'Livros', 'Biblioteca', '2026-12-20', 0, 1, 0)",
    );
    expect(await runMigrations(db)).toBe(16);
    expect(await db.all('SELECT id FROM courses')).toEqual([{ id: 104 }]);
    expect(await db.all('SELECT dedupe_key FROM push_events')).toEqual([{ dedupe_key: 'k1' }]);
    expect(await db.all('SELECT title FROM library_loans')).toEqual([{ title: 'Livro' }]);
    const objects = await db.all<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE name IN ('board_moodle_items','board_cards','idx_board_cards_col') ORDER BY name",
    );
    expect(objects.map((o) => o.name)).toEqual(['board_cards', 'board_moodle_items', 'idx_board_cards_col']);

    await db.run(
      "INSERT INTO board_moodle_items (cmid, course_id, modname, name, url, first_seen_at) VALUES (5101, 104, 'assign', 'T', 'u', 1)",
    );
    const item = await db.get<Record<string, unknown>>('SELECT * FROM board_moodle_items');
    expect(item).toMatchObject({ submission_kind: 'unknown', submitted: 0, page_needed: 1, missing_count: 0, removed_at: null, attachments_json: '[]' });
    await db.run("INSERT INTO board_cards (origin, cmid, col, position, created_at, updated_at) VALUES ('moodle', 5101, 'todo', 0, 1, 1)");
    await db.run("INSERT INTO board_cards (origin, title, col, position, created_at, updated_at) VALUES ('own', 'Minha', 'doing', 0, 1, 1)");
    // Origem e campos coerentes, colunas e tamanhos validados pelo banco.
    await expect(db.run("INSERT INTO board_cards (origin, cmid, title, col, position, created_at, updated_at) VALUES ('moodle', 9, 'x', 'todo', 0, 1, 1)")).rejects.toThrow();
    await expect(db.run("INSERT INTO board_cards (origin, col, position, created_at, updated_at) VALUES ('own', 'todo', 0, 1, 1)")).rejects.toThrow();
    await expect(db.run("INSERT INTO board_cards (origin, title, col, position, created_at, updated_at) VALUES ('own', 'x', 'backlog', 0, 1, 1)")).rejects.toThrow();
    await expect(db.run("INSERT INTO board_cards (origin, title, col, prev_col, position, created_at, updated_at) VALUES ('own', 'x', 'todo', 'delivered', 0, 1, 1)")).rejects.toThrow();
    await expect(db.run(`INSERT INTO board_cards (origin, title, col, position, created_at, updated_at) VALUES ('own', '${'a'.repeat(201)}', 'todo', 0, 1, 1)`)).rejects.toThrow();
    await expect(db.run("INSERT INTO board_cards (origin, cmid, col, position, created_at, updated_at) VALUES ('moodle', 5101, 'todo', 1, 1, 1)")).rejects.toThrow();
    await expect(db.run("INSERT INTO board_moodle_items (cmid, course_id, modname, name, url, first_seen_at) VALUES (1, 104, 'forum', 'F', 'u', 1)")).rejects.toThrow();
    // Apagar o item leva o cartão junto.
    await db.run('DELETE FROM board_moodle_items WHERE cmid = 5101');
    expect(await db.all("SELECT origin FROM board_cards")).toEqual([{ origin: 'own' }]);
    db.close();
  });

  it('em memória também liga foreign_keys', async () => {
    const db = openNodeDb(':memory:');
    expect(await db.get('PRAGMA foreign_keys')).toEqual({ foreign_keys: 1 });
    db.close();
  });
});

describe('fila do adaptador', () => {
  it('transação lenta e get externo não se intercalam; o get só roda depois do commit', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db);
    const log: string[] = [];
    const tx = db.transaction(async (t) => {
      log.push('tx:start');
      await t.run("INSERT INTO meta (key, value) VALUES ('k', 'v')");
      // espera só para provar a fila; código de produção não aguarda timer dentro da transação
      await new Promise((r) => setTimeout(r, 50));
      log.push('tx:end');
    });
    const outside = db.get<{ value: string }>("SELECT value FROM meta WHERE key = 'k'").then((row) => {
      log.push(`get:${row?.value ?? 'none'}`);
    });
    await Promise.all([tx, outside]);
    expect(log).toEqual(['tx:start', 'tx:end', 'get:v']);
    db.close();
  });

  it('closeQueued fecha pela fila: espera a transação em curso e só então fecha', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db);
    const log: string[] = [];
    const tx = db.transaction(async (t) => {
      await t.run("INSERT INTO meta (key, value) VALUES ('k', 'v')");
      await new Promise((r) => setTimeout(r, 50));
      log.push('tx:commit');
    });
    const closing = db.closeQueued().then(() => log.push('closed'));
    await Promise.all([tx, closing]);
    expect(log).toEqual(['tx:commit', 'closed']);
    await expect(db.get('SELECT 1')).rejects.toThrow();
  });

  it('libera o lock depois de rollback', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db);
    await expect(
      db.transaction(async (t) => {
        await t.run("INSERT INTO meta (key, value) VALUES ('k', 'v')");
        throw new Error('falhou');
      }),
    ).rejects.toThrow('falhou');
    expect(await db.get("SELECT value FROM meta WHERE key = 'k'")).toBeUndefined();
    db.close();
  });

  it('createLock serializa e segue depois de erro', async () => {
    const lock = createLock();
    const order: number[] = [];
    const a = lock(async () => {
      await new Promise((r) => setTimeout(r, 20));
      order.push(1);
    });
    const b = lock(() => Promise.reject(new Error('x')));
    const c = lock(async () => {
      order.push(3);
    });
    await a;
    await expect(b).rejects.toThrow('x');
    await c;
    expect(order).toEqual([1, 3]);
  });

  it('M16 acrescenta chat_spaces.google_read_at, nula, e preserva as conversas (add-chat-read-sync §3)', async () => {
    const db = openNodeDb(':memory:');
    await runMigrations(db, MIGRATIONS.slice(0, 15));
    await db.run("INSERT INTO chat_spaces (name, space_type, display_name, first_synced_at) VALUES ('spaces/a', 'DIRECT_MESSAGE', 'A', 1)");
    expect(await runMigrations(db)).toBe(16);
    expect(await db.get('SELECT name, google_read_at FROM chat_spaces')).toEqual({ name: 'spaces/a', google_read_at: null });
  });
});
