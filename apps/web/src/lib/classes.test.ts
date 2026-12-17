import type { CalendarResponse, ClassSession } from '@faculdoug/core';
import { describe, expect, it } from 'vitest';
import { CLASSES_PANEL_TEXT, classesPanelState, monthHasTeachers } from './classes';

// Estado do painel de aulas e aviso do e-mail dos docentes (design §8.4.1 de add-class-schedule).

const aula = (teachers: ClassSession['teachers'] = []): ClassSession => ({
  code: 'AL9001',
  name: 'Estruturas de Dados II',
  start: '19:30',
  end: '22:15',
  room: null,
  kind: 'teorica',
  teachers,
});

const month = (classes: ClassSession[], scheduleSynced = true): CalendarResponse => ({
  scheduleSynced,
  days: [
    { date: '2026-12-14', deadlines: [], notes: [], events: [], meals: [], classes, tasks: [] },
    { date: '2026-12-15', deadlines: [], notes: [], events: [], meals: [], classes: [], tasks: [] },
  ],
});

describe('classesPanelState', () => {
  it('sem dados e com erro: error', () => {
    expect(classesPanelState(undefined, true, '2026-12-14')).toBe('error');
  });

  it('sem dados e sem erro: loading', () => {
    expect(classesPanelState(undefined, false, '2026-12-14')).toBe('loading');
  });

  it('grade nunca sincronizada: unsynced, mesmo com erro de refetch', () => {
    expect(classesPanelState(month([], false), true, '2026-12-14')).toBe('unsynced');
  });

  it('dia sem aula ou fora da resposta: empty', () => {
    expect(classesPanelState(month([aula()]), false, '2026-12-15')).toBe('empty');
    expect(classesPanelState(month([aula()]), false, '2027-01-04')).toBe('empty');
  });

  it('dia com aula: list', () => {
    expect(classesPanelState(month([aula()]), false, '2026-12-14')).toBe('list');
  });
});

describe('monthHasTeachers', () => {
  it('mês sem aula, aula sem docente e aula com docente', () => {
    expect(monthHasTeachers(undefined)).toBe(false);
    expect(monthHasTeachers(month([]))).toBe(false);
    expect(monthHasTeachers(month([aula()]))).toBe(false);
    expect(monthHasTeachers(month([aula([{ name: 'Docente Fictícia Dois', email: null }])]))).toBe(true);
  });
});

describe('CLASSES_PANEL_TEXT', () => {
  it('textos literais do painel e do aviso', () => {
    expect(CLASSES_PANEL_TEXT).toEqual({
      error: 'Não foi possível carregar o calendário.',
      unsynced: 'A grade de horários aparece depois da próxima sincronização com o GURI.',
      empty: 'Nenhuma aula neste dia.',
      legend: 'Horário semanal do GURI; feriados e recessos não são considerados.',
      pessoasScope: 'Reconecte sua conta Google em Configurações para ver o e-mail dos professores.',
    });
  });
});
