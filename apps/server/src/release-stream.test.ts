// Streams com vaga e guarda de inatividade (change add-chat-mail-attachments, design §14.4 e §14.6 caso 8).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BODY_IDLE_MS, BodyReadError, guardBodyIdle, RELEASE_DEADLINE_MS, releaseWhenSettled } from './release-stream';

afterEach(() => {
  vi.useRealTimers();
});

/** Origem controlada pelo teste: `push`, `close` e `fail`, com o `cancel` espionado. */
function controlled() {
  let ctrl!: ReadableStreamDefaultController<Uint8Array>;
  const cancel = vi.fn();
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      ctrl = c;
    },
    cancel,
  });
  return {
    stream,
    cancel,
    push: (bytes: number[]) => ctrl.enqueue(new Uint8Array(bytes)),
    close: () => ctrl.close(),
    fail: (err: unknown) => ctrl.error(err),
  };
}

const drain = async (stream: ReadableStream<Uint8Array>) => {
  const reader = stream.getReader();
  for (let r = await reader.read(); !r.done; r = await reader.read());
};

describe('releaseWhenSettled', () => {
  it('chama release exatamente uma vez quando o stream termina, falha ou é cancelado', async () => {
    const ended = vi.fn();
    const a = controlled();
    a.push([1]);
    a.close();
    await drain(releaseWhenSettled(a.stream, ended));
    expect(ended).toHaveBeenCalledTimes(1);

    const failed = vi.fn();
    const b = controlled();
    b.fail(new Error('x'));
    await expect(drain(releaseWhenSettled(b.stream, failed))).rejects.toThrow('x');
    expect(failed).toHaveBeenCalledTimes(1);

    const cancelled = vi.fn();
    const c = controlled();
    c.push([1]);
    const out = releaseWhenSettled(c.stream, cancelled);
    const reader = out.getReader();
    await reader.read();
    await reader.cancel('fim');
    await reader.cancel('de novo').catch(() => undefined);
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(c.cancel).toHaveBeenCalledTimes(1);
  });

  it('highWaterMark 0: o fim só é lido (e a vaga só volta) quando o consumidor pede o próximo pedaço', async () => {
    const release = vi.fn();
    const src = controlled();
    src.push([1, 2]);
    src.close();
    const reader = releaseWhenSettled(src.stream, release).getReader();
    expect((await reader.read()).value).toEqual(new Uint8Array([1, 2]));
    await new Promise((r) => setTimeout(r, 0));
    expect(release).not.toHaveBeenCalled();
    expect((await reader.read()).done).toBe(true);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('passado o prazo, chama release uma vez, a leitura rejeita com download_deadline e a origem é cancelada', async () => {
    vi.useFakeTimers();
    const release = vi.fn();
    const src = controlled();
    const reader = releaseWhenSettled(src.stream, release).getReader();
    const pending = reader.read();
    pending.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(RELEASE_DEADLINE_MS);
    expect(release).toHaveBeenCalledTimes(1);
    await expect(pending).rejects.toThrow('download_deadline');
    expect(src.cancel).toHaveBeenCalledWith('deadline');
  });
});

describe('guardBodyIdle', () => {
  it(`(a) leitura pendente sem pedaço por ${BODY_IDLE_MS} ms rejeita com BodyReadError e cancela a origem`, async () => {
    vi.useFakeTimers();
    const src = controlled();
    const reader = guardBodyIdle(src.stream).getReader();
    const pending = reader.read();
    pending.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(60_000);
    await expect(pending).rejects.toBeInstanceOf(BodyReadError);
    await expect(pending).rejects.toThrow('body_read_failed');
    expect(src.cancel).toHaveBeenCalledTimes(1);
  });

  it('(b) um pedaço em 59 s e outro 59 s depois: as duas leituras resolvem', async () => {
    vi.useFakeTimers();
    const src = controlled();
    const reader = guardBodyIdle(src.stream).getReader();
    const first = reader.read();
    await vi.advanceTimersByTimeAsync(59_000);
    src.push([1]);
    expect((await first).value).toEqual(new Uint8Array([1]));
    const second = reader.read();
    await vi.advanceTimersByTimeAsync(59_000);
    src.push([2]);
    expect((await second).value).toEqual(new Uint8Array([2]));
    expect(src.cancel).not.toHaveBeenCalled();
  });

  it('(c) sem leitura pendente o relógio não corre: 120 s parado e o pedaço seguinte chega sem erro', async () => {
    vi.useFakeTimers();
    const src = controlled();
    src.push([1]);
    const reader = guardBodyIdle(src.stream).getReader();
    expect((await reader.read()).value).toEqual(new Uint8Array([1]));
    src.push([2]);
    await vi.advanceTimersByTimeAsync(120_000);
    expect((await reader.read()).value).toEqual(new Uint8Array([2]));
    expect(src.cancel).not.toHaveBeenCalled();
  });

  it('(d) origem que rejeita a leitura: o stream devolvido rejeita com BodyReadError', async () => {
    const src = controlled();
    src.fail(new Error('rede'));
    await expect(guardBodyIdle(src.stream).getReader().read()).rejects.toBeInstanceOf(BodyReadError);
  });
});
