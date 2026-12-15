import type { CalendarResponse } from '@faculdoug/core';

// Painel de aulas do calendário e aviso do e-mail dos docentes (design §8.4.1 de add-class-schedule).

export type ClassesPanelState = 'loading' | 'error' | 'unsynced' | 'empty' | 'list';

export const CLASSES_PANEL_TEXT = {
  error: 'Não foi possível carregar o calendário.',
  unsynced: 'A grade de horários aparece depois da próxima sincronização com o GURI.',
  empty: 'Nenhuma aula neste dia.',
  legend: 'Horário semanal do GURI; feriados e recessos não são considerados.',
  pessoasScope: 'Reconecte sua conta Google em Configurações para ver o e-mail dos professores.',
} as const;

/** Estado da seção Aulas do painel para `date`, nesta ordem de decisão. */
export function classesPanelState(data: CalendarResponse | undefined, isError: boolean, date: string): ClassesPanelState {
  if (!data) return isError ? 'error' : 'loading';
  if (data.scheduleSynced === false) return 'unsynced';
  const day = data.days.find((d) => d.date === date);
  return !day || day.classes.length === 0 ? 'empty' : 'list';
}

/** Alguma aula do mês tem pelo menos um docente. */
export function monthHasTeachers(data: CalendarResponse | undefined): boolean {
  return (data?.days ?? []).some((d) => d.classes.some((c) => c.teachers.length > 0));
}
