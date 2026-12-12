// Gravação de áudio no app (change add-chat-mail-attachments, design §8.3): funções puras, a sessão testável sem React
// e o hook que a liga ao navegador.
import { cleanMimeType, RECORDING_MAX_SECONDS } from '@faculdoug/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

const RECORDER_MIMES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];

/** Primeiro tipo suportado em ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'], ou '' (padrão do navegador). */
export function pickRecorderMime(isTypeSupported: (t: string) => boolean): string {
  return RECORDER_MIMES.find((t) => isTypeSupported(t)) ?? '';
}

/** Extensão pelo MIME real do MediaRecorder: webm → 'webm', mp4 → 'm4a', ogg → 'ogg', outro → 'webm'. */
export function recordingExtension(mimeType: string): string {
  const type = mimeType.toLowerCase();
  if (type.includes('mp4')) return 'm4a';
  if (type.includes('ogg')) return 'ogg';
  return 'webm';
}

const two = (n: number) => String(n).padStart(2, '0');

/** `audio-AAAA-MM-DD-HHhMMmSS.<ext>` no horário local. */
export function recordingFileName(d: Date, mimeType: string): string {
  return `audio-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}h${two(d.getMinutes())}m${two(d.getSeconds())}.${recordingExtension(mimeType)}`;
}

/** `m:ss`. */
export function formatDuration(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${two(seconds % 60)}`;
}

/** Gravação disponível: `navigator.mediaDevices?.getUserMedia` e `window.MediaRecorder` existem. */
export function canRecord(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function' && typeof window !== 'undefined' && typeof window.MediaRecorder === 'function';
}

export interface RecorderDeps {
  getUserMedia: (c: MediaStreamConstraints) => Promise<MediaStream>;
  createRecorder: (stream: MediaStream, mimeType: string) => MediaRecorder; // mimeType '' = sem opção
  isTypeSupported: (t: string) => boolean;
  setInterval: typeof globalThis.setInterval;
  clearInterval: typeof globalThis.clearInterval;
  now: () => Date;
}

/** Uma gravação: microfone, contagem pelos ticks, parada automática em RECORDING_MAX_SECONDS e o arquivo final. */
export class RecorderSession {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private timer: ReturnType<typeof globalThis.setInterval> | null = null;
  private seconds = 0;
  /** Parada em andamento: um segundo `stop` (o automático e o do clique juntos) espera ela e recebe `null`, sem duplicar o arquivo. */
  private stopping: Promise<File | null> | null = null;

  constructor(
    private readonly deps: RecorderDeps,
    private readonly events: { onTick: (seconds: number) => void; onAutoStop: (file: File | null) => void },
  ) {}

  async start(): Promise<'recording' | 'denied'> {
    let stream: MediaStream;
    try {
      stream = await this.deps.getUserMedia({ audio: true });
    } catch {
      return 'denied';
    }
    let recorder: MediaRecorder;
    try {
      recorder = this.deps.createRecorder(stream, pickRecorderMime(this.deps.isTypeSupported));
    } catch {
      for (const t of stream.getTracks()) t.stop();
      return 'denied';
    }
    this.stream = stream;
    this.recorder = recorder;
    this.chunks = [];
    recorder.ondataavailable = (e: BlobEvent) => {
      if (e.data.size > 0) this.chunks.push(e.data);
    };
    try {
      recorder.start(1000);
    } catch {
      // o navegador recusou começar: o microfone não fica aberto
      recorder.ondataavailable = null;
      this.recorder = null;
      this.stopTracks();
      return 'denied';
    }
    this.seconds = 0;
    this.timer = this.deps.setInterval(() => this.tick(), 1000);
    return 'recording';
  }

  private tick(): void {
    this.seconds += 1;
    this.events.onTick(this.seconds);
    if (this.seconds === RECORDING_MAX_SECONDS) void this.stop().then((file) => this.events.onAutoStop(file));
  }

  stop(): Promise<File | null> {
    this.clearTimer();
    if (this.stopping !== null) return this.stopping.then(() => null);
    const recorder = this.recorder;
    if (recorder === null) return Promise.resolve(null);
    this.stopping = new Promise((resolve) => {
      const finish = () => {
        this.stopTracks();
        this.recorder = null;
        if (this.seconds === 0) {
          this.chunks = [];
          resolve(null);
          return;
        }
        const blob = new Blob(this.chunks, { type: recorder.mimeType });
        this.chunks = [];
        resolve(new File([blob], recordingFileName(this.deps.now(), recorder.mimeType), { type: cleanMimeType(recorder.mimeType) }));
      };
      // o gravador pode ter parado sozinho (microfone desconectado): fecha com o que já chegou
      if (recorder.state === 'inactive') {
        finish();
        return;
      }
      recorder.onstop = finish;
      recorder.stop();
    });
    return this.stopping;
  }

  cancel(): void {
    this.clearTimer();
    const recorder = this.recorder;
    if (recorder !== null) {
      recorder.onstop = null;
      recorder.ondataavailable = null;
      if (recorder.state === 'recording') recorder.stop();
    }
    this.recorder = null;
    this.stopTracks();
    this.chunks = [];
  }

  private clearTimer(): void {
    if (this.timer !== null) this.deps.clearInterval(this.timer);
    this.timer = null;
  }

  private stopTracks(): void {
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    this.stream = null;
  }
}

/** Liga a `RecorderSession` ao navegador; `onAutoStop` recebe a gravação que parou sozinha no limite. */
export function useAudioRecorder(onAutoStop: (file: File) => void): { status: 'idle' | 'recording'; seconds: number; start(): Promise<void>; stop(): Promise<File | null>; cancel(): void } {
  const [status, setStatus] = useState<'idle' | 'recording'>('idle');
  const [seconds, setSeconds] = useState(0);
  const session = useRef<RecorderSession | null>(null);
  const autoStop = useRef(onAutoStop);
  autoStop.current = onAutoStop;
  const alive = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      session.current?.cancel();
    };
  }, []);

  const start = useCallback(async () => {
    session.current?.cancel();
    const s = new RecorderSession(
      {
        getUserMedia: (c) => navigator.mediaDevices.getUserMedia(c),
        createRecorder: (stream, mimeType) => (mimeType === '' ? new MediaRecorder(stream) : new MediaRecorder(stream, { mimeType })),
        isTypeSupported: (t) => MediaRecorder.isTypeSupported(t),
        setInterval: globalThis.setInterval.bind(globalThis),
        clearInterval: globalThis.clearInterval.bind(globalThis),
        now: () => new Date(),
      },
      {
        onTick: setSeconds,
        onAutoStop: (f) => {
          setStatus('idle');
          setSeconds(0);
          if (f) autoStop.current(f);
        },
      },
    );
    session.current = s;
    setSeconds(0);
    const result = await s.start();
    // outro clique ou a desmontagem durante o pedido de permissão: esta sessão não vale mais e solta o microfone
    if (session.current !== s || !alive.current) {
      s.cancel();
      return;
    }
    if (result === 'denied') {
      session.current = null;
      toast('Permita o microfone no navegador para gravar áudio.');
      return;
    }
    setStatus('recording');
  }, []);

  const stop = useCallback(async () => {
    const s = session.current;
    session.current = null;
    try {
      return s ? await s.stop() : null;
    } finally {
      setStatus('idle');
      setSeconds(0);
    }
  }, []);

  const cancel = useCallback(() => {
    session.current?.cancel();
    session.current = null;
    setStatus('idle');
    setSeconds(0);
  }, []);

  return { status, seconds, start, stop, cancel };
}
