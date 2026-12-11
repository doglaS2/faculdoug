import { AlertDialog as AlertDialogPrimitive, Dialog as DialogPrimitive } from 'radix-ui';
import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Pop-up dos `.html` de docs/designs (`role="dialog"` com o fundo `fixed inset-0 … flex items-center
 * justify-center` e o painel dentro dele), com o foco, o Escape e o clique fora do Radix. Só a marcação e as
 * classes de cada `.html` vêm de quem usa.
 */
export function HtmlDialog({
  open,
  onOpenChange,
  backdropClassName,
  backdropStyle,
  panelClassName,
  panelStyle,
  children,
  contentProps,
  mobileSheet = true,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  backdropClassName: string;
  backdropStyle?: CSSProperties;
  panelClassName: string;
  panelStyle?: CSSProperties;
  children: ReactNode;
  /** atributos extras do painel (`data-*` dos E2E, `aria-describedby`) */
  contentProps?: Record<string, string | undefined>;
  /** Quando true (padrão), ancora o diálogo como bottom sheet na thumb zone em telas < 640px. */
  mobileSheet?: boolean;
}) {
  const responsiveBackdrop = mobileSheet
    ? cn(backdropClassName, 'items-end p-0 sm:items-center sm:p-4')
    : backdropClassName;
  const responsivePanel = mobileSheet
    ? cn(
        panelClassName,
        'max-h-[88dvh] overflow-y-auto rounded-b-none rounded-t-[24px] max-sm:pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:max-h-[85dvh] sm:rounded-[20px]',
      )
    : panelClassName;
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={responsiveBackdrop} style={backdropStyle}>
          <DialogPrimitive.Content
            className={responsivePanel}
            style={panelStyle}
            {...contentProps}
          >
            {mobileSheet ? (
              <div aria-hidden="true" className="mx-auto mb-3 h-1 w-10 rounded-full opacity-30 sm:hidden" style={{ backgroundColor: 'var(--text-muted)' }} />
            ) : null}
            {children}
          </DialogPrimitive.Content>
        </DialogPrimitive.Overlay>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export const HtmlDialogTitle = DialogPrimitive.Title;
export const HtmlDialogDescription = DialogPrimitive.Description;
export const HtmlDialogClose = DialogPrimitive.Close;

/** O mesmo, como `alertdialog` (confirmações: excluir anotação, sair e apagar dados). */
export function HtmlAlertDialog({
  open,
  onOpenChange,
  backdropClassName,
  backdropStyle,
  panelClassName,
  panelStyle,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  backdropClassName: string;
  backdropStyle?: CSSProperties;
  panelClassName: string;
  panelStyle?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <AlertDialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Overlay className={backdropClassName} style={backdropStyle}>
          <AlertDialogPrimitive.Content className={panelClassName} style={panelStyle}>
            {children}
          </AlertDialogPrimitive.Content>
        </AlertDialogPrimitive.Overlay>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  );
}

export const HtmlAlertTitle = AlertDialogPrimitive.Title;
export const HtmlAlertDescription = AlertDialogPrimitive.Description;
export const HtmlAlertCancel = AlertDialogPrimitive.Cancel;
export const HtmlAlertAction = AlertDialogPrimitive.Action;
