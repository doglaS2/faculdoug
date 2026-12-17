import { load, type CheerioAPI } from 'cheerio';
import { normalizeName } from '../../domain/text';
import { ParseError } from '../../errors';
import type { AssignField, AssignView } from '../types';
import { parseIntro, safeUrl } from './intro';
import { activityDate } from './quiz-view';
import { collapse } from './util';

const STATUS_FIELDS: [AssignField, string[]][] = [
  ['submissionStatus', ['STATUS DE ENVIO', 'STATUS DO ENVIO', 'SUBMISSION STATUS']],
  ['gradingStatus', ['STATUS DA AVALIACAO', 'STATUS DE AVALIACAO', 'GRADING STATUS']],
  ['dueText', ['DATA DE ENTREGA', 'DUE DATE']],
  ['timeRemainingText', ['TEMPO RESTANTE', 'TIME REMAINING']],
  ['files', ['ENVIOS DE ARQUIVO', 'ENVIO DE ARQUIVOS', 'FILE SUBMISSIONS']],
];
const FEEDBACK_FIELDS: [AssignField, string[]][] = [
  ['grade', ['NOTA', 'GRADE']],
  ['feedbackText', ['COMENTARIOS DE FEEDBACK', 'COMENTARIOS', 'FEEDBACK COMMENTS']],
];
const ORDER: AssignField[] = ['submissionStatus', 'gradingStatus', 'dueText', 'timeRemainingText', 'files', 'grade', 'feedbackText'];

type Sel = ReturnType<CheerioAPI>;

interface Row {
  label: string;
  value: Sel;
}

/** Linhas diretas da tabela: `tr` dentro de `td` (tabela escrita pelo aluno no "Texto online") fica de fora (§5.3). */
function rows($: CheerioAPI, selector: string): Row[] {
  return $(selector)
    .toArray()
    .filter((tr) => $(tr).parents('td').length === 0)
    .map((tr) => {
      const th = $(tr).children('th').first();
      const tds = $(tr).children('td');
      if (th.length > 0) return { label: normalizeName(th.text()), value: tds.eq(0) };
      return { label: normalizeName(tds.first().text()), value: tds.eq(1) };
    });
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Status e feedback de `/mod/assign/view.php?id=<cmid>` (design.md §6.5), mais os campos do quadro
 * (add-task-board §5.3). `pageUrl` resolve links relativos do texto do professor e dos anexos.
 */
export async function parseAssignView(html: string, pageUrl?: string): Promise<AssignView> {
  const $ = load(html);
  const statusRows = rows($, '.submissionstatustable tr');
  if (statusRows.length === 0) throw new ParseError('assign_view');

  const found = new Map<AssignField, Sel>();
  const match = (list: Row[], fields: [AssignField, string[]][]) => {
    for (const row of list) {
      const hit = fields.find(([field, prefixes]) => !found.has(field) && prefixes.some((p) => row.label.startsWith(p)));
      if (hit) found.set(hit[0], row.value);
    }
  };
  match(statusRows, STATUS_FIELDS);
  match(rows($, '.feedback tr'), FEEDBACK_FIELDS);

  const text = (field: AssignField): string | null => {
    const el = found.get(field);
    if (!el) return null;
    const t = collapse(el.text());
    return t === '' ? null : t;
  };

  // Moodle real: a data de entrega fica em activity-dates, não na tabela de status (§6.5).
  let dueFromDates: string | null = null;
  if (text('dueText') === null) {
    for (const div of $('[data-region="activity-dates"] > div').toArray()) {
      const strong = $(div).children('strong').first();
      const label = normalizeName(strong.text());
      if (label !== 'VENCIMENTO' && label !== 'DUE') continue;
      const copy = $(div).clone();
      copy.children('strong').first().remove();
      const text = collapse(copy.text());
      dueFromDates = text === '' ? null : text;
      break;
    }
  }

  const filesEl = found.get('files');
  const files = filesEl
    ? filesEl
        .find('a')
        .toArray()
        .map((a) => collapse($(a).text()))
        .filter((t) => t !== '')
    : [];

  const submissionStatus = text('submissionStatus');
  const grade = text('grade');
  const feedbackText = text('feedbackText');
  const normStatus = normalizeName(submissionStatus ?? '');
  const introEl = $('div#intro.activity-description').first();
  const origin = pageUrl ? new URL(pageUrl).origin : null;
  const attachments = $('a[href*="/mod_assign/introattachment/"]')
    .toArray()
    .flatMap((a) => {
      const url = safeUrl($(a).attr('href'), pageUrl);
      const name = collapse($(a).text());
      // Só anexos do próprio Moodle: sem a URL da página não há como conferir a origem.
      return url && name !== '' && origin !== null && new URL(url).origin === origin ? [{ name, url }] : [];
    });
  return {
    openedText: activityDate($, ['ABERTO', 'ABRE', 'OPENED', 'OPENS']),
    offline: normStatus.includes('NAO REQUER O ENVIO ONLINE') || normStatus.includes('DOES NOT REQUIRE ONLINE SUBMISSION'),
    late: found.get('timeRemainingText')?.hasClass('latesubmission') ?? false,
    acceptsSubmission:
      $('form input[name="action"][value="editsubmission"]').length > 0 || $('a[href*="action=editsubmission"]').length > 0,
    intro: introEl.length > 0 ? parseIntro($, introEl, pageUrl) : null,
    attachments,
    submissionStatus,
    gradingStatus: text('gradingStatus'),
    dueText: dueFromDates ?? text('dueText'),
    timeRemainingText: text('timeRemainingText'),
    files,
    grade,
    feedbackText,
    submitted: normStatus.includes('ENVIADO PARA AVALIACAO') || normStatus.includes('SUBMITTED FOR GRADING'),
    feedbackHash: grade === null && feedbackText === null ? null : await sha256Hex(`${grade ?? ''}\n${feedbackText ?? ''}`),
    matchedLabels: ORDER.filter((f) => found.has(f) || (f === 'dueText' && dueFromDates !== null)),
  };
}
