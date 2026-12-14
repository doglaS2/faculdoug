// `isKnownCmid` (design §8.2 da change harden-pentest-findings).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../apps/server/src/db-node';
import { runMigrations } from '../db/migrations';
import { upsertCourse } from '../db/repositories/courses';
import { isKnownCmid } from './assignments';

let db: NodeDb;
beforeEach(async () => {
  db = openNodeDb(':memory:');
  await runMigrations(db);
  await upsertCourse(db, {
    id: 1,
    shortname: 'c',
    fullname: 'c',
    category: null,
    term_year: 2026,
    term_period: 2,
    view_url: 'https://moodle.example/course/view.php?id=1',
    updated_at: 0,
  });
  await db.run("INSERT INTO activities (cmid, course_id, name, modname, visible, first_seen_at) VALUES (10, 1, 'a', 'assign', 1, 0)");
  await db.run(
    "INSERT INTO deadlines (event_id, course_id, cmid, name, modname, event_type, due_at, overdue, actionable, url, synced_at) VALUES (1, 1, 20, 'd', 'assign', 'due', 0, 0, 1, 'https://moodle.example/x', 0)",
  );
});
afterEach(() => {
  db.close();
});

describe('isKnownCmid', () => {
  it('verdadeiro com o cmid em activities', async () => {
    expect(await isKnownCmid(db, 10)).toBe(true);
  });

  it('verdadeiro com o cmid só em deadlines', async () => {
    expect(await isKnownCmid(db, 20)).toBe(true);
  });

  it('falso fora das duas', async () => {
    expect(await isKnownCmid(db, 30)).toBe(false);
  });
});
