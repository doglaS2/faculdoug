import type { MiddlewareHandler } from 'hono';
import pino, { type DestinationStream, type Logger } from 'pino';
import type { Config } from './config';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function allowedHosts(port: number): string[] {
  return [`127.0.0.1:${port}`, `localhost:${port}`];
}

export function allowedOrigins(config: Pick<Config, 'port' | 'nodeEnv'>): string[] {
  const origins = [`http://127.0.0.1:${config.port}`, `http://localhost:${config.port}`];
  if (config.nodeEnv === 'development') origins.push('http://localhost:5173');
  return origins;
}

/**
 * Proteções de design.md §7.2: Host local (contra DNS rebinding), `X-Faculdoug: 1` em `/api/*`
 * e `Origin` local obrigatório em requisição mutante. Nenhum header CORS é emitido.
 */
export function securityMiddleware(config: Pick<Config, 'port' | 'nodeEnv'>): MiddlewareHandler {
  const hosts = allowedHosts(config.port);
  const origins = allowedOrigins(config);
  return async (c, next) => {
    const forbidden = () => c.json({ error: 'forbidden' }, 403);
    if (!hosts.includes(c.req.header('host') ?? '')) return forbidden();
    if (c.req.path.startsWith('/api/') || c.req.path === '/api') {
      if (c.req.header('x-faculdoug') !== '1') return forbidden();
      if (MUTATING.has(c.req.method) && !origins.includes(c.req.header('origin') ?? '')) return forbidden();
    }
    await next();
  };
}

export const LOG_REDACT = [
  'password',
  'senha',
  'req.headers.cookie',
  '*.password',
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
    logger.info({ method: c.req.method, path: c.req.path, status: c.res.status }, 'request');
  };
}
