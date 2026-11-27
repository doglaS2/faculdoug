import { describe, expect, it } from 'vitest';
import { absencesLine, aggregateHourGroups, countdownText, dayLabel, greetingLabel, groupByDay, percentLabel, timeLabel, todayLongLabel } from './format';

// TZ=UTC no processo; tudo é calculado em America/Sao_Paulo.
const now = new Date('2026-11-26T15:00:00Z'); // quinta, 26/11, 12:00 em São Paulo

describe('countdownText', () => {
  it('dias e horas, horas e minutos, minutos e vencido', () => {
    expect(countdownText(new Date(now.getTime() + (27 * 60 + 10) * 60000), now)).toBe('em 1 dia e 3 h');
    expect(countdownText(new Date(now.getTime() + 48 * 3600000), now)).toBe('em 2 dias');
    expect(countdownText(new Date(now.getTime() + (5 * 60 + 30) * 60000), now)).toBe('em 5 h e 30 min');
    expect(countdownText(new Date(now.getTime() + 3 * 3600000), now)).toBe('em 3 h');
    expect(countdownText(new Date(now.getTime() + 59_000), now)).toBe('em menos de 1 min');
    expect(countdownText(new Date(now.getTime() + 12 * 60000), now)).toBe('em 12 min');
    expect(countdownText(new Date(now.getTime() - 1000), now)).toBe('prazo encerrado');
  });
});

describe('rótulos de dia', () => {
  it('Hoje, Amanhã e "sex., 28 nov."', () => {
    expect(dayLabel(new Date('2026-11-27T02:30:00Z'), now)).toBe('Hoje'); // 26/11 23:30 local
    expect(dayLabel(new Date('2026-11-27T03:30:00Z'), now)).toBe('Amanhã');
    expect(dayLabel(new Date('2026-11-28T15:00:00Z'), now)).toBe('sáb., 28 nov.');
    expect(dayLabel(new Date('2026-12-04T15:00:00Z'), now)).toBe('sex., 4 dez.');
  });
  it('horário e data longa', () => {
    expect(timeLabel(new Date('2026-11-27T03:00:00Z'))).toBe('00:00');
    expect(todayLongLabel(now)).toBe('quinta-feira, 26 de novembro');
  });
  it('groupByDay agrupa na ordem, pelo dia local', () => {
    const items = [
      { id: 1, dueAt: '2026-11-26T20:00:00Z' },
      { id: 2, dueAt: '2026-11-27T02:00:00Z' },
      { id: 3, dueAt: '2026-11-27T04:00:00Z' },
    ];
    expect(groupByDay(items, (i) => i.dueAt, now)).toEqual([
      { key: '2026-11-26', label: 'Hoje', items: [items[0], items[1]] },
      { key: '2026-11-27', label: 'Amanhã', items: [items[2]] },
    ]);
  });
});

describe('frequência', () => {
  it('percentLabel em pt-BR com 1 casa', () => {
    expect(percentLabel(86.4)).toBe('86,4%');
    expect(percentLabel(80)).toBe('80,0%');
    expect(percentLabel(100)).toBe('100,0%');
  });

  it('absencesLine no plural e no singular', () => {
    expect(absencesLine(8, 59)).toBe('8 faltas · 59 aulas lançadas');
    expect(absencesLine(1, 1)).toBe('1 falta · 1 aula lançada');
    expect(absencesLine(0, 40)).toBe('0 faltas · 40 aulas lançadas');
  });
});

describe('aggregateHourGroups', () => {
  it('soma o mesmo grupo de períodos diferentes num card só', () => {
    expect(
      aggregateHourGroups([
        { grupo: 'ACG', periodo: '2025/2', chSolicitada: 10, chAprovada: 5 },
        { grupo: 'ACEE', periodo: '2026/1', chSolicitada: 60, chAprovada: 60 },
        { grupo: 'ACG', periodo: '2026/1', chSolicitada: 20, chAprovada: 20 },
      ]),
    ).toEqual([
      { grupo: 'ACG', periodos: ['2025/2', '2026/1'], chSolicitada: 30, chAprovada: 25 },
      { grupo: 'ACEE', periodos: ['2026/1'], chSolicitada: 60, chAprovada: 60 },
    ]);
  });
});

describe('greetingLabel', () => {
  // horários em São Paulo (UTC-3)
  const at = (hhmm: string) => new Date(`2026-11-27T${hhmm}:00-03:00`);
  it.each([
    ['04:59', 'Boa noite'],
    ['05:00', 'Bom dia'],
    ['11:59', 'Bom dia'],
    ['12:00', 'Boa tarde'],
    ['17:59', 'Boa tarde'],
    ['18:00', 'Boa noite'],
    ['23:30', 'Boa noite'],
  ])('%s em São Paulo: %s', (hhmm, label) => {
    expect(greetingLabel(at(hhmm))).toBe(label);
  });
});
