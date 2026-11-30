import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Vidro dos `.html` de docs/designs (design.md §13.4 item 4): aplica a classe `.glass-surface` (regra global de
 * inicio.html em design-glass.css, com os overrides de cada tela em design-screens.css) e o `borderRadius` do uso.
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
    <div data-glass className={cn('glass-surface', className)} style={{ borderRadius: radius, ...style }}>
      {children}
    </div>
  );
}
