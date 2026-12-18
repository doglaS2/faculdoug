// Seletor "Semestre atual | Semestres anteriores": o destaque é uma pílula só, que desliza até o botão ativo.
import { useLayoutEffect, useRef } from 'react';

export type BoardView = 'current' | 'past';

export function SemesterToggle({ view, onChange }: { view: BoardView; onChange: (v: BoardView) => void }) {
  const groupRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const group = groupRef.current;
    const pill = pillRef.current;
    if (!group || !pill) return;
    const place = () => {
      const btn = group.querySelector<HTMLElement>(`[data-board-term="${view}"]`);
      if (!btn) return;
      pill.style.width = `${btn.offsetWidth}px`;
      pill.style.transform = `translateX(${btn.offsetLeft}px)`;
    };
    place();
    // A transição só liga depois da primeira posição: ao montar, a pílula já nasce no lugar.
    const raf = requestAnimationFrame(() => pill.setAttribute('data-ready', ''));
    // Fonte carregada ou largura mudando trocam a largura dos botões.
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    ro?.observe(group);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
    };
  }, [view]);

  return (
    <div ref={groupRef} role="group" aria-label="Semestre" className="board-segment relative inline-flex h-9 items-center rounded-full p-[3px]">
      <span ref={pillRef} aria-hidden="true" className="board-segment-pill pointer-events-none absolute top-[3px] left-0 h-[30px] rounded-full" />
      {(['current', 'past'] as const).map((v) => (
        <button
          key={v}
          type="button"
          data-board-term={v}
          aria-pressed={view === v}
          onClick={() => onChange(v)}
          className="board-segment-btn focus-ring relative h-[30px] rounded-full px-3 text-[12.5px] font-semibold"
        >
          {v === 'current' ? 'Semestre atual' : 'Semestres anteriores'}
        </button>
      ))}
    </div>
  );
}
