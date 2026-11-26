import { describe, expect, it } from 'vitest';
import { formatTz, nowInTz, startOfDayTz, toUnix, TZ, unixToIso } from './time';

describe('domain/time (TZ=UTC no processo, regra em America/Sao_Paulo)', () => {
  const instant = new Date('2026-11-28T02:30:00Z'); // 27/11 às 23:30 em São Paulo

  it('formatTz usa o fuso de São Paulo e o locale pt-BR', () => {
    expect(TZ).toBe('America/Sao_Paulo');
    expect(formatTz(instant, "dd/MM 'às' HH:mm")).toBe('27/11 às 23:30');
    expect(formatTz(instant, 'EEEE')).toBe('sexta-feira');
  });

  it('startOfDayTz devolve 00:00 local', () => {
    expect(startOfDayTz(instant).toISOString()).toBe('2026-11-27T00:00:00.000-03:00');
    expect(new Date(startOfDayTz(instant).getTime()).toISOString()).toBe('2026-11-27T03:00:00.000Z');
  });

  it('nowInTz, toUnix e unixToIso', () => {
    expect(nowInTz(instant.getTime()).getDate()).toBe(27);
    expect(nowInTz().getTime()).toBeGreaterThan(0);
    expect(toUnix(instant)).toBe(1795833000);
    expect(toUnix(instant.getTime())).toBe(1795833000);
    expect(unixToIso(1795833000)).toBe('2026-11-28T02:30:00.000Z');
  });
});
