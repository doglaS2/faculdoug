// Currículos fixos dos seis cursos de Alegrete e o casamento do curso (design.md §6.1, §6.2 de
// add-multi-course-curricula).
import { CIENCIA_DA_COMPUTACAO } from './ciencia-da-computacao';
import { ENGENHARIA_CIVIL } from './engenharia-civil';
import { ENGENHARIA_DE_SOFTWARE } from './engenharia-de-software';
import { ENGENHARIA_DE_TELECOMUNICACOES } from './engenharia-de-telecomunicacoes';
import { ENGENHARIA_ELETRICA } from './engenharia-eletrica';
import { ENGENHARIA_MECANICA } from './engenharia-mecanica';
import type { Curriculum, CurriculumMatch } from './types';

export * from './types';
export * from './engenharia-de-software';
export * from './ciencia-da-computacao';
export * from './engenharia-civil';
export * from './engenharia-eletrica';
export * from './engenharia-mecanica';
export * from './engenharia-de-telecomunicacoes';

/** Ordem fixa: decide o empate no casamento por códigos. */
export const CURRICULA: readonly Curriculum[] = [
  ENGENHARIA_DE_SOFTWARE,
  CIENCIA_DA_COMPUTACAO,
  ENGENHARIA_CIVIL,
  ENGENHARIA_ELETRICA,
  ENGENHARIA_MECANICA,
  ENGENHARIA_DE_TELECOMUNICACOES,
];

const GRADE_KINDS = new Set(['obrigatoria', 'estagio', 'tcc']);

/** Códigos das caixas da grade: kind obrigatoria, estagio ou tcc, com idealSem inteiro >= 1; sem repetição, na ordem da lista. */
export function gradeCodes(
  components: readonly { code: string; kind: string; idealSem: number | null }[],
): string[] {
  const out = new Set<string>();
  for (const c of components) {
    if (GRADE_KINDS.has(c.kind) && Number.isInteger(c.idealSem) && c.idealSem! >= 1) out.add(c.code);
  }
  return [...out];
}

/**
 * Casamento em duas etapas: e-MEC igual ao do currículo; senão, o currículo com mais códigos em comum,
 * desde que sejam mais da metade dos códigos distintos (empate: o primeiro de `CURRICULA`). O nome do
 * curso não entra. `null` = curso não reconhecido.
 */
export function findCurriculum(
  course: { emec: string | null } | null,
  codes: readonly string[],
): CurriculumMatch | null {
  const emec = course?.emec ?? null;
  if (emec !== null) {
    const byEmec = CURRICULA.find((c) => c.emec === emec);
    if (byEmec) return { curriculum: byEmec, matchedBy: 'emec' };
  }
  const distinct = new Set(codes);
  if (distinct.size === 0) return null;
  let best: Curriculum | null = null;
  let bestCount = 0;
  for (const c of CURRICULA) {
    const own = new Set(c.components.map((x) => x.code));
    let count = 0;
    for (const code of distinct) if (own.has(code)) count++;
    if (count > bestCount) {
      best = c;
      bestCount = count;
    }
  }
  return best !== null && bestCount * 2 > distinct.size ? { curriculum: best, matchedBy: 'codes' } : null;
}
