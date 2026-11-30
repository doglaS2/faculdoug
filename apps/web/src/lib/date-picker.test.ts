import { describe, expect, it } from 'vitest';
import { addMonthsKey, displayDate, monthGrid, monthLabel, moveDays, todayKey, weekEdge } from './date-picker';

describe('grade do mês do seletor de data (design.md §13.4 item 5)', () => {
  it('6 semanas começando no domingo em ou antes do dia 1', () => {
    const grid = monthGrid('2026-11-17');
    expect(grid).toHaveLength(6);
    expect(grid.every((w) => w.length === 7)).toBe(true);
    // 1/11/2026 é domingo: a grade começa nele
    expect(grid[0]![0]).toBe('2026-11-01');
    expect(grid[5]![6]).toBe('2026-12-12');
    // 1/12/2026 é terça: começa no domingo 29/11
    expect(monthGrid('2026-12-01')[0]![0]).toBe('2026-11-29');
  });

  it('virada de ano: dezembro mostra janeiro seguinte, janeiro mostra dezembro anterior', () => {
    expect(monthGrid('2026-12-31')[5]!.at(-1)).toBe('2027-01-09');
    expect(monthGrid('2027-01-15')[0]![0]).toBe('2026-12-27');
    expect(addMonthsKey('2026-12-15', 1)).toBe('2027-01-15');
    expect(addMonthsKey('2027-01-15', -1)).toBe('2026-12-15');
  });

  it('trocar de mês mantém o dia, limitado ao último dia do mês', () => {
    expect(addMonthsKey('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsKey('2028-01-31', 1)).toBe('2028-02-29');
  });

  it('setas, Home e End', () => {
    expect(moveDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(moveDays('2026-12-03', -7)).toBe('2026-11-26');
    // quarta-feira 25/11: domingo 22, sábado 28
    expect(weekEdge('2026-11-25', 'start')).toBe('2026-11-22');
    expect(weekEdge('2026-11-25', 'end')).toBe('2026-11-28');
  });

  it('cabeçalho em pt-BR com o mês em minúscula e a data dd/MM/yyyy', () => {
    expect(monthLabel('2026-11-05')).toBe('novembro de 2026');
    expect(monthLabel('2027-03-01')).toBe('março de 2027');
    expect(displayDate('2026-12-05')).toBe('05/12/2026');
  });

  it('"Hoje" grava YYYY-MM-DD no fuso de São Paulo, não no de UTC', () => {
    // 02:00 UTC de 28/11 ainda é 27/11 às 23:00 em São Paulo
    expect(todayKey(new Date('2026-11-28T02:00:00Z'))).toBe('2026-11-27');
    expect(todayKey(new Date('2026-11-28T03:00:00Z'))).toBe('2026-11-28');
  });
});
