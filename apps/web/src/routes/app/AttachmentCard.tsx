import { Download, File, FileText, FileX, HardDrive, Image as ImageIcon, Loader2, MoreVertical, Music, Play, Video } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ApiError, saveBlob } from '@/lib/api';
import { CHAT_TRANSFER_BUSY_TEXT, previewKind } from '@/lib/attachments';
import { formatSize } from '@/lib/mail';
import { IFRAME_OVER_CANVAS_OPACITY } from '@/lib/iframe-layer';

// Anexo do Chat e do e-mail (change add-chat-mail-attachments, design §8.4 e §8.8): imagem, áudio, vídeo e PDF abrem
// no app a partir de um `blob:`; todo anexo baixável tem "Baixar"; Drive vira link; o resto fica indisponível.
// No Chat (`variant="chat"`) a mídia (imagem, áudio, vídeo) aparece sem moldura e sem o nome visível (o nome fica no
// alt, no aria-label e no title), e "Baixar" mora num menu de três pontinhos. O e-mail continua com o cartão completo.

const BTN = 'focus-ring inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[9px] px-2.5 text-[12px] font-semibold disabled:opacity-60';
const BTN_STYLE = { backgroundColor: 'var(--surface)', color: 'var(--text)' } as const;
const ICON = 'h-3.5 w-3.5 shrink-0';
const ICON_STYLE = { color: 'var(--text-muted)' } as const;
const MUTED = { color: 'var(--text-muted)' } as const;

const VIEW_LABEL = { image: 'Ver', audio: 'Ouvir', video: 'Assistir', pdf: 'Ver' } as const;
const KIND_ICON = { image: ImageIcon, audio: Music, video: Video, pdf: FileText, none: File } as const;

const MENU_BTN = 'focus-ring inline-grid h-7 w-7 shrink-0 place-items-center rounded-[8px]';
const MENU_STYLE: CSSProperties = {
  backgroundColor: 'var(--surface)',
  color: 'var(--text)',
  boxShadow: '0 20px 50px -12px rgba(0,0,0,0.38), 0 0 0 1px var(--border)',
};
/** Botão sobre a imagem ou o vídeo: fundo escuro translúcido para aparecer em qualquer foto. */
const OVERLAY_BTN_STYLE: CSSProperties = { backgroundColor: 'rgba(0,0,0,0.5)', color: '#fff' };

interface DownloadMenuProps {
  name: string;
  busy: boolean;
  disabled: boolean;
  onDownload: () => void;
  downloadProps?: Record<string, string>;
  overlay?: boolean;
}

/** Menu de três pontinhos com "Baixar" (Radix: setas, Enter, Esc e foco de volta ao botão). */
function DownloadMenu({ name, busy, disabled, onDownload, downloadProps, overlay = false }: DownloadMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-attachment-menu
          aria-label={`Mais opções para ${name}`}
          title={name}
          className={MENU_BTN}
          style={overlay ? OVERLAY_BTN_STYLE : BTN_STYLE}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <MoreVertical className="h-4 w-4" aria-hidden />}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-36 rounded-[12px] border-0 p-1.5" style={MENU_STYLE}>
        <DropdownMenuItem
          data-attachment-download
          {...downloadProps}
          disabled={disabled}
          onSelect={onDownload}
          aria-label={`Baixar ${name}`}
          className="flex items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[13px] font-medium"
        >
          <Download className="h-3.5 w-3.5" aria-hidden />
          Baixar
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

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
  /** `chat`: mídia compacta sem nome visível e "Baixar" no menu de três pontinhos. Padrão: cartão completo (e-mail). */
  variant?: 'default' | 'chat';
}

/** Imagem, áudio e vídeo baixáveis aparecem compactos no Chat. */
export function isCompactChatMedia(mimeType: string, driveUrl: string | null | undefined, unavailable: boolean | undefined): boolean {
  const kind = previewKind(mimeType);
  return (kind === 'image' || kind === 'audio' || kind === 'video') && !driveUrl && !unavailable;
}

export function AttachmentCard({
  name,
  mimeType,
  size,
  load,
  autoLoad,
  errorText,
  driveUrl = null,
  unavailable = false,
  downloadProps,
  variant = 'default',
}: AttachmentCardProps) {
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
  const chat = variant === 'chat';
  const menu = (overlay = false) => (
    <DownloadMenu name={name} busy={busy === 'download'} disabled={busy !== null} onDownload={() => void download()} downloadProps={downloadProps} overlay={overlay} />
  );

  const failureRow =
    failure !== null ? (
      <div className="flex items-center gap-2">
        <p role="alert" className="text-[12px]" style={MUTED}>
          {failure}
        </p>
        <button type="button" disabled={busy !== null} onClick={retry} className={BTN} style={BTN_STYLE}>
          Tentar de novo
        </button>
      </div>
    ) : null;

  if (chat && isCompactChatMedia(mimeType, driveUrl, unavailable)) {
    const media = kind as 'image' | 'audio' | 'video';
    const loaded = url !== null && !mediaError;
    return (
      <div data-attachment data-attachment-kind={kind} data-attachment-variant="chat" className="space-y-1.5">
        {loaded && media !== 'audio' ? (
          <div data-attachment-preview className="relative w-fit max-w-full">
            {media === 'image' ? (
              <img src={url} alt={name} title={name} onError={() => setMediaError(true)} className="block max-h-[320px] max-w-full rounded-[10px]" />
            ) : (
              <video controls src={url} aria-label={name} title={name} onError={() => setMediaError(true)} className="block max-h-[320px] max-w-full rounded-[10px]" />
            )}
            <span className="absolute top-1.5 right-1.5">{menu(true)}</span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5">
            {loaded ? (
              <span data-attachment-preview className="min-w-0 flex-1">
                <audio controls src={url} aria-label={name} title={name} onError={() => setMediaError(true)} className="block h-9 w-full min-w-[200px]" />
              </span>
            ) : mediaError ? (
              <p className="min-w-0 flex-1 text-[12px]" style={MUTED} title={name}>
                O navegador não abre este formato. Use Baixar no menu.
              </p>
            ) : media === 'image' && autoLoad ? (
              <span className="grid h-24 w-40 place-items-center rounded-[10px]" style={{ backgroundColor: 'var(--surface)' }} title={name}>
                {busy === 'view' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ImageIcon className={ICON} style={ICON_STYLE} aria-hidden />}
              </span>
            ) : (
              <button
                type="button"
                data-attachment-view
                disabled={busy !== null}
                onClick={() => void view()}
                aria-label={`${VIEW_LABEL[media]} ${name}`}
                title={name}
                className={BTN}
                style={BTN_STYLE}
              >
                {busy === 'view' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Play className="h-3.5 w-3.5" aria-hidden />}
                {VIEW_LABEL[media]}
              </button>
            )}
            {menu()}
          </div>
        )}
        {failureRow}
      </div>
    );
  }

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
              {chat ? (
                menu()
              ) : (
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
              )}
            </span>
          </>
        )}
      </div>
      {failureRow}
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
