import type { HttpClient } from './types';

export interface ThrottleOptions {
  minIntervalMs: number;
}

/**
 * Serializa as requisições por host e garante ao menos `minIntervalMs` entre o fim de uma
 * requisição e o início da próxima no mesmo host.
 */
export function withThrottle(client: HttpClient, { minIntervalMs }: ThrottleOptions): HttpClient {
  const queues = new Map<string, { tail: Promise<void>; lastEnd: number }>();

  return {
    send(req) {
      const host = new URL(req.url).host;
      const q = queues.get(host) ?? { tail: Promise.resolve(), lastEnd: 0 };
      queues.set(host, q);
      const run = q.tail.then(async () => {
        const wait = q.lastEnd + minIntervalMs - Date.now();
        if (q.lastEnd > 0 && wait > 0) await new Promise((r) => setTimeout(r, wait));
        try {
          return await client.send(req);
        } finally {
          q.lastEnd = Date.now();
        }
      });
      q.tail = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
    clearCookies: () => client.clearCookies(),
    exportCookies: () => client.exportCookies(),
    importCookies: (s) => client.importCookies(s),
  };
}
