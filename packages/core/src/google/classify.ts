// Classificação do e-mail (design D8 e §7.3 da change add-google-workspace-integration): lista ordenada de
// regras, a primeira que casa vence; a regra especial "assunto cita uma cadeira do semestre" usa as
// cadeiras do Moodle do termo atual.
import type { DbAdapter, DbTx } from '../db/adapter';
import { listMailForClassify, setMailCategory } from '../db/repositories/mail-messages';
import { listMailRules, type MailCategoryValue, type MailRuleRow } from '../db/repositories/mail-rules';
import { normalizeName } from '../domain/text';
import { loadCurrentTerm } from '../queries/common';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

export type ClassifyRule = Pick<MailRuleRow, 'field' | 'pattern' | 'category' | 'course_id'>;
export interface ClassifyCourse {
  id: number;
  shortname: string;
  fullname: string;
}
export interface ClassifyInput {
  from_name: string;
  from_email: string;
  subject: string;
}
export interface Classification {
  category: MailCategoryValue;
  course_id: number | null;
}

/** Rótulo mínimo para "assunto cita uma cadeira" casar (design §7.3). */
const MIN_LABEL = 6;
const CODE_RE = /^(\d{4,})-(.*)$/s;

const norm = normalizeName;

/**
 * Rótulos de uma cadeira, do `shortname` e do `fullname`: texto que começa com 4+ dígitos seguidos de
 * `-` dá os dígitos e o resto; senão, o texto inteiro. Normalizados, sem vazios nem repetidos.
 */
export function courseLabels(c: ClassifyCourse): string[] {
  const labels: string[] = [];
  for (const text of [c.shortname, c.fullname]) {
    const m = CODE_RE.exec(text.trim());
    for (const raw of m ? [m[1]!, m[2]!] : [text]) {
      const l = norm(raw);
      if (l !== '' && !labels.includes(l)) labels.push(l);
    }
  }
  return labels;
}

/** Cadeira citada no assunto normalizado: a do rótulo mais longo (empate: a primeira da lista). */
function mentionedCourse(subject: string, courses: readonly { id: number; labels: string[] }[]): number | null {
  let best: { id: number; len: number } | null = null;
  for (const c of courses) {
    for (const l of c.labels) {
      if (l.length >= MIN_LABEL && subject.includes(l) && (!best || l.length > best.len)) best = { id: c.id, len: l.length };
    }
  }
  return best?.id ?? null;
}

/** Classificador com as regras e cadeiras já preparadas (normalização feita uma vez). */
export function createClassifier(rules: readonly ClassifyRule[], courses: readonly ClassifyCourse[]): (m: ClassifyInput) => Classification {
  const prepared = rules.map((r) => ({ ...r, p: norm(r.pattern) }));
  const labelled = courses.map((c) => ({ id: c.id, labels: courseLabels(c) }));
  return (m) => {
    const fromEmail = norm(m.from_email);
    const from = norm(`${m.from_name} ${m.from_email}`);
    const subject = norm(m.subject);
    for (const r of prepared) {
      if (r.field === 'subject_mentions_course') {
        const id = mentionedCourse(subject, labelled);
        if (id !== null) return { category: r.category, course_id: id };
        continue;
      }
      const hit = r.field === 'from_email' ? fromEmail === r.p : (r.field === 'from_contains' ? from : subject).includes(r.p);
      if (hit) return { category: r.category, course_id: r.course_id };
    }
    return { category: 'outros', course_id: null };
  };
}

export function classifyMail(m: ClassifyInput, rules: readonly ClassifyRule[], courses: readonly ClassifyCourse[]): Classification {
  return createClassifier(rules, courses)(m);
}

/** Classificador com as regras guardadas e as cadeiras do Moodle do termo atual. */
export async function loadClassifier(db: Exec, now: number): Promise<(m: ClassifyInput) => Classification> {
  const term = await loadCurrentTerm(db, now);
  const courses = await db.all<ClassifyCourse>('SELECT id, shortname, fullname FROM courses WHERE term_year = ? AND term_period = ? ORDER BY id', [term.year, term.period]);
  return createClassifier(await listMailRules(db), courses);
}

/** Reclassifica todas as linhas de `mail_messages` dentro da transação do chamador, sem rede. */
export async function reclassifyMailIn(tx: Exec, now: number): Promise<void> {
  const classify = await loadClassifier(tx, now);
  for (const m of await listMailForClassify(tx)) {
    const c = classify(m);
    if (c.category !== m.category || c.course_id !== m.course_id) await setMailCategory(tx, m.id, c.category, c.course_id);
  }
}

/** Reclassifica todas as linhas de `mail_messages` numa transação, sem rede (design §7.3). */
export async function reclassifyAllMail(db: DbAdapter, now: number): Promise<void> {
  await db.transaction((tx) => reclassifyMailIn(tx, now));
}
