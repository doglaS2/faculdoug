import { afterEach, describe, expect, it } from 'vitest';
import { createFetchHttpClient } from './fetch-client';
import { withThrottle } from './throttle';
import { startTestServer, type TestServer } from './test-server';
import type { HttpClient } from './types';

let srv: TestServer | undefined;
afterEach(async () => {
  await srv?.close();
  srv = undefined;
});

describe('withThrottle', () => {
  it('serializa 3 requisições ao mesmo host com ≥ 400 ms entre o fim de uma e o início da próxima', async () => {
    srv = await startTestServer((req, res) => {
      setTimeout(() => res.end('ok'), 30);
    });
    const client = withThrottle(createFetchHttpClient({ userAgent: 't' }), { minIntervalMs: 400 });
    const ends: number[] = [];
    const starts: number[] = [];
    await Promise.all([1, 2, 3].map((n) => client.send({ method: 'GET', url: `${srv!.base}/${n}` })));
    for (const h of srv.hits) {
      starts.push(h.at);
      ends.push(h.endAt ?? h.at);
    }
    expect(srv.hits.map((h) => h.url)).toEqual(['/1', '/2', '/3']);
    expect(starts[1]! - ends[0]!).toBeGreaterThanOrEqual(395);
    expect(starts[2]! - ends[1]!).toBeGreaterThanOrEqual(395);
  });

  it('não segura hosts diferentes', async () => {
    const calls: string[] = [];
    const fake: HttpClient = {
      send: async (r) => {
        calls.push(new URL(r.url).host);
        await new Promise((res) => setTimeout(res, 5));
        return { status: 200, url: r.url, headers: {}, bytes: new Uint8Array(), text: () => '' };
      },
      clearCookies: async () => {},
      exportCookies: async () => '{}',
      importCookies: async () => {},
    };
    const client = withThrottle(fake, { minIntervalMs: 400 });
    const t0 = Date.now();
    await Promise.all([client.send({ method: 'GET', url: 'http://a.test/' }), client.send({ method: 'GET', url: 'http://b.test/' })]);
    expect(Date.now() - t0).toBeLessThan(300);
    expect(calls.sort()).toEqual(['a.test', 'b.test']);
  });

  it('continua a fila depois de um erro e repassa clearCookies', async () => {
    let n = 0;
    let cleared = false;
    const fake: HttpClient = {
      send: async (r) => {
        n++;
        if (n === 1) throw new Error('falhou');
        return { status: 200, url: r.url, headers: {}, bytes: new Uint8Array(), text: () => '' };
      },
      clearCookies: async () => {
        cleared = true;
      },
      exportCookies: async () => '{}',
      importCookies: async () => {},
    };
    const client = withThrottle(fake, { minIntervalMs: 10 });
    await expect(client.send({ method: 'GET', url: 'http://a.test/' })).rejects.toThrow('falhou');
    await expect(client.send({ method: 'GET', url: 'http://a.test/' })).resolves.toMatchObject({ status: 200 });
    await client.clearCookies();
    expect(cleared).toBe(true);
  });

  it('repassa exportCookies e importCookies ao cliente interno', async () => {
    let imported = '';
    const fake: HttpClient = {
      send: async (r) => ({ status: 200, url: r.url, headers: {}, bytes: new Uint8Array(), text: () => '' }),
      clearCookies: async () => {},
      exportCookies: async () => '[{"key":"a","value":"1"}]',
      importCookies: async (s) => {
        imported = s;
      },
    };
    const client = withThrottle(fake, { minIntervalMs: 10 });
    expect(await client.exportCookies()).toBe('[{"key":"a","value":"1"}]');
    await client.importCookies('[{"key":"b","value":"2"}]');
    expect(imported).toBe('[{"key":"b","value":"2"}]');
  });
});
