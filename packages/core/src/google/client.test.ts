import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../mock-unipampa/src/server';
import { createFetchHttpClient } from '../http/fetch-client';
import { HttpTransportError, type HttpClient, type HttpRequest } from '../http/types';
import { SyncAborted } from '../sync/moodle-sync';
import { createGoogleHttp, GoogleClient, singleGoogleHttp } from './client';
import { GoogleApiError, GoogleAuthError } from './errors';
import { buildAuthUrl, createPkce, exchangeCode, googleEndpoints, requestedScopes } from './oauth';

let mock: RunningMock;
const http = createFetchHttpClient({ userAgent: 'test' });
const CLIENT = { clientId: 'mock-client.apps.googleusercontent.com', clientSecret: 'mock-secret' };
const REDIRECT = 'http://127.0.0.1:51998/api/google/callback';

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await http.send({ method: 'POST', url: `${mock.url}/__reset` });
});

const scenario = (name: string) =>
  http.send({ method: 'POST', url: `${mock.url}/__scenario`, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });

async function connectedRefreshToken(): Promise<string> {
  const pkce = await createPkce();
  const url = buildAuthUrl(googleEndpoints(`${mock.url}/google`), { clientId: CLIENT.clientId, redirectUri: REDIRECT, scopes: requestedScopes(), challenge: pkce.challenge, state: 's' });
  const code = new URL((await fetch(url, { redirect: 'manual' })).headers.get('location')!).searchParams.get('code')!;
  return (await exchangeCode(http, googleEndpoints(`${mock.url}/google`), { ...CLIENT, code, verifier: pkce.verifier, redirectUri: REDIRECT })).refreshToken;
}

function mockClient(refreshToken: string, extra: { now?: () => number; sleeps?: number[] } = {}) {
  return new GoogleClient({
    ...CLIENT,
    refreshToken,
    http: singleGoogleHttp(createFetchHttpClient({ userAgent: 'test' })),
    endpoints: googleEndpoints(`${mock.url}/google`),
    now: extra.now,
    sleep: (ms) => {
      extra.sleeps?.push(ms);
      return Promise.resolve();
    },
  });
}

const LIST = () => `${mock.url}/google/calendar/v3/users/me/calendarList`;
const tokenCalls = () => mock.state.counters.googleTokenCalls;

describe('GoogleClient contra o mock', () => {
  it('3 chamadas concorrentes com o token expirado fazem 1 refresh', async () => {
    const client = mockClient(await connectedRefreshToken());
    const before = tokenCalls();
    const results = await Promise.all([1, 2, 3].map(() => client.getJson<{ items: unknown[] }>('calendar', LIST())));
    expect(results.map((r) => r.items.length)).toEqual([3, 3, 3]);
    expect(tokenCalls() - before).toBe(1);
  });

  it('renova de novo só depois de expires_in − 60 s', async () => {
    let t = 1_000_000;
    const client = mockClient(await connectedRefreshToken(), { now: () => t });
    const before = tokenCalls();
    await client.getJson('calendar', LIST());
    t += 3540_000 - 1;
    await client.getJson('calendar', LIST());
    expect(tokenCalls() - before).toBe(1);
    t += 1;
    await client.getJson('calendar', LIST());
    expect(tokenCalls() - before).toBe(2);
  });

  it('google-revoked: o access token guardado dá 401, o refresh dá invalid_grant e vira reconnect_required', async () => {
    const client = mockClient(await connectedRefreshToken());
    await client.getJson('calendar', LIST());
    await scenario('google-revoked');
    const err = await client.getJson('calendar', LIST()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GoogleAuthError);
    expect((err as GoogleAuthError).code).toBe('reconnect_required');
  });

  it('google-rate-limit: 429 duas vezes e depois 200 é sucesso, com esperas de 2 s e 4 s', async () => {
    const sleeps: number[] = [];
    const client = mockClient(await connectedRefreshToken(), { sleeps });
    await scenario('google-rate-limit');
    const r = await client.getJson<{ items: unknown[] }>('calendar', LIST());
    expect(r.items).toHaveLength(3);
    expect(sleeps).toEqual([2000, 4000]);
  });

  it('para com SyncAborted antes de enviar quando o signal foi abortado', async () => {
    const client = mockClient(await connectedRefreshToken());
    const ac = new AbortController();
    ac.abort();
    await expect(client.getJson('calendar', LIST(), ac.signal)).rejects.toBeInstanceOf(SyncAborted);
  });
});

/** HttpClient falso: o token endpoint sempre concede; as APIs respondem a sequência dada. */
function fakeClient(responses: { status: number; body?: unknown }[], sleeps: number[] = []) {
  const calls: HttpRequest[] = [];
  const fake: HttpClient = {
    send: (req) => {
      calls.push(req);
      const r = req.url.endsWith('/token') ? { status: 200, body: { access_token: `tok-${calls.length}`, expires_in: 3600 } } : responses.shift() ?? { status: 500 };
      const text = r.body === undefined ? '' : JSON.stringify(r.body);
      return Promise.resolve({ status: r.status, url: req.url, headers: {}, bytes: new TextEncoder().encode(text), text: () => text });
    },
    clearCookies: () => Promise.resolve(), exportCookies: async () => '{}', importCookies: async () => {},
  };
  const client = new GoogleClient({
    ...CLIENT,
    refreshToken: 'r',
    http: singleGoogleHttp(fake),
    endpoints: googleEndpoints('http://g.test'),
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
  });
  return { client, calls };
}

const api403 = (reason: string, shape: 'errors' | 'details' = 'errors') => ({
  status: 403,
  body: { error: { code: 403, ...(shape === 'errors' ? { errors: [{ reason }] } : { details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason }] }) } },
});

const errorOf = (p: Promise<unknown>) => p.catch((e: unknown) => e);

describe('GoogleClient: tradução de erros', () => {
  it('403 de escopo vira scope_missing (nos dois formatos de erro do Google)', async () => {
    for (const r of [api403('insufficientPermissions'), api403('ACCESS_TOKEN_SCOPE_INSUFFICIENT', 'details')]) {
      const err = await errorOf(fakeClient([r]).client.getJson('gmail', 'http://g.test/gmail/v1/x'));
      expect(err).toBeInstanceOf(GoogleApiError);
      expect((err as GoogleApiError).code).toBe('scope_missing');
    }
  });

  it('403 accessNotConfigured ou SERVICE_DISABLED vira api_disabled', async () => {
    for (const r of [api403('accessNotConfigured'), api403('SERVICE_DISABLED', 'details')]) {
      const err = await errorOf(fakeClient([r]).client.getJson('gmail', 'http://g.test/gmail/v1/x'));
      expect((err as GoogleApiError).code).toBe('api_disabled');
    }
  });

  it('403 userRateLimitExceeded repete; depois de 3 novas tentativas vira rate_limited', async () => {
    const sleeps: number[] = [];
    const { client, calls } = fakeClient([api403('userRateLimitExceeded'), { status: 429 }, { status: 429 }, { status: 429 }], sleeps);
    const err = await errorOf(client.getJson('calendar', 'http://g.test/calendar/v3/x'));
    expect((err as GoogleApiError).code).toBe('rate_limited');
    expect(sleeps).toEqual([2000, 4000, 8000]);
    expect(calls.filter((c) => !c.url.endsWith('/token'))).toHaveLength(4);
  });

  it('abortar o signal durante a espera depois de um 429 encerra logo, sem esperar o sleep', async () => {
    const calls: HttpRequest[] = [];
    const fake: HttpClient = {
      send: (req) => {
        calls.push(req);
        const r = req.url.endsWith('/token') ? { status: 200, text: '{"access_token":"t","expires_in":3600}' } : { status: 429, text: '' };
        return Promise.resolve({ status: r.status, url: req.url, headers: {}, bytes: new TextEncoder().encode(r.text), text: () => r.text });
      },
      clearCookies: () => Promise.resolve(), exportCookies: async () => '{}', importCookies: async () => {},
    };
    const ac = new AbortController();
    const waits: number[] = [];
    // sleep que nunca termina: só o abort pode encerrar a espera
    const client = new GoogleClient({
      ...CLIENT,
      refreshToken: 'r',
      http: singleGoogleHttp(fake),
      endpoints: googleEndpoints('http://g.test'),
      sleep: (ms) => {
        waits.push(ms);
        queueMicrotask(() => ac.abort());
        return new Promise<void>(() => {});
      },
    });
    expect(await errorOf(client.getJson('calendar', 'http://g.test/calendar/v3/x', ac.signal))).toBeInstanceOf(SyncAborted);
    expect(waits).toEqual([2000]);
    expect(calls.filter((c) => !c.url.endsWith('/token'))).toHaveLength(1);
  });

  it('a espera padrão entre tentativas é cancelada pelo abort (sem timer pendurado)', async () => {
    const fake: HttpClient = {
      send: (req) => {
        const text = req.url.endsWith('/token') ? '{"access_token":"t","expires_in":3600}' : '';
        return Promise.resolve({ status: req.url.endsWith('/token') ? 200 : 429, url: req.url, headers: {}, bytes: new TextEncoder().encode(text), text: () => text });
      },
      clearCookies: () => Promise.resolve(), exportCookies: async () => '{}', importCookies: async () => {},
    };
    const ac = new AbortController();
    const client = new GoogleClient({ ...CLIENT, refreshToken: 'r', http: singleGoogleHttp(fake), endpoints: googleEndpoints('http://g.test') });
    const started = Date.now();
    const p = errorOf(client.getJson('calendar', 'http://g.test/calendar/v3/x', ac.signal));
    setTimeout(() => ac.abort(), 20);
    expect(await p).toBeInstanceOf(SyncAborted);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('401 com token guardado renova e repete uma vez; 401 de novo vira reconnect_required', async () => {
    const ok = fakeClient([{ status: 200, body: { a: 1 } }, { status: 401 }, { status: 200, body: { a: 2 } }]);
    expect(await ok.client.getJson('calendar', 'http://g.test/x')).toEqual({ a: 1 });
    expect(await ok.client.getJson('calendar', 'http://g.test/x')).toEqual({ a: 2 });
    expect(ok.calls.filter((c) => c.url.endsWith('/token'))).toHaveLength(2);
    expect(ok.calls.at(-1)!.headers!.authorization).toBe('Bearer tok-4');

    const bad = fakeClient([{ status: 200, body: {} }, { status: 401 }, { status: 401 }]);
    await bad.client.getJson('calendar', 'http://g.test/x');
    expect(await errorOf(bad.client.getJson('calendar', 'http://g.test/x'))).toBeInstanceOf(GoogleAuthError);
  });

  it('401 logo depois de um refresh vira reconnect_required sem novo refresh', async () => {
    const { client, calls } = fakeClient([{ status: 401 }]);
    expect(await errorOf(client.getJson('calendar', 'http://g.test/x'))).toBeInstanceOf(GoogleAuthError);
    expect(calls.filter((c) => c.url.endsWith('/token'))).toHaveLength(1);
  });

  it('5xx vira server_error, outro 4xx ou corpo não JSON vira unexpected_status', async () => {
    expect(((await errorOf(fakeClient([{ status: 503 }]).client.getJson('calendar', 'http://g.test/x'))) as GoogleApiError).code).toBe('server_error');
    expect(((await errorOf(fakeClient([{ status: 404, body: {} }]).client.getJson('calendar', 'http://g.test/x'))) as GoogleApiError).code).toBe('unexpected_status');
    const notJson: HttpClient = {
      send: (req) =>
        Promise.resolve(
          req.url.endsWith('/token')
            ? { status: 200, url: req.url, headers: {}, bytes: new Uint8Array(1), text: () => '{"access_token":"t","expires_in":3600}' }
            : { status: 200, url: req.url, headers: {}, bytes: new Uint8Array(1), text: () => '<html>' },
        ),
      clearCookies: () => Promise.resolve(), exportCookies: async () => '{}', importCookies: async () => {},
    };
    const c = new GoogleClient({ ...CLIENT, refreshToken: 'r', http: singleGoogleHttp(notJson), endpoints: googleEndpoints('http://g.test') });
    expect(((await errorOf(c.getJson('calendar', 'http://g.test/x'))) as GoogleApiError).code).toBe('unexpected_status');
  });

  it('postJson manda o corpo como string JSON com content-type', async () => {
    const { client, calls } = fakeClient([{ status: 200, body: { id: 'm1' } }]);
    expect(await client.postJson('gmail', 'http://g.test/gmail/v1/send', { raw: 'abc' })).toEqual({ id: 'm1' });
    const req = calls.at(-1)!;
    expect(req.method).toBe('POST');
    expect(req.body).toBe('{"raw":"abc"}');
    expect(req.headers!['content-type']).toBe('application/json');
  });

  it('patchJson manda PATCH com o corpo como string JSON (add-chat-read-sync §4.1)', async () => {
    const { client, calls } = fakeClient([{ status: 200, body: { lastReadTime: 't' } }]);
    expect(await client.patchJson('chat', 'http://g.test/chat/v1/x?updateMask=lastReadTime', { lastReadTime: 't' })).toEqual({ lastReadTime: 't' });
    const req = calls.at(-1)!;
    expect(req.method).toBe('PATCH');
    expect(req.body).toBe('{"lastReadTime":"t"}');
    expect(req.headers!['content-type']).toBe('application/json');
  });

  it('erro de rede propaga como HttpTransportError', async () => {
    const c = new GoogleClient({ ...CLIENT, refreshToken: 'r', http: singleGoogleHttp(createFetchHttpClient({ userAgent: 't', timeoutMs: 2000 })), endpoints: googleEndpoints('http://127.0.0.1:1/google') });
    expect(await errorOf(c.getJson('calendar', 'http://127.0.0.1:1/google/calendar/v3/x'))).toBeInstanceOf(HttpTransportError);
  });

  it('createGoogleHttp monta um cliente por serviço', () => {
    const h = createGoogleHttp('ua');
    expect(new Set([h.oauth, h.calendar, h.gmail, h.chat]).size).toBe(4);
  });
});

/** HttpClient falso com cabeçalhos e bytes na resposta (anexos, add-chat-mail-attachments §4.2). */
function rawFake(responses: { status: number; headers?: Record<string, string>; bytes?: Uint8Array; body?: unknown }[], sleeps: number[] = []) {
  const calls: HttpRequest[] = [];
  const fake: HttpClient = {
    send: (req) => {
      calls.push(req);
      if (req.url.endsWith('/token')) {
        const text = JSON.stringify({ access_token: `tok-${calls.length}`, expires_in: 3600 });
        return Promise.resolve({ status: 200, url: req.url, headers: {}, bytes: new TextEncoder().encode(text), text: () => text });
      }
      const r = responses.shift() ?? { status: 500 };
      const bytes = r.bytes ?? new TextEncoder().encode(r.body === undefined ? '' : JSON.stringify(r.body));
      return Promise.resolve({ status: r.status, url: req.url, headers: r.headers ?? {}, bytes, text: () => new TextDecoder().decode(bytes) });
    },
    clearCookies: () => Promise.resolve(), exportCookies: async () => '{}', importCookies: async () => {},
  };
  const client = new GoogleClient({
    ...CLIENT,
    refreshToken: 'r',
    http: singleGoogleHttp(fake),
    endpoints: googleEndpoints('http://g.test'),
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
  });
  return { client, apiCalls: () => calls.filter((c) => !c.url.endsWith('/token')) };
}

describe('GoogleClient: upload e download de anexos', () => {
  const UP = 'http://g.test/chat/upload/v1/spaces/s/attachments:upload?uploadType=resumable';

  it('startResumableUpload manda metadata e cabeçalhos e devolve location; sem location falha', async () => {
    const ok = rawFake([{ status: 200, headers: { location: 'http://g.test/chat/upload/v1/x?upload_id=up-1' } }]);
    expect(await ok.client.startResumableUpload('chat', UP, { filename: 'a.txt' }, { contentType: 'text/plain', length: 7 })).toBe('http://g.test/chat/upload/v1/x?upload_id=up-1');
    const req = ok.apiCalls()[0]!;
    expect(req.method).toBe('POST');
    expect(req.body).toBe('{"filename":"a.txt"}');
    expect(req.headers!['content-type']).toBe('application/json');
    expect(req.headers!['x-upload-content-type']).toBe('text/plain');
    expect(req.headers!['x-upload-content-length']).toBe('7');

    const none = rawFake([{ status: 200 }]);
    const err = await errorOf(none.client.startResumableUpload('chat', UP, {}, { contentType: 'text/plain', length: 1 }));
    expect(err).toBeInstanceOf(GoogleApiError);
    expect((err as GoogleApiError).code).toBe('unexpected_status');
    expect((err as GoogleApiError).status).toBe(200);
  });

  it('startResumableUpload recusa location de outra origem', async () => {
    const other = rawFake([{ status: 200, headers: { location: 'http://evil.test/up?upload_id=1' } }]);
    const err = await errorOf(other.client.startResumableUpload('chat', UP, {}, { contentType: 'text/plain', length: 1 }));
    expect((err as GoogleApiError).code).toBe('unexpected_status');
  });

  it('uploadChunk: 308 com range certo continua, 200 devolve o JSON; range errado falha', async () => {
    const { client, apiCalls } = rawFake([
      { status: 308, headers: { range: 'bytes=0-2' } },
      { status: 200, body: { attachmentDataRef: { resourceName: 'r1' } } },
      { status: 308, headers: { range: 'bytes=0-1' } },
      { status: 308 },
    ]);
    const chunk = new Uint8Array([1, 2, 3]);
    expect(await client.uploadChunk('chat', 'http://g.test/s', chunk, 0, 6)).toEqual({ done: false });
    expect(await client.uploadChunk('chat', 'http://g.test/s', chunk.slice(), 3, 6)).toEqual({ done: true, json: { attachmentDataRef: { resourceName: 'r1' } } });
    const [first, second] = apiCalls();
    expect(first!.method).toBe('PUT');
    expect(first!.headers!['content-range']).toBe('bytes 0-2/6');
    expect(first!.headers!['content-type']).toBe('application/octet-stream');
    expect(second!.headers!['content-range']).toBe('bytes 3-5/6');
    expect(first!.body).toEqual(chunk);
    expect(((await errorOf(client.uploadChunk('chat', 'http://g.test/s', chunk, 0, 6))) as GoogleApiError).status).toBe(308);
    expect(((await errorOf(client.uploadChunk('chat', 'http://g.test/s', chunk, 0, 6))) as GoogleApiError).code).toBe('unexpected_status');
  });

  it('uploadChunk: 401 renova e reenvia; 429 reenvia o mesmo bloco com backoff; 5xx vira server_error sem reenvio', async () => {
    const chunk = new Uint8Array([9]);
    const a = rawFake([{ status: 401 }, { status: 200, body: { ok: true } }]);
    // o primeiro envio já renovou o token (fresh): 401 logo depois de refresh vira reconnect_required, como em send
    expect(await errorOf(a.client.uploadChunk('chat', 'http://g.test/s', chunk, 0, 1))).toBeInstanceOf(GoogleAuthError);

    const b = rawFake([{ status: 200, body: {} }, { status: 401 }, { status: 200, body: { ok: true } }]);
    await b.client.getJson('chat', 'http://g.test/x');
    expect(await b.client.uploadChunk('chat', 'http://g.test/s', chunk, 0, 1)).toEqual({ done: true, json: { ok: true } });
    expect(b.apiCalls().slice(1).map((c) => c.headers!['content-range'])).toEqual(['bytes 0-0/1', 'bytes 0-0/1']);

    const sleeps: number[] = [];
    const c = rawFake([{ status: 429 }, { status: 200, body: { ok: 1 } }], sleeps);
    expect(await c.client.uploadChunk('chat', 'http://g.test/s', chunk, 0, 1)).toEqual({ done: true, json: { ok: 1 } });
    expect(sleeps).toEqual([2000]);
    expect(c.apiCalls()).toHaveLength(2);
    expect(c.apiCalls()[1]!.body).toEqual(chunk);

    const d = rawFake([{ status: 503 }, { status: 200, body: {} }]);
    expect(((await errorOf(d.client.uploadChunk('chat', 'http://g.test/s', chunk, 0, 1))) as GoogleApiError).code).toBe('server_error');
    expect(d.apiCalls()).toHaveLength(1);
  });

  it('getRange: 206 com content-range, 200 inteiro e 206 sem total', async () => {
    const { client, apiCalls } = rawFake([
      { status: 206, headers: { 'content-range': 'bytes 0-2/10' }, bytes: new Uint8Array([1, 2, 3]) },
      { status: 200, bytes: new Uint8Array([4, 5]) },
      { status: 206, headers: { 'content-range': 'bytes 0-2/*' }, bytes: new Uint8Array([1, 2, 3]) },
      { status: 206, bytes: new Uint8Array([1]) },
    ]);
    expect(await client.getRange('chat', 'http://g.test/m', 0, 2)).toEqual({ status: 206, bytes: new Uint8Array([1, 2, 3]), total: 10 });
    expect(apiCalls()[0]!.headers!.range).toBe('bytes=0-2');
    expect(await client.getRange('chat', 'http://g.test/m', 0, 2)).toEqual({ status: 200, bytes: new Uint8Array([4, 5]), total: 2 });
    for (let i = 0; i < 2; i++) {
      const err = await errorOf(client.getRange('chat', 'http://g.test/m', 0, 2));
      expect((err as GoogleApiError).code).toBe('unexpected_status');
      expect((err as GoogleApiError).status).toBe(206);
    }
  });

  it('postMultipartRelated envia o corpo exato de design §4.2', async () => {
    const { client, apiCalls } = rawFake([{ status: 200, body: { id: 'm1', threadId: 't1' } }]);
    const media = new Uint8Array([0, 0xff, 0x41]);
    expect(await client.postMultipartRelated('gmail', 'http://g.test/gmail/upload/v1/x', { threadId: 't1' }, 'message/rfc822', media)).toEqual({ id: 'm1', threadId: 't1' });
    const req = apiCalls()[0]!;
    expect(req.method).toBe('POST');
    const m = /^multipart\/related; boundary=(faculdoug-[0-9a-f-]{36})$/.exec(req.headers!['content-type']!);
    expect(m).not.toBeNull();
    const b = m![1]!;
    const enc = new TextEncoder();
    const expected = [
      ...enc.encode(`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{"threadId":"t1"}\r\n--${b}\r\nContent-Type: message/rfc822\r\n\r\n`),
      ...media,
      ...enc.encode(`\r\n--${b}--`),
    ];
    expect(Array.from(req.body as Uint8Array)).toEqual(expected);
  });
});
