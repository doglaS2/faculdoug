import type { DbTx } from '../adapter';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

export type MailCategoryValue = 'professores' | 'coordenacao' | 'secretaria' | 'outros';
export type MailRuleField = 'from_email' | 'from_contains' | 'subject_contains' | 'subject_mentions_course';

/** Linha de `mail_rules` (design §6.2). */
export interface MailRuleRow {
  id: number;
  position: number;
  field: MailRuleField;
  pattern: string;
  category: MailCategoryValue;
  course_id: number | null;
}

export type MailRuleInput = Omit<MailRuleRow, 'id' | 'position'>;

/** Regras por `position` crescente (a primeira que casa vence, design §7.3). */
export function listMailRules(db: Exec): Promise<MailRuleRow[]> {
  return db.all<MailRuleRow>('SELECT * FROM mail_rules ORDER BY position, id');
}

/** Troca a lista inteira, com `position` = índice + 1. Roda dentro da transação do chamador. */
export async function replaceMailRules(db: Exec, rules: readonly MailRuleInput[]): Promise<void> {
  await db.run('DELETE FROM mail_rules');
  for (const [i, r] of rules.entries()) {
    await db.run('INSERT INTO mail_rules (position, field, pattern, category, course_id) VALUES (?, ?, ?, ?, ?)', [i + 1, r.field, r.pattern, r.category, r.course_id]);
  }
}
