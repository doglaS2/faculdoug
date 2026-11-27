import { ParseError } from '../../errors';
import type { GuriDiaryListItem } from '../types';
import { cleanText, intIn, load } from './util';

function periodOf(semestre: string): 0 | 1 | 2 | 3 {
  if (/inverno/i.test(semestre)) return 3;
  const m = /^([12])\.\s*Semestre$/i.exec(semestre);
  return m ? (Number(m[1]) as 1 | 2) : 0;
}

/** Turmas de `/pta/diario/`, de todos os semestres (design.md §6.7). */
export function parseDiaryList(html: string): GuriDiaryListItem[] {
  const $ = load(html);
  const rows = $('tr[id^="linha_"]').toArray();
  const hasTable = $('th')
    .toArray()
    .some((th) => cleanText($(th).text()) === 'Componente Curricular');
  if (rows.length === 0 && !hasTable) throw new ParseError('diario');
  return rows.map((tr) => {
    const td = $(tr)
      .children('td')
      .toArray()
      .map((c) => cleanText($(c).text()));
    const planoId = intIn(td[0] ?? '');
    const componente = td[1] ?? '';
    const dash = componente.indexOf('-');
    const year = intIn(td[4] ?? '');
    if (planoId === null || dash < 0 || year === null) throw new ParseError('diario');
    const period = periodOf(td[2] ?? '');
    return {
      planoId,
      code: componente.slice(0, dash).trim(),
      name: componente.slice(dash + 1).trim(),
      period,
      chTotal: intIn(td[3] ?? '') ?? 0,
      year,
      term: period === 0 ? null : { year, period },
    };
  });
}
