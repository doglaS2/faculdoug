import { normalizeName } from '../../domain/text';
import { ParseError } from '../../errors';
import type {
  AcademicKind,
  AcademicTotalKey,
  GuriAcademicComponent,
  GuriAcademicTotal,
  GuriIntegralizacao,
} from '../types';
import { cleanText, decimalIn, load } from './util';

const KINDS: readonly [string, AcademicKind][] = [
  ['componentes curriculares complementares', 'cccg'],
  ['demais componentes curriculares obrigatorios', 'obrigatoria'],
  ['estagio obrigatorio', 'estagio'],
  ['trabalho de conclusao', 'tcc'],
  ['unipampa cidada', 'acee'],
];

const TOTAL_KEYS: readonly [string, AcademicTotalKey][] = [
  ['atividades complementares de graduacao', 'acg'],
  ['unipampa cidada', 'acee'],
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

/** Relatório Integralização (`visualizaRelatorio/5/...`), design.md §4.2 de add-academic-record. */
export function parseIntegralizacao(html: string): GuriIntegralizacao {
  const $ = load(html);
  const table = $('table#data_table2').first();
  if (table.length === 0) fail();

  const components: GuriAcademicComponent[] = [];
  let kind: AcademicKind | null = null;
  for (const tr of table.children('tbody').children('tr').toArray()) {
    const tds = $(tr).children('td');
    if (tds.first().attr('colspan') === '7') {
      kind = byPrefix(KINDS, cleanText(tds.first().text())) ?? 'outro';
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
  for (const tr of $('table#data_table_estrutura').children('tbody').children('tr').toArray()) {
    const tds = $(tr).children('td');
    if (tds.length < 3) continue;
    const label = cleanText(tds.eq(0).text());
    const required = cleanText(tds.eq(1).text());
    if (required === '') continue;
    totals.push({
      key: byPrefix(TOTAL_KEYS, label),
      label,
      required: Math.round(decimalIn(required) ?? fail()),
      completed: Math.round(decimalIn(cleanText(tds.eq(2).text())) ?? fail()),
    });
  }

  if (components.length === 0 || totals.length === 0) fail();
  return { components, totals };
}
