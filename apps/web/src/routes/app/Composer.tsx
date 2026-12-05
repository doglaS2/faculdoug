import { replyAllCc, replyQuote, replySubject, type MailDetail } from '@faculdoug/core';
import { Loader2, Send } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { HtmlAlertAction, HtmlAlertCancel, HtmlAlertDescription, HtmlAlertDialog, HtmlAlertTitle, HtmlDialog, HtmlDialogTitle } from '@/components/app/HtmlDialog';
import { sendMail } from '@/lib/api';
import { parseRecipients } from '@/lib/mail';
import { INBOX_BTN, INBOX_BTN_PRIMARY } from './InboxPage';

// Compositor (G3, design §11 e §12.4): texto simples, envio só por clique em "Enviar", `clientId` novo a cada
// abertura (o servidor recusa repetido) e nunca reenvio sozinho. Falha mantém o texto.

export type ComposeMode = { kind: 'new' } | { kind: 'reply' | 'replyAll'; original: MailDetail };

const FIELD = 'focus-ring block w-full rounded-[10px] px-3 text-[16px] sm:text-[14px]';
const FIELD_STYLE = { backgroundColor: 'var(--surface-2)', color: 'var(--text)' } as const;

interface Draft {
  to: string;
  cc: string;
  subject: string;
  body: string;
}

/** Campos iniciais: Responder põe o remetente em Para, "Re: " e a citação; Responder a todos põe o Cc. */
export function initialDraft(mode: ComposeMode, selfEmail: string | null): Draft {
  if (mode.kind === 'new') return { to: '', cc: '', subject: '', body: '' };
  const o = mode.original;
  return {
    to: o.fromEmail,
    cc: mode.kind === 'replyAll' ? replyAllCc(o, selfEmail ?? '', o.fromEmail).join(', ') : '',
    subject: replySubject(o.subject),
    body: replyQuote({ date: o.date, fromName: o.fromName, text: o.text, html: o.html }),
  };
}

export function Composer({ mode, selfEmail, onClose }: { mode: ComposeMode; selfEmail: string | null; onClose: () => void }) {
  const initial = useMemo(() => initialDraft(mode, selfEmail), [mode, selfEmail]);
  const [draft, setDraft] = useState<Draft>(initial);
  const [showCc, setShowCc] = useState(initial.cc !== '');
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  // Um clientId por abertura do compositor: o mesmo nas tentativas manuais desta abertura.
  const clientId = useRef(crypto.randomUUID());
  // Trava síncrona: dois cliques no mesmo tique (antes do botão desabilitar) não geram duas requisições.
  const inFlight = useRef(false);

  const to = parseRecipients(draft.to);
  const cc = parseRecipients(showCc ? draft.cc : '');
  const invalid = to.invalid ?? cc.invalid;
  const canSend = !sending && invalid === null && to.emails.length > 0 && draft.subject.trim() !== '' && draft.body.trim() !== '';
  const dirty = draft.to !== initial.to || draft.cc !== initial.cc || draft.subject !== initial.subject || draft.body !== initial.body;
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const send = async () => {
    if (!canSend || inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setFailed(false);
    try {
      await sendMail({
        to: to.emails,
        cc: cc.emails,
        subject: draft.subject,
        body: draft.body,
        replyToId: mode.kind === 'new' ? null : mode.original.id,
        clientId: clientId.current,
      });
      toast('E-mail enviado.');
      onClose();
    } catch {
      setFailed(true);
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  const discard = () => (dirty ? setConfirmDiscard(true) : onClose());

  return (
    <>
      <HtmlDialog
        open
        onOpenChange={(o) => {
          if (!o && !sending) discard();
        }}
        backdropClassName="modal-backdrop open fixed inset-0 z-50 flex items-center justify-center p-4"
        backdropStyle={{ background: 'rgba(8, 8, 16, 0.62)', backdropFilter: 'blur(8px)' }}
        panelClassName="modal-panel glass-surface relative flex max-h-[92vh] w-full max-w-[640px] flex-col gap-3 overflow-y-auto rounded-[14px] p-6"
        contentProps={{ 'data-mail-composer': mode.kind, 'aria-describedby': undefined }}
      >
        <HtmlDialogTitle className="text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
          {mode.kind === 'new' ? 'Escrever e-mail' : mode.kind === 'reply' ? 'Responder' : 'Responder a todos'}
        </HtmlDialogTitle>
        <label className="block space-y-1 text-[13px] font-medium" style={{ color: 'var(--text)' }}>
          Para
          <input
            data-mail-composer-to
            value={draft.to}
            onChange={(e) => set({ to: e.target.value })}
            aria-invalid={to.invalid !== null}
            placeholder="e-mails separados por vírgula"
            className={`${FIELD} h-10`}
            style={FIELD_STYLE}
          />
        </label>
        {showCc ? (
          <label className="block space-y-1 text-[13px] font-medium" style={{ color: 'var(--text)' }}>
            Cc
            <input data-mail-composer-cc value={draft.cc} onChange={(e) => set({ cc: e.target.value })} aria-invalid={cc.invalid !== null} className={`${FIELD} h-10`} style={FIELD_STYLE} />
          </label>
        ) : (
          <button type="button" data-mail-composer-add-cc onClick={() => setShowCc(true)} className="focus-ring self-start rounded-[6px] text-[13px] font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--text)' }}>
            Adicionar Cc
          </button>
        )}
        {invalid !== null ? (
          <p data-mail-composer-invalid role="alert" className="text-[13px] font-medium" style={{ color: 'var(--text)' }}>
            E-mail inválido: {invalid}
          </p>
        ) : null}
        <label className="block space-y-1 text-[13px] font-medium" style={{ color: 'var(--text)' }}>
          Assunto
          <input data-mail-composer-subject value={draft.subject} maxLength={300} onChange={(e) => set({ subject: e.target.value })} className={`${FIELD} h-10`} style={FIELD_STYLE} />
        </label>
        <label className="block space-y-1 text-[13px] font-medium" style={{ color: 'var(--text)' }}>
          Mensagem
          <textarea
            data-mail-composer-body
            value={draft.body}
            maxLength={50000}
            onChange={(e) => set({ body: e.target.value })}
            rows={10}
            className={`${FIELD} min-h-[200px] py-2 leading-relaxed`}
            style={FIELD_STYLE}
          />
        </label>
        {failed ? (
          <p data-mail-composer-error role="alert" className="rounded-[10px] p-3 text-[13px] font-medium" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}>
            Não consegui enviar. Seu texto continua aqui; tente de novo.
          </p>
        ) : null}
        <div className="flex items-center justify-end gap-2.5">
          <button type="button" data-mail-composer-discard disabled={sending} onClick={discard} className={INBOX_BTN} style={FIELD_STYLE}>
            Descartar
          </button>
          <button
            type="button"
            data-mail-composer-send
            disabled={!canSend}
            onClick={() => void send()}
            className={`${INBOX_BTN_PRIMARY} disabled:opacity-50`}
            style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
            Enviar
          </button>
        </div>
      </HtmlDialog>

      <HtmlAlertDialog
        open={confirmDiscard}
        onOpenChange={setConfirmDiscard}
        backdropClassName="modal-backdrop open fixed inset-0 z-[60] flex items-center justify-center p-4"
        backdropStyle={{ background: 'rgba(8, 8, 16, 0.62)', backdropFilter: 'blur(8px)' }}
        panelClassName="modal-panel glass-surface relative w-full max-w-[400px] space-y-5 rounded-[14px] p-6"
      >
        <div className="space-y-1">
          <HtmlAlertTitle className="text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
            Descartar este e-mail?
          </HtmlAlertTitle>
          <HtmlAlertDescription className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
            O texto digitado será perdido.
          </HtmlAlertDescription>
        </div>
        <div className="flex items-center justify-end gap-2.5">
          <HtmlAlertCancel className={INBOX_BTN} style={FIELD_STYLE}>
            Continuar escrevendo
          </HtmlAlertCancel>
          <HtmlAlertAction data-mail-composer-confirm-discard onClick={onClose} className={INBOX_BTN_PRIMARY} style={{ backgroundColor: 'var(--danger)', color: 'var(--primary-fg)' }}>
            Descartar
          </HtmlAlertAction>
        </div>
      </HtmlAlertDialog>
    </>
  );
}
