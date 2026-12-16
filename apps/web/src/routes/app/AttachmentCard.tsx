import { Download, ExternalLink, File, FileText, FileX, HardDrive, Image as ImageIcon, Loader2, MoreVertical, Music, Pause, Play, Video, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { HtmlDialog, HtmlDialogTitle } from '@/components/app/HtmlDialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ApiError, saveBlob } from '@/lib/api';
import { CHAT_TRANSFER_BUSY_TEXT, previewKind } from '@/lib/attachments';
import { formatSize } from '@/lib/mail';
import { IFRAME_OVER_CANVAS_OPACITY } from '@/lib/iframe-layer';

// Anexo do Chat e do e-mail (change add-chat-mail-attachments, design §8.4 e §8.8): imagem, áudio, vídeo e PDF abrem
// no app a partir de um `blob:`; todo anexo baixável tem "Baixar"; Drive vira link; o resto fica indisponível.
// No Chat (`variant="chat"`) a mídia (imagem, áudio, vídeo) aparece sem moldura e sem o nome visível (o nome fica no
// alt, no aria-label e no title), e "Baixar" mora num menu de três pontinhos. O e-mail continua com o cartão completo.
// O player do Chat segue a variante C · Cápsula (docs/designs/inbox/chat-midia-player.html): o áudio é uma pílula
// que se preenche conforme toca e serve de área de arrastar; foto e vídeo trazem horário e menu num degradê no
// rodapé. Áudio e vídeo só baixam no primeiro play, pela mesma fila do chat_transfer_busy.

const BTN = 'focus-ring inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[9px] px-2.5 text-[12px] font-semibold disabled:opacity-60';
const BTN_STYLE = { backgroundColor: 'var(--surface)', color: 'var(--text)' } as const;
const ICON = 'h-3.5 w-3.5 shrink-0';
const ICON_STYLE = { color: 'var(--text-muted)' } as const;
const MUTED = { color: 'var(--text-muted)' } as const;

const VIEW_LABEL = { image: 'Ver', audio: 'Ouvir', video: 'Assistir', pdf: 'Ver' } as const;
const SEEK_STEP = 5;
/** Degradê do rodapé da foto e do vídeo, igual ao mockup. */
const SCRIM_GRADIENT = 'linear-gradient(180deg, rgba(4, 11, 36, 0) 0%, rgba(4, 11, 36, 0.62) 100%)';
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
  /** `surface`: botão do cartão; `overlay`: fundo escuro sobre mídia; `bare`: transparente, herda a cor (player do Chat). */
  tone?: 'surface' | 'overlay' | 'bare';
}

/** Menu de três pontinhos com "Baixar" (Radix: setas, Enter, Esc e foco de volta ao botão). */
function DownloadMenu({ name, busy, disabled, onDownload, downloadProps, tone = 'surface' }: DownloadMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-attachment-menu
          aria-label={`Mais opções para ${name}`}
          title={name}
          className={tone === 'bare' ? `${MENU_BTN} chat-capsule-kebab` : MENU_BTN}
          style={tone === 'bare' ? { color: 'inherit' } : tone === 'overlay' ? OVERLAY_BTN_STYLE : BTN_STYLE}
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

type PlayerState = 'idle' | 'loading' | 'playing' | 'paused';

/** Só uma mídia do Chat toca por vez: dar play numa pausa a anterior. */
let activePlayer: { pause: () => void } | null = null;

function formatClock(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return '--:--';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

interface PlayerOptions {
  url: string | null;
  /** Baixa o anexo (fila do chat_transfer_busy) e devolve se deu certo. */
  load: () => Promise<boolean>;
  onMediaError: () => void;
}

/**
 * Estado de um `<audio>` ou `<video>` sem controles nativos: o primeiro play baixa o anexo, a duração fica
 * "--:--" até os metadados e o arrastar só vale depois disso.
 */
function useChatPlayer<E extends HTMLMediaElement>({ url, load, onMediaError }: PlayerOptions) {
  const ref = useRef<E | null>(null);
  const [state, setState] = useState<PlayerState>('idle');
  const [duration, setDuration] = useState<number | null>(null);
  const [current, setCurrent] = useState(0);
  const wantPlay = useRef(false);
  /** WebM gravado no navegador chega com duração Infinity: procura o fim uma vez para o navegador calcular. */
  const probing = useRef(false);
  const self = useRef({ pause: () => ref.current?.pause() });

  useEffect(
    () => () => {
      if (activePlayer === self.current) activePlayer = null;
    },
    [],
  );

  useEffect(() => {
    if (state !== 'playing') return;
    let frame = 0;
    const tick = () => {
      if (ref.current) setCurrent(ref.current.currentTime);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [state]);

  const start = (el: E) => {
    if (activePlayer && activePlayer !== self.current) activePlayer.pause();
    activePlayer = self.current;
    el.play().catch(() => setState('paused'));
  };

  const ready = (el: E) => {
    setDuration(el.duration);
    if (wantPlay.current) {
      wantPlay.current = false;
      start(el);
    } else {
      setState((s) => (s === 'loading' ? 'paused' : s));
    }
  };

  const toggle = async () => {
    if (state === 'loading') return;
    const el = ref.current;
    if (state === 'playing') {
      el?.pause();
      return;
    }
    if (el && duration !== null) {
      start(el);
      return;
    }
    wantPlay.current = true;
    setState('loading');
    if (url === null && !(await load())) {
      wantPlay.current = false;
      setState('idle');
    }
  };

  const seek = (seconds: number) => {
    const el = ref.current;
    if (!el || duration === null) return;
    el.currentTime = Math.max(0, Math.min(duration, seconds));
    setCurrent(el.currentTime);
  };

  const mediaProps = {
    ref,
    src: url ?? undefined,
    preload: 'metadata' as const,
    onLoadedMetadata: () => {
      const el = ref.current;
      if (!el) return;
      if (Number.isFinite(el.duration)) ready(el);
      else {
        probing.current = true;
        el.currentTime = 1e101;
      }
    },
    onDurationChange: () => {
      const el = ref.current;
      if (!el || !probing.current || !Number.isFinite(el.duration)) return;
      probing.current = false;
      el.currentTime = 0;
      ready(el);
    },
    onPlay: () => setState('playing'),
    onPause: () => setState((s) => (s === 'loading' ? s : 'paused')),
    onEnded: () => {
      const el = ref.current;
      if (el) el.currentTime = 0;
      setCurrent(0);
      setState('paused');
    },
    onTimeUpdate: () => {
      if (ref.current && !probing.current) setCurrent(ref.current.currentTime);
    },
    onError: () => {
      wantPlay.current = false;
      setState('idle');
      onMediaError();
    },
  };

  const progress = duration ? Math.min(1, current / duration) : 0;
  const started = current > 0 || state === 'playing';
  return { state, duration, current, progress, started, toggle, seek, mediaProps };
}

interface PlayButtonProps {
  name: string;
  state: PlayerState;
  onClick: () => void;
  size: number;
  iconSize: number;
  className?: string;
}

function PlayButton({ name, state, onClick, size, iconSize, className = '' }: PlayButtonProps) {
  const icon = { width: iconSize, height: iconSize };
  return (
    <button
      type="button"
      data-attachment-view
      onClick={onClick}
      aria-label={`${state === 'playing' ? 'Pausar' : 'Reproduzir'} ${name}`}
      aria-busy={state === 'loading'}
      title={name}
      className={`focus-ring relative z-[1] grid shrink-0 place-items-center rounded-full ${className}`}
      style={{ width: size, height: size, backgroundColor: 'var(--cm-btn-bg)', color: 'var(--cm-btn-fg)' }}
    >
      {state === 'loading' ? (
        <Loader2 style={icon} className="animate-spin" aria-hidden />
      ) : state === 'playing' ? (
        <Pause style={icon} fill="currentColor" strokeWidth={0} aria-hidden />
      ) : (
        <Play style={icon} fill="currentColor" strokeWidth={0} aria-hidden />
      )}
    </button>
  );
}

interface ChatMediaProps {
  name: string;
  url: string | null;
  load: () => Promise<boolean>;
  time: string | undefined;
  menu: ReactNode;
  onMediaError: () => void;
}

/** Áudio do Chat (variante C): a pílula inteira é o player e a área de arrastar. */
function AudioCapsule({ name, url, load, time, menu, onMediaError }: ChatMediaProps) {
  const player = useChatPlayer<HTMLAudioElement>({ url, load, onMediaError });
  const { state, duration, current, progress, started } = player;
  const trackRef = useRef<HTMLDivElement | null>(null);

  const seekAt = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || duration === null || rect.width === 0) return;
    player.seek(Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) * duration);
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (duration === null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    seekAt(e.clientX);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) seekAt(e.clientX);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (duration === null) return;
    const step = { ArrowLeft: -SEEK_STEP, ArrowDown: -SEEK_STEP, ArrowRight: SEEK_STEP, ArrowUp: SEEK_STEP }[e.key];
    const target = step !== undefined ? current + step : e.key === 'Home' ? 0 : e.key === 'End' ? duration : null;
    if (target === null) return;
    e.preventDefault();
    player.seek(target);
  };

  return (
    <div
      data-chat-audio
      data-state={state}
      className="chat-capsule relative flex h-[52px] w-[300px] max-w-full items-center gap-2 overflow-hidden rounded-full px-1.5"
      style={{ backgroundColor: 'var(--cm-bubble)' }}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-0"
        style={{ width: `${progress * 100}%`, backgroundColor: 'var(--cm-sweep)', transition: 'width 0.08s linear' }}
      />
      <span
        aria-hidden
        className="pointer-events-none absolute top-2.5 bottom-2.5 -ml-px w-0.5 rounded-[2px]"
        style={{ left: `${progress * 100}%`, backgroundColor: 'var(--cm-fill)', opacity: started ? 1 : 0 }}
      />
      <div
        ref={trackRef}
        data-chat-audio-track
        role="slider"
        tabIndex={0}
        aria-label={`Posição de ${name}`}
        aria-valuemin={0}
        aria-valuemax={Math.floor(duration ?? 0)}
        aria-valuenow={Math.floor(current)}
        aria-valuetext={`${formatClock(current)} de ${formatClock(duration)}`}
        aria-disabled={duration === null}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onKeyDown={onKeyDown}
        className="focus-ring absolute inset-0 rounded-full"
        style={{ touchAction: 'none', cursor: duration === null ? 'default' : 'pointer' }}
      />
      <PlayButton name={name} state={state} onClick={() => void player.toggle()} size={40} iconSize={18} />
      <span aria-hidden className="chat-capsule-eq pointer-events-none relative z-[1] flex h-[18px] items-center gap-0.5">
        <i />
        <i />
        <i />
        <i />
      </span>
      <span className="pointer-events-none relative z-[1] min-w-0 flex-1 text-[12px] leading-4 tabular-nums" style={{ color: 'var(--cm-meta)' }}>
        <strong className="font-semibold" style={{ color: 'var(--cm-strong)' }}>
          {formatClock(current)}
        </strong>{' '}
        / {formatClock(duration)}
      </span>
      {time ? (
        <span className="pointer-events-none relative z-[1] text-[11px] tabular-nums" style={{ color: 'var(--cm-meta)' }}>
          {time}
        </span>
      ) : null}
      <span className="relative z-[1]" style={{ color: 'var(--cm-meta)' }}>
        {menu}
      </span>
      {url !== null ? <audio data-attachment-preview {...player.mediaProps} aria-label={name} title={name} className="hidden" /> : null}
    </div>
  );
}

interface MediaScrimProps {
  time: string | undefined;
  menu: ReactNode;
  /** Mídia aberta: degradê escuro e texto branco; antes disso, texto na cor do lado da conversa. */
  started: boolean;
  left?: ReactNode;
  className?: string;
}

/** Rodapé da foto e do vídeo com horário e menu (variante C). */
function MediaScrim({ time, menu, started, left, className = 'bottom-0' }: MediaScrimProps) {
  return (
    <div
      className={`absolute right-0 left-0 z-[2] flex items-center justify-end gap-0.5 pt-[22px] pr-1 pb-1 pl-2 text-[11px] leading-4 tabular-nums ${className}`}
      style={started ? { background: SCRIM_GRADIENT, color: '#fff' } : { color: 'var(--cm-meta)' }}
    >
      {left ? <span className="mr-auto flex items-center gap-1">{left}</span> : null}
      {time ? <span>{time}</span> : null}
      {menu}
    </div>
  );
}

/** Vídeo do Chat: bloco neutro com play até o primeiro clique, que baixa e toca. */
function VideoPlayer({ name, url, load, time, menu, onMediaError }: ChatMediaProps) {
  const player = useChatPlayer<HTMLVideoElement>({ url, load, onMediaError });
  const { state, duration, current, progress } = player;
  const opened = url !== null && duration !== null;
  return (
    <div data-chat-video data-state={state} className="chat-video relative overflow-hidden rounded-[10px]">
      {url !== null ? (
        <video
          data-attachment-preview
          {...player.mediaProps}
          playsInline
          aria-label={name}
          title={name}
          className={opened ? 'block max-h-[320px] w-full bg-black' : 'absolute inset-0 h-full w-full opacity-0'}
        />
      ) : null}
      {opened ? null : <div aria-hidden className="aspect-[16/10] w-full" style={{ backgroundColor: 'var(--cm-tile)' }} />}
      <div className="pointer-events-none absolute inset-0 grid place-items-center">
        <PlayButton
          name={name}
          state={state}
          onClick={() => void player.toggle()}
          size={52}
          iconSize={22}
          className="chat-video-play pointer-events-auto shadow-[0_6px_18px_-6px_rgba(4,11,36,0.5)]"
        />
      </div>
      <MediaScrim
        time={time}
        menu={menu}
        started={opened}
        className="bottom-[3px]"
        left={
          <>
            <Video className="h-[13px] w-[13px]" aria-hidden />
            <span>{current > 0 ? formatClock(current) : formatClock(duration)}</span>
          </>
        }
      />
      {opened ? (
        <span aria-hidden className="absolute right-0 bottom-0 left-0 z-[1] h-[3px]" style={{ backgroundColor: 'rgba(255,255,255,0.25)' }}>
          <i className="block h-full" style={{ width: `${progress * 100}%`, backgroundColor: 'var(--cm-fill)' }} />
        </span>
      ) : null}
    </div>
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
  /**
   * Onde abre a prévia do cartão completo: `inline`, embaixo do nome (padrão); `dialog`, imagem, vídeo e PDF num
   * visualizador próprio (tela cheia no celular, janela grande no desktop) e o áudio embaixo do nome. O e-mail usa
   * `dialog` para a prévia não disputar a altura com o corpo.
   */
  preview?: 'inline' | 'dialog';
  /** Horário da mensagem, mostrado dentro do player quando a bolha é só a mídia (Chat). */
  time?: string;
  /** Mensagem enviada por quem usa o app: muda as cores do player (Chat). */
  mine?: boolean;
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
  preview = 'inline',
  time,
  mine = false,
}: AttachmentCardProps) {
  const kind = previewKind(mimeType);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<'view' | 'download' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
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

  /** Carrega e abre a prévia; diz se deu certo (o player do Chat volta ao estado inicial quando não). */
  const view = useCallback(async (): Promise<boolean> => {
    lastAction.current = 'view';
    setBusy('view');
    const b = await fetchBlob();
    // o card pode ter saído da tela enquanto o anexo esperava na fila: nenhum blob URL órfão
    if (!alive.current) return false;
    if (b && !urlRef.current) {
      urlRef.current = URL.createObjectURL(b);
      setUrl(urlRef.current);
    }
    setBusy(null);
    return b !== null;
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
  const menu = (tone: DownloadMenuProps['tone'] = 'surface') => (
    <DownloadMenu name={name} busy={busy === 'download'} disabled={busy !== null} onDownload={() => void download()} downloadProps={downloadProps} tone={tone} />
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
    const side = mine ? 'chat-media-me' : 'chat-media-them';
    const loaded = url !== null && !mediaError;
    const formatError = (
      <p className="text-[12px]" style={MUTED} title={name}>
        O navegador não abre este formato. Use Baixar no menu.
      </p>
    );
    if (media === 'audio') {
      return (
        <div data-attachment data-attachment-kind={kind} data-attachment-variant="chat" className={`${side} space-y-1.5`}>
          <AudioCapsule name={name} url={url} load={view} time={time} menu={menu('bare')} onMediaError={() => setMediaError(true)} />
          {mediaError ? formatError : null}
          {failureRow}
        </div>
      );
    }
    if (media === 'video') {
      return (
        <div data-attachment data-attachment-kind={kind} data-attachment-variant="chat" className={`${side} space-y-1.5`}>
          {mediaError ? (
            <div className="relative grid aspect-[16/10] w-full place-items-center rounded-[10px] px-3 text-center" style={{ backgroundColor: 'var(--cm-tile)' }}>
              {formatError}
              <MediaScrim time={time} menu={menu('bare')} started={false} />
            </div>
          ) : (
            <VideoPlayer name={name} url={url} load={view} time={time} menu={menu('bare')} onMediaError={() => setMediaError(true)} />
          )}
          {failureRow}
        </div>
      );
    }
    return (
      <div data-attachment data-attachment-kind={kind} data-attachment-variant="chat" className={`${side} space-y-1.5`}>
        <div className="relative overflow-hidden rounded-[10px]">
          {loaded ? (
            <img
              data-attachment-preview
              src={url}
              alt={name}
              title={name}
              onError={() => setMediaError(true)}
              className="block h-auto max-h-[320px] w-full object-cover"
            />
          ) : (
            <span className="grid h-40 w-full place-items-center px-3 text-center" style={{ backgroundColor: 'var(--cm-tile)' }} title={name}>
              {mediaError ? (
                formatError
              ) : busy === 'view' ? (
                <Loader2 className="h-4 w-4 animate-spin" style={{ color: 'var(--cm-meta)' }} aria-hidden />
              ) : autoLoad ? (
                <ImageIcon className={ICON} style={{ color: 'var(--cm-meta)' }} aria-hidden />
              ) : (
                <button type="button" data-attachment-view onClick={() => void view()} aria-label={`Ver ${name}`} className={BTN} style={BTN_STYLE}>
                  Ver
                </button>
              )}
            </span>
          )}
          <MediaScrim time={time} menu={menu('bare')} started={loaded} />
        </div>
        {failureRow}
      </div>
    );
  }

  // no visualizador próprio, imagem, vídeo e PDF sempre mostram "Ver" (a imagem pré-carregada abre na hora)
  const inViewer = preview === 'dialog' && (kind === 'image' || kind === 'video' || kind === 'pdf');
  const openViewer = async () => {
    if (await view()) setViewerOpen(true);
  };
  const downloadButton = (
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
  );
  const previewBody =
    url === null ? null : mediaError ? (
      <p className="text-[12px]" style={MUTED}>
        O navegador não abre este formato. Use Baixar.
      </p>
    ) : kind === 'image' ? (
      <img src={url} alt={name} onError={() => setMediaError(true)} style={inViewer ? { maxHeight: '100%', maxWidth: '100%', objectFit: 'contain' } : { maxHeight: 320 }} />
    ) : kind === 'audio' ? (
      <audio controls src={url} onError={() => setMediaError(true)} className={preview === 'dialog' ? 'w-full' : undefined} />
    ) : kind === 'video' ? (
      <video controls src={url} onError={() => setMediaError(true)} style={inViewer ? { maxHeight: '100%', maxWidth: '100%' } : { maxHeight: 320 }} />
    ) : kind === 'pdf' ? (
      <iframe title={name} src={url} className={inViewer ? 'h-full w-full' : undefined} style={inViewer ? { opacity: IFRAME_OVER_CANVAS_OPACITY } : { height: 480, width: '100%', opacity: IFRAME_OVER_CANVAS_OPACITY }} />
    ) : null;

  if (preview === 'dialog') {
    return (
      <div data-attachment data-attachment-kind={kind} className="space-y-2 rounded-[12px] px-3 py-2" style={{ backgroundColor: 'var(--surface-2)' }}>
        <div className="flex min-w-0 items-center gap-2 text-[13px]" style={{ color: 'var(--text)' }}>
          <Icon className={ICON} style={ICON_STYLE} aria-hidden />
          <span className="min-w-0 truncate font-medium" title={name}>
            {name}
          </span>
          {unavailable ? (
            <span className="shrink-0" style={MUTED}>
              Indisponível no app
            </span>
          ) : driveUrl ? (
            <a href={driveUrl} target="_blank" rel="noopener noreferrer" className={`${BTN} ml-auto`} style={BTN_STYLE}>
              Abrir no Drive
            </a>
          ) : (
            <>
              {size !== null ? (
                <span className="shrink-0 text-[12px]" style={MUTED}>
                  {formatSize(size)}
                </span>
              ) : null}
              <span className="ml-auto flex shrink-0 gap-1.5">
                {inViewer || (kind === 'audio' && url === null) ? (
                  <button
                    type="button"
                    data-attachment-view
                    disabled={busy !== null}
                    onClick={() => void (inViewer ? openViewer() : view())}
                    aria-label={`${VIEW_LABEL[kind]} ${name}`}
                    className={BTN}
                    style={BTN_STYLE}
                  >
                    {busy === 'view' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                    {VIEW_LABEL[kind]}
                  </button>
                ) : null}
                {downloadButton}
              </span>
            </>
          )}
        </div>
        {failureRow}
        {kind === 'audio' && url !== null ? <div data-attachment-preview>{previewBody}</div> : null}
        {inViewer ? (
          <HtmlDialog
            open={viewerOpen && url !== null}
            onOpenChange={setViewerOpen}
            mobileSheet={false}
            backdropClassName="modal-backdrop open fixed inset-0 z-50 flex items-center justify-center sm:p-6"
            backdropStyle={{ background: 'var(--scrim)' }}
            panelClassName="modal-panel flex h-[100dvh] w-full flex-col overflow-hidden sm:h-[min(92dvh,1100px)] sm:max-w-[1100px] sm:rounded-[14px]"
            panelStyle={{ backgroundColor: 'var(--surface)', boxShadow: '0 0 0 1px var(--border)' }}
            contentProps={{ 'data-attachment-viewer': '', 'aria-describedby': undefined }}
          >
            <div className="flex shrink-0 items-center gap-2 px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-4 sm:pt-2" style={{ borderBottom: '1px solid var(--border)' }}>
              <Icon className={ICON} style={ICON_STYLE} aria-hidden />
              <HtmlDialogTitle className="min-w-0 flex-1 truncate text-[14px] font-semibold" style={{ color: 'var(--text)' }} title={name}>
                {name}
              </HtmlDialogTitle>
              {kind === 'pdf' && url !== null ? (
                // o Chrome do Android não mostra PDF embutido: a aba nova entrega o blob ao leitor de PDF do sistema
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-attachment-viewer-newtab
                  aria-label={`Abrir ${name} em nova aba`}
                  title="Abrir em nova aba"
                  className={`${BTN} h-9`}
                  style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                  <span className="max-sm:sr-only">Abrir em nova aba</span>
                </a>
              ) : null}
              <button type="button" disabled={busy !== null} onClick={() => void download()} aria-label={`Baixar ${name}`} className={`${BTN} h-9`} style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}>
                {busy === 'download' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Download className="h-3.5 w-3.5" aria-hidden />}
                Baixar
              </button>
              <button
                type="button"
                data-attachment-viewer-close
                onClick={() => setViewerOpen(false)}
                aria-label="Fechar"
                title="Fechar"
                className="focus-ring inline-grid h-9 w-9 shrink-0 place-items-center rounded-[9px]"
                style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <div data-attachment-preview className="grid min-h-0 flex-1 place-items-center overflow-auto" style={{ backgroundColor: 'var(--surface-2)' }}>
              {previewBody}
            </div>
          </HtmlDialog>
        ) : null}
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
