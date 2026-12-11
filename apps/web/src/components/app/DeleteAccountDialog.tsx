import { LogOut } from 'lucide-react';
import { HtmlAlertAction, HtmlAlertCancel, HtmlAlertDescription, HtmlAlertDialog, HtmlAlertTitle } from '@/components/app/HtmlDialog';

/**
 * Confirmação de "Sair e apagar dados", a mesma nas Configurações e na recusa dos termos (design §12.2 da change
 * add-multi-user-sessions).
 */
export function DeleteAccountDialog({
  open,
  onOpenChange,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  onConfirm: () => void;
}) {
  return (
    <HtmlAlertDialog
      open={open}
      onOpenChange={onOpenChange}
      backdropClassName="modal-backdrop open fixed inset-0 z-50 flex items-center justify-center p-4"
      backdropStyle={{ background: 'var(--scrim)', backdropFilter: 'blur(8px)' }}
      panelClassName="modal-panel glass-surface relative w-full max-w-[420px] space-y-5 rounded-[14px] p-6"
    >
      <div className="flex items-start gap-3">
        <span
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px]"
          style={{ backgroundColor: 'var(--surface-2)', color: 'var(--danger)' }}
        >
          <LogOut className="h-5 w-5" />
        </span>
        <div className="space-y-1">
          <HtmlAlertTitle className="text-[16px] font-semibold">Sair e apagar dados?</HtmlAlertTitle>
          <HtmlAlertDescription className="text-[13px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            Isso apaga sua conta no faculdoug e tudo o que ele guardou: os dados copiados do GURI e do Moodle, suas anotações, links
            e a conexão com o Google. Nada muda no GURI, no Moodle ou no Google.
          </HtmlAlertDescription>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2.5">
        <HtmlAlertCancel
          className="focus-ring min-h-[44px] sm:h-10 sm:min-h-0 rounded-[10px] px-4 text-[14px] font-medium transition-opacity hover:opacity-85"
          style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
        >
          Cancelar
        </HtmlAlertCancel>
        <HtmlAlertAction
          data-confirm-sign-out
          disabled={busy}
          onClick={(e) => {
            e.preventDefault();
            onConfirm();
          }}
          className="focus-ring min-h-[44px] sm:h-10 sm:min-h-0 rounded-[10px] px-4 text-[14px] font-semibold transition-opacity hover:opacity-90"
          style={{ backgroundColor: 'var(--danger)', color: 'var(--primary-fg)' }}
        >
          Sair e apagar dados
        </HtmlAlertAction>
      </div>
    </HtmlAlertDialog>
  );
}
