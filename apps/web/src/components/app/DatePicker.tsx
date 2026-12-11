import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { Popover as PopoverPrimitive } from 'radix-ui';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  addMonthsKey,
  dayLabel,
  displayDate,
  monthGrid,
  monthLabel,
  moveDays,
  sameMonth,
  todayKey,
  weekEdge,
} from '@/lib/date-picker';

// Seletor de data do dialog "Definir data" das Anotações (design.md §13.4 item 5, emenda F5.9), no lugar do
// input de data nativo do navegador. O painel é o Popover do shadcn/Radix com portal (para o dialog não cortá-lo); o `Esc`
// e o clique fora fecham só o painel. Os estados dos dias não existem nos `.html` e seguem §13.4 item 5.

const WEEKDAYS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'] as const;
const NAV_BTN = 'meta-glass-control focus-ring flex h-11 w-11 items-center justify-center rounded-[999px] sm:h-8 sm:w-8';
const TEXT_BTN = 'focus-ring inline-flex min-h-[44px] items-center rounded-[8px] px-3 py-1 text-[13px] font-semibold transition-opacity hover:opacity-85 sm:min-h-0 sm:px-2';

export function DatePicker({
  id,
  value,
  onChange,
}: {
  id?: string;
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(() => value ?? todayKey());
  const grid = useRef<HTMLDivElement>(null);
  const today = todayKey();

  const focusCell = (key: string) => grid.current?.querySelector<HTMLElement>(`[data-day="${key}"]`)?.focus();
  // Ao mudar o dia focado pelo teclado, o foco acompanha (inclusive quando o painel troca de mês).
  const moveFocus = useRef(false);
  useEffect(() => {
    if (open && moveFocus.current) {
      moveFocus.current = false;
      focusCell(focused);
    }
  }, [focused, open]);

  const onOpenChange = (next: boolean) => {
    if (next) setFocused(value ?? todayKey());
    setOpen(next);
  };

  const pick = (key: string | null) => {
    onChange(key);
    setOpen(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, () => string> = {
      ArrowLeft: () => moveDays(focused, -1),
      ArrowRight: () => moveDays(focused, 1),
      ArrowUp: () => moveDays(focused, -7),
      ArrowDown: () => moveDays(focused, 7),
      PageUp: () => addMonthsKey(focused, -1),
      PageDown: () => addMonthsKey(focused, 1),
      Home: () => weekEdge(focused, 'start'),
      End: () => weekEdge(focused, 'end'),
    };
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      pick(focused);
      return;
    }
    const move = moves[e.key];
    if (!move) return;
    e.preventDefault();
    moveFocus.current = true;
    setFocused(move());
  };

  const label = monthLabel(focused);

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <PopoverPrimitive.Trigger asChild>
        <button
          id={id}
          type="button"
          data-date-picker-trigger
          data-value={value ?? ''}
          className="focus-ring flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[10px] px-3 text-left text-[14px] font-medium sm:h-10 sm:min-h-0"
          style={{ backgroundColor: 'var(--surface-2)', color: value ? 'var(--text)' : 'var(--text-muted)' }}
        >
          <span className="tabular-nums">{value ? displayDate(value) : 'Escolha uma data'}</span>
          <CalendarDays className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={6}
          collisionPadding={8}
          data-date-picker-panel
          aria-label="Escolher data"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            focusCell(value ?? todayKey());
          }}
          className="glass-surface z-[60] max-h-[min(85dvh,var(--radix-popover-content-available-height))] w-[min(328px,calc(100vw-1rem))] space-y-3 overflow-y-auto rounded-[14px] p-3 outline-none sm:w-[300px]"
          style={{ color: 'var(--text)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label="Mês anterior"
              data-date-picker-prev
              onClick={() => setFocused(addMonthsKey(focused, -1))}
              className={NAV_BTN}
              style={{ color: 'var(--text)' }}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <p data-date-picker-month className="text-[14px] font-semibold" aria-live="polite">
              {label}
            </p>
            <button
              type="button"
              aria-label="Próximo mês"
              data-date-picker-next
              onClick={() => setFocused(addMonthsKey(focused, 1))}
              className={NAV_BTN}
              style={{ color: 'var(--text)' }}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div ref={grid} role="grid" aria-label={label} onKeyDown={onKeyDown} className="space-y-1">
            <div role="row" className="grid grid-cols-7 gap-1">
              {WEEKDAYS.map((d, i) => (
                <span
                  key={i}
                  role="columnheader"
                  className="flex h-6 items-center justify-center text-[11px] font-semibold"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {d}
                </span>
              ))}
            </div>
            {monthGrid(focused).map((week) => (
              <div key={week[0]} role="row" className="grid grid-cols-7 gap-1">
                {week.map((key) => {
                  const selected = key === value;
                  const outside = !sameMonth(key, focused);
                  const isToday = key === today;
                  return (
                    <div
                      key={key}
                      role="gridcell"
                      data-day={key}
                      aria-label={dayLabel(key)}
                      aria-selected={selected}
                      tabIndex={key === focused ? 0 : -1}
                      onClick={() => pick(key)}
                      className={`focus-ring flex aspect-square w-full cursor-pointer items-center justify-center rounded-[999px] text-[13px] font-semibold tabular-nums transition-colors${selected ? '' : ' hover:bg-[var(--glass-nav-hover)]'}`}
                      style={{
                        ...(selected
                          ? { backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }
                          : { color: outside ? 'var(--text-muted)' : 'var(--text)', opacity: outside ? 0.45 : 1 }),
                        ...(isToday && !selected ? { boxShadow: 'inset 0 0 0 1.5px var(--primary)' } : {}),
                      }}
                    >
                      {Number(key.slice(8))}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between">
            <button type="button" data-date-picker-clear onClick={() => pick(null)} className={TEXT_BTN} style={{ color: 'var(--accent-2)' }}>
              Limpar
            </button>
            <button
              type="button"
              data-date-picker-today
              onClick={() => pick(todayKey())}
              className={TEXT_BTN}
              style={{ color: 'var(--accent-2)' }}
            >
              Hoje
            </button>
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
