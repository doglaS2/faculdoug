// Proxy só do Moodle (design §4 e §12 da change add-vps-hosting). O proxy de teste fala CONNECT em 127.0.0.1, como o
// proxy HTTP do tailscaled, e conta os túneis. O GURI aponta para uma segunda instância do mock, para o destino de cada
// túnel dizer de qual cliente ele veio.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { connect, createServer as createNetServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { createFetchHttpClient, MoodleClient } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startMock, type RunningMock } from '../../../packages/mock-unipampa/src/server';
import { loadConfig, REPO_ROOT, type Config } from './config';
import { performSync, type AppContext } from './context';
import { createTestApp, type TestApp } from './test-support/context';
import { proxiedFetch } from './moodle-proxy';
import { createLogger } from './security';

const agents = vi.hoisted(() => ({ created: 0 }));
vi.mock('undici', async (importOriginal) => {
  const real = await importOriginal<typeof import('undici')>();
  class CountingProxyAgent extends real.ProxyAgent {
    constructor(...args: ConstructorParameters<typeof real.ProxyAgent>) {
      super(...args);
      agents.created++;
    }
  }
  return { ...real, ProxyAgent: CountingProxyAgent };
});

interface TestProxy {
  url: string;
  /** Destino (`host:porta`) de cada CONNECT recebido. */
  connects: string[];
  /** Requisições sem túnel (não deveria haver nenhuma). */
  plain: string[];
  /** Bytes que o proxy repassou do cliente para o destino. */
  upstream(): Buffer;
  close(): Promise<void>;
}

async function startConnectProxy(): Promise<TestProxy> {
  const connects: string[] = [];
  const plain: string[] = [];
  const chunks: Buffer[] = [];
  const server: Server = createServer((req, res) => {
    plain.push(req.url ?? '');
    res.writeHead(502).end();
  });
  server.on('connect', (req, client, head: Buffer) => {
    const target = req.url ?? '';
    connects.push(target);
    const sep = target.lastIndexOf(':');
    const upstream = connect(Number(target.slice(sep + 1)), target.slice(0, sep), () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length > 0) {
        chunks.push(head);
        upstream.write(head);
      }
      client.on('data', (d: Buffer) => chunks.push(d));
      client.pipe(upstream);
      upstream.pipe(client);
    });
    upstream.on('error', () => client.destroy());
    client.on('error', () => upstream.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    connects,
    plain,
    upstream: () => Buffer.concat(chunks),
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** Uma porta onde ninguém escuta: abre, lê a porta e fecha. */
function closedPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createNetServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as AddressInfo;
      srv.close(() => resolve(port));
    });
  });
}

let moodleMock: RunningMock;
let guriMock: RunningMock;
let proxy: TestProxy;
let dataDir: string;
let ctx: AppContext | undefined;
let t: TestApp;
let logs: string[];

const hostOf = (url: string) => new URL(url).host;

function testConfig(over: Partial<Config> = {}): Config {
  return {
    ...loadConfig({}),
    port: 4317,
    dataDir,
    moodleBaseUrl: `${moodleMock.url}/moodle`,
    guriBaseUrl: `${guriMock.url}/guri/`,
    webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'),
    ...over,
  };
}

/** Contexto com as fábricas padrão de Moodle e GURI: é nelas que o proxy entra. */
async function build(over: Partial<Config> = {}, opts: { moodleLogin: boolean } = { moodleLogin: true }): Promise<AppContext> {
  logs = [];
  const logger = createLogger(
    new Writable({
      write(chunk: Buffer, _enc, cb) {
        logs.push(chunk.toString('utf8'));
        cb();
      },
    }),
  );
  t = await createTestApp({ config: testConfig(over), logger, syncRunner: () => Promise.resolve() });
  ctx = t.ctx;
  await ctx.guri.login('0000000000', 'senha-teste');
  if (opts.moodleLogin) await ctx.moodle.login('0000000000', 'senha-teste');
  ctx.sessions.save({
    username: '0000000000',
    moodle: opts.moodleLogin ? await ctx.moodle.http.exportCookies() : null,
    guri: await ctx.guri.http.exportCookies(),
    savedAt: 0,
  });
  return ctx;
}

const sync = (c: AppContext) => performSync(c, { signal: new AbortController().signal });
const lastRun = (c: AppContext, source: string) =>
  c.db.get<{ ok: number; error_code: string | null }>('SELECT ok, error_code FROM sync_runs WHERE source = ? ORDER BY id DESC LIMIT 1', [source]);

beforeAll(async () => {
  moodleMock = await startMock({ port: 0 });
  guriMock = await startMock({ port: 0 });
});
afterAll(async () => {
  await moodleMock.close();
  await guriMock.close();
});
beforeEach(async () => {
  await fetch(`${moodleMock.url}/__reset`, { method: 'POST' });
  await fetch(`${guriMock.url}/__reset`, { method: 'POST' });
  proxy = await startConnectProxy();
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-proxy-'));
  agents.created = 0;
});
afterEach(async () => {
  if (ctx) {
    await ctx.scheduler.stop();
    await t.close();
    ctx = undefined;
  }
  await proxy.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('proxy do Moodle (MOODLE_PROXY_URL)', () => {
  it('a sincronização leva o Moodle pelo proxy, com CONNECT, e o GURI do mesmo contexto não passa por ele', async () => {
    const c = await build({ moodleProxyUrl: proxy.url });
    await sync(c);
    expect(await lastRun(c, 'moodle')).toEqual({ ok: 1, error_code: null });
    expect(await lastRun(c, 'guri')).toEqual({ ok: 1, error_code: null });
    expect(proxy.connects.length).toBeGreaterThan(0);
    expect(new Set(proxy.connects)).toEqual(new Set([hostOf(moodleMock.url)]));
    expect(proxy.connects).not.toContain(hostOf(guriMock.url));
    expect(proxy.plain).toEqual([]);
    expect(guriMock.state.counters.guriLoginPosts).toBeGreaterThan(0);
  }, 60000);

  it('sem a configuração, nada passa pelo proxy', async () => {
    const c = await build();
    await sync(c);
    expect(await lastRun(c, 'moodle')).toEqual({ ok: 1, error_code: null });
    expect(proxy.connects).toEqual([]);
    expect(proxy.plain).toEqual([]);
    expect(agents.created).toBe(0);
  }, 60000);

  it('um ProxyAgent por contexto: a fábrica de MoodleClient, chamada a cada login, reusa o mesmo', async () => {
    const c = await build({ moodleProxyUrl: proxy.url });
    expect(agents.created).toBe(1);
    const a = c.createMoodleClient();
    const b = c.createMoodleClient();
    await a.login('0000000000', 'senha-teste');
    await b.login('0000000000', 'senha-teste');
    expect(agents.created).toBe(1);
    expect(proxy.connects.length).toBeGreaterThan(0);
  }, 30000);

  it('MoodleClient.submitFile com FormData global passa pelo proxy e chega inteiro ao mock', async () => {
    await fetch(`${moodleMock.url}/__scenario`, { method: 'POST', body: JSON.stringify({ name: 'submission' }), headers: { 'content-type': 'application/json' } });
    // Mesmo caminho da fábrica do contexto, mas sem o throttle de 400 ms.
    const viaProxy = new MoodleClient({ baseUrl: `${moodleMock.url}/moodle`, http: createFetchHttpClient({ userAgent: 't', fetch: proxiedFetch(proxy.url) }) });
    await viaProxy.login('0000000000', 'senha-teste');
    // Conteúdo reconhecível: 200 KiB com um padrão que não aparece por acaso no resto do tráfego.
    const bytes = new Uint8Array(200 * 1024);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + 7) % 251;
    const view = await viaProxy.submitFile(5011, { name: 'trabalho-proxy.pdf', bytes, mime: 'application/pdf' }, { author: 'Aluno' });
    expect(view.files).toEqual(['trabalho-proxy.pdf']);
    expect(moodleMock.state.counters.uploads).toBe(1);
    const sent = proxy.upstream();
    expect(sent.indexOf(Buffer.from(bytes))).toBeGreaterThan(-1);
    expect(sent.includes('filename="trabalho-proxy.pdf"')).toBe(true);
    expect(sent.includes('multipart/form-data; boundary=')).toBe(true);
    expect(proxy.plain).toEqual([]);
  }, 30000);

  it('proxy fora do ar: o Moodle termina com network, o GURI sincroniza, e o log tem moodle_proxy_error sem a URL do proxy', async () => {
    const port = await closedPort();
    const c = await build({ moodleProxyUrl: `http://127.0.0.1:${port}` }, { moodleLogin: false });
    await sync(c);
    expect(await lastRun(c, 'moodle')).toEqual({ ok: 0, error_code: 'network' });
    expect(await lastRun(c, 'guri')).toEqual({ ok: 1, error_code: null });
    const events = logs.map((l) => JSON.parse(l) as { event?: string });
    expect(events.filter((e) => e.event === 'moodle_proxy_error')).toHaveLength(1);
    const all = logs.join('\n');
    expect(all).not.toContain(String(port));
    expect(all).not.toContain('127.0.0.1:');
  }, 60000);

  it('sem proxy configurado, falha de rede do Moodle não grava moodle_proxy_error', async () => {
    const port = await closedPort();
    const c = await build({ moodleBaseUrl: `http://127.0.0.1:${port}/moodle` }, { moodleLogin: false });
    await sync(c);
    expect(await lastRun(c, 'moodle')).toEqual({ ok: 0, error_code: 'network' });
    expect(logs.join('\n')).not.toContain('moodle_proxy_error');
  }, 60000);
});

describe('proxiedFetch', () => {
  it('corpos que não são FormData passam direto, com o content-type de quem chamou', async () => {
    const seen: { type: string | undefined; body: string }[] = [];
    const srv = createServer((req, res) => {
      const parts: Buffer[] = [];
      req.on('data', (d: Buffer) => parts.push(d));
      req.on('end', () => {
        seen.push({ type: req.headers['content-type'], body: Buffer.concat(parts).toString('utf8') });
        res.end('ok');
      });
    });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    try {
      const f = proxiedFetch(proxy.url);
      await f(`${base}/a`, { method: 'POST', body: new URLSearchParams({ a: '1' }) });
      await f(`${base}/b`, { method: 'POST', body: '{"x":1}', headers: { 'content-type': 'application/json' } });
      await f(`${base}/c`, { method: 'POST', body: new TextEncoder().encode('bytes'), headers: { 'content-type': 'application/octet-stream' } });
      const r = await f(`${base}/d`);
      expect(await r.text()).toBe('ok');
      expect(seen).toEqual([
        { type: 'application/x-www-form-urlencoded;charset=UTF-8', body: 'a=1' },
        { type: 'application/json', body: '{"x":1}' },
        { type: 'application/octet-stream', body: 'bytes' },
        { type: undefined, body: '' },
      ]);
      expect(proxy.connects.length).toBeGreaterThan(0);
      expect(proxy.connects.every((t) => t === new URL(base).host)).toBe(true);
    } finally {
      srv.closeAllConnections();
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });
});
