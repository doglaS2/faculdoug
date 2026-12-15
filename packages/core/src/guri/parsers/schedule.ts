import { ParseError } from '../../errors';
import type { GuriClassKind, GuriScheduleSlot } from '../types';
import { cleanText, load } from './util';

const WEEKDAY: Record<string, GuriScheduleSlot['weekday']> = {
  'Segunda-feira': 1,
  'Terça-feira': 2,
  'Quarta-feira': 3,
  'Quinta-feira': 4,
  'Sexta-feira': 5,
  Sábado: 6,
};

const KINDS: readonly GuriClassKind[] = ['teorica', 'pratica', 'extensao'];

const fail = (): never => {
  throw new ParseError('meus_horarios_grade');
};

const noAccents = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '');

/** `dd/mm/aaaa` capturado em `yyyy-MM-dd`. */
const isoDate = (m: RegExpExecArray) => `${m[3]}-${m[2]}-${m[1]}`;

/**
 * Grade semanal de `/pta/painel/meusHorarios/` (design §3 de add-class-schedule): uma entrada por
 * `div.mh_cada_materia_horario`, na ordem das colunas (segunda a sábado) e do documento. A entrada
 * "Extensao sem Horario" não tem horário e é descartada (D6).
 */
export function parseSchedule(html: string): GuriScheduleSlot[] {
  const $ = load(html);
  const tables = $('div.mh_tabela_horarios');
  if (tables.length === 0) return fail();
  const slots: GuriScheduleSlot[] = [];

  for (const column of tables.find('div.mh_coluna_dia').toArray()) {
    const header = $(column).find('header.mh_cabecalho_dia').first();
    const weekday = header.length ? WEEKDAY[cleanText(header.text())] : undefined;
    if (weekday === undefined) return fail();

    for (const item of $(column).find('div.mh_cada_materia_horario').toArray()) {
      const $item = $(item);
      const label = $item.find('p.mh_label').first();
      const kind = label.length ? KINDS.find((k) => label.hasClass(`mh_label_${k}`)) : undefined;
      if (kind === undefined) return fail();
      if (kind === 'extensao' && noAccents(cleanText(label.text())).toLowerCase() === 'extensao sem horario') continue;

      const time = /^(\d{2}):(\d{2}) - (\d{2}):(\d{2})$/.exec(cleanText($item.find('div.mh_horario span').first().text()));
      if (!time || Number(time[1]) > 23 || Number(time[2]) > 59 || Number(time[3]) > 23 || Number(time[4]) > 59) return fail();
      const start = `${time[1]}:${time[2]}`;
      const end = `${time[3]}:${time[4]}`;
      if (!(start < end)) return fail();

      const periods = $item.find('div.mh_periodos p');
      const from = /^De:\s*(\d{2})\/(\d{2})\/(\d{4})$/.exec(cleanText(periods.eq(0).text()));
      const until = /^Até:\s*(\d{2})\/(\d{2})\/(\d{4})$/.exec(cleanText(periods.eq(1).text()));
      if (!from || !until) return fail();
      const startsOn = isoDate(from);
      const endsOn = isoDate(until);
      if (startsOn > endsOn) return fail();

      const name = cleanText($item.find('h4.mh_titulo_materia').first().text());
      if (name === '') return fail();

      const codeLines = $item.find('p.mh_codigo_materia');
      const code = /^\d+(?:\/\d+)* - (\S+) \|/.exec(cleanText(codeLines.eq(0).text()));
      if (!code) return fail();

      const roomText = cleanText(codeLines.eq(1).text())
        .replace(/\s*Sala Nº:\s*\S*$/u, '')
        .trim();

      slots.push({ weekday, start, end, code: code[1]!, name, room: roomText === '' ? null : roomText, kind, startsOn, endsOn });
    }
  }
  return slots;
}
