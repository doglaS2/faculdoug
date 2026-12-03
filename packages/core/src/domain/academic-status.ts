// Situação derivada de cada componente e semestre do curso de cada tentativa (design.md §6 de
// add-academic-record). Front e API não reinterpretam o texto do GURI: usam o que sai daqui.
import { normalizeName } from './text';

export type ComponentStatus = 'concluida' | 'cursando' | 'reprovada' | 'nao_cursada';

/** Tentativa do Histórico; `termPeriod` 0 = período especial; `position` = ordem no relatório. */
export interface StatusAttempt {
  code: string;
  situation: string;
  termYear: number;
  termPeriod: number;
  position: number;
}

const norm = (s: string) => normalizeName(s).toLowerCase();

/** Ordem dentro do ano: 1º semestre, período especial, 2º semestre. */
const PERIOD_RANK: Record<number, number> = { 1: 0, 0: 1, 2: 2 };

/** Ordem cronológica: ano, período (1, 0, 2) e, no empate, `position`. */
export function compareAttempts(a: StatusAttempt, b: StatusAttempt): number {
  return (
    a.termYear - b.termYear ||
    (PERIOD_RANK[a.termPeriod] ?? 1) - (PERIOD_RANK[b.termPeriod] ?? 1) ||
    a.position - b.position
  );
}

export function componentStatus(
  component: { code: string; situation: string },
  attempts: readonly StatusAttempt[],
): ComponentStatus {
  const situation = norm(component.situation);
  if (situation === 'vencido' || situation.startsWith('aprovado')) return 'concluida';
  if (situation === 'matricula') return 'cursando';
  const latest = attempts
    .filter((a) => a.code === component.code)
    .reduce<StatusAttempt | null>((acc, a) => (acc === null || compareAttempts(a, acc) > 0 ? a : acc), null);
  return latest !== null && norm(latest.situation).startsWith('reprovado') ? 'reprovada' : 'nao_cursada';
}

/**
 * Ingresso: o menor `(ano, período)` regular do histórico. Período especial, ou histórico sem
 * nenhuma tentativa regular, dá `null`.
 */
export function courseSemester(
  attempt: Pick<StatusAttempt, 'termYear' | 'termPeriod'>,
  attempts: readonly StatusAttempt[],
): number | null {
  if (attempt.termPeriod !== 1 && attempt.termPeriod !== 2) return null;
  const first = firstRegularTerm(attempts);
  if (first === null) return null;
  return (attempt.termYear - first.termYear) * 2 + (attempt.termPeriod - first.termPeriod) + 1;
}

/** Primeiro período regular (1 ou 2) do histórico; `null` se não houver. */
function firstRegularTerm(
  attempts: readonly Pick<StatusAttempt, 'termYear' | 'termPeriod'>[],
): { termYear: number; termPeriod: number } | null {
  let first: { termYear: number; termPeriod: number } | null = null;
  for (const a of attempts) {
    if (a.termPeriod !== 1 && a.termPeriod !== 2) continue;
    if (
      first === null ||
      a.termYear < first.termYear ||
      (a.termYear === first.termYear && a.termPeriod < first.termPeriod)
    ) {
      first = { termYear: a.termYear, termPeriod: a.termPeriod };
    }
  }
  return first;
}
