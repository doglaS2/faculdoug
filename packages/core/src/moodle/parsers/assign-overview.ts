// Visão geral de tarefas da cadeira (add-task-board §5.1): /mod/assign/index.php → /course/overview.php.
import { load } from 'cheerio';
import { normalizeName } from '../../domain/text';
import { ParseError } from '../../errors';
import type { AssignOverviewRow } from '../types';
import { bodyRows, cmidFromCell, collapse, emptyToNull, headersOf } from './util';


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
