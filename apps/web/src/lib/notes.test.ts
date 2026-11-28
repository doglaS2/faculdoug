import type { Note } from '@faculdoug/core';
import { describe, expect, it } from 'vitest';
import { BOARD, clampPosition, keyboardStep, narrowOrder, noteAriaLabel, noteDateLabel, noteRotation, raiseZ } from './notes';

const note = (over: Partial<Note>): Note => ({
  id: 1,
  text: '',
  color: 'amarelo',
  x: 0,
  y: 0,
  z: 1,
  courseId: null,
  dueDate: null,
  pinned: false,
  done: false,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
  ...over,
});

describe('mural (design.md §11)', () => {
  it('área de 2400 × 1600 e post-it de 220 × 200', () => {
    expect(BOARD).toEqual({ width: 2400, height: 1600, noteWidth: 220, noteHeight: 200 });
  });

  it('rotação determinística ((id * 37) % 7) - 3 graus', () => {
    expect(noteRotation(1)).toBe(((1 * 37) % 7) - 3);
    expect([0, 1, 2, 3, 4, 5, 6].map(noteRotation)).toEqual([-3, -1, 1, 3, -2, 0, 2]);
    for (let id = 1; id < 200; id++) expect(Math.abs(noteRotation(id))).toBeLessThanOrEqual(3);
  });

  it('posição limitada à área do mural, com o post-it inteiro dentro', () => {
    expect(clampPosition(-10, -5)).toEqual({ x: 0, y: 0 });
    expect(clampPosition(5000, 5000)).toEqual({ x: 2180, y: 1400 });
    expect(clampPosition(400.4, 300)).toEqual({ x: 400.4, y: 300 });
  });

  it('setas movem 16 px; com Shift, 64 px; outras teclas não movem', () => {
    expect(keyboardStep('ArrowRight', false)).toEqual({ dx: 16, dy: 0 });
    expect(keyboardStep('ArrowRight', true)).toEqual({ dx: 64, dy: 0 });
    expect(keyboardStep('ArrowLeft', true)).toEqual({ dx: -64, dy: 0 });
    expect(keyboardStep('ArrowUp', false)).toEqual({ dx: 0, dy: -16 });
    expect(keyboardStep('ArrowDown', true)).toEqual({ dx: 0, dy: 64 });
    expect(keyboardStep('Enter', false)).toBeNull();
  });

  it('z ao soltar = max(z) + 1', () => {
    expect(raiseZ([note({ z: 3 }), note({ z: 9 }), note({ z: 1 })])).toBe(10);
    expect(raiseZ([])).toBe(1);
  });

  it('aria-label = primeiras 60 letras do texto, com rótulo para nota vazia', () => {
    expect(noteAriaLabel('x'.repeat(80))).toBe('x'.repeat(60));
    expect(noteAriaLabel('Estudar árvores AVL')).toBe('Estudar árvores AVL');
    expect(noteAriaLabel('  ')).toBe('Anotação vazia');
  });

  it('layout estreito: fixados primeiro, depois updated_at decrescente', () => {
    const list = [
      note({ id: 1, updatedAt: '2026-11-03T00:00:00.000Z' }),
      note({ id: 2, pinned: true, updatedAt: '2026-11-01T00:00:00.000Z' }),
      note({ id: 3, updatedAt: '2026-11-05T00:00:00.000Z' }),
      note({ id: 4, pinned: true, updatedAt: '2026-11-04T00:00:00.000Z' }),
    ];
    expect(narrowOrder(list).map((n) => n.id)).toEqual([4, 2, 3, 1]);
    expect(list.map((n) => n.id)).toEqual([1, 2, 3, 4]);
  });

  it('selo de data em dd/MM/yyyy, sem fuso', () => {
    expect(noteDateLabel('2026-12-05')).toBe('05/12/2026');
  });
});
