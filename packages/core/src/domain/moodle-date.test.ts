import { describe, expect, it } from 'vitest';
import { localTimeToUnix as fromPlanner } from '../push/planner';
import { parseMoodleDate } from './moodle-date';
import { localTimeToUnix } from './time';

const utc = (iso: string) => Date.parse(iso) / 1000;

describe('parseMoodleDate (add-task-board §5.6)', () => {
  it('lê os 12 meses abreviados como hora local de São Paulo', () => {
    const months = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    months.forEach((m, i) => {
      const mm = String(i + 1).padStart(2, '0');
      expect(parseMoodleDate(`segunda-feira, 15 ${m}. 2026, 10:30`)).toBe(utc(`2026-${mm}-15T13:30:00Z`));
    });
  });

  it('dia com 1 e 2 dígitos, hora com 1 dígito, ponto e vírgula opcionais e maiúsculas', () => {
    expect(parseMoodleDate('terça-feira, 1 set. 2026, 23:59')).toBe(utc('2026-09-02T02:59:00Z'));
    expect(parseMoodleDate('quinta-feira, 31 DEZ 2026 9:05')).toBe(utc('2026-12-31T12:05:00Z'));
  });

  it('dezembro fica em -03:00: o horário de verão não existe mais no fuso', () => {
    expect(parseMoodleDate('quarta-feira, 16 dez. 2026, 23:59')).toBe(utc('2026-12-17T02:59:00Z'));
  });

  it('texto sem data vira null', () => {
    for (const t of ['-', '', 'Sem data de fechamento', 'amanhã', '15/12/2026 10:00']) expect(parseMoodleDate(t)).toBeNull();
  });

  it('data impossível vira null', () => {
    expect(parseMoodleDate('sexta-feira, 31 fev. 2026, 10:00')).toBeNull();
    expect(parseMoodleDate('sexta-feira, 10 fev. 2026, 25:00')).toBeNull();
  });

  it('localTimeToUnix mora em domain/time e é reexportado de push/planner', () => {
    expect(fromPlanner).toBe(localTimeToUnix);
    expect(localTimeToUnix('2026-12-17', 7 * 60)).toBe(utc('2026-12-17T10:00:00Z'));
  });
});
