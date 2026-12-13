import { Download, File, FileText, FileX, HardDrive, Image as ImageIcon, Loader2, Music, Video } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, saveBlob } from '@/lib/api';
import { CHAT_TRANSFER_BUSY_TEXT, previewKind } from '@/lib/attachments';
import { formatSize } from '@/lib/mail';
import { IFRAME_OVER_CANVAS_OPACITY } from '@/lib/iframe-layer';

// Anexo do Chat e do e-mail (change add-chat-mail-attachments, design §8.4 e §8.8): imagem, áudio, vídeo e PDF abrem
// no app a partir de um `blob:`; todo anexo baixável tem "Baixar"; Drive vira link; o resto fica indisponível.

const BTN = 'focus-ring inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[9px] px-2.5 text-[12px] font-semibold disabled:opacity-60';
const BTN_STYLE = { backgroundColor: 'var(--surface)', color: 'var(--text)' } as const;
const ICON = 'h-3.5 w-3.5 shrink-0';
const ICON_STYLE = { color: 'var(--text-muted)' } as const;
const MUTED = { color: 'var(--text-muted)' } as const;

const VIEW_LABEL = { image: 'Ver', audio: 'Ouvir', video: 'Assistir', pdf: 'Ver' } as const;
const KIND_ICON = { image: ImageIcon, audio: Music, video: Video, pdf: FileText, none: File } as const;

export interface AttachmentCardProps {
  name: string;
  mimeType: string;
  size: number | null;
  load: () => Promise<Blob>;
  autoLoad: boolean;
  errorText: string;
  driveUrl?: string | null;
  unavailable?: boolean;
  downloadProps?: Record<string, string>;
}

export function AttachmentCard({ name, mimeType, size, load, autoLoad, errorText, driveUrl = null, unavailable = false, downloadProps }: AttachmentCardProps) {
  const kind = previewKind(mimeType);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<'view' | 'download' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState(false);
  const urlRef = useRef<string | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  /** Última ação pedida, que "Tentar de novo" repete. */
  const lastAction = useRef<'view' | 'download'>('view');
  const alive = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    };
  }, []);

  /** Carrega uma vez e guarda o Blob (a prévia e o "Baixar" usam o mesmo). */
  const fetchBlob = useCallback(async (): Promise<Blob | null> => {
    if (blob) return blob;
    setFailure(null);
    try {
      const b = await loadRef.current();
      setBlob(b);
      return b;
    } catch (err) {
      setFailure(err instanceof ApiError && err.code === 'chat_transfer_busy' ? CHAT_TRANSFER_BUSY_TEXT : errorText);
      return null;
    }
  }, [blob, errorText]);

  const view = useCallback(async () => {
    lastAction.current = 'view';
    setBusy('view');
    const b = await fetchBlob();
    // o card pode ter saído da tela enquanto o anexo esperava na fila: nenhum blob URL órfão
    if (!alive.current) return;
    if (b && !urlRef.current) {
      urlRef.current = URL.createObjectURL(b);
      setUrl(urlRef.current);
    }
    setBusy(null);
  }, [fetchBlob]);

  const download = async () => {
    lastAction.current = 'download';
    setBusy('download');
    const b = await fetchBlob();
    if (!alive.current) return;
    if (b) saveBlob(b, name);
    setBusy(null);
  };
  const retry = () => void (lastAction.current === 'download' ? download() : view());

  const autoStarted = useRef(false);
  useEffect(() => {
    if (autoLoad && kind === 'image' && !unavailable && !driveUrl && !autoStarted.current) {
      autoStarted.current = true;
      void view();
    }
  }, [autoLoad, kind, unavailable, driveUrl, view]);

  const Icon = unavailable ? FileX : driveUrl ? HardDrive : KIND_ICON[kind];

  return (
    <div data-attachment data-attachment-kind={kind} className="space-y-1.5 rounded-[12px] p-3" style={{ backgroundColor: 'var(--surface-2)' }}>
      <div className="flex items-center gap-2 text-[13px]" style={{ color: 'var(--text)' }}>
        <Icon className={ICON} style={ICON_STYLE} aria-hidden />
        <span className="truncate font-medium">{name}</span>
        {unavailable ? (
          <span style={MUTED}>Anexo indisponível no app</span>
        ) : driveUrl ? (
          <span className="ml-auto flex shrink-0 gap-1.5">
            <a href={driveUrl} target="_blank" rel="noopener noreferrer" className={BTN} style={BTN_STYLE}>
              Abrir no Drive
            </a>
          </span>
        ) : (
          <>
            {size !== null ? <span style={MUTED}>{formatSize(size)}</span> : null}
            <span className="ml-auto flex shrink-0 gap-1.5">
              {kind !== 'none' && url === null && !(kind === 'image' && autoLoad) ? (
                <button type="button" data-attachment-view disabled={busy !== null} onClick={() => void view()} className={BTN} style={BTN_STYLE}>
                  {busy === 'view' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                  {VIEW_LABEL[kind]}
                </button>
              ) : null}
              <button
                type="button"
                data-attachment-download
                {...downloadProps}
                disabled={busy !== null}
                onClick={() => void download()}
                aria-label={`Baixar ${name}`}
                className={BTN}
                style={BTN_STYLE}
              >
                {busy === 'download' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Download className="h-3.5 w-3.5" aria-hidden />}
                Baixar
              </button>
            </span>
          </>
        )}
      </div>
      {failure !== null ? (
        <div className="flex items-center gap-2">
          <p role="alert" className="text-[12px]" style={MUTED}>
            {failure}
          </p>
          <button type="button" disabled={busy !== null} onClick={retry} className={BTN} style={BTN_STYLE}>
            Tentar de novo
          </button>
        </div>
      ) : null}
      {url !== null && kind !== 'none' ? (
        <div data-attachment-preview>
          {mediaError ? (
            <p className="text-[12px]" style={MUTED}>
              O navegador não abre este formato. Use Baixar.
            </p>
          ) : kind === 'image' ? (
            <img src={url} alt={name} onError={() => setMediaError(true)} style={{ maxHeight: 320 }} />
          ) : kind === 'audio' ? (
            <audio controls src={url} onError={() => setMediaError(true)} />
          ) : kind === 'video' ? (
            <video controls src={url} onError={() => setMediaError(true)} style={{ maxHeight: 320 }} />
          ) : (
            <iframe title={name} src={url} style={{ height: 480, width: '100%', opacity: IFRAME_OVER_CANVAS_OPACITY }} />
          )}
        </div>
      ) : busy === 'view' && kind === 'image' && autoLoad ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
      ) : null}
    </div>
  );
}
