// RU1.3: busca agendada do cardápio público do RU (design §1, §4 e §8 de add-ru-menu), global para todos os alunos
// abertos (design §11.1 de add-multi-user-sessions).
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { listRuMealsBetween } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startMock, type RunningMock } from '../../../packages/mock-unipampa/src/server';
import { loadConfig, REPO_ROOT, type Config } from './config';
import type { AppContext } from './context';
import { refreshRuMenu, RU_CAMPUS } from './ru-menu';
import { createLogger } from './security';
import { createTestApp, type TestApp } from './test-support/context';

interface StubGuriServer {
  baseUrl: string;
  requests: number;
  respond: (reqUrl: string) => { status: number; body: string } | Promise<{ status: number; body: string }>;
  close(): Promise<void>;
}

async function startStubGuri(): Promise<StubGuriServer> {
  const stub: StubGuriServer = {
    baseUrl: '',
    requests: 0,
    respond: () => ({ status: 500, body: 'erro' }),
    close: () => Promise.resolve(),
  };
  const server: Server = createServer((req, res) => {
    stub.requests++;
    void Promise.resolve(stub.respond(req.url ?? '')).then(({ status, body }) => {
      res.writeHead(status, { 'content-type': 'text/html; charset=ISO-8859-1' });
      res.end(Buffer.from(body, 'latin1'));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  stub.baseUrl = `http://127.0.0.1:${port}/guri/`;
  stub.close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  return stub;
}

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

let mock: RunningMock;
let stub: StubGuriServer;
let dataDir: string;
let ctx: AppContext;
let t: TestApp;
let logs: string[];

async function build(over: Partial<Config> = {}): Promise<AppContext> {
  logs = [];
  const logger = createLogger(
    new Writable({
      write(chunk: Buffer, _enc, cb) {
        logs.push(chunk.toString('utf8'));
        cb();
      },
    }),
  );
  const config: Config = {
    ...loadConfig({}),
    port: 4317,
    dataDir,
    moodleBaseUrl: `${mock.url}/moodle`,
    guriBaseUrl: `${mock.url}/guri/`,
    webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'),
    ...over,
  };
  t = await createTestApp({
    config,
    logger,
    syncRunner: () => Promise.resolve(),
  });
  ctx = t.ctx;
  return ctx;
}

const logEvents = () =>
  logs
    .map((l) => JSON.parse(l) as { level?: number; event?: string; meals?: number; code?: string })
    .filter((e) => e.event?.startsWith('ru_menu_'));

const storedMeals = () => listRuMealsBetween(ctx.db, '2000-01-01', '2100-12-31');

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  stub = await startStubGuri();
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-ru-menu-'));
  await build();
});
afterEach(async () => {
  await t.close();
  await stub.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('refreshRuMenu e agendador do RU', () => {
  it('grava a semana de Alegrete do mock mesmo sem credencial da Unipampa e loga ru_menu_ok', async () => {
    expect(RU_CAMPUS).toBe('Alegrete');
    expect(ctx.sessions.load()).toBeNull();
    expect(t.server.ruMenu.trigger('manual')).toBe(true);
    await t.server.ruMenu.idle();

    const rows = await storedMeals();
    expect(rows).toHaveLength(11);
    expect(JSON.stringify(rows)).not.toContain('Bagé');
    expect(logEvents()).toEqual([expect.objectContaining({ event: 'ru_menu_ok', meals: 11 })]);
  });

  it('HTTP 500, falha de rede, página sem Alegrete, semana vazia e HTML quebrado não apagam dados, não lançam e nunca logam o HTML', async () => {
    await refreshRuMenu(t.server, new AbortController().signal);
    const before = await storedMeals();
    expect(before).toHaveLength(11);
    logs = [];
    const warnSpy = vi.spyOn(ctx.logger, 'warn');

    ctx.config.guriBaseUrl = stub.baseUrl;

    // 1. HTTP 500
    stub.respond = () => ({ status: 500, body: '<html><body>MARCADOR_HTML_500</body></html>' });
    await expect(refreshRuMenu(t.server, new AbortController().signal)).resolves.toBeUndefined();
    expect(await storedMeals()).toEqual(before);

    // 2. Página sem a tabela de Alegrete
    stub.respond = () => ({
      status: 200,
      body: `<table class="center_table"><tr><td colspan="9"><b>RU - Bagé -  De </b>07/12/2026  <b> a </b>12/12/2026</td></table>`,
    });
    await expect(refreshRuMenu(t.server, new AbortController().signal)).resolves.toBeUndefined();
    expect(await storedMeals()).toEqual(before);

    // 3. Tabela de Alegrete sem refeições
    stub.respond = () => ({
      status: 200,
      body: `<table class="center_table">
        <tr><td colspan="9"><b>RU - Alegrete -  De </b>07/12/2026  <b> a </b>12/12/2026</td>
        <tr><td>Data</td><td>Tipo</td><td>Prato Principal</td><td>Acompanhamento</td><td>Guarnição</td><td>Opção Vegetariana</td><td>Salada</td><td>Sobremesa</td><td>Suco</td>
      </table>`,
    });
    await expect(refreshRuMenu(t.server, new AbortController().signal)).resolves.toBeUndefined();
    expect(await storedMeals()).toEqual(before);

    // 4. HTML quebrado (sem a coluna Prato Principal)
    stub.respond = () => ({
      status: 200,
      body: `<table class="center_table">
        <tr><td colspan="9"><b>RU - Alegrete -  De </b>07/12/2026  <b> a </b>12/12/2026</td>
        <tr><td>Data</td><td>Tipo</td><td>MARCADOR_HTML_QUEBRADO</td>
      </table>`,
    });
    await expect(refreshRuMenu(t.server, new AbortController().signal)).resolves.toBeUndefined();
    expect(await storedMeals()).toEqual(before);

    // 5. Falha de rede (porta fechada em 127.0.0.1)
    const port = await closedPort();
    ctx.config.guriBaseUrl = `http://127.0.0.1:${port}/guri/`;
    await expect(refreshRuMenu(t.server, new AbortController().signal)).resolves.toBeUndefined();
    expect(await storedMeals()).toEqual(before);

    expect(warnSpy.mock.calls.map(([payload]) => payload)).toEqual([
      { event: 'ru_menu_error', code: 'network' },
      { event: 'ru_menu_empty' },
      { event: 'ru_menu_empty' },
      { event: 'ru_menu_error', code: 'parse_ru_menu' },
      { event: 'ru_menu_error', code: 'network' },
    ]);
    const rawLogs = logs.join('\n');
    expect(rawLogs).not.toContain('MARCADOR_HTML_500');
    expect(rawLogs).not.toContain('MARCADOR_HTML_QUEBRADO');
    expect(rawLogs).not.toContain('center_table');
  });

  it('erro do banco na gravação não lança e loga ru_menu_error com code db', async () => {
    const warnSpy = vi.spyOn(ctx.logger, 'warn');
    ctx.db.close();
    await expect(refreshRuMenu(t.server, new AbortController().signal)).resolves.toBeUndefined();
    expect(warnSpy.mock.calls.map(([payload]) => payload)).toEqual([{ event: 'ru_menu_error', code: 'db' }]);
  });

  it('signal abortado não grava (antes da requisição ou durante o download)', async () => {
    const alreadyAborted = new AbortController();
    alreadyAborted.abort();
    await refreshRuMenu(t.server, alreadyAborted.signal);
    expect(await storedMeals()).toEqual([]);

    const duringFetch = new AbortController();
    const menuRes = await fetch(`${mock.url}/guri/run/publico/`);
    const validLatin1 = new TextDecoder('iso-8859-1').decode(await menuRes.arrayBuffer());
    ctx.config.guriBaseUrl = stub.baseUrl;
    stub.respond = () => {
      duringFetch.abort();
      return { status: 200, body: validLatin1 };
    };
    await refreshRuMenu(t.server, duringFetch.signal);
    expect(stub.requests).toBe(1);
    expect(await storedMeals()).toEqual([]);
  });
});

describe('RU compartilhado', () => {
  it('dois alunos abertos: uma busca no mock e a mesma semana nas duas bases', async () => {
    const second = await t.addStudent('0000000001');
    expect(t.server.students.open()).toHaveLength(2);
    expect(t.server.ruMenu.trigger('manual')).toBe(true);
    await t.server.ruMenu.idle();
    expect(mock.state.counters.ruMenuRequests).toBe(1);
    const first = await storedMeals();
    expect(first).toHaveLength(11);
    expect(await listRuMealsBetween(second.ctx.db, '2000-01-01', '2100-12-31')).toEqual(first);
    expect(logEvents()).toEqual([expect.objectContaining({ event: 'ru_menu_ok', meals: 11 })]);
  });

  it('um contexto aberto depois da busca recebe a última semana', async () => {
    await refreshRuMenu(t.server, new AbortController().signal);
    const later = await t.addStudent('0000000001');
    expect(await listRuMealsBetween(later.ctx.db, '2000-01-01', '2100-12-31')).toHaveLength(11);
    expect(mock.state.counters.ruMenuRequests).toBe(1);
  });
});
