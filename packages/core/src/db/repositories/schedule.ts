// Retrato da grade semanal do GURI (design §5 de add-class-schedule).
import type { DbTx } from '../adapter';
import type { GuriClassKind, GuriScheduleSlot } from '../../guri/types';
import { getMeta, setMeta } from './meta';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

export interface GuriScheduleSlotRow {
  position: number;
  weekday: number;
  start_time: string;
  end_time: string;
  code: string;
  name: string;
  room: string | null;
  kind: GuriClassKind;
  starts_on: string;
  ends_on: string;
}

/** Substitui a grade inteira e grava `guri_schedule_synced_at` (segundos). */
export async function replaceScheduleSlots(db: Exec, slots: GuriScheduleSlot[], now: number): Promise<void> {
  await db.run('DELETE FROM guri_schedule_slots');
  for (const [i, s] of slots.entries()) {
    await db.run(
      `INSERT INTO guri_schedule_slots (position, weekday, start_time, end_time, code, name, room, kind, starts_on, ends_on)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [i, s.weekday, s.start, s.end, s.code, s.name, s.room, s.kind, s.startsOn, s.endsOn],
    );
  }
  await setMeta(db, 'guri_schedule_synced_at', String(now));
}

export function listScheduleSlots(db: Exec): Promise<GuriScheduleSlotRow[]> {
  return db.all<GuriScheduleSlotRow>('SELECT * FROM guri_schedule_slots ORDER BY position');
}

export async function scheduleSyncedAt(db: Exec): Promise<number | null> {
  const v = await getMeta(db, 'guri_schedule_synced_at');
  return v === null ? null : Number(v);
}
