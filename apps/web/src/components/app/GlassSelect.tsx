import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState, type HTMLAttributes } from 'react';

// Seletor com o visual do "Vínculos GURI↔Moodle" de Configurações (glass-select-*, docs/designs/configuracoes),
// no lugar do <select> nativo, cujo menu o navegador desenha sem os tokens do app. Rotas sem design próprio
// recebem as mesmas regras em screen-fallback.css.

export interface GlassSelectOption<V extends string | number> {
  value: V;
  label: string;
}

type DataAttrs = { [K in `data-${string}`]?: string | number | boolean };

export function GlassSelect<V extends string | number>({
  value,
  options,
  onChange,
  label,
  className = '',
  triggerProps,
}: {
  value: V;
  options: GlassSelectOption<V>[];
  onChange: (value: V) => void;
  /** Nome acessível do campo; o texto visível (a opção escolhida) vem antes. */
  label: string;
  className?: string;
  triggerProps?: DataAttrs & Pick<HTMLAttributes<HTMLButtonElement>, 'id'>;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const selected = options.find((o) => o.value === value);
  const pick = (v: V) => {
    setOpen(false);
    if (v !== value) onChange(v);
  };
  return (
    <div ref={wrap} className={`glass-select-wrap relative min-w-0 ${className}`}>
      <button
        type="button"
        {...triggerProps}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${selected?.label ?? ''}, ${label}`}
        onClick={() => setOpen((o) => !o)}
        className="glass-select-trigger focus-ring flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[10px] px-3 text-[13px] font-medium sm:min-h-[36px] sm:h-9"
      >
        <span className="truncate">{selected?.label ?? ''}</span>
        <ChevronDown className="select-chevron h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden />
      </button>
      <div role="listbox" aria-label={label} className={`glass-select-menu glass-select-menu-fit${open ? ' open' : ''}`} inert={!open}>
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <button
              key={String(opt.value)}
              type="button"
              role="option"
              aria-selected={active}
              data-option={String(opt.value)}
              onClick={() => pick(opt.value)}
              className={`glass-select-opt min-h-[44px] sm:min-h-0${active ? ' is-selected' : ''}`}
            >
              <span className="truncate">{opt.label}</span>
              {active ? <Check className="h-4 w-4 shrink-0" style={{ color: 'var(--primary)' }} aria-hidden /> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
