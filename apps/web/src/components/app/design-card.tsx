// Card dos designs do aprovador. Os designs foram escritos para o Card clássico do shadcn (borda que
// `border-0` remove, `py-6` e `gap-6`); o Card gerado neste repositório usa `ring-1`, `py-4` e `gap-4`. Este
// invólucro só repõe a base clássica, para a marcação portada (com as mesmas classes) render igual ao design.
import type { ComponentProps } from 'react';
import { Card as UiCard } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export function Card({ className, ...props }: ComponentProps<typeof UiCard>) {
  return <UiCard className={cn('gap-6 py-6 ring-0', className)} {...props} />;
}

export { CardContent, CardHeader, CardTitle } from '@/components/ui/card';
