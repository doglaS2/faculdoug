import { afterEach, describe, expect, it } from 'vitest';
import { SessionExpired } from '../errors';
import { createFetchHttpClient } from './fetch-client';
import { startTestServer, type TestServer } from './test-server';
import { HttpTransportError, userAgentFor } from './types';

let srv: TestServer | undefined;
afterEach(async () => {
  await srv?.close();
  srv = undefined;
});

const ua = userAgentFor('0.0.0-test');
const urlOf = (input: string | URL | Request) => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

describe('createFetchHttpClient', () => {
  it('grava o cookie de um 302 e reenvia no salto seguinte', async () => {
    srv = await startTestServer((req, res) => {
      if (req.url === '/start') {
        res.writeHead(302, { location: '/next', 'set-cookie': 'SID=abc; Path=/' });
        res.end();
      } else {
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end(`cookie=${req.headers.cookie ?? ''}`);
      }
    });
    const client = createFetchHttpClient({ userAgent: ua });
    const res = await client.send({ method: 'GET', url: `${srv.base}/start` });
    expect(res.status).toBe(200);
    expect(res.url).toBe(`${srv.base}/next`);
    expect(res.text()).toBe('cookie=SID=abc');
    expect(srv.hits[1]?.cookie).toBe('SID=abc');
  });

  it('mantém cookies entre requisições e limpa com clearCookies', async () => {
    srv = await startTestServer((req, res) => {
      if (req.url === '/set') res.writeHead(200, { 'set-cookie': 'A=1; Path=/' });
      else res.writeHead(200);
      res.end();
    });
    const client = createFetchHttpClient({ userAgent: ua });
    await client.send({ method: 'GET', url: `${srv.base}/set` });
    await client.send({ method: 'GET', url: `${srv.base}/x` });
    expect(srv.hits[1]?.cookie).toBe('A=1');
    await client.clearCookies();
    await client.send({ method: 'GET', url: `${srv.base}/y` });
    expect(srv.hits[2]?.cookie).toBeUndefined();
  });

  it('a opção fetch é usada em todas as requisições, inclusive nos redirects e na repetição', async () => {
    srv = await startTestServer((req, res) => {
      if (req.url === '/a') res.writeHead(302, { location: '/b' });
      else if (req.url === '/b') res.writeHead(307, { location: '/c' });
      else res.writeHead(200);
      res.end();
    });
    const seen: string[] = [];
    const counting: typeof fetch = (input, init) => {
      seen.push(urlOf(input));
      return fetch(input, init);
    };
    const client = createFetchHttpClient({ userAgent: ua, fetch: counting });
    const res = await client.send({ method: 'GET', url: `${srv.base}/a` });
    expect(res.status).toBe(200);
    expect(seen).toEqual([`${srv.base}/a`, `${srv.base}/b`, `${srv.base}/c`]);
    expect(srv.hits.map((h) => h.url)).toEqual(['/a', '/b', '/c']);

    // A repetição do GET após erro de rede também passa pela opção.
    seen.length = 0;
    const failing: typeof fetch = (input) => {
      seen.push(urlOf(input));
      return Promise.reject(new TypeError('fetch failed'));
    };
    const broken = createFetchHttpClient({ userAgent: ua, fetch: failing });
    await expect(broken.send({ method: 'GET', url: `${srv.base}/x` })).rejects.toMatchObject({ kind: 'network' });
    expect(seen).toEqual([`${srv.base}/x`, `${srv.base}/x`]);
  });

  it('envia o User-Agent configurado', async () => {
    let seen = '';
    srv = await startTestServer((req, res) => {
      seen = req.headers['user-agent'] ?? '';
      res.end();
    });
    const client = createFetchHttpClient({ userAgent: ua });
    await client.send({ method: 'GET', url: srv.base });
    expect(seen).toBe(ua);
  });

  it('troca POST por GET sem corpo após 303', async () => {
    srv = await startTestServer((req, res) => {
      if (req.url === '/form') {
        res.writeHead(303, { location: '/done' });
        res.end();
      } else {
        res.end(`${req.method}`);
      }
    });
    const client = createFetchHttpClient({ userAgent: ua });
    const res = await client.send({
      method: 'POST',
      url: `${srv.base}/form`,
      body: new URLSearchParams({ a: '1' }),
    });
    expect(res.text()).toBe('GET');
    expect(srv.hits[0]).toMatchObject({ method: 'POST', body: 'a=1' });
    expect(srv.hits[1]).toMatchObject({ method: 'GET', body: '' });
  });

  it('troca POST por GET após 302 e preserva POST após 307', async () => {
    srv = await startTestServer((req, res) => {
      if (req.url === '/a') {
        res.writeHead(302, { location: '/end' });
        res.end();
      } else if (req.url === '/b') {
        res.writeHead(307, { location: '/end' });
        res.end();
      } else {
        res.end(req.method);
      }
    });
    const client = createFetchHttpClient({ userAgent: ua });
    expect((await client.send({ method: 'POST', url: `${srv.base}/a`, body: 'x' })).text()).toBe('GET');
    expect((await client.send({ method: 'POST', url: `${srv.base}/b`, body: 'x' })).text()).toBe('POST');
    expect(srv.hits[3]).toMatchObject({ method: 'POST', body: 'x' });
  });

  it('307/308 para outra origem lança unexpected_redirect sem reenviar método nem corpo', async () => {
    const other = await startTestServer((req, res) => res.end('outra origem'));
    try {
      srv = await startTestServer((req, res) => {
        const status = req.url === '/p307' ? 307 : 308;
        res.writeHead(status, { location: `${other.base}/destino` });
        res.end();
      });
      const client = createFetchHttpClient({ userAgent: ua });
      const post = await client
        .send({ method: 'POST', url: `${srv.base}/p307`, body: 'segredo=1' })
        .catch((e: unknown) => e);
      expect(post).toBeInstanceOf(HttpTransportError);
      expect((post as HttpTransportError).kind).toBe('unexpected_redirect');
      const get = await client.send({ method: 'GET', url: `${srv.base}/g308` }).catch((e: unknown) => e);
      expect((get as HttpTransportError).kind).toBe('unexpected_redirect');
      // nada chegou à outra origem, e o GET não foi repetido
      expect(other.hits).toHaveLength(0);
      expect(srv.hits.map((h) => h.url)).toEqual(['/p307', '/g308']);
    } finally {
      await other.close();
    }
  });

  it("redirects: 'same-origin': 301, 302 e 303 para outra origem lançam unexpected_redirect sem repetir; 302 na mesma origem é seguido", async () => {
    const other = await startTestServer((req, res) => res.end('outra origem'));
    try {
      srv = await startTestServer((req, res) => {
        if (req.url === '/local') {
          res.writeHead(302, { location: '/fim' });
          res.end();
          return;
        }
        if (req.url === '/fim') {
          res.end('fim');
          return;
        }
        res.writeHead(Number(req.url!.slice(1)), { location: `${other.base}/destino` });
        res.end();
      });
      let calls = 0;
      const counting: typeof globalThis.fetch = (input, init) => {
        calls++;
        return globalThis.fetch(input, init);
      };
      const client = createFetchHttpClient({ userAgent: ua, redirects: 'same-origin', fetch: counting });
      for (const status of [301, 302, 303]) {
        calls = 0;
        const err = await client.send({ method: 'GET', url: `${srv.base}/${status}` }).catch((e: unknown) => e);
        expect(err, String(status)).toBeInstanceOf(HttpTransportError);
        expect((err as HttpTransportError).kind).toBe('unexpected_redirect');
        expect(calls, String(status)).toBe(1);
      }
      expect(other.hits).toHaveLength(0);
      const local = await client.send({ method: 'GET', url: `${srv.base}/local` });
      expect(local.status).toBe(200);
      expect(local.text()).toBe('fim');
    } finally {
      await other.close();
    }
  });

  it("redirects: 'any' (padrão) segue 302 para outra origem como antes", async () => {
    const other = await startTestServer((req, res) => res.end('outra origem'));
    try {
      srv = await startTestServer((req, res) => {
        res.writeHead(302, { location: `${other.base}/destino` });
        res.end();
      });
      for (const client of [createFetchHttpClient({ userAgent: ua }), createFetchHttpClient({ userAgent: ua, redirects: 'any' })]) {
        const res = await client.send({ method: 'GET', url: `${srv.base}/x` });
        expect(res.text()).toBe('outra origem');
      }
    } finally {
      await other.close();
    }
  });

  it("redirect: 'error' lança unexpected_redirect num 302 sem seguir; sem a opção, segue como antes", async () => {
    srv = await startTestServer((req, res) => {
      if (req.url === '/foto') {
        res.writeHead(302, { location: '/destino' });
        res.end();
      } else res.end('destino');
    });
    const client = createFetchHttpClient({ userAgent: ua });
    const err = await client.send({ method: 'GET', url: `${srv.base}/foto`, redirect: 'error' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpTransportError);
    expect((err as HttpTransportError).kind).toBe('unexpected_redirect');
    // não seguiu nem repetiu o GET
    expect(srv.hits.map((h) => h.url)).toEqual(['/foto']);
    const followed = await client.send({ method: 'GET', url: `${srv.base}/foto` });
    expect(followed.status).toBe(200);
    expect(followed.text()).toBe('destino');
    const explicit = await client.send({ method: 'GET', url: `${srv.base}/foto`, redirect: 'follow' });
    expect(explicit.text()).toBe('destino');
    expect(srv.hits.map((h) => h.url)).toEqual(['/foto', '/foto', '/destino', '/foto', '/destino']);
  });

  it("redirect: 'error' não afeta resposta sem redirect, nem 3xx sem location", async () => {
    srv = await startTestServer((req, res) => {
      if (req.url === '/sem-location') {
        res.writeHead(302);
        res.end('x');
      } else res.end('ok');
    });
    const client = createFetchHttpClient({ userAgent: ua });
    expect((await client.send({ method: 'GET', url: `${srv.base}/ok`, redirect: 'error' })).text()).toBe('ok');
    expect((await client.send({ method: 'GET', url: `${srv.base}/sem-location`, redirect: 'error' })).status).toBe(302);
  });

  it('segue no máximo 10 redirects', async () => {
    srv = await startTestServer((req, res) => {
      const n = Number(new URL(req.url ?? '/', 'http://x').searchParams.get('n') ?? '0');
      res.writeHead(302, { location: `/r?n=${n + 1}` });
      res.end();
    });
    const client = createFetchHttpClient({ userAgent: ua });
    await expect(client.send({ method: 'GET', url: `${srv.base}/r?n=0` })).rejects.toMatchObject({
      kind: 'too_many_redirects',
    });
    // 1 requisição original + 10 redirects seguidos
    expect(srv.hits).toHaveLength(11);
  });

  it('aceita exatamente 10 redirects', async () => {
    srv = await startTestServer((req, res) => {
      const n = Number(new URL(req.url ?? '/', 'http://x').searchParams.get('n') ?? '0');
      if (n < 10) {
        res.writeHead(302, { location: `/r?n=${n + 1}` });
        res.end();
      } else res.end('fim');
    });
    const client = createFetchHttpClient({ userAgent: ua });
    const res = await client.send({ method: 'GET', url: `${srv.base}/r?n=0` });
    expect(res.text()).toBe('fim');
  });

  it('aplica o timeout do cliente e o da requisição', async () => {
    srv = await startTestServer((req, res) => {
      setTimeout(() => res.end('tarde'), 400);
    });
    const client = createFetchHttpClient({ userAgent: ua, timeoutMs: 100 });
    const err = await client.send({ method: 'POST', url: srv.base }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpTransportError);
    expect((err as HttpTransportError).kind).toBe('timeout');
    const ok = await client.send({ method: 'POST', url: srv.base, timeoutMs: 2000 });
    expect(ok.text()).toBe('tarde');
  });

  it('repete GET uma vez após timeout', async () => {
    srv = await startTestServer((req, res) => {
      if (srv!.hits.length === 1) setTimeout(() => res.end('lento'), 400);
      else res.end('rapido');
    });
    const client = createFetchHttpClient({ userAgent: ua, timeoutMs: 150 });
    const res = await client.send({ method: 'GET', url: srv.base });
    expect(res.text()).toBe('rapido');
    expect(srv.hits).toHaveLength(2);
  });

  it('repete GET só uma vez após erro de rede', async () => {
    srv = await startTestServer((req, res) => {
      res.socket?.destroy();
    });
    const client = createFetchHttpClient({ userAgent: ua });
    const err = await client.send({ method: 'GET', url: srv.base }).catch((e: unknown) => e);
    expect((err as HttpTransportError).kind).toBe('network');
    expect(srv.hits).toHaveLength(2);
  });

  it('nunca repete POST', async () => {
    srv = await startTestServer((req, res) => {
      res.socket?.destroy();
    });
    const client = createFetchHttpClient({ userAgent: ua });
    const err = await client.send({ method: 'POST', url: srv.base, body: 'x' }).catch((e: unknown) => e);
    expect((err as HttpTransportError).kind).toBe('network');
    expect(srv.hits).toHaveLength(1);
  });

  it('nunca repete POST após timeout', async () => {
    srv = await startTestServer((req, res) => {
      setTimeout(() => res.end(), 300);
    });
    const client = createFetchHttpClient({ userAgent: ua, timeoutMs: 80 });
    const err = await client.send({ method: 'POST', url: srv.base, body: 'x' }).catch((e: unknown) => e);
    expect((err as HttpTransportError).kind).toBe('timeout');
    expect(srv.hits).toHaveLength(1);
  });

  it('decodifica iso-8859-1', async () => {
    srv = await startTestServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=ISO-8859-1' });
      res.end(Buffer.from('Aulas lançadas:59', 'latin1'));
    });
    const client = createFetchHttpClient({ userAgent: ua });
    const res = await client.send({ method: 'GET', url: srv.base });
    expect(res.bytes).toBeInstanceOf(Uint8Array);
    expect(res.text('iso-8859-1')).toBe('Aulas lançadas:59');
    expect(res.text()).not.toBe('Aulas lançadas:59');
  });

  it('devolve headers em minúsculas e status de erro sem lançar', async () => {
    srv = await startTestServer((req, res) => {
      res.writeHead(500, { 'X-Thing': 'y' });
      res.end();
    });
    const client = createFetchHttpClient({ userAgent: ua });
    const res = await client.send({ method: 'GET', url: srv.base });
    expect(res.status).toBe(500);
    expect(res.headers['x-thing']).toBe('y');
  });

  it('exportCookies e importCookies levam o cookie para outro cliente', async () => {
    srv = await startTestServer((req, res) => {
      if (req.url === '/set') res.writeHead(200, { 'set-cookie': 'a=1; Path=/' });
      else res.writeHead(200);
      res.end();
    });
    const clientA = createFetchHttpClient({ userAgent: ua });
    await clientA.send({ method: 'GET', url: `${srv.base}/set` });
    const s = await clientA.exportCookies();
    const clientB = createFetchHttpClient({ userAgent: ua });
    await clientB.importCookies(s);
    await clientB.send({ method: 'GET', url: `${srv.base}/check` });
    expect(srv.hits[1]?.cookie).toBe('a=1');
  });

  it('importCookies com JSON inválido lança SessionExpired', async () => {
    const client = createFetchHttpClient({ userAgent: ua });
    await expect(client.importCookies('not-json')).rejects.toBeInstanceOf(SessionExpired);
    await expect(client.importCookies('{}')).rejects.toBeInstanceOf(SessionExpired);
  });

  it('PUT com corpo Uint8Array chega com o método, os bytes e content-length (add-chat-mail-attachments §3)', async () => {
    let length = '';
    srv = await startTestServer((req, res) => {
      length = req.headers['content-length'] ?? '';
      res.writeHead(200);
      res.end();
    });
    const client = createFetchHttpClient({ userAgent: ua });
    const res = await client.send({ method: 'PUT', url: `${srv.base}/up`, body: new Uint8Array([0x61, 0x62, 0x63]) });
    expect(res.status).toBe(200);
    expect(srv.hits[0]?.method).toBe('PUT');
    expect(srv.hits[0]?.body).toBe('abc');
    expect(length).toBe('3');
  });
});
