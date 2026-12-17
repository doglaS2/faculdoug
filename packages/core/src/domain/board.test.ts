import { describe, expect, it } from 'vitest';
import type { BoardColumn } from '../api-types';
import { allowedMoves, badges, manualMove, reconcile, type CardState, type MoodleFacts } from './board';

const NOW = 1_797_000_000; // 2026-12-11 (quinta) 11:40 em São Paulo
const H = 3600;
const D = 86400;

const card = (more: Partial<CardState> = {}): CardState => ({
  origin: 'moodle',
  col: 'todo',
  prevCol: null,
  deliveredManually: false,
  deliveredAt: null,
  deliveredLate: false,
  dueAt: NOW + 3 * D,
  frozen: false,
  ...more,
});
const own = (more: Partial<CardState> = {}) => card({ origin: 'own', ...more });
const facts = (more: Partial<MoodleFacts> = {}): MoodleFacts => ({
  modname: 'assign',
  submitted: false,
  offline: false,
  graded: false,
  late: false,
  firstObservation: false,
  ...more,
});

describe('allowedMoves (design D4)', () => {
  const ALL: BoardColumn[] = ['todo', 'doing', 'blocked', 'ready', 'delivered', 'expired'];
  const table: [string, CardState, MoodleFacts | null, Record<BoardColumn, BoardColumn[]>][] = [
    [
      'própria',
      own(),
      null,
      { todo: ['doing', 'blocked'], doing: ['todo', 'blocked', 'ready'], blocked: ['todo', 'doing'], ready: ['doing', 'delivered'], expired: ['delivered'], delivered: [] },
    ],
    [
      'Moodle com envio online',
      card(),
      facts(),
      { todo: ['doing', 'blocked'], doing: ['todo', 'blocked', 'ready'], blocked: ['todo', 'doing'], ready: ['doing'], expired: [], delivered: [] },
    ],
    [
      'Moodle sem envio online e sem nota',
      card(),
      facts({ offline: true }),
      { todo: ['doing', 'blocked'], doing: ['todo', 'blocked', 'ready'], blocked: ['todo', 'doing'], ready: ['doing', 'delivered'], expired: ['delivered'], delivered: [] },
    ],
    [
      'Moodle sem envio online com nota',
      card(),
      facts({ offline: true, graded: true }),
      { todo: ['doing', 'blocked'], doing: ['todo', 'blocked', 'ready'], blocked: ['todo', 'doing'], ready: ['doing'], expired: [], delivered: [] },
    ],
    [
      'questionário',
      card(),
      facts({ modname: 'quiz', offline: true }),
      { todo: ['doing', 'blocked'], doing: ['todo', 'blocked', 'ready'], blocked: ['todo', 'doing'], ready: ['doing'], expired: [], delivered: [] },
    ],
  ];
  for (const [name, base, f, expected] of table) {
    it(name, () => {
      for (const col of ALL) expect(allowedMoves({ ...base, col }, f), `${name} em ${col}`).toEqual(expected[col]);
    });
  }

  it('Entregue → Pronto só no Entregue manual (desfazer), de qualquer origem', () => {
    expect(allowedMoves(own({ col: 'delivered', deliveredManually: true }), null)).toEqual(['ready']);
    expect(allowedMoves(card({ col: 'delivered', deliveredManually: true }), facts({ offline: true }))).toEqual(['ready']);
    expect(allowedMoves(card({ col: 'delivered' }), facts({ submitted: true }))).toEqual([]);
  });

  it('cartão congelado não tem destino', () => {
    for (const col of ALL) expect(allowedMoves(own({ col, frozen: true, deliveredManually: true }), null)).toEqual([]);
  });

  it('Moodle sem fatos não aceita Entregue manual', () => {
    expect(allowedMoves(card({ col: 'ready' }), null)).toEqual(['doing']);
  });
});

describe('reconcile: tarefa própria (§3.3)', () => {
  it('fica em Entregue mesmo vencida', () => {
    const c = own({ col: 'delivered', deliveredManually: true, deliveredAt: NOW - D, dueAt: NOW - 2 * D });
    expect(reconcile(c, null, NOW)).toEqual(c);
  });

  it('vence de coluna de trabalho, exceto Pronto, guardando a coluna de antes', () => {
    for (const col of ['todo', 'doing', 'blocked'] as const) {
      expect(reconcile(own({ col, dueAt: NOW }), null, NOW)).toMatchObject({ col: 'expired', prevCol: col });
    }
    expect(reconcile(own({ col: 'ready', dueAt: NOW - D }), null, NOW).col).toBe('ready');
  });

  it('sai de Expiradas quando o prazo vira futuro ou some', () => {
    expect(reconcile(own({ col: 'expired', prevCol: 'blocked', dueAt: NOW + D }), null, NOW)).toMatchObject({ col: 'blocked' });
    expect(reconcile(own({ col: 'expired', prevCol: null, dueAt: null }), null, NOW)).toMatchObject({ col: 'todo' });
  });

  it('sem prazo nunca vence', () => {
    expect(reconcile(own({ col: 'doing', dueAt: null }), null, NOW).col).toBe('doing');
  });
});

describe('reconcile: cartão do Moodle (§3.3)', () => {
  it('passo 1: entrega vista leva a Entregue de qualquer coluna, com prevCol de trabalho', () => {
    expect(reconcile(card({ col: 'doing' }), facts({ submitted: true }), NOW)).toEqual(
      card({ col: 'delivered', prevCol: 'doing', deliveredAt: NOW, deliveredLate: false }),
    );
    expect(reconcile(card({ col: 'expired', prevCol: 'ready', dueAt: NOW - D }), facts({ submitted: true }), NOW)).toMatchObject({
      col: 'delivered',
      prevCol: 'ready',
      deliveredLate: true,
      deliveredAt: NOW,
    });
  });

  it('passo 1: late da página marca atraso, também depois de já estar em Entregue', () => {
    expect(reconcile(card({ col: 'todo' }), facts({ submitted: true, late: true }), NOW).deliveredLate).toBe(true);
    const inside = card({ col: 'delivered', prevCol: 'todo', deliveredAt: NOW - D });
    expect(reconcile(inside, facts({ submitted: true, late: true }), NOW)).toMatchObject({ deliveredLate: true, deliveredAt: NOW - D });
  });

  it('passo 1: tarefa sem envio online com nota vai sozinha para Entregue', () => {
    expect(reconcile(card({ col: 'expired', prevCol: 'todo', dueAt: NOW - D }), facts({ offline: true, graded: true }), NOW)).toMatchObject({
      col: 'delivered',
      deliveredManually: false,
      deliveredLate: true,
    });
  });

  it('passo 1: Entregue manual que o Moodle confirma vira automático', () => {
    const c = card({ col: 'delivered', prevCol: 'ready', deliveredManually: true, deliveredAt: NOW - D });
    expect(reconcile(c, facts({ offline: true, graded: true }), NOW)).toMatchObject({ col: 'delivered', deliveredManually: false, deliveredAt: NOW - D });
  });

  it('D15: na primeira observação, deliveredAt = min(now, prazo)', () => {
    expect(reconcile(card({ dueAt: NOW - 40 * D }), facts({ submitted: true, firstObservation: true }), NOW).deliveredAt).toBe(NOW - 40 * D);
    expect(reconcile(card({ dueAt: NOW + D }), facts({ submitted: true, firstObservation: true }), NOW).deliveredAt).toBe(NOW);
    expect(reconcile(card({ dueAt: null }), facts({ submitted: true, firstObservation: true }), NOW).deliveredAt).toBe(NOW);
  });

  it('passo 2: Entregue manual fica', () => {
    const c = card({ col: 'delivered', prevCol: 'ready', deliveredManually: true, deliveredAt: NOW - D, dueAt: NOW - 2 * D });
    expect(reconcile(c, facts({ offline: true }), NOW)).toEqual(c);
  });

  it('passo 3: reaberta volta à coluna de antes, ou vence se o prazo passou', () => {
    const delivered = (dueAt: number) => card({ col: 'delivered', prevCol: 'ready', deliveredAt: NOW - D, deliveredLate: true, dueAt });
    expect(reconcile(delivered(NOW + 7 * D), facts(), NOW)).toEqual(card({ col: 'ready', prevCol: 'ready', dueAt: NOW + 7 * D }));
    expect(reconcile(delivered(NOW - D), facts(), NOW)).toEqual(card({ col: 'expired', prevCol: 'ready', dueAt: NOW - D }));
    expect(reconcile(card({ col: 'delivered', deliveredAt: NOW - D, dueAt: null }), facts(), NOW).col).toBe('todo');
  });

  it('passo 4: vence de qualquer coluna de trabalho, inclusive Pronto', () => {
    for (const col of ['todo', 'doing', 'blocked', 'ready'] as const) {
      expect(reconcile(card({ col, dueAt: NOW - H }), facts(), NOW)).toMatchObject({ col: 'expired', prevCol: col });
    }
  });

  it('passo 5: prazo movido para o futuro tira de Expiradas', () => {
    expect(reconcile(card({ col: 'expired', prevCol: 'doing', dueAt: NOW + 7 * D }), facts(), NOW)).toMatchObject({ col: 'doing' });
    expect(reconcile(card({ col: 'expired', prevCol: null, dueAt: null }), facts(), NOW)).toMatchObject({ col: 'todo' });
  });

  it('questionário só com tentativa não finalizada não entra em Entregue', () => {
    expect(reconcile(card({ col: 'todo' }), facts({ modname: 'quiz' }), NOW).col).toBe('todo');
  });

  it('congelado volta sem mudança', () => {
    const c = card({ col: 'doing', dueAt: NOW - D, frozen: true });
    expect(reconcile(c, facts({ submitted: true }), NOW)).toBe(c);
  });

  it('é idempotente em todos os casos acima', () => {
    const cases: [CardState, MoodleFacts | null][] = [
      [card({ col: 'doing' }), facts({ submitted: true, late: true })],
      [card({ col: 'delivered', prevCol: 'ready', deliveredAt: NOW - D, dueAt: NOW - D }), facts()],
      [card({ col: 'expired', prevCol: 'doing', dueAt: NOW + D }), facts()],
      [card({ col: 'ready', dueAt: NOW - D }), facts()],
      [card({ dueAt: NOW - 40 * D }), facts({ submitted: true, firstObservation: true })],
      [own({ col: 'blocked', dueAt: NOW - D }), null],
      [own({ col: 'expired', prevCol: 'blocked', dueAt: NOW + D }), null],
    ];
    for (const [c, f] of cases) {
      const once = reconcile(c, f, NOW);
      expect(reconcile(once, f, NOW)).toEqual(once);
    }
  });
});

describe('manualMove (§3.3, movimento manual)', () => {
  it('grava prevCol de trabalho; entrar em Entregue marca manual, data e atraso', () => {
    expect(manualMove(own({ col: 'todo' }), 'doing', NOW)).toMatchObject({ col: 'doing', prevCol: 'todo' });
    expect(manualMove(own({ col: 'ready', dueAt: NOW - D }), 'delivered', NOW)).toMatchObject({
      col: 'delivered',
      prevCol: 'ready',
      deliveredManually: true,
      deliveredAt: NOW,
      deliveredLate: true,
    });
    expect(manualMove(own({ col: 'expired', prevCol: 'doing', dueAt: NOW - D }), 'delivered', NOW)).toMatchObject({
      prevCol: 'doing',
      deliveredLate: true,
    });
    expect(manualMove(own({ col: 'ready', dueAt: null }), 'delivered', NOW).deliveredLate).toBe(false);
  });

  it('desfazer o Entregue limpa data, atraso e a marca manual', () => {
    const c = own({ col: 'delivered', prevCol: 'ready', deliveredManually: true, deliveredAt: NOW, deliveredLate: true });
    expect(manualMove(c, 'ready', NOW)).toEqual(own({ col: 'ready', prevCol: 'ready' }));
  });
});

describe('badges (§3.4)', () => {
  const item = { graded: false, accepts_submission: null as number | null, removed_at: null as number | null, modname: 'assign' as const };
  it('sem prazo, atraso, nota, aceita envios e removida', () => {
    expect(badges(own({ dueAt: null }), null, NOW)).toMatchObject({ noDue: true, late: false, graded: false, acceptsLate: false, removed: false });
    expect(badges(card({ col: 'delivered', deliveredLate: true }), item, NOW).late).toBe(true);
    expect(badges(card({ col: 'doing', deliveredLate: true }), item, NOW).late).toBe(false);
    expect(badges(card(), { ...item, graded: true }, NOW).graded).toBe(true);
    expect(badges(card({ col: 'expired', dueAt: NOW - D }), { ...item, accepts_submission: 1 }, NOW).acceptsLate).toBe(true);
    expect(badges(card({ col: 'expired', dueAt: NOW - D }), { ...item, accepts_submission: 0 }, NOW).acceptsLate).toBe(false);
    expect(badges(card({ col: 'expired', dueAt: NOW - D }), { ...item, modname: 'quiz', accepts_submission: 1 }, NOW).acceptsLate).toBe(false);
    expect(badges(card({ col: 'doing' }), { ...item, accepts_submission: 1 }, NOW).acceptsLate).toBe(false);
    expect(badges(card(), { ...item, removed_at: NOW }, NOW).removed).toBe(true);
  });

  it('Hoje e Amanhã no fuso de São Paulo, só em coluna de trabalho e Hoje ainda não vencido', () => {
    const today2359 = NOW + 12 * H + 19 * 60; // 23:59 de 11/12 em São Paulo
    expect(badges(card({ col: 'doing', dueAt: today2359 }), item, NOW)).toMatchObject({ dueToday: true, dueTomorrow: false });
    expect(badges(card({ col: 'doing', dueAt: today2359 + 60 }), item, NOW)).toMatchObject({ dueToday: false, dueTomorrow: true });
    expect(badges(card({ col: 'doing', dueAt: NOW - 60 }), item, NOW).dueToday).toBe(false);
    expect(badges(card({ col: 'delivered', dueAt: today2359 }), item, NOW).dueToday).toBe(false);
    expect(badges(card({ col: 'expired', dueAt: today2359 + D }), item, NOW).dueTomorrow).toBe(false);
  });
});

describe('reconcile: entrega desconhecida (questionário sem página lida)', () => {
  it('não expira enquanto a entrega é desconhecida; conhecida e não entregue, expira', () => {
    const c = card({ dueAt: NOW - D });
    expect(reconcile(c, facts({ modname: 'quiz', deliveryUnknown: true }), NOW).col).toBe('todo');
    expect(reconcile(c, facts({ modname: 'quiz' }), NOW).col).toBe('expired');
  });
});
