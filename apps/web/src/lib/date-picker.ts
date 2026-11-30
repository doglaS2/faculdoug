// Lógica do seletor de data das Anotações (design.md §13.4 item 5, emenda F5.9). Datas como `YYYY-MM-DD`, dia
// do calendário sem fuso; só "hoje" depende do fuso de §6.
import { formatTz } from '@faculdoug/core';

const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

const parse = (key: string) => key.split('-').map(Number) as [number, number, number];
const toKey = (d: Date) => d.toISOString().slice(0, 10);

/** Hoje no fuso de São Paulo. */
export const todayKey = (now: Date = new Date()): string => formatTz(now, 'yyyy-MM-dd');

export function moveDays(key: string, n: number): string {
  const [y, m, d] = parse(key);
  return toKey(new Date(Date.UTC(y, m - 1, d + n)));
}

/** Mesmo dia `n` meses depois, limitado ao último dia do mês de destino. */
export function addMonthsKey(key: string, n: number): string {
  const [y, m, d] = parse(key);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return toKey(new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))));
}

const weekday = (key: string) => {
  const [y, m, d] = parse(key);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

/** Domingo (`start`) ou sábado (`end`) da semana do dia. */
export const weekEdge = (key: string, edge: 'start' | 'end'): string =>
  moveDays(key, edge === 'start' ? -weekday(key) : 6 - weekday(key));

/** 6 semanas de 7 dias, começando no domingo em ou antes do dia 1 do mês de `key`. */
export function monthGrid(key: string): string[][] {
  const first = `${key.slice(0, 7)}-01`;
  const start = weekEdge(first, 'start');
  return Array.from({ length: 6 }, (_, w) => Array.from({ length: 7 }, (_, i) => moveDays(start, w * 7 + i)));
}

/** "novembro de 2026". */
export const monthLabel = (key: string): string => `${MONTHS[parse(key)[1] - 1]} de ${parse(key)[0]}`;

/** "{d} de {mês} de {ano}", o `aria-label` de cada dia. */
export const dayLabel = (key: string): string => `${parse(key)[2]} de ${monthLabel(key)}`;

/** `dd/MM/yyyy`. */
export const displayDate = (key: string): string => {
  const [y, m, d] = key.split('-');
  return `${d}/${m}/${y}`;
};

export const sameMonth = (a: string, b: string): boolean => a.slice(0, 7) === b.slice(0, 7);
