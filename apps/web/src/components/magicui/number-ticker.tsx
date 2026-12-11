// Copyright (c) Magic UI, https://github.com/magicuidesign/magicui (MIT License).
// Magic UI NumberTicker (MIT) — adaptado com formatação pt-BR memoizada, herança de cor por tokens e useReducedMotion.
import { useEffect, useMemo, useRef, type ComponentPropsWithoutRef } from 'react';
import { useInView, useMotionValue, useReducedMotion, useSpring } from 'motion/react';
import { cn } from '@/lib/utils';

interface NumberTickerProps extends ComponentPropsWithoutRef<'span'> {
  value: number;
  startValue?: number;
  direction?: 'up' | 'down';
  delay?: number;
  decimalPlaces?: number;
  locale?: string;
}

export function NumberTicker({
  value,
  startValue = 0,
  direction = 'up',
  delay = 0,
  className,
  decimalPlaces = 0,
  locale = 'pt-BR',
  ...props
}: NumberTickerProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduced = useReducedMotion() ?? false;
  const formatter = useMemo(
    () =>
      new Intl.NumberFormat(locale, {
        minimumFractionDigits: decimalPlaces,
        maximumFractionDigits: decimalPlaces,
      }),
    [locale, decimalPlaces],
  );
  const target = direction === 'down' ? startValue : value;
  const initial = reduced ? target : direction === 'down' ? value : startValue;
  const motionValue = useMotionValue(initial);
  const springValue = useSpring(motionValue, {
    damping: 42,
    stiffness: 140,
  });
  const isInView = useInView(ref, { once: true, margin: '0px' });

  useEffect(() => {
    if (reduced) {
      if (ref.current) ref.current.textContent = formatter.format(Number(target.toFixed(decimalPlaces)));
      return;
    }
    if (!isInView) return;
    if (delay <= 0) {
      motionValue.set(target);
      return;
    }
    const timer = setTimeout(() => {
      motionValue.set(target);
    }, delay * 1000);
    return () => clearTimeout(timer);
  }, [motionValue, isInView, delay, target, reduced, decimalPlaces, formatter]);

  useEffect(() => {
    if (reduced) return;
    return springValue.on('change', (latest) => {
      if (ref.current) {
        ref.current.textContent = formatter.format(Number(latest.toFixed(decimalPlaces)));
      }
    });
  }, [springValue, decimalPlaces, formatter, reduced]);

  return (
    <span ref={ref} className={cn('inline-block tabular-nums', className)} {...props}>
      {formatter.format(Number((reduced ? target : initial).toFixed(decimalPlaces)))}
    </span>
  );
}
