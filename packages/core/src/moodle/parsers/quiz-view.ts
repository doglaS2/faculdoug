// Página do questionário (add-task-board §5.4): /mod/quiz/view.php?id=<cmid>.
import { load, type CheerioAPI } from 'cheerio';
import { normalizeName } from '../../domain/text';
import { ParseError } from '../../errors';
import type { QuizView } from '../types';
import { parseIntro } from './intro';
import { collapse } from './util';

/** Valor do primeiro `<strong>` de `activity-dates` cujo rótulo normalizado está em `labels`. */
export function activityDate($: CheerioAPI, labels: string[]): string | null {
  for (const div of $('[data-region="activity-dates"] > div').toArray()) {
    const strong = $(div).children('strong').first();
    if (!labels.includes(normalizeName(strong.text()))) continue;
    const copy = $(div).clone();
    copy.children('strong').first().remove();
    const text = collapse(copy.text());
    return text === '' ? null : text;
  }
  return null;
}

const FINISHED = new Set(['FINALIZADA', 'FINISHED']);
const STATE_LABELS = new Set(['SITUACAO', 'STATE']);

export function parseQuizView(html: string, pageUrl?: string): QuizView {
  const $ = load(html);
  if ($('body#page-mod-quiz-view').length === 0) throw new ParseError('quiz_view');
  const finished = $('#region-main ul.list-unstyled .card tr')
    .toArray()
    .some((tr) => STATE_LABELS.has(normalizeName($(tr).children('th').first().text())) && FINISHED.has(normalizeName($(tr).children('td').first().text())));
  const intro = $('div#intro.activity-description').first();
  return {
    openedText: activityDate($, ['ABERTO', 'ABRE', 'OPENED', 'OPENS']),
    closeText: activityDate($, ['FECHADO', 'FECHA', 'CLOSED', 'CLOSES']),
    finished,
    intro: intro.length > 0 ? parseIntro($, intro, pageUrl) : null,
  };
}
