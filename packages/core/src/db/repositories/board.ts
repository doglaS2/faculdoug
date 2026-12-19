// Tabelas do quadro de tarefas (add-task-board design §2): fatos do Moodle e estado dos cartões.
import type { BoardColumn } from '../../api-types';
import type { DbTx } from '../adapter';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

export interface BoardItemRow {
  cmid: number;
  course_id: number;
  modname: 'assign' | 'quiz';
  name: string;
  url: string;
  due_at: number | null;
  opened_at: number | null;
  submission_kind: 'online' | 'offline' | 'unknown';
  submitted: number;
  late: number;
  accepts_submission: number | null;
  graded: number;
  index_status_text: string | null;
  index_grade_text: string | null;
  intro_json: string | null;
  intro_truncated: number;
  attachments_json: string;
  page_needed: number;
  page_read_at: number | null;
  page_error: number;
  missing_count: number;
  removed_at: number | null;
  first_seen_at: number;
}

export interface BoardCardRow {
  id: number;
  origin: 'moodle' | 'own';
  cmid: number | null;
  col: BoardColumn;
  position: number;
  prev_col: 'todo' | 'doing' | 'blocked' | 'ready' | null;
  hidden: number;
  delivered_at: number | null;
  delivered_manually: number;
  delivered_late: number;
  notes: string;
  title: string | null;
  due_at: number | null;
  course_id: number | null;
  description: string;
  steps_json: string;
  links_json: string;
  observations: string;
  created_at: number;
  updated_at: number;
}

/** Campos de texto da tarefa própria: só o detalhe de um cartão os lê (harden-delta-review-findings, D-2). */
type OwnTextColumn = 'description' | 'steps_json' | 'links_json' | 'observations';

/** Cartão da lista, com o item do Moodle (quando houver) e a cadeira efetiva (do item, ou a do cartão próprio). */
export interface BoardListRow extends Omit<BoardCardRow, OwnTextColumn> {
  i_course_id: number | null;
  i_modname: 'assign' | 'quiz' | null;
  i_name: string | null;
  i_url: string | null;
  i_due_at: number | null;
  i_opened_at: number | null;
  i_submission_kind: 'online' | 'offline' | 'unknown' | null;
  i_submitted: number | null;
  i_late: number | null;
  i_accepts_submission: number | null;
  i_graded: number | null;
  i_intro_json: string | null;
  i_intro_truncated: number | null;
  i_attachments_json: string | null;
  i_page_read_at: number | null;
  i_removed_at: number | null;
  c_id: number | null;
  c_shortname: string | null;
  c_fullname: string | null;
  c_term_year: number | null;
  c_term_period: number | null;
}

/** Cartão do detalhe: a linha da lista mais o texto da tarefa própria. */
export interface BoardJoinRow extends BoardListRow, Pick<BoardCardRow, OwnTextColumn> {}

/** Colunas de `board_cards` que a lista lê: todas, menos o texto da tarefa própria. */
const LIST_CARD_COLUMNS = `b.id, b.origin, b.cmid, b.col, b.position, b.prev_col, b.hidden, b.delivered_at, b.delivered_manually,
  b.delivered_late, b.notes, b.title, b.due_at, b.course_id, b.created_at, b.updated_at`;
const JOIN_COLUMNS = `
  i.course_id AS i_course_id, i.modname AS i_modname, i.name AS i_name, i.url AS i_url, i.due_at AS i_due_at,
  i.opened_at AS i_opened_at, i.submission_kind AS i_submission_kind, i.submitted AS i_submitted, i.late AS i_late,
  i.accepts_submission AS i_accepts_submission, i.graded AS i_graded, i.page_read_at AS i_page_read_at,
  i.removed_at AS i_removed_at,
  c.id AS c_id, c.shortname AS c_shortname, c.fullname AS c_fullname, c.term_year AS c_term_year, c.term_period AS c_term_period`;
const JOIN_FROM = `FROM board_cards b
  LEFT JOIN board_moodle_items i ON i.cmid = b.cmid
  LEFT JOIN courses c ON c.id = COALESCE(i.course_id, b.course_id)`;
/** Lista: sem o texto da tarefa própria, o texto do professor e os anexos, que só o detalhe usa. */
const JOIN_SELECT = `SELECT ${LIST_CARD_COLUMNS}, ${JOIN_COLUMNS}, NULL AS i_intro_json, NULL AS i_intro_truncated, NULL AS i_attachments_json ${JOIN_FROM}`;
const DETAIL_SELECT = `SELECT b.*, ${JOIN_COLUMNS}, i.intro_json AS i_intro_json, i.intro_truncated AS i_intro_truncated, i.attachments_json AS i_attachments_json ${JOIN_FROM}`;

const COLUMN_ORDER = `CASE b.col WHEN 'todo' THEN 0 WHEN 'doing' THEN 1 WHEN 'blocked' THEN 2 WHEN 'ready' THEN 3 WHEN 'delivered' THEN 4 ELSE 5 END`;

export function listBoardJoin(db: Exec): Promise<BoardListRow[]> {
  return db.all<BoardListRow>(`${JOIN_SELECT} ORDER BY ${COLUMN_ORDER}, b.position, b.id`);
}

/** Um cartão com o texto do professor e os anexos (detalhe). */
export function getBoardJoin(db: Exec, id: number): Promise<BoardJoinRow | undefined> {
  return db.get<BoardJoinRow>(`${DETAIL_SELECT} WHERE b.id = ?`, [id]);
}

export function getBoardCard(db: Exec, id: number): Promise<BoardCardRow | undefined> {
  return db.get<BoardCardRow>('SELECT * FROM board_cards WHERE id = ?', [id]);
}

/** Posição do topo da coluna (D14): menor posição − 1, ou 0 com a coluna vazia. `except` fica de fora. */
export async function topPosition(db: Exec, col: BoardColumn, except: number | null = null): Promise<number> {
  const row = await db.get<{ p: number | null }>('SELECT MIN(position) AS p FROM board_cards WHERE col = ? AND id IS NOT ?', [col, except]);
  return row?.p === null || row?.p === undefined ? 0 : row.p - 1;
}

/** Cartões da coluna em ordem, sem `except`. */
export function columnCards(db: Exec, col: BoardColumn, except: number | null = null): Promise<Pick<BoardCardRow, 'id' | 'position'>[]> {
  return db.all('SELECT id, position FROM board_cards WHERE col = ? AND id IS NOT ? ORDER BY position, id', [col, except]);
}

/** Renumera a coluna com passo 1, na ordem atual. */
export async function renumberColumn(db: Exec, col: BoardColumn, except: number | null = null): Promise<void> {
  const cards = await columnCards(db, col, except);
  for (const [i, c] of cards.entries()) if (c.position !== i) await db.run('UPDATE board_cards SET position = ? WHERE id = ?', [i, c.id]);
}

export interface CardStateFields {
  col: BoardColumn;
  position: number;
  prev_col: BoardCardRow['prev_col'];
  delivered_at: number | null;
  delivered_manually: number;
  delivered_late: number;
}

export async function updateCardState(db: Exec, id: number, f: CardStateFields, now: number): Promise<void> {
  await db.run(
    `UPDATE board_cards SET col = ?, position = ?, prev_col = ?, delivered_at = ?, delivered_manually = ?, delivered_late = ?, updated_at = ?
     WHERE id = ?`,
    [f.col, f.position, f.prev_col, f.delivered_at, f.delivered_manually, f.delivered_late, now, id],
  );
}

export interface OwnFields {
  title: string;
  due_at: number | null;
  course_id: number | null;
  description: string;
  steps_json: string;
  links_json: string;
  observations: string;
}

export async function insertOwnCard(db: Exec, f: OwnFields, col: BoardColumn, position: number, now: number): Promise<number> {
  const r = await db.run(
    `INSERT INTO board_cards (origin, col, position, title, due_at, course_id, description, steps_json, links_json, observations, created_at, updated_at)
     VALUES ('own', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [col, position, f.title, f.due_at, f.course_id, f.description, f.steps_json, f.links_json, f.observations, now, now],
  );
  return r.lastInsertRowid;
}

export async function updateOwnFields(db: Exec, id: number, f: OwnFields, now: number): Promise<void> {
  await db.run(
    `UPDATE board_cards SET title = ?, due_at = ?, course_id = ?, description = ?, steps_json = ?, links_json = ?, observations = ?, updated_at = ?
     WHERE id = ? AND origin = 'own'`,
    [f.title, f.due_at, f.course_id, f.description, f.steps_json, f.links_json, f.observations, now, id],
  );
}

export async function updateCardExtras(db: Exec, id: number, f: { hidden: number; notes: string }, now: number): Promise<void> {
  await db.run('UPDATE board_cards SET hidden = ?, notes = ?, updated_at = ? WHERE id = ?', [f.hidden, f.notes, now, id]);
}

export async function deleteBoardCard(db: Exec, id: number): Promise<void> {
  await db.run('DELETE FROM board_cards WHERE id = ?', [id]);
}

export async function deleteBoardItem(db: Exec, cmid: number): Promise<void> {
  await db.run('DELETE FROM board_moodle_items WHERE cmid = ?', [cmid]);
}

/** Tarefas próprias com prazo em [from, to), com a cadeira, por prazo (calendário, §7). */
export function listOwnTasksDue(
  db: Exec,
  from: number,
  to: number,
): Promise<{ id: number; title: string; due_at: number; col: BoardColumn; shortname: string | null; fullname: string | null }[]> {
  return db.all(
    `SELECT b.id, b.title, b.due_at, b.col, c.shortname, c.fullname FROM board_cards b LEFT JOIN courses c ON c.id = b.course_id
     WHERE b.origin = 'own' AND b.due_at >= ? AND b.due_at < ? ORDER BY b.due_at, b.id`,
    [from, to],
  );
}

// ---------- Itens do Moodle (sincronização) ----------

export function listBoardItems(db: Exec): Promise<BoardItemRow[]> {
  return db.all<BoardItemRow>('SELECT * FROM board_moodle_items ORDER BY cmid');
}

/** Cria o item novo (`page_needed = 1`) e o cartão dele no topo de A fazer; item existente só ganha nome e URL. */
export async function upsertBoardItem(
  db: Exec,
  a: { cmid: number; course_id: number; modname: 'assign' | 'quiz'; name: string; url: string },
  now: number,
  /** Linha já lida pelo chamador; sem ela, lê aqui. */
  known?: Pick<BoardItemRow, 'name' | 'url' | 'course_id'> | null,
): Promise<boolean> {
  const existing = known === undefined ? await db.get<Pick<BoardItemRow, 'name' | 'url' | 'course_id'>>('SELECT name, url, course_id FROM board_moodle_items WHERE cmid = ?', [a.cmid]) : known;
  if (existing) {
    if (existing.name !== a.name || existing.url !== a.url || existing.course_id !== a.course_id) {
      await db.run('UPDATE board_moodle_items SET name = ?, url = ?, course_id = ? WHERE cmid = ?', [a.name, a.url, a.course_id, a.cmid]);
    }
    return false;
  }
  await db.run('INSERT INTO board_moodle_items (cmid, course_id, modname, name, url, first_seen_at) VALUES (?, ?, ?, ?, ?, ?)', [
    a.cmid,
    a.course_id,
    a.modname,
    a.name,
    a.url,
    now,
  ]);
  await db.run("INSERT INTO board_cards (origin, cmid, col, position, created_at, updated_at) VALUES ('moodle', ?, 'todo', ?, ?, ?)", [
    a.cmid,
    await topPosition(db, 'todo'),
    now,
    now,
  ]);
  return true;
}

/** Campos de fato do item que a sincronização grava (só os informados). */
export type ItemFacts = Partial<Omit<BoardItemRow, 'cmid' | 'course_id' | 'modname' | 'name' | 'url' | 'first_seen_at'>>;

const ITEM_FACT_COLUMNS = new Set([
  'due_at',
  'opened_at',
  'submission_kind',
  'submitted',
  'late',
  'accepts_submission',
  'graded',
  'index_status_text',
  'index_grade_text',
  'intro_json',
  'intro_truncated',
  'attachments_json',
  'page_needed',
  'page_read_at',
  'page_error',
  'missing_count',
  'removed_at',
]);

/** Grava os fatos dados no item; nomes de coluna vêm só da lista fixa acima. */
export async function updateItemFacts(db: Exec, cmid: number, facts: ItemFacts): Promise<void> {
  const entries = Object.entries(facts).filter(([k, v]) => ITEM_FACT_COLUMNS.has(k) && v !== undefined);
  if (entries.length === 0) return;
  await db.run(`UPDATE board_moodle_items SET ${entries.map(([k]) => `${k} = ?`).join(', ')} WHERE cmid = ?`, [...entries.map(([, v]) => v), cmid]);
}
