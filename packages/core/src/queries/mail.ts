// Leitura da caixa de entrada para a API (design §10 da change add-google-workspace-integration).
import type { MailCategory, MailDetail, MailListResponse, MailRule, MailSummary } from '../api-types';
import type { MailMessageRow } from '../db/repositories/mail-messages';
import { listMailRules } from '../db/repositories/mail-rules';
import { displayCourseName, normalizeName } from '../domain/text';
import { unixToIso } from '../domain/time';
import type { ParsedBody } from '../google/mime';
import type { Reader } from './common';

export const MAIL_CATEGORIES: readonly MailCategory[] = ['professores', 'coordenacao', 'secretaria', 'outros'];

export interface MailFilters {
  category?: MailCategory;
  courseId?: number;
  unread?: boolean;
  q?: string;
}

type MailJoinRow = MailMessageRow & { shortname: string | null; fullname: string | null };

const SELECT = `SELECT m.*, c.shortname, c.fullname FROM mail_messages m LEFT JOIN courses c ON c.id = m.course_id`;

function toSummary(r: MailJoinRow): MailSummary {
  return {
    id: r.id,
    threadId: r.thread_id,
    fromName: r.from_name,
    fromEmail: r.from_email,
    subject: r.subject,
    snippet: r.snippet,
    date: unixToIso(r.internal_date),
    unread: r.unread === 1,
    category: r.category,
    courseId: r.course_id,
    courseName: r.course_id !== null && r.shortname !== null ? displayCourseName(r.shortname, r.fullname ?? '') : null,
  };
}

/**
 * `GET /api/mail/messages`: filtros com AND, `q` em `norm(subject + from_name + from_email + snippet)`,
 * ordem por `internal_date` decrescente; `counts` sobre a caixa inteira, sem os filtros.
 */
export async function mailListQuery(db: Reader, f: MailFilters): Promise<MailListResponse> {
  const all = await db.all<MailJoinRow>(`${SELECT} ORDER BY m.internal_date DESC, m.id`);
  const q = f.q !== undefined ? normalizeName(f.q) : '';
  const messages = all
    .filter(
      (r) =>
        (f.category === undefined || r.category === f.category) &&
        (f.courseId === undefined || r.course_id === f.courseId) &&
        (!f.unread || r.unread === 1) &&
        (q === '' || normalizeName(`${r.subject} ${r.from_name} ${r.from_email} ${r.snippet}`).includes(q)),
    )
    .map(toSummary);
  const counts: MailListResponse['counts'] = { todas: all.length, naoLidas: 0, professores: 0, coordenacao: 0, secretaria: 0, outros: 0 };
  for (const r of all) {
    counts[r.category]++;
    if (r.unread === 1) counts.naoLidas++;
  }
  return { messages, counts };
}

export async function mailSummaryById(db: Reader, id: string): Promise<(MailSummary & { to: string[]; cc: string[] }) | null> {
  const r = await db.get<MailJoinRow>(`${SELECT} WHERE m.id = ?`, [id]);
  if (!r) return null;
  const list = (json: string): string[] => {
    try {
      const v: unknown = JSON.parse(json);
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  };
  return { ...toSummary(r), to: list(r.to_json), cc: list(r.cc_json) };
}

/** `MailDetail` com o corpo lido na hora; `gmailUrl` abre a conversa na conta conectada (design §10). */
export function toMailDetail(base: MailSummary & { to: string[]; cc: string[] }, body: ParsedBody, googleEmail: string): MailDetail {
  return {
    ...base,
    text: body.text,
    html: body.html,
    attachments: body.attachments,
    gmailUrl: `https://mail.google.com/mail/?authuser=${encodeURIComponent(googleEmail)}#inbox/${encodeURIComponent(base.threadId)}`,
  };
}

export async function mailRulesQuery(db: Reader): Promise<MailRule[]> {
  return (await listMailRules(db)).map((r) => ({ id: r.id, position: r.position, field: r.field, pattern: r.pattern, category: r.category, courseId: r.course_id }));
}
