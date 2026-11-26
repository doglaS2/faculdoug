// Frequência por turma (design.md §6.8). Sem projeção de limite de faltas (non-goal).

export type AttendanceStatusValue = 'ok' | 'atencao' | 'risco';

/** `min(100, presenças + justificadas / aulas lançadas × 100)`, 1 casa; `null` sem aulas lançadas. */
export function computeFrequencia(aulasLancadas: number, presencasMaisJustificadas: number): number | null {
  if (aulasLancadas <= 0) return null;
  return Math.min(100, Math.round((presencasMaisJustificadas / aulasLancadas) * 1000) / 10);
}

/** `ok` ≥ 85 (ou sem frequência), `atencao` ≥ 75 e < 85, `risco` < 75. */
export function attendanceStatus(frequencia: number | null): AttendanceStatusValue {
  if (frequencia === null || frequencia >= 85) return 'ok';
  return frequencia >= 75 ? 'atencao' : 'risco';
}
