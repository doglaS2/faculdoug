import { CookieJar } from 'tough-cookie';
import { SessionExpired } from '../errors';
import { HttpTransportError, type HttpClient, type HttpRequest, type HttpResponse } from './types';

export interface FetchHttpClientOptions {
  userAgent: string;
  timeoutMs?: number;
  /** Implementação de `fetch` usada em toda requisição, inclusive redirects; padrão: o `fetch` global. */
  fetch?: typeof globalThis.fetch;
  /** `'same-origin'`: redirect para outra origem, em qualquer status, vira `HttpTransportError('unexpected_redirect')`. Padrão: `'any'`. */
  redirects?: 'any' | 'same-origin';
}

const MAX_REDIRECTS = 10;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function toTransportError(err: unknown): HttpTransportError {
  if (err instanceof HttpTransportError) return err;
  const name = (err as { name?: string } | null)?.name;
  if (name === 'TimeoutError' || name === 'AbortError') {
    return new HttpTransportError('timeout', 'tempo esgotado', { cause: err });
  }
  return new HttpTransportError('network', 'erro de rede', { cause: err });
}

function makeResponse(status: number, url: string, headers: Headers, bytes: Uint8Array): HttpResponse {
  const plain: Record<string, string> = {};
  headers.forEach((value, key) => {
    plain[key.toLowerCase()] = value;
  });
  return {
    status,
    url,
    headers: plain,
    bytes,
    text: (encoding = 'utf-8') => new TextDecoder(encoding).decode(bytes),
  };
}

export function createFetchHttpClient({ userAgent, timeoutMs = 20000, fetch = globalThis.fetch, redirects: redirectMode = 'any' }: FetchHttpClientOptions): HttpClient {
  let jar = new CookieJar();

  async function once(req: HttpRequest): Promise<HttpResponse> {
    const signal = AbortSignal.timeout(req.timeoutMs ?? timeoutMs);
    let method: HttpRequest['method'] = req.method;
    let body = req.body;
    let url = req.url;
    let headers = { ...req.headers };
    for (let redirects = 0; ; redirects++) {
      const cookie = await jar.getCookieString(url);
      const res = await fetch(url, {
        method,
        body: method === 'GET' ? undefined : body,
        redirect: 'manual',
        signal,
        headers: { ...headers, 'user-agent': userAgent, ...(cookie ? { cookie } : {}) },
      });
      for (const c of res.headers.getSetCookie()) {
        await jar.setCookie(c, url, { ignoreError: true });
      }
      const location = res.headers.get('location');
      if (!REDIRECT_STATUSES.has(res.status) || !location) {
        const bytes = new Uint8Array(await res.arrayBuffer());
        return makeResponse(res.status, url, res.headers, bytes);
      }
      await res.body?.cancel();
      if (req.redirect === 'error') {
        throw new HttpTransportError('unexpected_redirect', `${res.status} recusado (redirect: 'error')`);
      }
      if (redirects >= MAX_REDIRECTS) {
        throw new HttpTransportError('too_many_redirects', `mais de ${MAX_REDIRECTS} redirects`);
      }
      if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) {
        method = 'GET';
        body = undefined;
        headers = Object.fromEntries(
          Object.entries(headers).filter(([k]) => k.toLowerCase() !== 'content-type'),
        );
      }
      const next = new URL(location, url);
      if (redirectMode === 'same-origin' && next.origin !== new URL(url).origin) {
        throw new HttpTransportError('unexpected_redirect', `${res.status} para outra origem`);
      }
      if ((res.status === 307 || res.status === 308) && next.origin !== new URL(url).origin) {
        // 307/308 manteriam método e corpo: nunca reenviar para outra origem.
        throw new HttpTransportError('unexpected_redirect', `${res.status} para outra origem`);
      }
      url = next.toString();
    }
  }

  return {
    async send(req) {
      try {
        return await once(req);
      } catch (err) {
        const first = toTransportError(err);
        if (
          req.method !== 'GET' ||
          first.kind === 'too_many_redirects' ||
          first.kind === 'unexpected_redirect'
        )
          throw first;
        try {
          return await once(req);
        } catch (err2) {
          throw toTransportError(err2);
        }
      }
    },
    async clearCookies() {
      jar = new CookieJar();
      return Promise.resolve();
    },
    async exportCookies() {
      const { cookies } = await jar.serialize();
      return JSON.stringify(
        cookies.map(({ key, value, domain, path, expires, secure, httpOnly, hostOnly }) => ({
          key,
          value,
          domain,
          path,
          expires: expires ?? 'Infinity',
          secure: secure ?? false,
          httpOnly: httpOnly ?? false,
          hostOnly: hostOnly ?? false,
        })),
      );
    },
    async importCookies(serialized) {
      try {
        const cookies = JSON.parse(serialized) as unknown;
        if (!Array.isArray(cookies)) throw new Error('not an array');
        jar = await CookieJar.deserialize({ rejectPublicSuffixes: true, cookies });
      } catch {
        throw new SessionExpired();
      }
    },
  };
}
