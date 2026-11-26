import { ParseError } from '../../errors';
import type { GuriAttendanceRecord, GuriAttendanceStatus, GuriDiary } from '../types';
import { cleanText, intIn, load } from './util';

const STATUS_BY_ALT: Record<string, GuriAttendanceStatus> = {
  Presença: 'presente',
  'Falta Justificada': 'justificada',
  Falta: 'falta',
};
const DATE = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const orNull = (s: string | undefined) => (s && s !== '' ? s : null);

/** Frequência de `/pta/diario/visualizar/<planoId>` (design.md §6.7). */
export function parseDiary(html: string): GuriDiary {
  const $ = load(html);
  const text = $.root().text().normalize('NFC');
  const aulas = /Aulas lançadas:\s*(\d+)/.exec(text);
  const pmj = /Presenças \+ Aulas recuperadas\/Faltas Justificadas:\s*(\d+)/.exec(text);
  if (!aulas || !pmj) throw new ParseError('diario_visualizar');
  const aulasLancadas = Number(aulas[1]);
  const presencasMaisJustificadas = Number(pmj[1]);

  // Carga horária: 5º número da primeira linha de dados da tabela "Teórica | Prática | … | Total".
  let chTotal: number | null = null;
  $('table').each((_, table) => {
    if (chTotal !== null) return;
    const head = $(table)
      .find('th')
      .toArray()
      .map((th) => cleanText($(th).text()))
      .filter((s) => s !== '');
    if (head.join('|') !== 'Teórica|Prática|Semipresencial|Outros|Total') return;
    const dataRow = $(table)
      .find('tr')
      .toArray()
      .find((tr) => $(tr).children('td').length > 0);
    const nums = dataRow
      ? $(dataRow)
          .children('td')
          .toArray()
          .map((td) => intIn($(td).text()))
          .filter((n): n is number => n !== null)
      : [];
    chTotal = nums[4] ?? null;
  });

  const records: GuriAttendanceRecord[] = [];
  let unknownAltCount = 0;
  let foundRows = 0;
  $('tr').each((_, tr) => {
    const tds = $(tr).children('td');
    const first = cleanText(tds.first().text());
    const m = DATE.exec(first);
    const img = $(tr).find('img[alt]').first();
    if (!m || img.length === 0) return;
    foundRows++;
    const status = STATUS_BY_ALT[(img.attr('alt') ?? '').normalize('NFC')];
    if (!status) {
      unknownAltCount++;
      return;
    }
    const cell = (i: number) => orNull(cleanText(tds.eq(i).text()));
    records.push({
      seq: records.length,
      date: `${m[3]}-${m[2]}-${m[1]}`,
      modalidade: cell(1),
      tipo: cell(2),
      conteudo: cell(3),
      status,
    });
  });

  const count = (s: GuriAttendanceStatus) => records.filter((r) => r.status === s).length;
  const headerFaltas = Math.max(0, aulasLancadas - presencasMaisJustificadas);
  const mismatch = records.length !== aulasLancadas;
  const noStructure = foundRows === 0;
  return {
    aulasLancadas,
    presencasMaisJustificadas,
    chTotal,
    records,
    presencas: noStructure ? null : count('presente'),
    justificadas: noStructure ? null : count('justificada'),
    faltas: noStructure || mismatch ? headerFaltas : count('falta'),
    unknownAltCount,
    warnings: mismatch ? ['count_mismatch'] : [],
  };
}
