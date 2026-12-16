// Índice de questionários da cadeira (add-task-board §5.2): /mod/quiz/index.php?id=<curso>.
import { load } from 'cheerio';
import { normalizeName } from '../../domain/text';
import { ParseError } from '../../errors';
import type { QuizIndexRow } from '../types';
import { bodyRows, cmidFromCell, headersOf } from './assign-overview';
import { collapse } from './util';

/** A nota do índice só conta quando a parte antes da primeira "/" começa com dígito (design D9). */
export function isQuizGrade(text: string | null): boolean {
  return /^\d/.test((text ?? '').trim().split('/')[0]!.trim());
}

const emptyToNull = (s: string) => (s === '' || s === '-' ? null : s);
/** "Não há Questionários" (pt-BR) / "There are no Quizzes" (en): lista vazia do Moodle. */
const EMPTY_LIST = /\b(NAO HA|THERE ARE NO)\b/;

export function parseQuizIndex(html: string, pageUrl: string): QuizIndexRow[] {
  const $ = load(html);
  const table = $('table.generaltable')
    .toArray()
    .find((t) => headersOf($, t).includes('NOME'));
  if (!table) {
    if (EMPTY_LIST.test(normalizeName($('#region-main, body').first().text()))) return [];
    throw new ParseError('quiz_index');
  }
  const headers = headersOf($, table);
  const iName = headers.indexOf('NOME');
  const iClose = headers.findIndex((h) => /\b(ENCERRA|FECHA|CLOSES)\b/.test(h));
  const iGrade = headers.indexOf('NOTA');
  const rows: QuizIndexRow[] = [];
  for (const tr of bodyRows($, table)) {
    const cells = $(tr).children('td, th').toArray();
    const cmid = cmidFromCell($, cells[iName], pageUrl, '/mod/quiz/view.php');
    if (cmid === null) continue;
    const text = (i: number) => (i < 0 || !cells[i] ? '' : collapse($(cells[i]).text()));
    rows.push({ cmid, closeText: emptyToNull(text(iClose)), gradeText: emptyToNull(text(iGrade)) });
  }
  return rows;
}
