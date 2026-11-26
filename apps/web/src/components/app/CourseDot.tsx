import { courseColors } from '@/styles/tokens';
import { cn } from '@/lib/utils';

/** Ponto na cor da cadeira (nunca usada como cor de texto). */
export function CourseDot({ color, className }: { color: number; className?: string }) {
  return (
    <span
      aria-hidden
      data-course-dot={color}
      className={cn('inline-block size-2.5 shrink-0 rounded-full', className)}
      style={{ backgroundColor: courseColors[color % courseColors.length] }}
    />
  );
}

export const courseColorOf = (color: number): string => courseColors[color % courseColors.length]!;
