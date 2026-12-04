// Listener efêmero do callback OAuth (design D2 e §5.2 passo 2 da change add-google-workspace-integration):
// `http.createServer` em 127.0.0.1, porta 0. Só um `GET /` com `state` ou `error` consome o callback;
// `GET /` sem esses parâmetros (ex.: prefetch) responde 400 sem fechar; outro path responde 404.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export const LOOPBACK_TIMEOUT_MS = 5 * 60 * 1000;

export interface CallbackParams {
  code: string | null;
  state: string | null;
  error: string | null;
}

export interface LoopbackOptions {
  /** Trata o callback e devolve o HTML da aba. Chamado no máximo uma vez. */
  onCallback(params: CallbackParams): Promise<string>;
  /** Nenhum callback em `timeoutMs`: o listener fecha e isto é chamado. */
  onTimeout(): void;
  timeoutMs?: number;
  /** Relógio injetável (testes): agenda `fn` e devolve o cancelamento. */
  schedule?: (fn: () => void, ms: number) => () => void;
}

export interface Loopback {
  port: number;
  redirectUri: string;
  /** Fecha o listener (idempotente); conexões abertas são encerradas. */
  close(): Promise<void>;
  /** Resolve quando o listener fecha, por callback, timeout ou `close()`. */
  closed: Promise<void>;
  /**
   * Entrega um callback colado (design §6 da change add-vps-hosting), com a mesma trava do listener HTTP e o mesmo
   * `onCallback`. Já consumido ou fechado: `'consumed'`, sem chamar nada. Senão espera o `onCallback` terminar, fecha o
   * listener e devolve `'ok'`. Quem chama garante `state !== null || error !== null`.
   */
  deliver(params: CallbackParams): Promise<'ok' | 'consumed'>;
}

const defaultSchedule = (fn: () => void, ms: number) => {
  const t = setTimeout(fn, ms);
  return () => clearTimeout(t);
};

/** HTML curto do callback, em pt-BR e sem dados. */
export function callbackPage(message: string): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>FaculDoug</title></head><body style="font-family:system-ui,sans-serif;margin:3rem auto;max-width:32rem;padding:0 1rem;line-height:1.5"><p>${message}</p></body></html>`;
}

export async function startLoopback(opts: LoopbackOptions): Promise<Loopback> {
  const schedule = opts.schedule ?? defaultSchedule;
  let consumed = false;
  let isClosed = false;
  let cancelTimeout: () => void = () => undefined;
  let resolveClosed!: () => void;
  const closed = new Promise<void>((r) => (resolveClosed = r));

  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const send = (status: number, html: string) => {
      res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
      res.end(html);
    };
    if (req.method !== 'GET' || url.pathname !== '/') return send(404, callbackPage('Página não encontrada.'));
    const params: CallbackParams = { code: url.searchParams.get('code'), state: url.searchParams.get('state'), error: url.searchParams.get('error') };
    if ((params.state === null && params.error === null) || consumed) return send(400, callbackPage('Requisição inválida.'));
    consumed = true;
    cancelTimeout();
    // Fecha quando a resposta termina, ou quando a aba fecha antes disso (inclusive durante a troca do código).
    res.on('close', () => void close());
    void opts.onCallback(params).then(
      (html) => {
        if (!res.destroyed) send(200, html);
      },
      () => {
        if (!res.destroyed) send(500, callbackPage('Não deu para conectar. Feche esta aba e tente de novo em Configurações.'));
      },
    );
  });

  async function close(): Promise<void> {
    if (isClosed) return closed;
    isClosed = true;
    cancelTimeout();
    await new Promise<void>((r) => {
      server.close(() => r());
      server.closeAllConnections();
    });
    resolveClosed();
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  cancelTimeout = schedule(() => {
    if (consumed) return;
    void close().then(() => opts.onTimeout());
  }, opts.timeoutMs ?? LOOPBACK_TIMEOUT_MS);
  async function deliver(params: CallbackParams): Promise<'ok' | 'consumed'> {
    if (consumed || isClosed) return 'consumed';
    consumed = true;
    cancelTimeout();
    try {
      await opts.onCallback(params);
    } catch {
      // Como no caminho HTTP (que responde 500): o resultado da conexão é lido em `GET /api/google/status`.
    } finally {
      await close();
    }
    return 'ok';
  }

  const { port } = server.address() as AddressInfo;
  return { port, redirectUri: `http://127.0.0.1:${port}`, close, closed, deliver };
}
