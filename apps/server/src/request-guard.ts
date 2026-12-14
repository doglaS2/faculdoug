// Teto do corpo e prazo para o corpo chegar (design §5.1 da change harden-pentest-findings). Aplicado no app raiz a
// toda requisição, antes do `securityMiddleware`: só usa método, caminho e os cabeçalhos de comprimento.
import type { IncomingMessage } from 'node:http';
import type { Context, MiddlewareHandler } from 'hono';

/** Teto do corpo fora das rotas de upload: 256 KiB (o maior corpo JSON legítimo é o envio de e-mail, até 50 000 caracteres). */
export const JSON_BODY_LIMIT = 262_144;
/** Prazo para o corpo chegar inteiro, contado da entrada da requisição. */
export const BODY_DEADLINE_MS = 30_000;

const UPLOAD_ROUTES: { path: RegExp; multipartOnly: boolean }[] = [
  { path: /^\/api\/assignments\/[^/]+\/submission$/, multipartOnly: false },
  { path: /^\/api\/mail\/send$/, multipartOnly: true },
  { path: /^\/api\/chat\/spaces\/[^/]+\/attachments$/, multipartOnly: false },
];

/** As três rotas de upload, só em POST; o envio de e-mail só conta como upload quando é multipart. */
export function isUploadRoute(c: Context): boolean {
  if (c.req.method !== 'POST') return false;
  const multipart = (c.req.header('content-type') ?? '').startsWith('multipart/form-data');
  return UPLOAD_ROUTES.some((r) => r.path.test(c.req.path) && (!r.multipartOnly || multipart));
}

const deadlines = new WeakMap<IncomingMessage, NodeJS.Timeout>();

function incomingOf(c: Context): IncomingMessage | undefined {
  return (c.env as { incoming?: IncomingMessage } | undefined)?.incoming;
}

function closeWith(c: Context, status: 411 | 413, error: string): Response {
  c.header('connection', 'close');
  return c.json({ error }, status);
}

export function requestGuard(opts: { jsonBodyLimit: number; bodyDeadlineMs: number }): MiddlewareHandler {
  return async (c, next) => {
    if (!isUploadRoute(c)) {
      const length = c.req.header('content-length');
      if (c.req.header('transfer-encoding') !== undefined && length === undefined) return closeWith(c, 411, 'length_required');
      if (length !== undefined && Number(length) > opts.jsonBodyLimit) return closeWith(c, 413, 'body_too_large');
    }
    const incoming = incomingOf(c);
    if (incoming && !incoming.complete) {
      const timer = setTimeout(() => {
        if (!incoming.complete) incoming.socket.destroy();
      }, opts.bodyDeadlineMs);
      timer.unref();
      const clear = () => clearTimeout(timer);
      incoming.once('end', clear);
      incoming.once('close', clear);
      deadlines.set(incoming, timer);
    }
    await next();
  };
}

/** Rota de upload de aluno autenticado: o prazo curto sai e vale o `requestTimeout` do servidor (design §5.1). */
export function releaseBodyDeadline(c: Context): void {
  const incoming = incomingOf(c);
  const timer = incoming ? deadlines.get(incoming) : undefined;
  if (timer !== undefined) clearTimeout(timer);
}
