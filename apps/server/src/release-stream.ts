// Streams das transferências de anexo (change add-chat-mail-attachments, design §14.4): a vaga de um download só
// volta quando o corpo termina, falha, é cancelado ou passa do prazo; o corpo de um upload que fica parado sem byte
// falha a leitura, para a rota responder 400 e liberar a vaga.

/** Prazo total de um download com vaga: igual ao `requestTimeout` (design §7.1). */
export const RELEASE_DEADLINE_MS = 3_600_000;

/** Repassa `stream` e chama `release` uma vez quando ele termina, falha, é cancelado ou passa de `deadlineMs`. */
export function releaseWhenSettled(stream: ReadableStream<Uint8Array>, release: () => void, deadlineMs: number = RELEASE_DEADLINE_MS): ReadableStream<Uint8Array> {
  const reader = stream.getReader();
  let settled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settle = () => {
    if (!settled) {
      settled = true;
      clearTimeout(timer);
      release();
    }
  };
  // highWaterMark 0: o `pull` só roda quando o consumidor pede o próximo pedaço, então o fim da origem só é lido
  // (e a vaga só volta) depois que o último pedaço saiu do processo.
  return new ReadableStream<Uint8Array>(
    {
      start(controller) {
        timer = setTimeout(() => {
          settle();
          void reader.cancel('deadline').catch(() => undefined);
          controller.error(new Error('download_deadline'));
        }, deadlineMs);
      },
      async pull(controller) {
        let r: Awaited<ReturnType<typeof reader.read>>;
        try {
          r = await reader.read();
        } catch (err) {
          settle();
          controller.error(err);
          return;
        }
        if (r.done) {
          settle();
          controller.close();
        } else controller.enqueue(r.value);
      },
      cancel(reason) {
        settle();
        return reader.cancel(reason);
      },
    },
    { highWaterMark: 0 },
  );
}

/** Tempo máximo sem byte do navegador enquanto a rota espera o próximo pedaço do corpo. */
export const BODY_IDLE_MS = 60_000;

/** Falha na leitura do corpo da requisição: erro do stream, conexão interrompida ou BODY_IDLE_MS sem byte. */
export class BodyReadError extends Error {
  constructor() {
    super('body_read_failed');
    this.name = 'BodyReadError';
  }
}

/**
 * Repassa o corpo; uma leitura pendente que passa de `idleMs` sem pedaço, ou que rejeita, falha o stream devolvido
 * com BodyReadError e cancela a origem. O relógio só corre enquanto há leitura pendente.
 */
export function guardBodyIdle(stream: ReadableStream<Uint8Array>, idleMs: number = BODY_IDLE_MS): ReadableStream<Uint8Array> {
  const reader = stream.getReader();
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const idle = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new BodyReadError()), idleMs);
        });
        try {
          const r = await Promise.race([reader.read(), idle]);
          if (r.done) controller.close();
          else controller.enqueue(r.value);
        } catch {
          void reader.cancel('body_read_failed').catch(() => undefined);
          controller.error(new BodyReadError());
        } finally {
          clearTimeout(timer);
        }
      },
      cancel(reason) {
        return reader.cancel(reason);
      },
    },
    { highWaterMark: 0 },
  );
}
