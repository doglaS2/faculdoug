import type { CalendarResponse } from '@faculdoug/core';
import { describe, expect, it } from 'vitest';
import { classesSummary, DAY_SECTIONS_DEFAULT, eventsSummary, mealsSummary, readDaySections } from './day-sections';

type Day = CalendarResponse['days'][number];

const cls = (start: string, end: string) => ({ start, end }) as Day['classes'][number];
const day = (over: Partial<Day>): Day => ({ date: '2026-12-18', classes: [], meals: [], deadlines: [], events: [], notes: [], tasks: [], ...over });

describe('readDaySections', () => {
  it('usa o padrão sem valor salvo ou com JSON inválido', () => {
    expect(readDaySections(null)).toEqual(DAY_SECTIONS_DEFAULT);
    expect(readDaySections('{')).toEqual(DAY_SECTIONS_DEFAULT);
    expect(readDaySections('null')).toEqual(DAY_SECTIONS_DEFAULT);
  });

  it('aproveita só os booleanos das chaves conhecidas', () => {
    expect(readDaySections('{"classes":false,"events":"sim","meals":true,"outra":true}')).toEqual({ classes: false, events: false, meals: true });
  });
});

describe('classesSummary', () => {
  const d = day({ classes: [cls('19:30', '21:10'), cls('18:30', '19:25')] });

  it('estados sem cartões', () => {
    expect(classesSummary(null, 'loading', false, '10:00')).toBe('Carregando');
    expect(classesSummary(null, 'error', false, '10:00')).toBe('Indisponível');
    expect(classesSummary(null, 'unsynced', false, '10:00')).toBe('Aguardando sincronização');
    expect(classesSummary(day({}), 'empty', false, '10:00')).toBe('Nenhuma aula');
  });

  it('outro dia: quantidade e intervalo', () => {
    expect(classesSummary(d, 'list', false, '10:00')).toBe('2 aulas · 18:30 às 21:10');
    expect(classesSummary(day({ classes: [cls('08:00', '09:40')] }), 'list', false, '10:00')).toBe('1 aula · 08:00 às 09:40');
  });

  it('hoje: próxima, em andamento ou encerradas', () => {
    expect(classesSummary(d, 'list', true, '10:00')).toBe('2 aulas hoje · próxima 18:30');
    expect(classesSummary(d, 'list', true, '18:45')).toBe('2 aulas hoje · próxima 19:30');
    expect(classesSummary(d, 'list', true, '20:00')).toBe('2 aulas hoje · em andamento');
    expect(classesSummary(d, 'list', true, '21:10')).toBe('2 aulas hoje · encerradas');
  });
});

describe('eventsSummary', () => {
  const ev = (startAt: string | null, allDay = false) => ({ title: 'x', startAt, endAt: null, allDay }) as Day['events'][number];

  it('quantidade e início do primeiro evento', () => {
    expect(eventsSummary(day({ events: [ev('2026-12-18T22:00:00Z'), ev('2026-12-18T17:00:00Z')] }))).toBe('2 eventos · 14:00');
    expect(eventsSummary(day({ events: [ev(null, true)] }))).toBe('1 evento · dia inteiro');
  });
});

describe('mealsSummary', () => {
  const meal = (m: 'lunch' | 'dinner') => ({ meal: m }) as Day['meals'][number];

  it('refeições com cardápio', () => {
    expect(mealsSummary(day({ meals: [meal('dinner'), meal('lunch')] }))).toBe('Almoço e jantar');
    expect(mealsSummary(day({ meals: [meal('lunch')] }))).toBe('Almoço');
    expect(mealsSummary(day({ meals: [meal('dinner')] }))).toBe('Jantar');
  });
});
