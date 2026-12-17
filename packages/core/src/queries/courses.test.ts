// F2.7: ordem cronológica dos termos em `scope=past` (design.md §7.4).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../apps/server/src/db-node';
import { runMigrations } from '../db/migrations';
import { upsertCourse } from '../db/repositories/courses';
import { setMeta } from '../db/repositories/meta';
import { coursesQuery } from './courses';

const NOW = Date.parse('2026-11-26T15:00:00Z') / 1000;

let db: NodeDb;
beforeEach(async () => {
  db = openNodeDb(':memory:');
  await runMigrations(db);
  await setMeta(db, 'current_term', '2026-2');
  await setMeta(db, 'current_term_source', 'guri');
});
afterEach(() => {
  db.close();
});

const course = (id: number, name: string, year: number | null, period: number | null) =>
  upsertCourse(db, {
    id,
    shortname: name,
    fullname: name,
    category: null,
    term_year: year,
    term_period: period,
    view_url: `https://moodle.example/course/view.php?id=${id}`,
    updated_at: NOW,
  });

describe('coursesQuery past: ordem dos termos', () => {
  it('termo decrescente em ordem cronológica: 2º semestre, Inverno e 1º semestre do mesmo ano; termo null por último', async () => {
    await course(1, 'CADEIRA A', 2025, 1);
    await course(2, 'CADEIRA B', 2025, 3);
    await course(3, 'CADEIRA C', 2025, 2);
    await course(4, 'CADEIRA D', null, null);
    await course(5, 'CADEIRA E', 2026, 1);
    const past = await coursesQuery(db, 'past', NOW);
    expect(past.map((c) => c.id)).toEqual(['m5', 'm3', 'm2', 'm1', 'm4']);
  });
});

describe('coursesQuery: pendências e o quadro (add-task-board §7)', () => {
  it('prazo cujo cartão está em Entregue não conta como pendência', async () => {
    await course(101, 'CADEIRA A', 2026, 2);
    await db.run(
      "INSERT INTO deadlines (event_id, course_id, cmid, name, modname, event_type, due_at, overdue, actionable, url, synced_at) VALUES (1, 101, 7001, 'Quiz', 'quiz', 'close', ?, 0, 1, 'u', 0), (2, 101, 7002, 'Tarefa', 'assign', 'due', ?, 0, 1, 'u', 0)",
      [NOW + 3600, NOW + 7200],
    );
    const pending = async () => (await coursesQuery(db, 'current', NOW)).find((c) => c.id === 'm101')!.pendingCount;
    expect(await pending()).toBe(2);
    await db.run("INSERT INTO board_moodle_items (cmid, course_id, modname, name, url, first_seen_at) VALUES (7001, 101, 'quiz', 'Quiz', 'u', 0)");
    await db.run("INSERT INTO board_cards (origin, cmid, col, position, created_at, updated_at) VALUES ('moodle', 7001, 'delivered', 0, 0, 0)");
    expect(await pending()).toBe(1);
  });
});
