import { replyAllCc, replyQuote, replySubject, type MailDetail } from '@faculdoug/core';
import { Loader2, Mic, Paperclip, Send, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { HtmlAlertAction, HtmlAlertCancel, HtmlAlertDescription, HtmlAlertDialog, HtmlAlertTitle, HtmlDialog, HtmlDialogTitle } from '@/components/app/HtmlDialog';
import { ApiError, sendMail, sendMailWithAttachments } from '@/lib/api';
import { mailAttachmentsUsage, mailFilesProblem } from '@/lib/attachments';
import { formatSize, parseRecipients } from '@/lib/mail';
import { canRecord, useAudioRecorder } from '@/lib/recorder';
import { INBOX_BTN, INBOX_BTN_PRIMARY } from './InboxPage';
import { RecorderBar } from './RecorderBar';
import { composerCloseAction } from './composer-close';

// Compositor (G3, design §11 e §12.4): texto simples, envio só por clique em "Enviar", `clientId` novo a cada
// abertura (o servidor recusa repetido) e nunca reenvio sozinho. Falha mantém o texto.

export type ComposeMode = { kind: 'new' } | { kind: 'reply' | 'replyAll'; original: MailDetail };

const FIELD = 'focus-ring block w-full rounded-[10px] px-3 text-[16px] sm:text-[14px]';
const FIELD_STYLE = { backgroundColor: 'var(--surface-2)', color: 'var(--text)' } as const;
/** Recusas do Gmail que pedem para tirar um anexo (add-chat-mail-attachments §8.6). */
const ATTACHMENT_REFUSALS = new Set(['blocked_file_type', 'attachment_rejected', 'attachments_too_large']);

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
  const [failed, setFailed] = useState<'generic' | 'attachment' | null>(null);
  const [files, setFiles] = useState<{ id: string; file: File }[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const addFiles = (list: Iterable<File>) => {
    // copia já: o FileList do input é vivo e esvazia quando o valor do input é zerado
    const added = Array.from(list, (file) => ({ id: crypto.randomUUID(), file }));
    setFiles((fs) => [...fs, ...added]);
  };
  const recorder = useAudioRecorder((file) => addFiles([file]));
  const recordable = canRecord();
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  // Um clientId por abertura do compositor: o mesmo nas tentativas manuais desta abertura.
  const clientId = useRef(crypto.randomUUID());
  // Trava síncrona: dois cliques no mesmo tique (antes do botão desabilitar) não geram duas requisições.
  const inFlight = useRef(false);

  const to = parseRecipients(draft.to);
  const cc = parseRecipients(showCc ? draft.cc : '');
  const invalid = to.invalid ?? cc.invalid;
  const filesProblem = mailFilesProblem(files.map((f) => f.file));
  const totalBytes = files.reduce((n, f) => n + f.file.size, 0);
  const canSend =
    !sending && invalid === null && filesProblem === null && to.emails.length > 0 && draft.subject.trim() !== '' && (draft.body.trim() !== '' || files.length > 0);
  const dirty = draft.to !== initial.to || draft.cc !== initial.cc || draft.subject !== initial.subject || draft.body !== initial.body || files.length > 0;
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const send = async () => {
    if (!canSend || inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setFailed(null);
    const input = {
      to: to.emails,
      cc: cc.emails,
      subject: draft.subject,
      body: draft.body,
      replyToId: mode.kind === 'new' ? null : mode.original.id,
      clientId: clientId.current,
    };
    try {
      if (files.length === 0) await sendMail(input);
      else {
        setProgress(0);
        await sendMailWithAttachments(
          input,
          files.map((f) => ({ blob: f.file, filename: f.file.name })),
          (fraction) => setProgress(fraction),
        );
      }
      toast('E-mail enviado.');
      onClose();
    } catch (err) {
      setFailed(err instanceof ApiError && err.code !== null && ATTACHMENT_REFUSALS.has(err.code) ? 'attachment' : 'generic');
    } finally {
      inFlight.current = false;
      setSending(false);
      setProgress(null);
    }
  };

  // Esc, toque fora, arrasto da bandeja e o botão Descartar passam por aqui: rascunho sujo nunca some sem confirmação.
  const discard = () => {
    const action = composerCloseAction(dirty, sending);
    if (action === 'confirm') setConfirmDiscard(true);
    else if (action === 'close') onClose();
  };

  return (
    <>
      <HtmlDialog
        open
        onOpenChange={(o) => {
          if (!o) discard();
        }}
        backdropClassName="modal-backdrop open fixed inset-0 z-50 flex items-center justify-center p-4"
        backdropStyle={{ background: 'rgba(8, 8, 16, 0.62)', backdropFilter: 'blur(8px)' }}
        panelClassName="modal-panel glass-surface relative flex max-h-[92vh] w-full max-w-[640px] flex-col gap-3 overflow-y-auto rounded-[14px] p-6"
        contentProps={{ 'data-mail-composer': mode.kind, 'aria-describedby': undefined }}
      >
        <HtmlDialogTitle data-sheet-drag className="text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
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
        {files.length > 0 ? (
          <div className="space-y-1.5">
            <ul className="space-y-1.5 rounded-[12px] p-3" style={{ backgroundColor: 'var(--surface-2)' }}>
              {files.map(({ id, file }) => (
                <li key={id} data-mail-composer-attachment className="flex items-center gap-2 text-[13px]" style={{ color: 'var(--text)' }}>
                  <Paperclip className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden />
                  <span className="truncate font-medium">{file.name}</span>
                  <span style={{ color: 'var(--text-muted)' }}>{formatSize(file.size)}</span>
                  <button
                    type="button"
                    aria-label={`Remover ${file.name}`}
                    disabled={sending}
                    onClick={() => setFiles((fs) => fs.filter((f) => f.id !== id))}
                    className="focus-ring ml-auto inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[9px] px-2.5 text-[12px] font-semibold disabled:opacity-60"
                    style={{ backgroundColor: 'var(--surface)', color: 'var(--text)' }}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
            <p data-mail-composer-usage className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              {mailAttachmentsUsage(totalBytes)}
            </p>
          </div>
        ) : null}
        {filesProblem !== null ? (
          <p data-mail-composer-files-error role="alert" className="rounded-[10px] p-3 text-[13px] font-medium" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}>
            {filesProblem}
          </p>
        ) : null}
        {failed !== null ? (
          <p data-mail-composer-error role="alert" className="rounded-[10px] p-3 text-[13px] font-medium" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}>
            {failed === 'attachment' ? 'O Gmail recusou um dos anexos. Remova-o e tente de novo.' : 'Não consegui enviar. Seu texto continua aqui; tente de novo.'}
          </p>
        ) : null}
        <input
          ref={fileRef}
          type="file"
          multiple
          className="sr-only"
          aria-label="Arquivos do anexo"
          data-mail-composer-file
          onChange={(e) => {
            addFiles(e.target.files ?? []);
            e.target.value = '';
          }}
        />
        {recorder.status === 'recording' ? (
          <RecorderBar
            seconds={recorder.seconds}
            onCancel={() => recorder.cancel()}
            onStop={() =>
              void recorder.stop().then((file) => {
                if (file) addFiles([file]);
              })
            }
          />
        ) : (
          <div className="flex items-center justify-end gap-2.5">
            <button type="button" data-mail-composer-attach disabled={sending} onClick={() => fileRef.current?.click()} className={INBOX_BTN} style={FIELD_STYLE}>
              <Paperclip className="h-4 w-4" aria-hidden />
              Anexar
            </button>
            {recordable ? (
              <button type="button" data-mail-composer-record aria-label="Gravar áudio" disabled={sending} onClick={() => void recorder.start()} className={INBOX_BTN} style={FIELD_STYLE}>
                <Mic className="h-4 w-4" aria-hidden />
              </button>
            ) : null}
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
              {progress !== null ? `Enviando… ${Math.round(progress * 100)}%` : 'Enviar'}
            </button>
          </div>
        )}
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
