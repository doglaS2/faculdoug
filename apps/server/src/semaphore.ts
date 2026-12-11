// Vagas globais de sincronização (design §6.6 da change add-multi-user-sessions): no máximo `max` execuções ao mesmo
// tempo entre todos os alunos, na ordem de chegada.
export interface Semaphore {
  acquire(signal?: AbortSignal): Promise<(() => void) | null>;
}

/** FIFO; sinal abortado antes da vaga: sai da fila e resolve `null`. */
export function createSemaphore(max: number): Semaphore {
  let active = 0;
  const queue: { grant: () => void }[] = [];

  const release = (): void => {
    const next = queue.shift();
    if (next) next.grant();
    else active--;
  };
  const once = (): (() => void) => {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      release();
    };
  };

  return {
    acquire(signal) {
      if (signal?.aborted) return Promise.resolve(null);
      if (active < max) {
        active++;
        return Promise.resolve(once());
      }
      return new Promise((resolve) => {
        const waiter = {
          grant: () => {
            signal?.removeEventListener('abort', onAbort);
            resolve(once());
          },
        };
        const onAbort = () => {
          const i = queue.indexOf(waiter);
          if (i >= 0) queue.splice(i, 1);
          resolve(null);
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        queue.push(waiter);
      });
    },
  };
}
