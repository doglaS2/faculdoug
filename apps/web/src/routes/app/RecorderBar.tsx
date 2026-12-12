import { formatDuration } from '@/lib/recorder';
import { INBOX_BTN, INBOX_BTN_PRIMARY } from './InboxPage';

// Barra de gravação (change add-chat-mail-attachments, design §8.3 e §8.8): aparece no lugar da área de texto
// enquanto o áudio é gravado.

export function RecorderBar({ seconds, onCancel, onStop }: { seconds: number; onCancel: () => void; onStop: () => void }) {
  return (
    <div
      data-recorder
      role="status"
      className="flex min-w-0 flex-1 items-center gap-2 rounded-[12px] px-3 py-2 text-[13px] lg:rounded-[10px]"
      style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
    >
      <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: 'var(--danger)' }} />
      <span>Gravando</span>
      <span className="tabular-nums">{formatDuration(seconds)}</span>
      <span className="ml-auto flex shrink-0 gap-1.5">
        <button type="button" data-recorder-cancel onClick={onCancel} className={INBOX_BTN} style={{ backgroundColor: 'var(--surface)', color: 'var(--text)' }}>
          Cancelar
        </button>
        <button type="button" data-recorder-stop onClick={onStop} className={INBOX_BTN_PRIMARY} style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}>
          Parar
        </button>
      </span>
    </div>
  );
}
