import type { MiddlewareHandler } from 'hono';
import pino, { type DestinationStream, type Logger } from 'pino';
import type { Config } from './config';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

type SecurityConfig = Pick<Config, 'port' | 'nodeEnv' | 'publicOrigin'>;

/** Hosts locais de §7.2 e, com `publicOrigin` (design §3 da change add-vps-hosting), o host dessa origem. */
export function allowedHosts(port: number, publicOrigin: string | null): string[] {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (publicOrigin !== null) hosts.push(new URL(publicOrigin).host);
  return hosts;
}

export function allowedOrigins(config: SecurityConfig): string[] {
  const origins = [`http://127.0.0.1:${config.port}`, `http://localhost:${config.port}`];
  if (config.nodeEnv === 'development') origins.push('http://localhost:5173');
  if (config.publicOrigin !== null) origins.push(config.publicOrigin);
  return origins;
}

/**
 * Proteções de design.md §7.2: Host local (contra DNS rebinding), `X-Faculdoug: 1` em `/api/*`
 * e `Origin` local obrigatório em requisição mutante. Nenhum header CORS é emitido. Com `publicOrigin`, o host e a
 * origem publicados pelo `tailscale serve` entram nas listas fechadas.
 */
export function securityMiddleware(config: SecurityConfig): MiddlewareHandler {
  const hosts = allowedHosts(config.port, config.publicOrigin);
  const origins = allowedOrigins(config);
  return async (c, next) => {
    const forbidden = () => c.json({ error: 'forbidden' }, 403);
    if (!hosts.includes(c.req.header('host') ?? '')) return forbidden();
    if (c.req.path.startsWith('/api/') || c.req.path === '/api') {
      // O retorno do Google é uma navegação de topo vinda de accounts.google.com, sem `X-Faculdoug` (design §10.3 da change
      // add-multi-user-sessions); a checagem de Host acima continua valendo para ele.
      const googleCallback = c.req.method === 'GET' && c.req.path === '/api/google/callback';
      if (!googleCallback && c.req.header('x-faculdoug') !== '1') return forbidden();
      if (MUTATING.has(c.req.method) && !origins.includes(c.req.header('origin') ?? '')) return forbidden();
    }
    await next();
  };
}

/**
 * `{ name, message }` de um erro para o log, com os ids hexadecimais de 32 caracteres (o `userId` nos caminhos de
 * `users/<userId>/…`) trocados por `:id` (design §18.2 da change add-multi-user-sessions: nenhum log contém `userId`).
 */
export function errorForLog(err: unknown): { name: string; message: string } {
  const e = err instanceof Error ? err : new Error(String(err));
  return { name: e.name, message: e.message.replace(/\b[0-9a-f]{32}\b/gi, ':id') };
}

export const LOG_REDACT = [
  'password',
  'senha',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  '*.password',
  '*.token',
  // Google (design §10 da change add-google-workspace-integration)
  'refresh_token',
  'access_token',
  'client_secret',
  'code',
  'id_token',
  '*.json',
  'authorization',
  'req.headers.authorization',
];

export function createLogger(destination?: DestinationStream): Logger {
  return pino({ redact: LOG_REDACT, base: undefined }, destination);
}

/** Log de acesso só com método, caminho e status: nunca corpo, cookie ou HTML. */
export function accessLog(logger: Logger): MiddlewareHandler {
  return async (c, next) => {
    await next();
    // O id do aluno na área do admin não vai para o log (design §9.4 da change add-multi-user-sessions).
    // Nem os ids de espaço e de mensagem do Chat e do Gmail (add-chat-mail-attachments §14.5), nem o id do aparelho de
    // push, que é o SHA-256 do endpoint (harden-delta-review-findings, D-3).
    const path = c.req.path
      .replace(/^(\/api\/admin\/students\/)[^/]+/, '$1:id')
      .replace(/^(\/api\/chat\/spaces\/)[^/]+/, '$1:id')
      .replace(/^(\/api\/chat\/spaces\/:id\/messages\/)[^/]+/, '$1:msg')
      .replace(/^(\/api\/mail\/messages\/)[^/]+/, '$1:id')
      .replace(/^(\/api\/push\/subscriptions\/)[^/]+/, '$1:id');
    logger.info({ method: c.req.method, path, status: c.res.status }, 'request');
  };
}
