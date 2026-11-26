import { motion, useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';

/** Item de lista com stagger de 30 ms; só os 10 primeiros animam e nada anima com movimento reduzido. */
export function StaggerItem({ index, children, className, as = 'li', ...rest }: {
  index: number;
  children: ReactNode;
  className?: string;
  as?: 'li' | 'div';
} & Record<`data-${string}`, string | number | boolean | undefined>) {
  const reduce = useReducedMotion();
  const animate = !reduce && index < 10;
  const Comp = as === 'li' ? motion.li : motion.div;
  return (
    <Comp
      className={className}
      initial={animate ? { opacity: 0, y: 6 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, delay: animate ? index * 0.03 : 0, ease: 'easeOut' }}
      {...rest}
    >
      {children}
    </Comp>
  );
}
