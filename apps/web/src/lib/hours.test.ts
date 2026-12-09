import { describe, expect, it } from 'vitest';
import { mapHourCategories, mapHourRequests, statusKind, summarizeHours } from './hours';

const g = (grupo: string, periodo: string, chSolicitada: number, chAprovada: number) => ({ grupo, periodo, chSolicitada, chAprovada });

describe('mapeamento de Horas (design.md §13.4 item 1)', () => {
  it('cada grupo agregado vira uma categoria com aprovadas, solicitadas e tom cíclico, sem campo de meta', () => {
    const cats = mapHourCategories({
      groups: [g('A', '2025/2', 10, 5), g('B', '2026/1', 20, 20), g('A', '2026/1', 10, 10), g('C', 'x', 1, 1), g('D', 'x', 1, 1), g('E', 'x', 1, 1), g('F', 'x', 2, 0)],
    });
    expect(cats).toEqual([
      { id: 'A', name: 'A', shortLabel: 'A', approvedHours: 15, requestedHours: 20, tone: 'success' },
      { id: 'B', name: 'B', shortLabel: 'B', approvedHours: 20, requestedHours: 20, tone: 'primary' },
      { id: 'C', name: 'C', shortLabel: 'C', approvedHours: 1, requestedHours: 1, tone: 'accent2' },
      { id: 'D', name: 'D', shortLabel: 'D', approvedHours: 1, requestedHours: 1, tone: 'warning' },
      { id: 'E', name: 'E', shortLabel: 'E', approvedHours: 1, requestedHours: 1, tone: 'muted' },
      { id: 'F', name: 'F', shortLabel: 'F', approvedHours: 0, requestedHours: 2, tone: 'success' },
    ]);
    for (const c of cats) expect('goalHours' in c).toBe(false);
  });

  it('summarizeHours devolve só { totalApproved } com a soma das aprovadas de todos os grupos', () => {
    const cats = mapHourCategories({ groups: [g('A', 'x', 60, 60), g('B', 'x', 30, 20), g('C', 'x', 0, 0)] });
    const summary = summarizeHours(cats);
    expect(summary).toEqual({ totalApproved: 80 });
    expect(Object.keys(summary)).toEqual(['totalApproved']);
    expect(summarizeHours([])).toEqual({ totalApproved: 0 });
  });

  it('cada solicitação vira um item; carga aprovada nula vira 0 e o status vem como está', () => {
    expect(
      mapHourRequests({
        requests: [
          { codigo: 'A1', titulo: 'Projeto', cargaSolicitada: 60, status: 'Deferido', cargaAprovada: 60 },
          { codigo: 'A2', titulo: 'Curso', cargaSolicitada: 20, status: 'Aguardando parecer', cargaAprovada: null },
        ],
      }),
    ).toEqual([
      { code: 'A1', title: 'Projeto', requestedHours: 60, approvedHours: 60, status: 'Deferido' },
      { code: 'A2', title: 'Curso', requestedHours: 20, approvedHours: 0, status: 'Aguardando parecer' },
    ]);
  });

  it('status desconhecido usa o tom de "Em análise"', () => {
    expect(statusKind('Deferido')).toBe('Deferido');
    expect(statusKind('Indeferido')).toBe('Indeferido');
    expect(statusKind('Em análise')).toBe('Em análise');
    expect(statusKind('Aguardando parecer')).toBe('Em análise');
  });
});
