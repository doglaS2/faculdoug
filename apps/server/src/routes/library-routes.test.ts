// L1.4: rotas da Biblioteca contra o mock do Pergamum (design §4.3 e §8 da change add-library).
import { randomInt } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import {
  createFetchHttpClient,
  GuriClient,
  HttpTransportError,
  MoodleClient,
  ParseError,
  PergamumClient,
  PergamumStatusError,
  upsertGuriClass,
  type LibraryBibliographyResponse,
  type LibraryCopiesResponse,
  type LibrarySearchResponse,
} from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../../packages/mock-unipampa/src/server';
import { loadConfig, REPO_ROOT } from '../config';
import { type AppContext } from '../context';
import { createTestApp, type TestApp } from '../test-support/context';
import { createLogger } from '../security';

const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}` };
const MUT = { ...API, Origin: ORIGIN, 'content-type': 'application/json' };

let mock: RunningMock;
let dataDir: string;
let ctx: AppContext;
let app: TestApp['app'];
let t: TestApp;
let logs: string[];

const req = (path: string, init: RequestInit = {}) => app.request(`${ORIGIN}${path}`, init);

function captureLogger() {
  logs = [];
  return createLogger(
    new Writable({
      write(chunk: Buffer, _enc, cb) {
        logs.push(chunk.toString('utf8'));
        cb();
      },
    }),
  );
}

async function setupContext(createPergamumClient?: () => PergamumClient) {
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-library-'));
  const config = {
    ...loadConfig({}),
    port: PORT,
    dataDir,
    moodleBaseUrl: `${mock.url}/moodle`,
    guriBaseUrl: `${mock.url}/guri/`,
    pergamumBaseUrl: `${mock.url}/pergamum/`,
    webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'),
  };
  t = await createTestApp({
    config,
    logger: captureLogger(),
    createMoodleClient: () => new MoodleClient({ baseUrl: config.moodleBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
    createGuriClient: () => new GuriClient({ baseUrl: config.guriBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
    createPergamumClient:
      createPergamumClient ??
      (() =>
        new PergamumClient({
          baseUrl: config.pergamumBaseUrl,
          http: createFetchHttpClient({ userAgent: 't' }),
          randomId: () => randomInt(1_000_000, 2_000_000_000),
        })),
  });
  ctx = t.ctx;
  app = t.app;
}

const loginAndSync = async () => {
  const login = await req('/api/session', {
    method: 'POST',
    headers: MUT,
    body: JSON.stringify({ username: '0000000000', password: 'senha-teste' }),
  });
  expect(login.status).toBe(200);
  await ctx.scheduler.idle();
};

const setScenario = async (name: string) => {
  const res = await fetch(`${mock.url}/__scenario`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  expect(res.ok).toBe(true);
};

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});

afterAll(async () => {
  await mock.close();
});

beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  await setupContext();
});

afterEach(async () => {
  await ctx.scheduler.stop();
  await t.server.ruMenu.stop();
  await t.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('Rotas da Biblioteca (/api/library/*)', () => {
  it('1. validação da busca: q com 2 caracteres, page=0, page=51 e parâmetro extra dão 400 invalid_query sem chamar o Pergamum', async () => {
    for (const url of [
      '/api/library/search?q=ab',
      '/api/library/search?q=dados&page=0',
      '/api/library/search?q=dados&page=51',
      '/api/library/search?q=dados&extra=1',
    ]) {
      const res = await req(url, { headers: API });
      expect(res.status, url).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_query' });
    }
    expect(mock.state.pergamumRequests).toHaveLength(0);
  });

  it('2. busca devolve o formato da §4.3 com hasMore true na pág. 1 e false na pág. 2; 409 do mock vira 200 com total 0', async () => {
    const p1Res = await req('/api/library/search?q=%20dados%20&page=1', { headers: API });
    expect(p1Res.status).toBe(200);
    const p1 = (await p1Res.json()) as LibrarySearchResponse;
    expect(p1).toMatchObject({ query: 'dados', page: 1, pageSize: 10, total: 12, hasMore: true });
    expect(p1.items).toHaveLength(10);
    expect(p1.items[0]).toEqual({
      id: '900001',
      title: 'Algoritmos e dados fictícios - 1. ed. / 2020',
      author: 'AUTOR TESTE',
      year: 2020,
      kind: 'book',
      kindLabel: 'Livros',
      pergamumUrl: `${mock.url}/pergamum/acervo/900001`,
      openUrl: null,
    });
    expect(p1.items[2]).toMatchObject({
      id: '900003',
      kind: 'ebook',
      openUrl: `${mock.url}/pergamum/acesso-restrito/900003`,
    });

    const p2Res = await req('/api/library/search?q=dados&page=2', { headers: API });
    expect(p2Res.status).toBe(200);
    const p2 = (await p2Res.json()) as LibrarySearchResponse;
    expect(p2).toMatchObject({ query: 'dados', page: 2, pageSize: 10, total: 12, hasMore: false });
    expect(p2.items).toHaveLength(2);

    const emptyRes = await req('/api/library/search?q=semresultado', { headers: API });
    expect(emptyRes.status).toBe(200);
    expect(await emptyRes.json()).toEqual({
      query: 'semresultado',
      page: 1,
      pageSize: 10,
      total: 0,
      hasMore: false,
      items: [],
    });
  });

  it('3. busca repetida usa cache e duas buscas iguais em paralelo geram uma requisição só', async () => {
    const [a, b] = await Promise.all([
      req('/api/library/search?q=dados&page=1', { headers: API }),
      req('/api/library/search?q=dados&page=1', { headers: API }),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(mock.state.pergamumRequests).toHaveLength(1);

    const c = await req('/api/library/search?q=DADOS&page=1', { headers: API });
    expect(c.status).toBe(200);
    expect(mock.state.pergamumRequests).toHaveLength(1);
  });

  it('4. exemplares: :id não numérico dá 400, desconhecido dá 404 not_found e livro misto devolve as contagens certas', async () => {
    const bad = await req('/api/library/titles/abc/copies', { headers: API });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: 'invalid_query' });

    const missing = await req('/api/library/titles/999999/copies', { headers: API });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: 'not_found' });

    const mixedRes = await req('/api/library/titles/900002/copies', { headers: API });
    expect(mixedRes.status).toBe(200);
    const mixed = (await mixedRes.json()) as LibraryCopiesResponse;
    expect(mixed).toEqual({
      id: '900002',
      alegrete: {
        total: 3,
        available: 1,
        localOnly: 1,
        onLoan: 1,
        unavailable: 0,
        nextDue: '2026-12-14',
        volumes: [],
      },
      otherCampuses: [],
    });
  });

  it('5. bibliografia: sem turma atual devolve listas vazias sem chamar Pergamum; com turmas do mock devolve AL9001/AL9003 e missing AL9002/AL9999 em ordem alfabética', async () => {
    const emptyRes = await req('/api/library/bibliography', { headers: API });
    expect(emptyRes.status).toBe(200);
    expect(await emptyRes.json()).toEqual({ courses: [], missing: [] });
    expect(mock.state.pergamumRequests).toHaveLength(0);

    await loginAndSync();
    const res = await req('/api/library/bibliography', { headers: API });
    expect(res.status).toBe(200);
    const body = (await res.json()) as LibraryBibliographyResponse;
    expect(body.courses.map((c) => ({ code: c.code, name: c.name, ids: c.items.map((i) => i.id) }))).toEqual([
      { code: 'AL9003', name: 'Engenharia de Software I', ids: ['900001', '900005'] },
      { code: 'AL9001', name: 'Estruturas de Dados II', ids: ['900002', '900006', '900003'] },
    ]);
    expect(body.courses[1]!.items[2]).toMatchObject({
      id: '900003',
      kind: 'ebook',
      openUrl: `${mock.url}/pergamum/acesso-restrito/900003`,
    });
    expect(body.missing).toEqual([
      { code: 'AL9002', name: 'Cálculo Numérico' },
      { code: 'AL9999', name: 'Resolução de Problemas VI' },
    ]);
  });

  it('6. bibliografia repetida não gera requisição nova; turma nova no semestre gera só a requisição da disciplina nova', async () => {
    await loginAndSync();
    expect((await req('/api/library/bibliography', { headers: API })).status).toBe(200);
    const afterFirst = mock.state.pergamumRequests.length;
    expect(afterFirst).toBe(4);

    expect((await req('/api/library/bibliography', { headers: API })).status).toBe(200);
    expect(mock.state.pergamumRequests).toHaveLength(afterFirst);

    await upsertGuriClass(ctx.db, {
      plano_id: 100199,
      code: 'AL9099',
      name: 'REDES DE COMPUTADORES',
      term_year: 2026,
      term_period: 2,
      ch_total: 60,
      first_synced_at: Math.floor(Date.now() / 1000),
    });

    const third = await req('/api/library/bibliography', { headers: API });
    expect(third.status).toBe(200);
    expect(mock.state.pergamumRequests).toHaveLength(afterFirst + 1);
    expect(mock.state.pergamumRequests.at(-1)?.query.termo_pesquisa).toBe('AL9099');
  });

  it('7. pergamum-down: as três rotas dão 502 pergamum_unreachable e log library_failed sem texto buscado nem código da disciplina', async () => {
    await loginAndSync();
    await setScenario('pergamum-down');
    logs = [];

    const s = await req('/api/library/search?q=termoSecretoBusca', { headers: API });
    expect(s.status).toBe(502);
    expect(await s.json()).toEqual({ error: 'pergamum_unreachable' });

    const c = await req('/api/library/titles/900001/copies', { headers: API });
    expect(c.status).toBe(502);
    expect(await c.json()).toEqual({ error: 'pergamum_unreachable' });

    const b = await req('/api/library/bibliography', { headers: API });
    expect(b.status).toBe(502);
    expect(await b.json()).toEqual({ error: 'pergamum_unreachable' });

    const failedLogs = logs
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((entry) => entry.event === 'library_failed');
    expect(failedLogs).toHaveLength(3);
    expect(failedLogs.map((e) => e.route)).toEqual(['search', 'copies', 'bibliography']);
    for (const entry of failedLogs) {
      expect(entry.reason).toBe('PergamumStatusError:503');
    }
    const rawFailed = failedLogs.map((e) => JSON.stringify(e)).join('\n');
    expect(rawFailed).not.toContain('termoSecretoBusca');
    expect(rawFailed).not.toContain('AL9001');
    expect(rawFailed).not.toContain('AL9002');
    expect(rawFailed).not.toContain('AL9003');
  });

  it('7b. ParseError vira 502 pergamum_unexpected com log library_failed reason=ParseError', async () => {
    await ctx.scheduler.stop();
    await t.server.ruMenu.stop();
    await t.close();
    rmSync(dataDir, { recursive: true, force: true });

    await setupContext(
      () =>
        ({
          http: { clearCookies: () => Promise.resolve() },
          search: () => Promise.reject(new ParseError('pergamum_search')),
          copies: () => Promise.reject(new ParseError('pergamum_copies')),
          courseBibliography: () => Promise.reject(new ParseError('pergamum_bibliography')),
        }) as unknown as PergamumClient,
    );

    const res = await req('/api/library/search?q=dados', { headers: API });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'pergamum_unexpected' });
    const failed = logs
      .map((l) => JSON.parse(l) as Record<string, unknown>)
      .find((e) => e.event === 'library_failed');
    expect(failed).toMatchObject({ event: 'library_failed', route: 'search', reason: 'ParseError' });
  });

  it('7c. pergamum-maintenance (200 HTML): as três rotas dão 502 pergamum_unreachable com reason PergamumStatusError:200', async () => {
    await loginAndSync();
    await setScenario('pergamum-maintenance');
    logs = [];

    for (const url of ['/api/library/search?q=manutencao', '/api/library/titles/900001/copies', '/api/library/bibliography']) {
      const res = await req(url, { headers: API });
      expect(res.status, url).toBe(502);
      expect(await res.json(), url).toEqual({ error: 'pergamum_unreachable' });
    }
    const failedLogs = logs
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((entry) => entry.event === 'library_failed');
    expect(failedLogs.map((e) => e.reason)).toEqual([
      'PergamumStatusError:200',
      'PergamumStatusError:200',
      'PergamumStatusError:200',
    ]);
  });

  it('7d. 4xx do Pergamum (403 e 429) é erro do app: 502 pergamum_unexpected com reason PergamumStatusError:<status>', async () => {
    await ctx.scheduler.stop();
    await t.server.ruMenu.stop();
    await t.close();
    rmSync(dataDir, { recursive: true, force: true });

    await setupContext(
      () =>
        ({
          http: { clearCookies: () => Promise.resolve() },
          search: () => Promise.reject(new PergamumStatusError(403)),
          copies: () => Promise.reject(new PergamumStatusError(429)),
          courseBibliography: () => Promise.reject(new PergamumStatusError(403)),
        }) as unknown as PergamumClient,
    );

    const s = await req('/api/library/search?q=dados', { headers: API });
    expect(s.status).toBe(502);
    expect(await s.json()).toEqual({ error: 'pergamum_unexpected' });
    const c = await req('/api/library/titles/900001/copies', { headers: API });
    expect(c.status).toBe(502);
    expect(await c.json()).toEqual({ error: 'pergamum_unexpected' });

    const failedLogs = logs
      .map((l) => JSON.parse(l) as Record<string, unknown>)
      .filter((e) => e.event === 'library_failed');
    expect(failedLogs).toEqual([
      expect.objectContaining({ route: 'search', reason: 'PergamumStatusError:403' }),
      expect.objectContaining({ route: 'copies', reason: 'PergamumStatusError:429' }),
    ]);
  });

  it('7e. timeout, rede e redirect viram 502 pergamum_unreachable com o tipo da falha no reason', async () => {
    await ctx.scheduler.stop();
    await t.server.ruMenu.stop();
    await t.close();
    rmSync(dataDir, { recursive: true, force: true });

    const searchErrors = [
      new HttpTransportError('timeout', 'tempo esgotado'),
      new HttpTransportError('unexpected_redirect', '302 recusado'),
    ];
    await setupContext(
      () =>
        ({
          http: { clearCookies: () => Promise.resolve() },
          search: () => Promise.reject(searchErrors.shift()!),
          copies: () => Promise.reject(new HttpTransportError('network', 'erro de rede')),
          courseBibliography: () => Promise.reject(new HttpTransportError('network', 'erro de rede')),
        }) as unknown as PergamumClient,
    );

    for (const url of ['/api/library/search?q=dados', '/api/library/search?q=redes', '/api/library/titles/900001/copies']) {
      const res = await req(url, { headers: API });
      expect(res.status, url).toBe(502);
      expect(await res.json(), url).toEqual({ error: 'pergamum_unreachable' });
    }

    const failedLogs = logs
      .map((l) => JSON.parse(l) as Record<string, unknown>)
      .filter((e) => e.event === 'library_failed');
    expect(failedLogs).toEqual([
      expect.objectContaining({ route: 'search', reason: 'HttpTransportError:timeout' }),
      expect.objectContaining({ route: 'search', reason: 'HttpTransportError:unexpected_redirect' }),
      expect.objectContaining({ route: 'copies', reason: 'HttpTransportError:network' }),
    ]);
  });

  it('8. a exclusão de um aluno não limpa o cache compartilhado da biblioteca (design §11.2 da change add-multi-user-sessions)', async () => {
    await loginAndSync();
    expect((await req('/api/library/bibliography', { headers: API })).status).toBe(200);
    expect(mock.state.pergamumRequests.length).toBe(4);
    expect(ctx.library.cacheSize).toBe(4);

    // "Sair e apagar dados" apaga só a conta: o cache é do servidor e fica para os outros alunos.
    expect((await req('/api/session', { method: 'DELETE', headers: MUT })).status).toBe(204);
    expect(t.server.library.cacheSize).toBe(4);
    expect(ctx.library).toBe(t.server.library);
  });

  it('9. resposta sem turma atual não usa cache: depois do sync das turmas, o pedido seguinte já traz as cadeiras', async () => {
    const before = await req('/api/library/bibliography', { headers: API });
    expect(before.status).toBe(200);
    expect(await before.json()).toEqual({ courses: [], missing: [] });
    expect(mock.state.pergamumRequests).toHaveLength(0);

    await loginAndSync();

    const after = await req('/api/library/bibliography', { headers: API });
    expect(after.status).toBe(200);
    const body = (await after.json()) as LibraryBibliographyResponse;
    expect(body.courses.map((c) => c.code)).toEqual(['AL9003', 'AL9001']);
    expect(body.missing.map((c) => c.code)).toEqual(['AL9002', 'AL9999']);
  });
});
