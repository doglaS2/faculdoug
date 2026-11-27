// Tabelas da M3 (design.md §6.10): turmas e frequência do GURI, vínculos e horas ACG/ACEE.
import type { DbTx } from '../adapter';
import type { GuriAttendanceRecord, GuriHours } from '../../guri/types';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

export interface GuriClassRow {
  plano_id: number;
  code: string;
  name: string;
  term_year: number;
  /** 0 = semestre não reconhecido. */
  term_period: number;
  ch_total: number;
  aulas_lancadas: number | null;
  presencas_mais_justificadas: number | null;
  presencas: number | null;
  justificadas: number | null;
  faltas: number | null;
  attendance_synced_at: number | null;
  first_synced_at: number;
}

export interface GuriAttendanceRow {
  plano_id: number;
  seq: number;
  date: string;
  modalidade: string | null;
  tipo: string | null;
  conteudo: string | null;
  status: 'presente' | 'falta' | 'justificada';
}

export type LinkSource = 'auto' | 'manual' | 'none';

export interface CourseLinkRow {
  moodle_course_id: number;
  guri_plano_id: number | null;
  source: LinkSource;
}

export interface HourGroupRow {
  grupo: string;
  periodo: string;
  ch_solicitada: number;
  ch_aprovada: number;
}

export interface HourRequestRow {
  codigo: string;
  titulo: string;
  carga_solicitada: number;
  status: string;
  carga_aprovada: number | null;
}

export function listGuriClasses(db: Exec): Promise<GuriClassRow[]> {
  return db.all<GuriClassRow>('SELECT * FROM guri_classes ORDER BY plano_id');
}

export function getGuriClass(db: Exec, planoId: number): Promise<GuriClassRow | undefined> {
  return db.get<GuriClassRow>('SELECT * FROM guri_classes WHERE plano_id = ?', [planoId]);
}

/** Upsert que preserva as colunas de frequência e `first_synced_at`. */
export async function upsertGuriClass(
  db: Exec,
  c: Pick<GuriClassRow, 'plano_id' | 'code' | 'name' | 'term_year' | 'term_period' | 'ch_total' | 'first_synced_at'>,
): Promise<void> {
  await db.run(
    `INSERT INTO guri_classes (plano_id, code, name, term_year, term_period, ch_total, first_synced_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(plano_id) DO UPDATE SET code = excluded.code, name = excluded.name, term_year = excluded.term_year,
       term_period = excluded.term_period, ch_total = excluded.ch_total`,
    [c.plano_id, c.code, c.name, c.term_year, c.term_period, c.ch_total, c.first_synced_at],
  );
}

/** Regrava os registros da turma e atualiza as contagens. */
export async function replaceAttendance(
  db: Exec,
  planoId: number,
  counts: Pick<GuriClassRow, 'aulas_lancadas' | 'presencas_mais_justificadas' | 'presencas' | 'justificadas' | 'faltas' | 'attendance_synced_at'>,
  records: GuriAttendanceRecord[],
): Promise<void> {
  await db.run('DELETE FROM guri_attendance WHERE plano_id = ?', [planoId]);
  for (const r of records) {
    await db.run(
      'INSERT INTO guri_attendance (plano_id, seq, date, modalidade, tipo, conteudo, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [planoId, r.seq, r.date, r.modalidade, r.tipo, r.conteudo, r.status],
    );
  }
  await db.run(
    `UPDATE guri_classes SET aulas_lancadas = ?, presencas_mais_justificadas = ?, presencas = ?, justificadas = ?, faltas = ?,
       attendance_synced_at = ? WHERE plano_id = ?`,
    [
      counts.aulas_lancadas,
      counts.presencas_mais_justificadas,
      counts.presencas,
      counts.justificadas,
      counts.faltas,
      counts.attendance_synced_at,
      planoId,
    ],
  );
}

export function listAttendance(db: Exec, planoId: number): Promise<GuriAttendanceRow[]> {
  return db.all<GuriAttendanceRow>('SELECT * FROM guri_attendance WHERE plano_id = ? ORDER BY seq', [planoId]);
}

export function listCourseLinks(db: Exec): Promise<CourseLinkRow[]> {
  return db.all<CourseLinkRow>('SELECT * FROM course_links ORDER BY moodle_course_id');
}

/** Upsert por cadeira do Moodle. */
export async function upsertCourseLink(db: Exec, link: CourseLinkRow): Promise<void> {
  await db.run(
    `INSERT INTO course_links (moodle_course_id, guri_plano_id, source) VALUES (?, ?, ?)
     ON CONFLICT(moodle_course_id) DO UPDATE SET guri_plano_id = excluded.guri_plano_id, source = excluded.source`,
    [link.moodle_course_id, link.guri_plano_id, link.source],
  );
}

/** Substitui o retrato de horas (grupos e solicitações). */
export async function replaceHours(db: Exec, hours: GuriHours): Promise<void> {
  await db.run('DELETE FROM hour_groups');
  await db.run('DELETE FROM hour_requests');
  for (const g of hours.groups) {
    await db.run(
      `INSERT INTO hour_groups (grupo, periodo, ch_solicitada, ch_aprovada) VALUES (?, ?, ?, ?)
       ON CONFLICT(grupo, periodo) DO UPDATE SET ch_solicitada = excluded.ch_solicitada, ch_aprovada = excluded.ch_aprovada`,
      [g.grupo, g.periodo, g.chSolicitada, g.chAprovada],
    );
  }
  for (const r of hours.requests) {
    await db.run(
      `INSERT INTO hour_requests (codigo, titulo, carga_solicitada, status, carga_aprovada) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(codigo) DO UPDATE SET titulo = excluded.titulo, carga_solicitada = excluded.carga_solicitada,
         status = excluded.status, carga_aprovada = excluded.carga_aprovada`,
      [r.codigo, r.titulo, r.cargaSolicitada, r.status, r.cargaAprovada],
    );
  }
}

export function listHourGroups(db: Exec): Promise<HourGroupRow[]> {
  return db.all<HourGroupRow>('SELECT * FROM hour_groups ORDER BY periodo, grupo');
}

export function listHourRequests(db: Exec): Promise<HourRequestRow[]> {
  return db.all<HourRequestRow>('SELECT * FROM hour_requests ORDER BY codigo');
}
