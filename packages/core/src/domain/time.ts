// Único ponto de cálculo e formatação de data com fuso (design.md §6.12).
import { TZDate } from '@date-fns/tz';
import { format, startOfDay } from 'date-fns';
import { ptBR } from 'date-fns/locale';

export const TZ = 'America/Sao_Paulo';

/** O instante `d` (ou agora) visto no fuso de São Paulo. */
export function nowInTz(d: Date | number = Date.now()): TZDate {
  return new TZDate(typeof d === 'number' ? d : d.getTime(), TZ);
}

/** Formata no fuso de São Paulo, com locale pt-BR. */
export function formatTz(d: Date | number, pattern: string): string {
  return format(nowInTz(d), pattern, { locale: ptBR });
}

/** Início do dia (00:00) em São Paulo do instante `d`. */
export function startOfDayTz(d: Date | number): TZDate {
  return startOfDay(nowInTz(d));
}

/** Segundos Unix UTC. */
export function toUnix(d: Date | number): number {
  return Math.floor((typeof d === 'number' ? d : d.getTime()) / 1000);
}

/** ISO 8601 de um carimbo em segundos Unix. */
export function unixToIso(s: number): string {
  return new Date(s * 1000).toISOString();
}

/** Instante do dia local `date` (`AAAA-MM-DD`) às `minutes` minutos, em São Paulo. */
export function localTimeToUnix(date: string, minutes: number): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new TZDate(y, m - 1, d, Math.floor(minutes / 60), minutes % 60, TZ).getTime() / 1000;
}
