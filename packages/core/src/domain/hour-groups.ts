// Classe dos grupos de horas de `/pta/aproveitamento` pelo nome (design.md §5.3 de add-multi-course-curricula).
import { normalizeName } from './text';

export type HourGroupClass = 'I' | 'II' | 'III' | 'IV' | 'acee';

/** Classe do grupo de `/pta/aproveitamento` pelo nome; null quando não reconhece. */
export function classifyHourGroup(grupo: string): HourGroupClass | null {
  const name = normalizeName(grupo).toLowerCase();
  if (name.startsWith('acee')) return 'acee';
  if (name.includes('ensino')) return 'I';
  if (name.includes('pesquisa')) return 'II';
  if (name.includes('extensao')) return 'III';
  if (['cultur', 'social', 'gestao'].some((k) => name.includes(k))) return 'IV';
  return null;
}
