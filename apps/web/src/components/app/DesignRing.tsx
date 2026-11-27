/** Anel de frequência dos designs (`AttendanceRing` do Início, `FrequencyRing` de Cadeiras). */
export function DesignRing({
  percentage,
  label,
  toneVar,
  ringValue,
}: {
  percentage: number;
  label: string;
  toneVar: string;
  /** valor de `data-attendance-ring` (atributo de teste) */
  ringValue: string;
}) {
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percentage));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative h-16 w-16 shrink-0" aria-hidden="true" data-attendance-ring={ringValue}>
      <svg viewBox="0 0 64 64" className="h-full w-full -rotate-90">
        <circle cx="32" cy="32" r={radius} fill="none" stroke="var(--surface-2)" strokeWidth="5.5" />
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          stroke={toneVar}
          strokeWidth="5.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <span
        data-attendance-percent
        className="absolute inset-0 flex items-center justify-center text-[12px] font-semibold tabular-nums text-[var(--text)]"
      >
        {label}
      </span>
    </div>
  );
}

/** Cor de status de frequência dos designs. */
export function attendanceToneVar(status: 'ok' | 'atencao' | 'risco'): string {
  if (status === 'ok') return 'var(--success)';
  if (status === 'atencao') return 'var(--warning)';
  return 'var(--danger)';
}
