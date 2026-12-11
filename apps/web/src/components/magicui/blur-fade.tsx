// Copyright (c) Magic UI, https://github.com/magicuidesign/magicui (MIT License).
// Magic UI BlurFade (MIT) — entrada fluida GPU-composited respeitando prefers-reduced-motion.
import { motion, useReducedMotion, type MotionProps } from 'motion/react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface BlurFadeProps extends MotionProps {
  children: ReactNode;
  className?: string;
  duration?: number;
  delay?: number;
  offset?: number;
}

export function BlurFade({
  children,
  className,
  duration = 0.28,
  delay = 0,
  offset = 6,
  ...props
}: BlurFadeProps) {
  const reduced = useReducedMotion() ?? false;

  if (reduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: offset }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        delay,
        duration,
        ease: [0.22, 1, 0.36, 1],
      }}
      className={cn(className)}
      {...props}
    >
      {children}
    </motion.div>
  );
}
