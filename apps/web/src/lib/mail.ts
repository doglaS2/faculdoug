// Regras de tela da aba E-mail (design §12.4 da change add-google-workspace-integration), puras para teste.
import { formatTz, type MailCategory, type MailRule, type MailSummary } from '@faculdoug/core';
import { dateKey } from './format';

export type MailFilterId = MailCategory | 'todas';

export const MAIL_FILTERS: { id: MailFilterId; label: string }[] = [
  { id: 'todas', label: 'Todas' },
  { id: 'professores', label: 'Professores' },
  { id: 'coordenacao', label: 'Coordenação/Direção' },
  { id: 'secretaria', label: 'Secretaria/Institucional' },
  { id: 'outros', label: 'Outros' },
];

export const CATEGORY_LABEL: Record<MailCategory, string> = {
  professores: 'Professores',
  coordenacao: 'Coordenação/Direção',
  secretaria: 'Secretaria/Institucional',
  outros: 'Outros',
};

export const RULE_FIELD_LABEL: Record<MailRule['field'], string> = {
  from_email: 'Remetente é',
  from_contains: 'Remetente contém',
  subject_contains: 'Assunto contém',
  subject_mentions_course: 'Assunto cita uma cadeira do semestre',
};

/** Data curta da lista: hoje `HH:mm`, este ano `dd/mm`, senão `dd/mm/aa` (fuso de São Paulo). */
export function mailShortDate(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (dateKey(d) === dateKey(now)) return formatTz(d, 'HH:mm');
  if (formatTz(d, 'yyyy') === formatTz(now, 'yyyy')) return formatTz(d, 'dd/MM');
  return formatTz(d, 'dd/MM/yy');
}

/** Data completa da leitura: `dd/mm/aaaa HH:mm`. */
export const mailFullDate = (iso: string): string => formatTz(new Date(iso), 'dd/MM/yyyy HH:mm');

/** Selo da categoria: Professores leva o nome da cadeira quando há. */
export const categoryBadge = (m: Pick<MailSummary, 'category' | 'courseName'>): string =>
  m.category === 'professores' && m.courseName ? m.courseName : CATEGORY_LABEL[m.category];

export interface CourseChip {
  /** `null` = "Sem cadeira". */
  courseId: number | null;
  label: string;
  count: number;
}

/**
 * Subfiltro de Professores: as cadeiras que têm e-mail na lista (por nome) e, se houver, "Sem cadeira" no fim.
 */
export function courseChips(messages: Pick<MailSummary, 'courseId' | 'courseName'>[]): CourseChip[] {
  const byId = new Map<number, CourseChip>();
  let none = 0;
  for (const m of messages) {
    if (m.courseId === null) {
      none++;
      continue;
    }
    const chip = byId.get(m.courseId) ?? { courseId: m.courseId, label: m.courseName ?? `Cadeira ${m.courseId}`, count: 0 };
    chip.count++;
    byId.set(m.courseId, chip);
  }
  const chips = [...byId.values()].sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
  return none > 0 ? [...chips, { courseId: null, label: 'Sem cadeira', count: none }] : chips;
}

export type RuleDraft = Pick<MailRule, 'field' | 'pattern' | 'category' | 'courseId'>;

/**
 * "Classificar remetente…": uma regra `from_email` no topo da lista (design §12.4). Uma regra `from_email`
 * anterior para o mesmo endereço sai, para não sobrar uma regra morta logo abaixo.
 */
export function rulesWithSender(rules: RuleDraft[], email: string, category: MailCategory, courseId: number | null): RuleDraft[] {
  const same = (r: RuleDraft) => r.field === 'from_email' && r.pattern.trim().toLowerCase() === email.trim().toLowerCase();
  // só os campos do PUT (o corpo é `.strict()`): `id` e `position` das regras salvas ficam de fora
  const rest = rules.filter((r) => !same(r)).map(({ field, pattern, category: c, courseId: id }) => ({ field, pattern, category: c, courseId: id }));
  return [{ field: 'from_email', pattern: email, category, courseId: category === 'professores' ? courseId : null }, ...rest];
}

/** Move a regra `index` uma posição para cima (`-1`) ou para baixo (`1`); fora dos limites, nada muda. */
export function moveRule<T>(rules: T[], index: number, delta: -1 | 1): T[] {
  const to = index + delta;
  if (index < 0 || index >= rules.length || to < 0 || to >= rules.length) return rules;
  const next = [...rules];
  [next[index], next[to]] = [next[to]!, next[index]!];
  return next;
}

/** Regra pronta para salvar: padrão obrigatório, exceto na regra da cadeira. */
export const ruleIsValid = (r: RuleDraft): boolean => r.field === 'subject_mentions_course' || /[\p{L}\p{N}]/u.test(r.pattern);

/** Tamanho do anexo: "48 KB", "1,2 MB". */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
}

/** Mesma regex do servidor (design §10): rejeita vírgula, `<>`, aspas e CR/LF. */
export const EMAIL_RE = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;

/**
 * Campo Para/Cc: e-mails separados por vírgula ou ponto e vírgula. Devolve os e-mails e o primeiro inválido
 * (para "E-mail inválido: {x}"), ou `null` quando todos valem.
 */
export function parseRecipients(text: string): { emails: string[]; invalid: string | null } {
  const emails = text
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter((s) => s !== '');
  return { emails, invalid: emails.find((e) => !EMAIL_RE.test(e)) ?? null };
}
