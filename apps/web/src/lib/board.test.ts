import type { BoardCard } from '@faculdoug/core';
import { describe, expect, it } from 'vitest';
import {
  BOARD_COLUMNS,
  CARD_LIMIT_TEXT,
  createFailedText,
  boardChip,
  columnLabel,
  deliveredWindow,
  dropHint,
  dropTarget,
  dueLabel,
  emptyText,
  moveCard,
  readBoardRange,
} from './board';

const NOW = new Date('2026-12-16T13:00:00Z'); // 10:00 em São Paulo
const D = 86_400_000;

let seq = 0;
const card = (over: Partial<BoardCard> = {}): BoardCard => ({
  id: ++seq,
  origin: 'own',
  column: 'todo',
  position: seq,
  hidden: false,
  title: `C${seq}`,
  courseId: null,
  courseName: null,
  courseColor: null,
  dueAt: null,
  deliveredAt: null,
  deliveredManually: false,
  badges: { noDue: true, late: false, graded: false, acceptsLate: false, removed: false, dueToday: false, dueTomorrow: false },
  allowedMoves: ['doing', 'blocked'],
  cmid: null,
  kind: null,
  readOnly: false,
  term: null,
  ...over,
});
const delivered = (daysAgo: number) => card({ column: 'delivered', deliveredAt: new Date(NOW.getTime() - daysAgo * D).toISOString(), allowedMoves: [] });

describe('colunas e textos', () => {
  it('ordem de D1, rótulos e textos de coluna vazia (§8.7)', () => {
    expect(BOARD_COLUMNS).toEqual(['todo', 'doing', 'blocked', 'ready', 'delivered', 'expired']);
    expect(BOARD_COLUMNS.map(columnLabel)).toEqual(['A fazer', 'Fazendo', 'Travado', 'Pronto', 'Entregue', 'Expiradas']);
    expect(BOARD_COLUMNS.map((c) => emptyText(c, '7'))).toEqual([
      'Nada para começar.',
      'Nada em andamento.',
      'Nada travado.',
      'Nada pronto para entregar.',
      'Nenhuma entrega nos últimos 7 dias.',
      'Nada vencido.',
    ]);
    expect(emptyText('delivered', '14')).toBe('Nenhuma entrega nos últimos 14 dias.');
    expect(emptyText('delivered', '30')).toBe('Nenhuma entrega nos últimos 30 dias.');
    expect(emptyText('delivered', 'semester')).toBe('Nenhuma entrega neste semestre.');
  });

  it('prazo "até dd/mm, HH:mm" em São Paulo e chip de data e semestre', () => {
    expect(dueLabel('2026-12-18T02:59:00.000Z')).toBe('até 17/12, 23:59');
    expect(boardChip(NOW, '2026/2')).toBe('16 dez · Semestre 2026/2');
  });

  it('filtro do Entregue lido da sessão com padrão 7 dias', () => {
    expect(readBoardRange(null)).toBe('7');
    expect(readBoardRange('30')).toBe('30');
    expect(readBoardRange('semester')).toBe('semester');
    expect(readBoardRange('99')).toBe('7');
  });
});

describe('deliveredWindow (§8.4)', () => {
  const cards = [delivered(1), delivered(3), delivered(6), ...[20, 20, 20, 20, 20].map(delivered)];
  it('7 dias: 3 visíveis e 5 recolhidos; expandido mostra todos', () => {
    expect(deliveredWindow(cards, '7', false, NOW)).toMatchObject({ visible: cards.slice(0, 3), hidden: 5 });
    expect(deliveredWindow(cards, '7', true, NOW)).toMatchObject({ visible: cards, hidden: 0 });
  });
  it('30 dias mostra os 8; 14 dias recolhe os de 20 dias; Semestre mostra todos', () => {
    expect(deliveredWindow(cards, '30', false, NOW).hidden).toBe(0);
    expect(deliveredWindow(cards, '14', false, NOW).hidden).toBe(5);
    expect(deliveredWindow([...cards, delivered(200)], 'semester', false, NOW).hidden).toBe(0);
  });
  it('cartão sem data de entrega fica visível', () => {
    expect(deliveredWindow([card({ column: 'delivered' })], '7', false, NOW).hidden).toBe(0);
  });
});

describe('estado do arrasto (§8.2)', () => {
  const c = card({ column: 'ready', allowedMoves: ['doing'] });
  it('coluna permitida, a própria e proibida', () => {
    expect(dropHint(c, 'doing', 'doing')).toBe('drop');
    expect(dropHint(c, 'doing', 'blocked')).toBeNull();
    expect(dropHint(c, 'ready', 'ready')).toBe('drop');
    expect(dropHint(c, 'delivered', 'delivered')).toBe('lock');
    expect(dropHint(c, 'delivered', null)).toBe('lock');
  });

  it('alvo: sobre um cartão = logo depois dele; vazio da coluna = no fim; coluna vazia = topo', () => {
    const a = card({ column: 'doing' });
    const b = card({ column: 'doing' });
    expect(dropTarget([a, b], c.id, b.id)).toEqual({ afterId: b.id });
    expect(dropTarget([a, b], c.id, null)).toEqual({ afterId: b.id });
    expect(dropTarget([], c.id, null)).toEqual({ afterId: null });
    // O próprio cartão na coluna de origem não é alvo.
    expect(dropTarget([a, c], c.id, null)).toEqual({ afterId: a.id });
    expect(dropTarget([a, c], c.id, c.id)).toBeNull();
  });

  it('moveCard (otimista): topo da coluna sem afterId; depois do cartão com afterId', () => {
    const x = card({ column: 'todo', position: 0 });
    const y = card({ column: 'doing', position: 0 });
    const z = card({ column: 'doing', position: 1 });
    const top = moveCard([x, y, z], x.id, 'doing', null);
    expect(top.filter((k) => k.column === 'doing').sort((p, q) => p.position - q.position).map((k) => k.id)).toEqual([x.id, y.id, z.id]);
    const after = moveCard([x, y, z], x.id, 'doing', y.id);
    expect(after.filter((k) => k.column === 'doing').sort((p, q) => p.position - q.position).map((k) => k.id)).toEqual([y.id, x.id, z.id]);
  });
});

describe('teto de tarefas próprias (harden-delta-review-findings)', () => {
  it('card_limit tem texto próprio; outro erro fica com o texto de quem chama', () => {
    expect(CARD_LIMIT_TEXT).toBe('Você chegou ao limite de 200 tarefas neste semestre. Apague alguma para criar outra.');
    expect(createFailedText('card_limit', 'genérico')).toBe(CARD_LIMIT_TEXT);
    expect(createFailedText('invalid_body', 'genérico')).toBe('genérico');
    expect(createFailedText(null, 'genérico')).toBe('genérico');
  });
});
