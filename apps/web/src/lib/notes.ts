// Regras puras do mural de anotações (design.md §11).
import type { Note } from '@faculdoug/core';

export const BOARD = { width: 2400, height: 1600, noteWidth: 220, noteHeight: 200 } as const;

/** Leve rotação determinística, em graus. */
export const noteRotation = (id: number): number => ((id * 37) % 7) - 3;

/** Posição limitada à área do mural, com o post-it inteiro dentro dela. */
export function clampPosition(x: number, y: number): { x: number; y: number } {
  return {
    x: Math.min(Math.max(x, 0), BOARD.width - BOARD.noteWidth),
    y: Math.min(Math.max(y, 0), BOARD.height - BOARD.noteHeight),
  };
}

const ARROWS: Record<string, [number, number]> = {
  ArrowRight: [1, 0],
  ArrowLeft: [-1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Setas movem 16 px; com Shift, 64 px. */
export function keyboardStep(key: string, shift: boolean): { dx: number; dy: number } | null {
  const dir = ARROWS[key];
  if (!dir) return null;
  const step = shift ? 64 : 16;
  return { dx: dir[0] * step, dy: dir[1] * step };
}

/** `z = max(z) + 1`, o mesmo cálculo do servidor. */
export const raiseZ = (notes: readonly Note[]): number => notes.reduce((m, n) => Math.max(m, n.z), 0) + 1;

/** Primeiras 60 letras do texto. */
export function noteAriaLabel(text: string): string {
  const t = text.trim();
  return t.length === 0 ? 'Anotação vazia' : [...t].slice(0, 60).join('');
}

/** Layout estreito: fixados primeiro, depois `updated_at` decrescente. */
export function narrowOrder(notes: readonly Note[]): Note[] {
  return [...notes].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt) || b.id - a.id);
}

/** "2026-12-05" → "05/12/2026" (a data da nota não tem fuso). */
export function noteDateLabel(date: string): string {
  const [y, m, d] = date.split('-');
  return `${d}/${m}/${y}`;
}
