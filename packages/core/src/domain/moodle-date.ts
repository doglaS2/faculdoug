// Data do Moodle em português (add-task-board §5.6): "<dia da semana>, d <mês abreviado>. aaaa, hh:mm".
import { localTimeToUnix } from './time';

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const DATE_RE = /(\d{1,2}) (jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\.? (\d{4}),? (\d{1,2}):(\d{2})/i;

/** Segundos Unix da data em hora local de São Paulo, ou `null` quando o texto não traz uma data válida. */
export function parseMoodleDate(text: string): number | null {
  const m = DATE_RE.exec(text);
  if (!m) return null;
  const day = Number(m[1]);
  const month = MONTHS.indexOf(m[2]!.toLowerCase()) + 1;
  const year = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  if (hour > 23 || minute > 59 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return null;
  const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return localTimeToUnix(date, hour * 60 + minute);
}
