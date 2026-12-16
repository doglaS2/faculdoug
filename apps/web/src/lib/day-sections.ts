import type { CalendarResponse } from '@faculdoug/core';
import { eventTimeLabel, firstEvent } from './home';
import type { ClassesPanelState } from './classes';

// Gavetas do dia no Calendário (Aulas, Agenda e Restaurante Universitário):
// resumo curto do cabeçalho e o estado aberto/fechado guardado no navegador.

type CalendarDay = CalendarResponse['days'][number];

export type DaySectionKey = 'classes' | 'events' | 'meals';
export type DaySectionsOpen = Record<DaySectionKey, boolean>;

export const DAY_SECTIONS_STORAGE_KEY = 'faculdoug-day-sections';
/** Padrão: Aulas aberta, Agenda e RU fechadas. */
export const DAY_SECTIONS_DEFAULT: DaySectionsOpen = { classes: true, events: false, meals: false };

/** Estado salvo, com o padrão para chave ausente ou valor inválido. */
export function readDaySections(raw: string | null): DaySectionsOpen {
  if (!raw) return { ...DAY_SECTIONS_DEFAULT };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return { ...DAY_SECTIONS_DEFAULT };
    const out = { ...DAY_SECTIONS_DEFAULT };
    for (const key of Object.keys(out) as DaySectionKey[]) {
      const value = (parsed as Record<string, unknown>)[key];
      if (typeof value === 'boolean') out[key] = value;
    }
    return out;
  } catch {
    return { ...DAY_SECTIONS_DEFAULT };
  }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Resumo da gaveta Aulas. Hoje: a próxima aula que ainda não começou, ou "encerradas".
 * Outro dia: o intervalo do dia. `now` é "HH:mm" no fuso de São Paulo.
 */
export function classesSummary(day: CalendarDay | null, state: ClassesPanelState, isToday: boolean, now: string): string {
  if (state === 'loading') return 'Carregando';
  if (state === 'error') return 'Indisponível';
  if (state === 'unsynced') return 'Aguardando sincronização';
  const classes = [...(day?.classes ?? [])].sort((a, b) => a.start.localeCompare(b.start));
  if (classes.length === 0) return 'Nenhuma aula';
  const count = plural(classes.length, 'aula', 'aulas');
  if (isToday) {
    const next = classes.find((c) => c.start > now);
    if (next) return `${count} hoje · próxima ${next.start}`;
    return classes.some((c) => c.end > now) ? `${count} hoje · em andamento` : `${count} hoje · encerradas`;
  }
  const last = classes.reduce((max, c) => (c.end > max ? c.end : max), classes[0]!.end);
  return `${count} · ${classes[0]!.start} às ${last}`;
}

/** Resumo da gaveta Agenda: quantidade e o horário do primeiro evento. */
export function eventsSummary(day: CalendarDay): string {
  const count = plural(day.events.length, 'evento', 'eventos');
  if (day.events.length === 0) return count;
  const label = eventTimeLabel(firstEvent(day.events));
  return `${count} · ${label === 'Dia inteiro' ? 'dia inteiro' : label.split('–')[0]}`;
}

/** Resumo da gaveta do RU: quais refeições têm cardápio. */
export function mealsSummary(day: CalendarDay): string {
  const lunch = day.meals.some((m) => m.meal === 'lunch');
  const dinner = day.meals.some((m) => m.meal === 'dinner');
  if (lunch && dinner) return 'Almoço e jantar';
  return lunch ? 'Almoço' : dinner ? 'Jantar' : 'Sem cardápio';
}
