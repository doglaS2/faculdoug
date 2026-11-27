// Formatação de datas da interface; todo cálculo com fuso passa por `core/domain/time.ts`.
import { formatTz, nowInTz } from '@faculdoug/core';

const WEEKDAY_SHORT = ['dom.', 'seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.'];

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Contagem regressiva textual: "em 1 dia e 3 h", "em 5 h e 30 min", "em 12 min". */
export function countdownText(due: Date, now: Date = new Date()): string {
  const ms = due.getTime() - now.getTime();
  if (ms <= 0) return 'prazo encerrado';
  const totalMin = Math.floor(ms / 60000);
  if (totalMin < 1) return 'em menos de 1 min';
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return `em ${plural(days, 'dia', 'dias')}${hours > 0 ? ` e ${hours} h` : ''}`;
  if (hours > 0) return `em ${hours} h${mins > 0 ? ` e ${mins} min` : ''}`;
  return `em ${mins} min`;
}

export const dateKey = (d: Date | number): string => formatTz(d, 'yyyy-MM-dd');

/** "Hoje", "Amanhã" ou "sex., 28 nov.". */
export function dayLabel(d: Date, now: Date = new Date()): string {
  const key = dateKey(d);
  if (key === dateKey(now)) return 'Hoje';
  const tomorrow = nowInTz(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (key === dateKey(tomorrow)) return 'Amanhã';
  return `${WEEKDAY_SHORT[nowInTz(d).getDay()]}, ${nowInTz(d).getDate()} ${formatTz(d, 'MMM')}.`;
}

export const timeLabel = (d: Date): string => formatTz(d, 'HH:mm');

/** "quinta-feira, 26 de novembro". */
export const todayLongLabel = (now: Date = new Date()): string => formatTz(now, "EEEE, d 'de' MMMM");

export const shortDateTime = (d: Date): string => formatTz(d, "dd/MM 'às' HH:mm");

export function groupByDay<T>(items: T[], at: (item: T) => string, now: Date = new Date()) {
  const groups: { key: string; label: string; items: T[] }[] = [];
  for (const item of items) {
    const d = new Date(at(item));
    const key = dateKey(d);
    const last = groups.at(-1);
    if (last?.key === key) last.items.push(item);
    else groups.push({ key, label: dayLabel(d, now), items: [item] });
  }
  return groups;
}

/** Frequência em pt-BR com 1 casa: 86.4 vira "86,4%". */
export const percentLabel = (freq: number): string =>
  `${freq.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

/** "{faltas} faltas · {aulasLancadas} aulas lançadas", no singular quando é 1. */
export const absencesLine = (faltas: number, aulas: number): string =>
  `${plural(faltas, 'falta', 'faltas')} · ${plural(aulas, 'aula lançada', 'aulas lançadas')}`;

export const ATTENDANCE_STATUS_LABEL = { ok: 'Em dia', atencao: 'Atenção', risco: 'Em risco' } as const;

/** Um card por grupo (design.md §8.5): soma as cargas do mesmo grupo em períodos diferentes. */
export function aggregateHourGroups<T extends { grupo: string; periodo: string; chSolicitada: number; chAprovada: number }>(
  groups: T[],
): { grupo: string; periodos: string[]; chSolicitada: number; chAprovada: number }[] {
  const by = new Map<string, { grupo: string; periodos: string[]; chSolicitada: number; chAprovada: number }>();
  for (const g of groups) {
    const cur = by.get(g.grupo) ?? { grupo: g.grupo, periodos: [], chSolicitada: 0, chAprovada: 0 };
    cur.periodos.push(g.periodo);
    cur.chSolicitada += g.chSolicitada;
    cur.chAprovada += g.chAprovada;
    by.set(g.grupo, cur);
  }
  return [...by.values()];
}

/** Cumprimento do Início (design.md §13.4 item 1), pela hora em São Paulo. */
export function greetingLabel(now: Date = new Date()): 'Bom dia' | 'Boa tarde' | 'Boa noite' {
  const h = nowInTz(now).getHours();
  if (h >= 5 && h < 12) return 'Bom dia';
  if (h >= 12 && h < 18) return 'Boa tarde';
  return 'Boa noite';
}

/** `dueDate` de anotação (`yyyy-MM-dd`) no formato `dd/MM/yyyy` (design.md §13.4 item 1). */
export const noteDateLabel = (dueDate: string): string => {
  const [y, m, d] = dueDate.split('-');
  return `${d}/${m}/${y}`;
};
