import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Vidro próprio (design.md §13.4 item 4), no lugar do `GlassSurface` dos designs: desfoque e saturação
 * do fundo, superfície translúcida e borda de 1 px, sem filtro SVG de deslocamento.
 */
export function Glass({
  radius,
  className,
  style,
  children,
}: {
  radius: number;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}) {
  return (
    <div
      data-glass
      className={cn(className)}
      style={{
        borderRadius: radius,
        backdropFilter: 'blur(11px) saturate(1.2)',
        WebkitBackdropFilter: 'blur(11px) saturate(1.2)',
        background: 'color-mix(in srgb, var(--surface) 72%, transparent)',
        border: '1px solid color-mix(in srgb, var(--text) 8%, transparent)',
        ...style,
      }}
    >
      {children}
    </div>
  );
}
