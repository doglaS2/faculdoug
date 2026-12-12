import { normalizeName } from '../../domain/text';
import { ParseError } from '../../errors';
import type {
  AcademicKind,
  AcademicTotalKey,
  GuriAcademicComponent,
  GuriAcademicTotal,
  GuriCourseHeader,
  GuriIntegralizacao,
} from '../types';
import { cleanText, decimalIn, load, type CheerioAPI } from './util';

const KINDS: readonly [string, AcademicKind][] = [
  ['componentes curriculares complementares', 'cccg'],
  ['demais componentes curriculares obrigatorios', 'obrigatoria'],
  ['estagio obrigatorio', 'estagio'],
  ['trabalho de conclusao', 'tcc'],
  ['unipampa cidada', 'acee'],
  ['unipampa na comunidade', 'acee'],
];

const TOTAL_KEYS: readonly [string, AcademicTotalKey][] = [
  ['atividades complementares de graduacao', 'acg'],
  ['unipampa cidada', 'acee'],
  ['unipampa na comunidade', 'acee'],
  ['componentes curriculares complementares', 'cccg'],
  ['demais componentes curriculares obrigatorios', 'obrigatorias'],
  ['trabalho de conclusao', 'tcc'],
  ['estagio obrigatorio', 'estagio'],
  ['atividades curriculares de extensao vinculadas', 'acev'],
];

/** Valor da primeira entrada cujo prefixo casa com o rótulo normalizado (sem acento, minúsculo). */
function byPrefix<T>(table: readonly [string, T][], label: string): T | null {
  const norm = normalizeName(label).toLowerCase();
  return table.find(([prefix]) => norm.startsWith(prefix))?.[1] ?? null;
}

const fail = (): never => {
  throw new ParseError('integralizacao');
};

/** Corta um rótulo em 80 caracteres (code points), sem partir um par substituto. */
export function capLabel(s: string): string {
  return [...s].slice(0, 80).join('');
}

/** Corta cada rótulo em 80 caracteres (code points), tira repetidos depois do corte e fica com os 20 primeiros. */
export function capLabels(labels: readonly string[]): string[] {
  const out: string[] = [];
  for (const l of labels) {
    const cut = capLabel(l);
    if (!out.includes(cut)) out.push(cut);
    if (out.length === 20) break;
  }
  return out;
}

const HEADER_FIELDS = {
  curso: 'name',
  'versao curriculo': 'curriculumVersion',
  'codigo emec do curso': 'emec',
} as const;

/**
 * Curso, versão do currículo e e-MEC do cabeçalho (pares `<label>` + `<input readonly value>`;
 * design.md §5.2 de add-multi-course-curricula). Nenhum outro campo do cabeçalho é lido.
 */
function parseHeader($: CheerioAPI): GuriCourseHeader | null {
  const found: Partial<Record<(typeof HEADER_FIELDS)[keyof typeof HEADER_FIELDS], string | null>> = {};
  for (const label of $('label').toArray()) {
    const key = normalizeName(cleanText($(label).text()).replace(/:$/, '')).toLowerCase();
    const field = HEADER_FIELDS[key as keyof typeof HEADER_FIELDS];
    if (field === undefined || field in found) continue;
    const value = cleanText($(label).next('input').attr('value') ?? '');
    found[field] = value === '' ? null : value;
  }
  if (!found.name) return null;
  return { name: found.name, curriculumVersion: found.curriculumVersion ?? null, emec: found.emec ?? null };
}

/** Relatório Integralização (`visualizaRelatorio/5/...`), design.md §4.2 de add-academic-record. */
export function parseIntegralizacao(html: string): GuriIntegralizacao {
  const $ = load(html);
  const table = $('table#data_table2').first();
  if (table.length === 0) fail();

  const components: GuriAcademicComponent[] = [];
  const unknownCategories: string[] = [];
  let kind: AcademicKind | null = null;
  for (const tr of table.children('tbody').children('tr').toArray()) {
    const tds = $(tr).children('td');
    if (tds.first().attr('colspan') === '7') {
      const title = cleanText(tds.first().text());
      kind = byPrefix(KINDS, title) ?? 'outro';
      if (kind === 'outro') unknownCategories.push(title);
      continue;
    }
    if (tds.length !== 7 || tds.toArray().some((td) => $(td).attr('colspan') !== undefined)) continue;
    if (kind === null) fail();
    const cell = (i: number) => cleanText(tds.eq(i).text());
    const term = cell(5);
    const ideal = cell(6);
    components.push({
      code: cell(0),
      name: cell(1),
      kind: kind!,
      ch: Math.round(decimalIn(cell(2)) ?? fail()),
      situation: cell(4),
      termLabel: term === '' || term === 'Não Consta' ? null : term,
      idealSem: /^\d+$/.test(ideal) ? Number(ideal) : null,
    });
  }

  const totals: GuriAcademicTotal[] = [];
  const unknownTotals: string[] = [];
  for (const tr of $('table#data_table_estrutura').children('tbody').children('tr').toArray()) {
    const tds = $(tr).children('td');
    if (tds.length < 3) continue;
    const label = cleanText(tds.eq(0).text());
    const required = cleanText(tds.eq(1).text());
    if (required === '') continue;
    const key = byPrefix(TOTAL_KEYS, label);
    if (key === null) unknownTotals.push(label);
    totals.push({
      key,
      label,
      required: Math.round(decimalIn(required) ?? fail()),
      completed: Math.round(decimalIn(cleanText(tds.eq(2).text())) ?? fail()),
    });
  }

  if (components.length === 0 || totals.length === 0) fail();
  return {
    header: parseHeader($),
    components,
    totals,
    unknown: { categories: capLabels(unknownCategories), totals: capLabels(unknownTotals) },
  };
}
