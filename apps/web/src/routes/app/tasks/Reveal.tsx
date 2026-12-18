import { useState, type CSSProperties, type ReactNode, type TransitionEvent } from 'react';

/**
 * Item do Entregue que abre e fecha com a altura (grid-template-rows 0fr/1fr), sem lib de animação. Fechado, fica
 * montado mas `inert` (fora do foco, do clique e da árvore de acessibilidade) e cancela o gap da lista com margem
 * negativa, então não sobra espaço. O corte (overflow hidden) só vale enquanto anima ou fechado: aberto e parado,
 * a sombra e o levantar do hover do cartão aparecem inteiros.
 */
export function Reveal({ open, order, children }: { open: boolean; order: number; children: ReactNode }) {
  const [settled, setSettled] = useState(open);
  if (!open && settled) setSettled(false);
  const onEnd = (e: TransitionEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget && e.propertyName === 'grid-template-rows') setSettled(open);
  };
  return (
    <div
      className="board-reveal"
      data-open={open ? 'true' : 'false'}
      data-settled={open && settled ? 'true' : undefined}
      data-board-collapsed={open ? undefined : ''}
      inert={!open}
      style={{ '--reveal-order': order } as CSSProperties}
      onTransitionEnd={onEnd}
    >
      <div className="board-reveal-inner">{children}</div>
    </div>
  );
}
