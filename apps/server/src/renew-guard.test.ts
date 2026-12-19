// Trava de repetição da renovação (harden-delta-review-findings, D-6): só memória, entrada vencida sai.
import { describe, expect, it } from 'vitest';
import { createRenewGuard, RENEW_REPEAT_SECONDS } from './renew-guard';

const X = { codExemplar: '900001', codBibliotecaExemplar: '7' };
const Y = { codExemplar: '900002', codBibliotecaExemplar: '7' };

describe('createRenewGuard', () => {
  it('trava por 30 s o item segurado, pelo par de códigos', () => {
    const g = createRenewGuard();
    expect(RENEW_REPEAT_SECONDS).toBe(30);
    g.hold([X], 1000);
    expect(g.blocked([X], 1000)).toBe(true);
    expect(g.blocked([Y, X], 1029)).toBe(true);
    expect(g.blocked([Y], 1000)).toBe(false);
    expect(g.blocked([{ codExemplar: '900001', codBibliotecaExemplar: '8' }], 1000)).toBe(false);
    expect(g.blocked([X], 1030)).toBe(false);
  });

  it('release solta só os itens dados', () => {
    const g = createRenewGuard();
    g.hold([X, Y], 1000);
    g.release([X]);
    expect(g.blocked([X], 1001)).toBe(false);
    expect(g.blocked([Y], 1001)).toBe(true);
  });

  it('entrada vencida é removida', () => {
    const g = createRenewGuard();
    g.hold([X, Y], 1000);
    expect(g.size()).toBe(2);
    g.blocked([], 1030);
    expect(g.size()).toBe(0);
  });
});
