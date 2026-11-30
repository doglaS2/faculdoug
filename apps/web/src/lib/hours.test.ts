import { describe, expect, it } from 'vitest';
import { categoryPct, mapHourCategories, mapHourRequests, statusKind, summarizeHours } from './hours';

const g = (grupo: string, periodo: string, chSolicitada: number, chAprovada: number) => ({ grupo, periodo, chSolicitada, chAprovada });

describe('mapeamento de Horas (design.md §13.4 item 1)', () => {
  it('cada grupo agregado vira uma categoria, com tom cíclico e meta de targets', () => {
    const cats = mapHourCategories({
      groups: [g('A', '2025/2', 10, 5), g('B', '2026/1', 20, 20), g('A', '2026/1', 10, 10), g('C', 'x', 1, 1), g('D', 'x', 1, 1), g('E', 'x', 1, 1), g('F', 'x', 2, 0)],
      targets: { A: 30, B: 0 },
    });
    expect(cats.map((c) => [c.id, c.name, c.shortLabel, c.approvedHours, c.requestedHours, c.goalHours, c.tone])).toEqual([
      ['A', 'A', 'A', 15, 20, 30, 'success'],
      ['B', 'B', 'B', 20, 20, undefined, 'primary'], // meta 0 conta como sem meta
      ['C', 'C', 'C', 1, 1, undefined, 'accent2'],
      ['D', 'D', 'D', 1, 1, undefined, 'warning'],
      ['E', 'E', 'E', 1, 1, undefined, 'muted'],
      ['F', 'F', 'F', 0, 2, undefined, 'success'],
    ]);
    expect(categoryPct(cats[0]!)).toBe(50);
    expect(categoryPct(cats[1]!)).toBeNull();
  });

  it('sem meta em nenhum grupo: o topo mostra só o total aprovado, sem barra nem percentual', () => {
    const cats = mapHourCategories({ groups: [g('A', 'x', 60, 60), g('B', 'x', 10, 5)], targets: {} });
    expect(summarizeHours(cats)).toEqual({ totalApproved: 65, totalGoal: null, overallPct: null });
  });

  it('meta em parte dos grupos: total e barra consideram só os grupos com meta', () => {
    const cats = mapHourCategories({ groups: [g('A', 'x', 60, 60), g('B', 'x', 10, 5)], targets: { A: 120 } });
    expect(summarizeHours(cats)).toEqual({ totalApproved: 60, totalGoal: 120, overallPct: 50 });
  });

  it('o percentual do topo não passa de 100', () => {
    const cats = mapHourCategories({ groups: [g('A', 'x', 60, 90)], targets: { A: 60 } });
    expect(summarizeHours(cats).overallPct).toBe(100);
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
