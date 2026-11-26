// Termo (semestre) das cadeiras e termo atual (design.md §6.2).
import { nowInTz } from './time';

export type TermPeriod = 1 | 2 | 3;

/** `period` 3 = período especial de inverno. */
export interface TermValue {
  year: number;
  period: TermPeriod;
}

const CATEGORY = /^\s*(\d)\.\s*SEMESTRE\s*-\s*(\d{4})\s*$/i;
const SHORTNAME = /(\d{4})\s*[./]\s*([12])\b/;

/** Regras em ordem; para na primeira que casar. A classificação `inprogress` do Moodle nunca é usada. */
export function termFromMoodle(course: { category: string | null; shortname: string }): TermValue | null {
  const cat = CATEGORY.exec(course.category ?? '');
  if (cat) {
    const period = Number(cat[1]);
    return period === 1 || period === 2 ? { year: Number(cat[2]), period } : null;
  }
  const sn = SHORTNAME.exec(course.shortname);
  if (sn) return { year: Number(sn[1]), period: Number(sn[2]) as 1 | 2 };
  return null;
}

/** Janeiro a julho = período 1; agosto a dezembro = período 2 (fuso America/Sao_Paulo). */
export function termFromDate(d: Date | number): TermValue {
  const local = nowInTz(d);
  return { year: local.getFullYear(), period: local.getMonth() < 7 ? 1 : 2 };
}

export function termKey(t: TermValue): string {
  return `${t.year}-${t.period}`;
}

export function parseTermKey(s: string | null | undefined): TermValue | null {
  const m = /^(\d{4})-([123])$/.exec(s ?? '');
  return m ? { year: Number(m[1]), period: Number(m[2]) as TermPeriod } : null;
}

/** Converte as colunas `term_year`/`term_period` do banco (período 0 ou nulo = sem termo). */
export function toTerm(year: number | null | undefined, period: number | null | undefined): TermValue | null {
  if (year == null || period == null) return null;
  return period === 1 || period === 2 || period === 3 ? { year, period } : null;
}

export function isSameTerm(a: TermValue | null, b: TermValue | null): boolean {
  return a !== null && b !== null && a.year === b.year && a.period === b.period;
}

export function termLabel(t: TermValue): string {
  return t.period === 3 ? `Inverno de ${t.year}` : `${t.period}º semestre de ${t.year}`;
}

/** `meta.current_term` quando a fonte é o GURI; senão, o termo da data. */
export function currentTerm(meta: { currentTerm: string | null; source: string | null }, now: Date | number): TermValue {
  if (meta.source === 'guri') {
    const t = parseTermKey(meta.currentTerm);
    if (t) return t;
  }
  return termFromDate(now);
}
