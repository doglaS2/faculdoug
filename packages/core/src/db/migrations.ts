import type { DbAdapter } from './adapter';
import { getMeta, metaTableExists, setMeta } from './repositories/meta';

/** Migrations em ordem. O índice + 1 é a versão gravada em `meta.schema_version`. */
export const MIGRATIONS: readonly string[] = [
  // M1 (Fase 0)
  `CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE sync_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL CHECK (source IN ('moodle','guri')), started_at INTEGER NOT NULL, finished_at INTEGER, ok INTEGER, error_code TEXT);`,
  // M2 (Fase 1)
  `CREATE TABLE courses (id INTEGER PRIMARY KEY, shortname TEXT NOT NULL, fullname TEXT NOT NULL, category TEXT, term_year INTEGER, term_period INTEGER, view_url TEXT NOT NULL, contents_synced_at INTEGER, updated_at INTEGER NOT NULL);
CREATE TABLE sections (id INTEGER PRIMARY KEY, course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE, number INTEGER NOT NULL, title TEXT NOT NULL);
CREATE TABLE activities (cmid INTEGER PRIMARY KEY, course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE, section_id INTEGER, name TEXT NOT NULL, modname TEXT NOT NULL, url TEXT, visible INTEGER NOT NULL, first_seen_at INTEGER NOT NULL);
CREATE TABLE deadlines (event_id INTEGER PRIMARY KEY, course_id INTEGER NOT NULL, cmid INTEGER, instance INTEGER, name TEXT NOT NULL, modname TEXT NOT NULL, event_type TEXT NOT NULL, due_at INTEGER NOT NULL, overdue INTEGER NOT NULL, action_name TEXT, actionable INTEGER NOT NULL, url TEXT NOT NULL, synced_at INTEGER NOT NULL);
CREATE TABLE assignment_status (cmid INTEGER PRIMARY KEY, course_id INTEGER NOT NULL, submission_status TEXT, grading_status TEXT, due_text TEXT, time_remaining_text TEXT, files_json TEXT NOT NULL DEFAULT '[]', grade TEXT, feedback_text TEXT, feedback_hash TEXT, submitted INTEGER NOT NULL DEFAULT 0, checked_at INTEGER NOT NULL);
CREATE TABLE notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, url TEXT, course_id INTEGER, dedupe_key TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, read_at INTEGER, whatsapp_sent_at INTEGER);
CREATE INDEX idx_deadlines_due ON deadlines(due_at);
CREATE INDEX idx_notifications_created ON notifications(created_at DESC);`,
  // M3 (Fase 2)
  `CREATE TABLE guri_classes (plano_id INTEGER PRIMARY KEY, code TEXT NOT NULL, name TEXT NOT NULL, term_year INTEGER NOT NULL, term_period INTEGER NOT NULL, ch_total INTEGER NOT NULL, aulas_lancadas INTEGER, presencas_mais_justificadas INTEGER, presencas INTEGER, justificadas INTEGER, faltas INTEGER, attendance_synced_at INTEGER, first_synced_at INTEGER NOT NULL);
CREATE TABLE guri_attendance (plano_id INTEGER NOT NULL REFERENCES guri_classes(plano_id) ON DELETE CASCADE, seq INTEGER NOT NULL, date TEXT NOT NULL, modalidade TEXT, tipo TEXT, conteudo TEXT, status TEXT NOT NULL CHECK (status IN ('presente','falta','justificada')), PRIMARY KEY (plano_id, seq));
CREATE TABLE course_links (moodle_course_id INTEGER PRIMARY KEY REFERENCES courses(id) ON DELETE CASCADE, guri_plano_id INTEGER UNIQUE REFERENCES guri_classes(plano_id) ON DELETE CASCADE, source TEXT NOT NULL CHECK (source IN ('auto','manual','none')));
CREATE TABLE hour_groups (grupo TEXT NOT NULL, periodo TEXT NOT NULL, ch_solicitada INTEGER NOT NULL, ch_aprovada INTEGER NOT NULL, PRIMARY KEY (grupo, periodo));
CREATE TABLE hour_requests (codigo TEXT PRIMARY KEY, titulo TEXT NOT NULL, carga_solicitada INTEGER NOT NULL, status TEXT NOT NULL, carga_aprovada INTEGER);`,
  // M4 (Fase 3)
  `CREATE TABLE notes (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL CHECK (length(text) <= 2000), color TEXT NOT NULL CHECK (color IN ('amarelo','rosa','lilas','verde','azul','pessego')), x REAL NOT NULL, y REAL NOT NULL, z INTEGER NOT NULL, course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL, due_date TEXT, pinned INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);`,
  // M5 (Fase 5, emenda F5.9)
  `ALTER TABLE notes ADD COLUMN done INTEGER NOT NULL DEFAULT 0;`,
  // M6 (G1 da change add-google-workspace-integration, design §6.1)
  `CREATE TABLE sync_runs_new (id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL CHECK (source IN ('moodle','guri','google')), started_at INTEGER NOT NULL, finished_at INTEGER, ok INTEGER, error_code TEXT);
INSERT INTO sync_runs_new (id, source, started_at, finished_at, ok, error_code) SELECT id, source, started_at, finished_at, ok, error_code FROM sync_runs;
DROP TABLE sync_runs;
ALTER TABLE sync_runs_new RENAME TO sync_runs;
CREATE TABLE google_events (id TEXT PRIMARY KEY, calendar_id TEXT NOT NULL, calendar_name TEXT NOT NULL, calendar_color TEXT, title TEXT NOT NULL, all_day INTEGER NOT NULL, start_at INTEGER, end_at INTEGER, start_date TEXT, end_date TEXT, location TEXT, html_link TEXT, meet_url TEXT, organizer_self INTEGER NOT NULL, organizer_name TEXT, series_key TEXT NOT NULL, response_status TEXT CHECK (response_status IN ('needsAction','declined','tentative','accepted')), first_seen_at INTEGER NOT NULL);
CREATE INDEX idx_google_events_start ON google_events(start_at);
CREATE INDEX idx_google_events_start_date ON google_events(start_date);`,
  // M7 (G2 da change add-google-workspace-integration, design §6.2)
  `CREATE TABLE mail_rules (id INTEGER PRIMARY KEY AUTOINCREMENT, position INTEGER NOT NULL, field TEXT NOT NULL CHECK (field IN ('from_email','from_contains','subject_contains','subject_mentions_course')), pattern TEXT NOT NULL DEFAULT '', category TEXT NOT NULL CHECK (category IN ('professores','coordenacao','secretaria','outros')), course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL);
CREATE TABLE mail_messages (id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, from_name TEXT NOT NULL, from_email TEXT NOT NULL, to_json TEXT NOT NULL, cc_json TEXT NOT NULL, subject TEXT NOT NULL, snippet TEXT NOT NULL, message_id_header TEXT, references_header TEXT, internal_date INTEGER NOT NULL, unread INTEGER NOT NULL, category TEXT NOT NULL CHECK (category IN ('professores','coordenacao','secretaria','outros')), course_id INTEGER, first_seen_at INTEGER NOT NULL);
CREATE INDEX idx_mail_messages_date ON mail_messages(internal_date DESC);
INSERT INTO mail_rules (position, field, pattern, category) VALUES (1,'from_contains','moodle','outros'), (2,'subject_mentions_course','','professores'), (3,'from_contains','coord','coordenacao'), (4,'from_contains','direcao','coordenacao'), (5,'from_contains','diretor','coordenacao'), (6,'from_contains','secretaria','secretaria'), (7,'from_contains','prograd','secretaria');`,
  // M8 (G4 da change add-google-workspace-integration, design §6.3)
  `CREATE TABLE chat_spaces (name TEXT PRIMARY KEY, space_type TEXT NOT NULL CHECK (space_type IN ('DIRECT_MESSAGE','GROUP_CHAT','SPACE')), display_name TEXT NOT NULL, last_active_at INTEGER, last_synced_create_time TEXT, seen_at INTEGER, first_synced_at INTEGER NOT NULL);
CREATE TABLE chat_messages (name TEXT PRIMARY KEY, space_name TEXT NOT NULL REFERENCES chat_spaces(name) ON DELETE CASCADE, sender_id TEXT NOT NULL, sender_name TEXT NOT NULL, text TEXT NOT NULL, create_time INTEGER NOT NULL, thread_name TEXT, client_id TEXT UNIQUE);
CREATE INDEX idx_chat_messages_space_time ON chat_messages(space_name, create_time);`,
  // M9 (change add-academic-record, design §5)
  `CREATE TABLE academic_components (code TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('cccg','obrigatoria','estagio','tcc','acee','outro')), ch INTEGER NOT NULL, situation TEXT NOT NULL, term_label TEXT, ideal_sem INTEGER, position INTEGER NOT NULL);
CREATE TABLE academic_attempts (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, name TEXT NOT NULL, situation TEXT NOT NULL, term_year INTEGER NOT NULL, term_period INTEGER NOT NULL, credits INTEGER, ch INTEGER NOT NULL, grade REAL, position INTEGER NOT NULL);
CREATE TABLE academic_totals (position INTEGER PRIMARY KEY, key TEXT, label TEXT NOT NULL, required INTEGER NOT NULL, completed INTEGER NOT NULL);`,
  // M10 (change improve-chat-people, design §3)
  `ALTER TABLE chat_spaces ADD COLUMN api_display_name TEXT NOT NULL DEFAULT '';
ALTER TABLE chat_spaces ADD COLUMN members_synced_at INTEGER;
CREATE TABLE chat_space_members (space_name TEXT NOT NULL REFERENCES chat_spaces(name) ON DELETE CASCADE, user_id TEXT NOT NULL, display_name TEXT NOT NULL, PRIMARY KEY (space_name, user_id));
CREATE TABLE google_people (user_id TEXT PRIMARY KEY, photo_status TEXT NOT NULL CHECK (photo_status IN ('photo','default','none','not_found')), photo_data_url TEXT, fetched_at INTEGER NOT NULL);
UPDATE chat_spaces SET api_display_name = display_name WHERE space_type <> 'DIRECT_MESSAGE' AND display_name <> 'Conversa';`,
  // M11 (change add-ru-menu, design §3)
  `CREATE TABLE ru_meals (
  date TEXT NOT NULL,
  meal TEXT NOT NULL CHECK (meal IN ('lunch','dinner')),
  main TEXT, sides TEXT, garnish TEXT, vegetarian TEXT, salad TEXT, dessert TEXT, juice TEXT,
  fetched_at INTEGER NOT NULL,
  PRIMARY KEY (date, meal)
);`,
  // M12 (change add-chat-mail-attachments, design §5.1)
  `ALTER TABLE chat_messages ADD COLUMN attachments_json TEXT NOT NULL DEFAULT '[]';`,
  // M13 (change add-class-schedule, design §2)
  `CREATE TABLE guri_schedule_slots (position INTEGER PRIMARY KEY, weekday INTEGER NOT NULL CHECK (weekday BETWEEN 1 AND 6), start_time TEXT NOT NULL, end_time TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, room TEXT, kind TEXT NOT NULL CHECK (kind IN ('teorica','pratica','extensao')), starts_on TEXT NOT NULL, ends_on TEXT NOT NULL);
ALTER TABLE academic_attempts ADD COLUMN teachers_json TEXT NOT NULL DEFAULT '[]';
CREATE TABLE google_directory_emails (name_key TEXT PRIMARY KEY, status TEXT NOT NULL CHECK (status IN ('found','not_found','ambiguous')), email TEXT, fetched_at INTEGER NOT NULL);`,
  // M14 (change add-push-notifications, design §6.1 e §16.3)
  `CREATE TABLE push_events (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL CHECK (kind IN ('new_activity','grade','chat_dm')), dedupe_key TEXT NOT NULL UNIQUE, data_json TEXT NOT NULL, created_at INTEGER NOT NULL, handled_at INTEGER);
CREATE INDEX idx_push_events_pending ON push_events(kind, handled_at);
CREATE INDEX idx_push_events_handled ON push_events(handled_at) WHERE handled_at IS NOT NULL;
CREATE TABLE push_marks (key TEXT PRIMARY KEY, created_at INTEGER NOT NULL);
CREATE INDEX idx_push_marks_created ON push_marks(created_at);
CREATE TABLE library_loans (cod_exemplar TEXT NOT NULL, cod_biblioteca_exemplar TEXT NOT NULL, title TEXT NOT NULL, kind TEXT NOT NULL, library TEXT NOT NULL, due_date TEXT NOT NULL, renewals INTEGER NOT NULL, renewals_allowed INTEGER NOT NULL, reserved INTEGER NOT NULL, PRIMARY KEY (cod_exemplar, cod_biblioteca_exemplar));`,
  // M15 (change add-task-board, design §2)
  `CREATE TABLE board_moodle_items (
  cmid INTEGER PRIMARY KEY,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  modname TEXT NOT NULL CHECK (modname IN ('assign','quiz')),
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  due_at INTEGER,
  opened_at INTEGER,
  submission_kind TEXT NOT NULL DEFAULT 'unknown' CHECK (submission_kind IN ('online','offline','unknown')),
  submitted INTEGER NOT NULL DEFAULT 0,
  late INTEGER NOT NULL DEFAULT 0,
  accepts_submission INTEGER,
  graded INTEGER NOT NULL DEFAULT 0,
  index_status_text TEXT,
  index_grade_text TEXT,
  intro_json TEXT,
  intro_truncated INTEGER NOT NULL DEFAULT 0,
  attachments_json TEXT NOT NULL DEFAULT '[]',
  page_needed INTEGER NOT NULL DEFAULT 1,
  page_read_at INTEGER,
  page_error INTEGER NOT NULL DEFAULT 0,
  missing_count INTEGER NOT NULL DEFAULT 0,
  removed_at INTEGER,
  first_seen_at INTEGER NOT NULL
);
CREATE TABLE board_cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  origin TEXT NOT NULL CHECK (origin IN ('moodle','own')),
  cmid INTEGER UNIQUE REFERENCES board_moodle_items(cmid) ON DELETE CASCADE,
  col TEXT NOT NULL CHECK (col IN ('todo','doing','blocked','ready','delivered','expired')),
  position REAL NOT NULL,
  prev_col TEXT CHECK (prev_col IS NULL OR prev_col IN ('todo','doing','blocked','ready')),
  hidden INTEGER NOT NULL DEFAULT 0,
  delivered_at INTEGER,
  delivered_manually INTEGER NOT NULL DEFAULT 0,
  delivered_late INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 5000),
  title TEXT CHECK (title IS NULL OR length(title) BETWEEN 1 AND 200),
  due_at INTEGER,
  course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL,
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 5000),
  steps_json TEXT NOT NULL DEFAULT '[]',
  links_json TEXT NOT NULL DEFAULT '[]',
  observations TEXT NOT NULL DEFAULT '' CHECK (length(observations) <= 5000),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK ((origin = 'moodle' AND cmid IS NOT NULL AND title IS NULL) OR (origin = 'own' AND cmid IS NULL AND title IS NOT NULL))
);
CREATE INDEX idx_board_cards_col ON board_cards(col, position);`,
  // M16 (change add-chat-read-sync, design §3)
  `ALTER TABLE chat_spaces ADD COLUMN google_read_at INTEGER;`,
];

function splitStatements(sql: string): string[] {
  return sql
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export async function getSchemaVersion(db: DbAdapter): Promise<number> {
  if (!(await metaTableExists(db))) return 0;
  return Number((await getMeta(db, 'schema_version')) ?? '0');
}

/** Aplica as migrations pendentes, cada uma na sua transação. Devolve a versão final. */
export async function runMigrations(db: DbAdapter, migrations: readonly string[] = MIGRATIONS): Promise<number> {
  const current = await getSchemaVersion(db);
  for (let i = current; i < migrations.length; i++) {
    const version = i + 1;
    await db.transaction(async (tx) => {
      for (const stmt of splitStatements(migrations[i]!)) await tx.run(stmt);
      await setMeta(tx, 'schema_version', String(version));
    });
  }
  return Math.max(current, migrations.length);
}
