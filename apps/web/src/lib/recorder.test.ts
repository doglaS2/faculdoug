// Gravador (change add-chat-mail-attachments, design §8.3 e §11.3), com o fake de MediaRecorder do design.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatDuration, pickRecorderMime, RecorderSession, recordingExtension, recordingFileName, type RecorderDeps } from './recorder';

afterEach(() => {
  vi.useRealTimers();
});

describe('funções puras', () => {
  it('pickRecorderMime com cada suporte e nenhum', () => {
    expect(pickRecorderMime(() => true)).toBe('audio/webm;codecs=opus');
    expect(pickRecorderMime((t) => t === 'audio/mp4')).toBe('audio/mp4');
    expect(pickRecorderMime((t) => t === 'audio/ogg;codecs=opus')).toBe('audio/ogg;codecs=opus');
    expect(pickRecorderMime(() => false)).toBe('');
  });

  it('recordingExtension', () => {
    expect(recordingExtension('audio/webm;codecs=opus')).toBe('webm');
    expect(recordingExtension('audio/mp4')).toBe('m4a');
    expect(recordingExtension('audio/ogg;codecs=opus')).toBe('ogg');
    expect(recordingExtension('audio/x-qualquer')).toBe('webm');
  });

  it('recordingFileName com data fixa, no horário local', () => {
    expect(recordingFileName(new Date(2026, 11, 3, 9, 5, 7), 'audio/mp4')).toBe('audio-2026-12-03-09h05m07.m4a');
  });

  it('formatDuration', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(300)).toBe('5:00');
  });
});

/** Fake do design §8.3: `stop()` entrega um pedaço e chama `onstop`; trilhas com `stop` espionado. */
function fakes(opts: { deny?: boolean; recorderThrows?: boolean } = {}) {
  const tracks = [{ stop: vi.fn() }, { stop: vi.fn() }];
  const stream = { getTracks: () => tracks } as unknown as MediaStream;
  const recorder = {
    mimeType: 'audio/webm',
    state: 'inactive',
    ondataavailable: null as ((e: { data: Blob }) => void) | null,
    onstop: null as (() => void) | null,
    start: vi.fn(function (this: { state: string }) {
      this.state = 'recording';
    }),
    stop: vi.fn(function (this: { state: string; ondataavailable: ((e: { data: Blob }) => void) | null; onstop: (() => void) | null }) {
      this.state = 'inactive';
      this.ondataavailable?.({ data: new Blob(['x']) });
      this.onstop?.();
    }),
  };
  const createRecorder = vi.fn(() => {
    if (opts.recorderThrows) throw new Error('sem suporte');
    return recorder as unknown as MediaRecorder;
  });
  const now = new Date(2026, 11, 3, 9, 5, 7);
  const deps: RecorderDeps = {
    getUserMedia: () => (opts.deny ? Promise.reject(new Error('negado')) : Promise.resolve(stream)),
    createRecorder,
    isTypeSupported: () => true,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
    now: () => now,
  };
  const events = { onTick: vi.fn(), onAutoStop: vi.fn() };
  return { deps, events, tracks, recorder, createRecorder };
}

describe('RecorderSession', () => {
  it('getUserMedia rejeitado devolve denied sem criar gravador', async () => {
    const f = fakes({ deny: true });
    expect(await new RecorderSession(f.deps, f.events).start()).toBe('denied');
    expect(f.createRecorder).not.toHaveBeenCalled();
  });

  it('createRecorder lançando devolve denied e para as trilhas', async () => {
    const f = fakes({ recorderThrows: true });
    expect(await new RecorderSession(f.deps, f.events).start()).toBe('denied');
    for (const t of f.tracks) expect(t.stop).toHaveBeenCalled();
  });

  it('300 s chamam onTick(300) e depois onAutoStop com o arquivo nomeado por recordingFileName', async () => {
    vi.useFakeTimers();
    const f = fakes();
    const s = new RecorderSession(f.deps, f.events);
    expect(await s.start()).toBe('recording');
    expect(f.recorder.start).toHaveBeenCalledWith(1000);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(f.events.onTick).toHaveBeenLastCalledWith(300);
    expect(f.events.onTick).toHaveBeenCalledTimes(300);
    expect(f.events.onAutoStop).toHaveBeenCalledTimes(1);
    const file = f.events.onAutoStop.mock.calls[0]![0] as File;
    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe('audio-2026-12-03-09h05m07.webm');
    expect(file.type).toBe('audio/webm');
    expect(file.size).toBe(1);
    for (const t of f.tracks) expect(t.stop).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(f.events.onTick).toHaveBeenCalledTimes(300);
  });

  it('stop antes do primeiro tick devolve null', async () => {
    vi.useFakeTimers();
    const f = fakes();
    const s = new RecorderSession(f.deps, f.events);
    await s.start();
    expect(await s.stop()).toBeNull();
    for (const t of f.tracks) expect(t.stop).toHaveBeenCalled();
  });

  it('stop depois de 2 s devolve o arquivo', async () => {
    vi.useFakeTimers();
    const f = fakes();
    const s = new RecorderSession(f.deps, f.events);
    await s.start();
    await vi.advanceTimersByTimeAsync(2_000);
    expect((await s.stop())?.name).toBe('audio-2026-12-03-09h05m07.webm');
  });

  it('cancel para todas as trilhas e descarta os pedaços', async () => {
    vi.useFakeTimers();
    const f = fakes();
    const s = new RecorderSession(f.deps, f.events);
    await s.start();
    await vi.advanceTimersByTimeAsync(3_000);
    s.cancel();
    for (const t of f.tracks) expect(t.stop).toHaveBeenCalled();
    expect(f.recorder.stop).toHaveBeenCalledTimes(1);
    expect(f.recorder.onstop).toBeNull();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(f.events.onTick).toHaveBeenCalledTimes(3);
    expect(f.events.onAutoStop).not.toHaveBeenCalled();
  });
});

describe('RecorderSession: gravador que parou sozinho', () => {
  it('stop com o gravador já inativo resolve com o que chegou e para as trilhas', async () => {
    vi.useFakeTimers();
    const f = fakes();
    const s = new RecorderSession(f.deps, f.events);
    await s.start();
    await vi.advanceTimersByTimeAsync(2_000);
    f.recorder.ondataavailable?.({ data: new Blob(['ab']) });
    f.recorder.state = 'inactive';
    const file = await s.stop();
    expect(file?.size).toBe(2);
    expect(f.recorder.stop).not.toHaveBeenCalled();
    for (const t of f.tracks) expect(t.stop).toHaveBeenCalled();
  });
});

describe('RecorderSession: falhas ao começar e paradas concorrentes', () => {
  it('recorder.start lançando devolve denied e para as trilhas', async () => {
    const f = fakes();
    f.recorder.start.mockImplementation(() => {
      throw new Error('NotSupportedError');
    });
    expect(await new RecorderSession(f.deps, f.events).start()).toBe('denied');
    for (const t of f.tracks) expect(t.stop).toHaveBeenCalled();
  });

  it('dois stop seguidos: o primeiro recebe o arquivo, o segundo null, e o gravador para uma vez', async () => {
    vi.useFakeTimers();
    const f = fakes();
    const s = new RecorderSession(f.deps, f.events);
    await s.start();
    await vi.advanceTimersByTimeAsync(2_000);
    const [a, b] = await Promise.all([s.stop(), s.stop()]);
    expect(a?.name).toBe('audio-2026-12-03-09h05m07.webm');
    expect(b).toBeNull();
    expect(f.recorder.stop).toHaveBeenCalledTimes(1);
  });
});
