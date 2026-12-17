// Cores do quadro (aparência do design do usuário, task 7.1): por disciplina e por coluna.
import type { BoardColumn } from '@faculdoug/core';

/** Uma cor por `courseColor` (0 a 7), como as outras telas usam o índice da cadeira. */
const COURSE_DOTS = ['#0033CC', '#0284C7', '#7C3AED', '#059669', '#D97706', '#DB2777', '#4F46E5', '#64748B'] as const;
export const courseDot = (color: number | null): string => (color === null ? '#64748B' : COURSE_DOTS[color % COURSE_DOTS.length]!);

export const COLUMN_DOT: Record<BoardColumn, string> = {
  todo: '#0033CC',
  doing: '#0EA5E9',
  blocked: '#F59E0B',
  ready: '#84CC16',
  delivered: '#10B981',
  expired: '#E11D48',
};
