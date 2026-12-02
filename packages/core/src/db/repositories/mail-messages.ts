import type { DbTx } from '../adapter';
import type { MailCategoryValue } from './mail-rules';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

/** Linha de `mail_messages` (design §6.2): só metadados, nunca o corpo. */
export interface MailMessageRow {
  id: string;
  thread_id: string;
  from_name: string;
  from_email: string;
  /** Lista JSON de e-mails. */
  to_json: string;
  cc_json: string;
  subject: string;
  snippet: string;
  message_id_header: string | null;
  references_header: string | null;
  /** Segundos Unix UTC. */
  internal_date: number;
  unread: number;
  category: MailCategoryValue;
  course_id: number | null;
  first_seen_at: number;
}

export type MailMessageInput = Omit<MailMessageRow, 'first_seen_at'>;

export async function listMailIds(db: Exec): Promise<Set<string>> {
  return new Set((await db.all<{ id: string }>('SELECT id FROM mail_messages')).map((r) => r.id));
}

export function getMailMessage(db: Exec, id: string): Promise<MailMessageRow | undefined> {
  return db.get<MailMessageRow>('SELECT * FROM mail_messages WHERE id = ?', [id]);
}

export function listMailForClassify(db: Exec): Promise<Pick<MailMessageRow, 'id' | 'from_name' | 'from_email' | 'subject' | 'category' | 'course_id'>[]> {
  return db.all('SELECT id, from_name, from_email, subject, category, course_id FROM mail_messages');
}

export async function setMailCategory(db: Exec, id: string, category: MailCategoryValue, courseId: number | null): Promise<void> {
  await db.run('UPDATE mail_messages SET category = ?, course_id = ? WHERE id = ?', [category, courseId, id]);
}

export async function markMailRead(db: Exec, id: string): Promise<void> {
  await db.run('UPDATE mail_messages SET unread = 0 WHERE id = ?', [id]);
}

/**
 * Grava o retrato da caixa (design §7.2 passo 5), dentro da transação do chamador: insere as novas,
 * atualiza `unread` de todas pelo conjunto de não lidos e apaga as linhas fora da janela.
 */
export async function applyMailSnapshot(
  db: Exec,
  s: { inserts: readonly MailMessageInput[]; windowIds: ReadonlySet<string>; unreadIds: ReadonlySet<string>; now: number },
): Promise<void> {
  for (const m of s.inserts) {
    await db.run(
      `INSERT INTO mail_messages (id, thread_id, from_name, from_email, to_json, cc_json, subject, snippet, message_id_header, references_header,
         internal_date, unread, category, course_id, first_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
      [m.id, m.thread_id, m.from_name, m.from_email, m.to_json, m.cc_json, m.subject, m.snippet, m.message_id_header, m.references_header, m.internal_date, m.unread, m.category, m.course_id, s.now],
    );
  }
  for (const { id, unread } of await db.all<{ id: string; unread: number }>('SELECT id, unread FROM mail_messages')) {
    if (!s.windowIds.has(id)) {
      await db.run('DELETE FROM mail_messages WHERE id = ?', [id]);
      continue;
    }
    const now = s.unreadIds.has(id) ? 1 : 0;
    if (now !== unread) await db.run('UPDATE mail_messages SET unread = ? WHERE id = ?', [now, id]);
  }
}
