import { AlertDialog as AlertDialogPrimitive, Dialog as DialogPrimitive } from 'radix-ui';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { cn } from '@/lib/utils';
import { startBlurFrame, STRIP_SIDES, type StripSide } from './blur-frame';
import { useSheetDrag } from './sheet-drag';

/** Largura em que o `HtmlDialog` vira bandeja (abaixo de `sm`) e o arrasto vale. */
export const SHEET_MEDIA = '(max-width: 639.98px)';

/**
 * As quatro faixas de desfoque em volta do painel (ver blur-frame.ts). Ficam ocultas até o fim da animação de
 * abertura e somem junto com o fundo, de que são filhas. Com `pointer-events: none`, um clique nelas cai no
 * fundo e fecha o pop-up como antes.
 */
function BlurFrameStrips({
  overlayRef,
  contentRef,
}: {
  overlayRef: RefObject<HTMLDivElement | null>;
  contentRef: RefObject<HTMLDivElement | null>;
}) {
  const stripRefs = useRef<Partial<Record<StripSide, HTMLDivElement | null>>>({});
  useEffect(() => {
    const overlay = overlayRef.current;
    const content = contentRef.current;
    const { top, bottom, left, right } = stripRefs.current;
    if (!overlay || !content || !top || !bottom || !left || !right) return;
    return startBlurFrame({ overlay, content, strips: { top, bottom, left, right } }, window);
  }, [overlayRef, contentRef]);
  return (
    <>
      {STRIP_SIDES.map((side) => (
        <div
          key={side}
          ref={(el) => {
            stripRefs.current[side] = el;
          }}
          aria-hidden="true"
          data-blur-strip={side}
          style={{ position: 'fixed', display: 'none', pointerEvents: 'none' }}
        />
      ))}
    </>
  );
}

/**
 * Pop-up do app (`role="dialog"` com o fundo `fixed inset-0 … flex items-center
 * justify-center` e o painel dentro dele), com o foco, o Escape e o clique fora do Radix. Só a marcação e as
 * classes do painel vêm de quem usa.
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
  blurFrame = false,
  onOpenAutoFocus,
  header,
  headerClassName = 'px-5',
  bodyClassName = 'px-5 pb-5 pointer-fine:pr-2',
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
  /**
   * Troca o `backdrop-filter` do fundo por faixas em volta do painel, ligadas no fim da animação de abertura,
   * para o painel subir e rolar sem o Chromium refazer o desfoque a cada quadro (emenda técnica do Calendário e
   * de Horas; ver blur-frame.ts). Desligado por padrão.
   */
  blurFrame?: boolean;
  /** Troca o foco inicial do Radix (o primeiro elemento focável), como no `Dialog.Content`. */
  onOpenAutoFocus?: (event: Event) => void;
  /**
   * Cabeçalho fixo (título e X). Com ele, o painel deixa de rolar: só o corpo (`children`) rola, e a barra fica
   * dentro do contorno arredondado, abaixo do cabeçalho. O painel guarda só o respiro de cima; o lateral e o de
   * baixo vão em `headerClassName` e `bodyClassName` (no corpo, com ponteiro fino, o padding direito desconta os
   * 12 px reservados para a barra; ver [data-dialog-body].dialog-scroll em globals.css).
   */
  header?: ReactNode;
  headerClassName?: string;
  bodyClassName?: string;
}) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [contentNode, setContentNode] = useState<HTMLDivElement | null>(null);
  const setContent = useCallback((el: HTMLDivElement | null) => {
    contentRef.current = el;
    setContentNode(el);
  }, []);
  const dismiss = useCallback(() => onOpenChange(false), [onOpenChange]);
  // Bandeja do celular: arrasta pela alça e pelo cabeçalho (`data-sheet-drag`) para fechar (sheet-drag.ts).
  useSheetDrag({ node: contentNode, overlayRef, onDismiss: dismiss, media: SHEET_MEDIA, enabled: mobileSheet });
  const responsiveBackdrop = mobileSheet
    ? cn(backdropClassName, 'items-end p-0 sm:items-center sm:p-4')
    : backdropClassName;
  const scrollBody = header !== undefined;
  // Respiro do fim da bandeja acima da barra de gestos do iPhone; vai em quem rola.
  const safeBottom = mobileSheet ? 'max-sm:pb-[max(1.25rem,env(safe-area-inset-bottom))]' : undefined;
  const responsivePanel = cn(
    panelClassName,
    mobileSheet && 'max-h-[88dvh] rounded-b-none rounded-t-[24px] sm:max-h-[85dvh] sm:rounded-[20px]',
    scrollBody ? 'flex flex-col overflow-hidden px-0 pb-0' : 'dialog-scroll',
    !scrollBody && mobileSheet && 'overflow-y-auto',
    !scrollBody && safeBottom,
  );
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay ref={overlayRef} className={responsiveBackdrop} style={backdropStyle}>
          {blurFrame ? <BlurFrameStrips overlayRef={overlayRef} contentRef={contentRef} /> : null}
          <DialogPrimitive.Content
            ref={setContent}
            className={responsivePanel}
            style={panelStyle}
            onOpenAutoFocus={onOpenAutoFocus}
            {...contentProps}
          >
            {mobileSheet ? (
              // Alça da bandeja: fecha no toque e no Enter, e é a zona de arrasto. Sem X visível no celular.
              <DialogPrimitive.Close
                data-sheet-handle
                data-sheet-drag
                aria-label="Fechar"
                className="sheet-handle focus-ring mx-auto -mt-4 -mb-3 flex h-11 w-24 cursor-grab items-center justify-center rounded-full sm:hidden"
              >
                <span aria-hidden="true" className="h-1 w-10 rounded-full opacity-30" style={{ backgroundColor: 'var(--text-muted)' }} />
              </DialogPrimitive.Close>
            ) : null}
            {scrollBody ? (
              <>
                <div className={cn('shrink-0', headerClassName)}>{header}</div>
                <div data-dialog-body className={cn('dialog-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain', bodyClassName, safeBottom)}>
                  {children}
                </div>
              </>
            ) : (
              children
            )}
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
