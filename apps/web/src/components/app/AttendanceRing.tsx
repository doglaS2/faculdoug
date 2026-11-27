import type { AttendanceSummary } from '@faculdoug/core';
import { cn } from '@/lib/utils';
import { percentLabel } from '@/lib/format';

/** Cor por status (design.md §6.8): os tokens `success`, `warning` e `danger`. */
export const STATUS_COLOR: Record<AttendanceSummary['status'], string> = {
  ok: 'var(--success)',
  atencao: 'var(--warning)',
  risco: 'var(--danger)',
};

/** Anel de progresso da frequência; sem aulas lançadas, o anel fica vazio. */
export function AttendanceRing({
  frequencia,
  status,
  size = 72,
  className,
}: {
  frequencia: number | null;
  status: AttendanceSummary['status'];
  size?: number;
  className?: string;
}) {
  const stroke = 7;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const filled = frequencia === null ? 0 : (Math.min(100, frequencia) / 100) * c;
  return (
    <div
      className={cn('relative inline-flex shrink-0 items-center justify-center', className)}
      style={{ width: size, height: size }}
      data-attendance-ring={frequencia ?? 'none'}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2)" strokeWidth={stroke} />
        {frequencia !== null ? (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={STATUS_COLOR[status]}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${filled} ${c}`}
          />
        ) : null}
      </svg>
      <span className="absolute text-xs font-semibold text-text tabular-nums" data-attendance-percent>
        {frequencia === null ? '—' : percentLabel(frequencia)}
      </span>
    </div>
  );
}
