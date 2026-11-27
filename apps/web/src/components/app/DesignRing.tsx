/**
 * Anel de frequência dos `.html` (Início: `h-16 w-16` com texto de 12 px; Cadeiras: `h-14 w-14` com 11 px):
 * SVG 64 × 64, raio 26, trilho `--surface-2` e arco na cor de status.
 */
export function DesignRing({
  percentage,
  label,
  toneVar,
  ringValue,
  size = 'home',
}: {
  percentage: number;
  label: string;
  toneVar: string;
  /** valor de `data-attendance-ring` (atributo de teste) */
  ringValue: string;
  size?: 'home' | 'course';
}) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, percentage));
  const offset = c - (clamped / 100) * c;

  return (
    <div
      className={`relative ${size === 'home' ? 'h-16 w-16' : 'h-14 w-14'} shrink-0`}
      aria-hidden="true"
      data-attendance-ring={ringValue}
    >
      <svg viewBox="0 0 64 64" className="h-full w-full -rotate-90">
        <circle cx="32" cy="32" r={r} fill="none" stroke="var(--surface-2)" strokeWidth="5.5" />
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          stroke={toneVar}
          strokeWidth="5.5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
        />
      </svg>
      <span
        data-attendance-percent
        className={`absolute inset-0 flex items-center justify-center ${size === 'home' ? 'text-[12px]' : 'text-[11px]'} font-semibold tabular-nums`}
        style={{ color: 'var(--text)' }}
      >
        {label}
      </span>
    </div>
  );
}

/** Cor de status de frequência dos `.html`. */
export function attendanceToneVar(status: 'ok' | 'atencao' | 'risco'): string {
  if (status === 'ok') return 'var(--success)';
  if (status === 'atencao') return 'var(--warning)';
  return 'var(--danger)';
}

/** Tinta do card por status (`--card-ok-tint`, `--card-warn-tint`, `--card-danger-tint`). */
export function attendanceTintVar(status: 'ok' | 'atencao' | 'risco'): string {
  if (status === 'ok') return 'var(--card-ok-tint)';
  if (status === 'atencao') return 'var(--card-warn-tint)';
  return 'var(--card-danger-tint)';
}
