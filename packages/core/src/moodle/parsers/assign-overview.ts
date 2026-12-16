// Visão geral de tarefas da cadeira (add-task-board §5.1): /mod/assign/index.php → /course/overview.php.
import { load, type CheerioAPI } from 'cheerio';
import type { DomElement as Element } from './util';
import { normalizeName } from '../../domain/text';
import { ParseError } from '../../errors';
import type { AssignOverviewRow } from '../types';
import { collapse } from './util';

/** Cabeçalhos normalizados da tabela, na ordem das colunas. */
export function headersOf($: CheerioAPI, table: Element): string[] {
  const head = $(table).find('thead tr').first();
  const row = head.length > 0 ? head : $(table).find('tr').first();
  return row
    .children('th, td')
    .toArray()
    .map((c) => normalizeName($(c).text()));
}

/** Linhas de dados (sem o cabeçalho e sem `tr` de tabela aninhada). */
export function bodyRows($: CheerioAPI, table: Element): Element[] {
  return $(table)
    .find('tr')
    .toArray()
    .filter((tr) => $(tr).closest('table')[0] === table && $(tr).children('td').length > 0);
}

/** `cmid` do primeiro link da célula cujo caminho termina em `suffix`, resolvido contra `pageUrl`. */
export function cmidFromCell($: CheerioAPI, cell: Element | undefined, pageUrl: string, suffix: string): number | null {
  const href = cell ? $(cell).find('a[href]').first().attr('href') : undefined;
  if (!href) return null;
  try {
    const u = new URL(href, pageUrl);
    if (!u.pathname.endsWith(suffix)) return null;
    const id = Number(u.searchParams.get('id'));
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

const emptyToNull = (s: string) => (s === '' || s === '-' ? null : s);

export function parseAssignOverview(html: string, pageUrl: string): AssignOverviewRow[] {
  const $ = load(html);
  const tables = $('table').toArray();
  const table =
    $('table.course-overview-table').toArray()[0] ??
    tables.find((t) => {
      const h = headersOf($, t);
      return h.includes('NOME') && h.includes('STATUS DE ENVIO');
    });
  if (!table) {
    if (tables.length === 0 && $('body#page-course-overview').length > 0) return [];
    throw new ParseError('assign_overview');
  }
  const headers = headersOf($, table);
  const col = (name: string) => headers.indexOf(name);
  const iName = col('NOME');
  const iDue = col('DATA DE ENTREGA');
  const iStatus = col('STATUS DE ENVIO');
  const iGrade = col('NOTA');
  if (iName < 0 || iStatus < 0) throw new ParseError('assign_overview');

  const rows: AssignOverviewRow[] = [];
  for (const tr of bodyRows($, table)) {
    const cells = $(tr).children('td, th').toArray();
    const cmid = cmidFromCell($, cells[iName], pageUrl, '/mod/assign/view.php');
    if (cmid === null) continue;
    const text = (i: number) => (i < 0 || !cells[i] ? '' : collapse($(cells[i]).text()));
    const statusText = text(iStatus);
    const status = normalizeName(statusText);
    rows.push({
      cmid,
      dueText: emptyToNull(text(iDue)),
      statusText,
      submitted: status.includes('ENVIADO PARA AVALIACAO') || status.includes('SUBMITTED FOR GRADING'),
      gradeText: emptyToNull(text(iGrade)),
    });
  }
  return rows;
}
