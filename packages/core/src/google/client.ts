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

/** JSON de uma resposta 2xx: vazia vira `{}`; JSON inválido lança GoogleApiError('unexpected_status', status). */
function parseJson<T>(res: HttpResponse): T {
  try {
    return (res.bytes.length === 0 ? {} : JSON.parse(res.text())) as T;
  } catch {
    throw new GoogleApiError('unexpected_status', res.status);
  }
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
  async getJson<T>(service: GoogleService, url: string, signal?: AbortSignal): Promise<T> {
    return parseJson<T>(await this.send(service, { method: 'GET', url }, signal));
  }

  /** POST com corpo JSON (string, `content-type: application/json`). */
  async postJson<T>(service: GoogleService, url: string, body: unknown, signal?: AbortSignal): Promise<T> {
    return parseJson<T>(await this.send(service, { method: 'POST', url, body: JSON.stringify(body) }, signal));
  }

  /** PATCH com corpo JSON (add-chat-read-sync §4.1), como o `postJson`. */
  async patchJson<T>(service: GoogleService, url: string, body: unknown, signal?: AbortSignal): Promise<T> {
    return parseJson<T>(await this.send(service, { method: 'PATCH', url, body: JSON.stringify(body) }, signal));
  }

  /**
   * Início de upload retomável: POST com corpo JSON `metadata` e os cabeçalhos `x-upload-content-type` e
   * `x-upload-content-length`. Devolve o cabeçalho `location` da resposta 200, que precisa ter a mesma origem de
   * `url` (o token nunca vai para outro host). Sem `location`: GoogleApiError('unexpected_status', status).
   */
  async startResumableUpload(service: GoogleService, url: string, metadata: unknown, media: { contentType: string; length: number }, signal?: AbortSignal): Promise<string> {
    const res = await this.send(
      service,
      {
        method: 'POST',
        url,
        body: JSON.stringify(metadata),
        headers: { 'content-type': 'application/json', 'x-upload-content-type': media.contentType, 'x-upload-content-length': String(media.length) },
      },
      signal,
    );
    const location = res.headers['location'];
    if (!location) throw new GoogleApiError('unexpected_status', res.status);
    let origin: string;
    try {
      origin = new URL(location).origin;
    } catch {
      throw new GoogleApiError('unexpected_status', res.status);
    }
    if (origin !== new URL(url).origin) throw new GoogleApiError('unexpected_status', res.status);
    return location;
  }

  /**
   * Um bloco de upload retomável: PUT em `sessionUrl` com `content-range: bytes <start>-<fim>/<total>`. 308 devolve
   * `{ done: false }` (o `range` da resposta tem de ser exatamente `bytes=0-<fim>`); 200 ou 201 devolve o JSON.
   * 429 reenvia o mesmo bloco com o backoff de `send`; 5xx lança `GoogleApiError('server_error', status)`.
   */
  async uploadChunk<T>(
    service: GoogleService,
    sessionUrl: string,
    chunk: Uint8Array<ArrayBuffer>,
    start: number,
    total: number,
    signal?: AbortSignal,
  ): Promise<{ done: false } | { done: true; json: T }> {
    const last = start + chunk.length - 1;
    const res = await this.send(
      service,
      {
        method: 'PUT',
        url: sessionUrl,
        body: chunk,
        headers: { 'content-type': 'application/octet-stream', 'content-range': `bytes ${start}-${last}/${total}` },
        okStatuses: [308],
      },
      signal,
    );
    if (res.status === 308) {
      if (res.headers['range'] !== `bytes=0-${last}`) throw new GoogleApiError('unexpected_status', 308);
      return { done: false };
    }
    if (res.status !== 200 && res.status !== 201) throw new GoogleApiError('unexpected_status', res.status);
    return { done: true, json: parseJson<T>(res) };
  }

  /**
   * GET de uma faixa de bytes com `range: bytes=<start>-<end>`. Aceita 200 e 206. O total vem do número depois da
   * `/` de `content-range` em 206 (`*` ou ausente: GoogleApiError('unexpected_status', 206)); em 200, `bytes.length`.
   */
  async getRange(service: GoogleService, url: string, start: number, end: number, signal?: AbortSignal): Promise<{ status: 200 | 206; bytes: Uint8Array; total: number }> {
    const res = await this.send(service, { method: 'GET', url, headers: { range: `bytes=${start}-${end}` }, okStatuses: [206] }, signal);
    if (res.status === 200) return { status: 200, bytes: res.bytes, total: res.bytes.length };
    if (res.status !== 206) throw new GoogleApiError('unexpected_status', res.status);
    // `bytes <início>-<fim>/<total>`: o início tem de ser o pedido (add-chat-mail-attachments §5.6)
    const m = /^bytes (\d+)-\d+\/(\d+)\s*$/.exec(res.headers['content-range'] ?? '');
    if (!m || Number(m[1]) !== start) throw new GoogleApiError('unexpected_status', 206);
    return { status: 206, bytes: res.bytes, total: Number(m[2]) };
  }

  /** POST de `multipart/related` (upload `uploadType=multipart`): parte 1 JSON `metadata`, parte 2 `mediaType` com `media`. */
  async postMultipartRelated<T>(service: GoogleService, url: string, metadata: unknown, mediaType: string, media: Uint8Array<ArrayBuffer>, signal?: AbortSignal): Promise<T> {
    const boundary = `faculdoug-${crypto.randomUUID()}`;
    const enc = new TextEncoder();
    const head = enc.encode(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${mediaType}\r\n\r\n`,
    );
    const tail = enc.encode(`\r\n--${boundary}--`);
    const body = new Uint8Array(head.length + media.length + tail.length);
    body.set(head, 0);
    body.set(media, head.length);
    body.set(tail, head.length + media.length);
    const res = await this.send(service, { method: 'POST', url, body, headers: { 'content-type': `multipart/related; boundary=${boundary}` } }, signal);
    return parseJson<T>(res);
  }

  /** Requisição autenticada que devolve a resposta 2xx (ou com status em `okStatuses`) inteira. */
  private async send(
    service: GoogleService,
    req: { method: 'GET' | 'POST' | 'PUT' | 'PATCH'; url: string; body?: string | Uint8Array<ArrayBuffer>; headers?: Record<string, string>; okStatuses?: readonly number[] },
    signal?: AbortSignal,
  ): Promise<HttpResponse> {
    let retried401 = false;
    const hasContentType = Object.keys(req.headers ?? {}).some((k) => k.toLowerCase() === 'content-type');
    for (let attempt = 0; ; attempt++) {
      if (signal?.aborted) throw new SyncAborted();
      const token = await this.accessToken();
      const res = await this.opts.http[service].send({
        method: req.method,
        url: req.url,
        headers: {
          authorization: `Bearer ${token.value}`,
          ...req.headers,
          ...(typeof req.body === 'string' && !hasContentType ? { 'content-type': 'application/json' } : {}),
        },
        body: req.body,
      });
      if ((res.status >= 200 && res.status < 300) || req.okStatuses?.includes(res.status)) return res;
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
