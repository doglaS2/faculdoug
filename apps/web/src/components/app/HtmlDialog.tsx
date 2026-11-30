import { AlertDialog as AlertDialogPrimitive, Dialog as DialogPrimitive } from 'radix-ui';
import type { CSSProperties, ReactNode } from 'react';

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
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={backdropClassName} style={backdropStyle}>
          <DialogPrimitive.Content
            className={panelClassName}
            style={panelStyle}
            {...contentProps}
          >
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
