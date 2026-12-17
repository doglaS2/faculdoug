import { ArrowLeft, Loader2, Mic, Send } from 'lucide-react';
import type { ReactNode } from 'react';
import { composerRows } from '@/lib/chat';

// Cabeçalho e barra de escrever da conversa do Chat (conversa aberta e rascunho de conversa nova). Sem linhas
// divisórias. No celular os dois flutuam sobre as mensagens: o cabeçalho e a faixa do composer se esfumam no fundo e
// o composer é uma pílula de vidro com o botão redondo ao lado. No desktop (lg) o cabeçalho volta ao fluxo e tudo
// fica numa pílula só, com o botão redondo dentro dela. O botão redondo é o microfone com o campo vazio e vira
// "Enviar" quando há texto ou anexo.

/** Área das mensagens: no celular abre espaço (e margem de rolagem) para o cabeçalho e o composer flutuantes. */
export const CHAT_SCROLL_AREA =
  'min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-3.5 pb-24 pt-16 scroll-pb-24 scroll-pt-16 lg:max-h-[calc(100vh-320px)] lg:min-h-[300px] lg:scroll-p-0 lg:px-4 lg:py-4';

const ROUND_BTN = 'focus-ring inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-opacity hover:opacity-85';

export function ChatHeader({ onBack, avatar, children }: { onBack: () => void; avatar: ReactNode; children: ReactNode }) {
  return (
    <header className="absolute inset-x-0 top-0 z-10 flex items-center gap-2 bg-[linear-gradient(to_bottom,var(--bg)_55%,transparent)] px-2 pb-3 pt-[max(0.5rem,env(safe-area-inset-top))] lg:static lg:shrink-0 lg:gap-3 lg:bg-none lg:px-4 lg:py-3">
      <button type="button" data-chat-back aria-label="Voltar" onClick={onBack} className={`${ROUND_BTN} lg:hidden`} style={{ color: 'var(--text)' }}>
        <ArrowLeft className="h-5 w-5" aria-hidden />
      </button>
      {avatar}
      {children}
    </header>
  );
}

export function ChatIconButton({ label, onClick, children, ...data }: { label: string; onClick: () => void; children: ReactNode } & Record<`data-${string}`, string>) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className={ROUND_BTN} style={{ color: 'var(--text-muted)' }} {...data}>
      {children}
    </button>
  );
}

interface ComposerProps {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  canSubmit: boolean;
  sending: boolean;
  placeholder: string;
  onFocus?: () => void;
  /** Clipe e o input de arquivo, à esquerda do campo. */
  leading?: ReactNode;
  /** Chip do anexo escolhido, acima da barra. */
  chip?: ReactNode;
  /** Barra de gravação, no lugar do campo. */
  recording?: ReactNode;
  /** Com o campo vazio, o botão redondo grava áudio; `null` deixa o botão como "Enviar". */
  onRecord?: (() => void) | null;
}

export function ChatComposer({ value, onChange, onSubmit, canSubmit, sending, placeholder, onFocus, leading, chip, recording, onRecord }: ComposerProps) {
  const roundStyle = { backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' };
  const round = onRecord ? (
    <button type="button" data-chat-record aria-label="Gravar áudio" title="Gravar áudio" onClick={onRecord} className={ROUND_BTN} style={roundStyle}>
      <Mic className="h-5 w-5" aria-hidden />
    </button>
  ) : (
    <button type="submit" data-chat-send aria-label="Enviar" title="Enviar" disabled={!canSubmit} className={`${ROUND_BTN} disabled:opacity-50`} style={roundStyle}>
      {sending ? <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden /> : <Send className="h-[18px] w-[18px] -translate-x-px translate-y-px" aria-hidden />}
    </button>
  );
  return (
    <form
      className="absolute inset-x-0 bottom-0 z-10 bg-[linear-gradient(to_top,var(--bg)_35%,transparent)] px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-6 lg:static lg:shrink-0 lg:bg-none lg:px-4 lg:pb-4 lg:pt-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      {chip}
      <div className="flex items-end gap-2 lg:gap-1 lg:rounded-[24px] lg:bg-[var(--surface-2)] lg:p-1 lg:has-[textarea:focus-visible]:outline-2 lg:has-[textarea:focus-visible]:outline-[var(--ring)]">
        <div className="meta-glass-pill flex min-w-0 flex-1 items-end gap-1 rounded-[24px] p-1 has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-[var(--ring)] lg:contents">
          {leading}
          {recording ?? (
            <textarea
              data-chat-input
              aria-label="Mensagem"
              placeholder={placeholder}
              value={value}
              maxLength={4096}
              rows={composerRows(value)}
              onChange={(e) => onChange(e.target.value)}
              onFocus={onFocus}
              onKeyDown={(e) => {
                // Enter envia; Shift+Enter quebra linha
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  onSubmit();
                }
              }}
              className={`block min-h-10 min-w-0 flex-1 resize-none bg-transparent py-2 text-[16px] leading-relaxed outline-none focus-visible:outline-none placeholder:text-[var(--text-muted)] lg:text-[14px] ${leading ? 'px-1' : 'px-3'}`}
              style={{ color: 'var(--text)' }}
            />
          )}
        </div>
        <div className="meta-glass-pill shrink-0 rounded-full p-1 lg:contents">{round}</div>
      </div>
    </form>
  );
}
