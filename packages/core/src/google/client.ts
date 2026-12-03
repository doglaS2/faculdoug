// GoogleClient (design §5.4 e §5.8 da change add-google-workspace-integration): fetch autenticado,
// refresh single-flight, novas tentativas em limite de taxa e tradução dos erros das APIs.
import { createFetchHttpClient } from '../http/fetch-client';
import { withThrottle } from '../http/throttle';
import type { HttpClient, HttpResponse } from '../http/types';
import { SyncAborted } from '../sync/moodle-sync';
import { GoogleApiError, GoogleAuthError } from './errors';
import { refreshAccessToken, type ClientCredentials, type GoogleEndpoints } from './oauth';

export type GoogleService = 'calendar' | 'gmail' | 'chat' | 'people';

/**
 * Um HttpClient por serviço (throttle por host), um para o OAuth e um para o download das fotos (G5).
 * `photos` é chamado direto pelo `send`, sem o `GoogleClient`: o token nunca vai para o host da foto.
 */
export interface GoogleHttp {
  oauth: HttpClient;
  calendar: HttpClient;
  gmail: HttpClient;
  chat: HttpClient;
  people: HttpClient;
  photos: HttpClient;
}

const THROTTLE_MS: Record<GoogleService | 'photos', number> = { gmail: 250, calendar: 100, chat: 100, people: 100, photos: 100 };

/** HttpClient do core com timeout de 30 s, envolvido em `withThrottle` por serviço (design §5.8). */
export function createGoogleHttp(userAgent: string): GoogleHttp {
  const base = () => createFetchHttpClient({ userAgent, timeoutMs: 30000 });
  return {
    oauth: base(),
    calendar: withThrottle(base(), { minIntervalMs: THROTTLE_MS.calendar }),
    gmail: withThrottle(base(), { minIntervalMs: THROTTLE_MS.gmail }),
    chat: withThrottle(base(), { minIntervalMs: THROTTLE_MS.chat }),
    people: withThrottle(base(), { minIntervalMs: THROTTLE_MS.people }),
    photos: withThrottle(base(), { minIntervalMs: THROTTLE_MS.photos }),
  };
}

/** O mesmo HttpClient para tudo (testes). */
export function singleGoogleHttp(http: HttpClient): GoogleHttp {
  return { oauth: http, calendar: http, gmail: http, chat: http, people: http, photos: http };
}

const SCOPE_REASONS = new Set(['insufficientPermissions', 'ACCESS_TOKEN_SCOPE_INSUFFICIENT']);
const DISABLED_REASONS = new Set(['accessNotConfigured', 'SERVICE_DISABLED']);
const RATE_REASONS = new Set(['rateLimitExceeded', 'userRateLimitExceeded', 'RATE_LIMIT_EXCEEDED']);
const BACKOFF_MS = [2000, 4000, 8000];
/** Margem para renovar antes de expirar (design §5.4). */
const EXPIRY_MARGIN_MS = 60_000;

/** Espera padrão: o abort limpa o timer, para não segurar o processo. */
function timerSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
    function done() {
      clearTimeout(t);
      signal?.removeEventListener('abort', done);
      resolve();
    }
  });
}

/** Termina a espera logo que o signal é abortado (design §5.4: sync cancelável), com SyncAborted. */
async function abortableSleep(wait: Promise<void>, signal?: AbortSignal): Promise<void> {
  if (!signal) return wait;
  if (signal.aborted) throw new SyncAborted();
  let onAbort = () => {};
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(new SyncAborted());
    signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    await Promise.race([wait, aborted]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

/** `reason` do erro do Google: `error.errors[].reason` (APIs v1/v3) e `error.details[].reason` (ErrorInfo). */
function errorReasons(res: HttpResponse): string[] {
  try {
    const body = JSON.parse(res.text()) as { error?: { errors?: { reason?: unknown }[]; details?: { reason?: unknown }[]; status?: unknown } };
    const reasons = [...(body.error?.errors ?? []), ...(body.error?.details ?? [])].map((e) => e.reason).filter((r): r is string => typeof r === 'string');
    return reasons;
  } catch {
    return [];
  }
}

export interface GoogleClientOptions extends ClientCredentials {
  http: GoogleHttp;
  endpoints: GoogleEndpoints;
  refreshToken: string;
  /** Relógio em ms (testes). */
  now?: () => number;
  /** Espera entre novas tentativas (testes). O abort do signal encerra a espera de qualquer forma. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

export class GoogleClient {
  readonly endpoints: GoogleEndpoints;
  private token: { value: string; expiresAt: number } | null = null;
  private refreshing: Promise<string> | null = null;
  private readonly now: () => number;
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;

  constructor(private readonly opts: GoogleClientOptions) {
    this.endpoints = opts.endpoints;
    this.now = opts.now ?? (() => Date.now());
    this.sleep = opts.sleep ?? timerSleep;
  }

  /** Access token válido, renovando uma única vez para chamadas concorrentes. */
  private async accessToken(): Promise<{ value: string; fresh: boolean }> {
    if (this.token && this.now() < this.token.expiresAt) return { value: this.token.value, fresh: false };
    return { value: await this.refresh(), fresh: true };
  }

  private refresh(): Promise<string> {
    this.refreshing ??= (async () => {
      try {
        const r = await refreshAccessToken(this.opts.http.oauth, this.endpoints, this.opts);
        this.token = { value: r.accessToken, expiresAt: this.now() + r.expiresIn * 1000 - EXPIRY_MARGIN_MS };
        return r.accessToken;
      } finally {
        this.refreshing = null;
      }
    })();
    return this.refreshing;
  }

  /** GET autenticado que devolve o JSON da resposta 200. */
  getJson<T>(service: GoogleService, url: string, signal?: AbortSignal): Promise<T> {
    return this.request<T>(service, 'GET', url, undefined, signal);
  }

  /** POST com corpo JSON (string, `content-type: application/json`). */
  postJson<T>(service: GoogleService, url: string, body: unknown, signal?: AbortSignal): Promise<T> {
    return this.request<T>(service, 'POST', url, JSON.stringify(body), signal);
  }

  private async request<T>(service: GoogleService, method: 'GET' | 'POST', url: string, body: string | undefined, signal?: AbortSignal): Promise<T> {
    let retried401 = false;
    for (let attempt = 0; ; attempt++) {
      if (signal?.aborted) throw new SyncAborted();
      const token = await this.accessToken();
      const res = await this.opts.http[service].send({
        method,
        url,
        headers: { authorization: `Bearer ${token.value}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
        body,
      });
      if (res.status >= 200 && res.status < 300) {
        try {
          return (res.bytes.length === 0 ? {} : JSON.parse(res.text())) as T;
        } catch {
          throw new GoogleApiError('unexpected_status', res.status);
        }
      }
      if (res.status === 401) {
        // 401 depois de um refresh bem-sucedido: o token não vale mais.
        if (token.fresh || retried401) throw new GoogleAuthError('reconnect_required');
        retried401 = true;
        this.token = null;
        attempt--;
        continue;
      }
      const reasons = res.status === 403 ? errorReasons(res) : [];
      if (reasons.some((r) => SCOPE_REASONS.has(r))) throw new GoogleApiError('scope_missing', 403);
      if (reasons.some((r) => DISABLED_REASONS.has(r))) throw new GoogleApiError('api_disabled', 403);
      if (res.status === 429 || reasons.some((r) => RATE_REASONS.has(r))) {
        const wait = BACKOFF_MS[attempt];
        if (wait === undefined) throw new GoogleApiError('rate_limited', res.status);
        await abortableSleep(this.sleep(wait, signal), signal);
        continue;
      }
      throw new GoogleApiError(res.status >= 500 ? 'server_error' : 'unexpected_status', res.status);
    }
  }
}
