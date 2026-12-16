// Empréstimos e renovação a pedido do aluno (design §16.4, §16.6 e §16.7 da change add-push-notifications), contra o
// mock. A renovação só acontece no mock.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFetchHttpClient, getMeta, PergamumAccountClient, setMeta } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../../packages/mock-unipampa/src/server';
import { loadConfig, REPO_ROOT } from '../config';
import { createTestApp, type TestApp } from '../test-support/context';

const ORIGIN = 'http://127.0.0.1:4317';
const API = { 'X-Faculdoug': '1', Host: '127.0.0.1:4317' };
const MUT = { ...API, Origin: ORIGIN, 'content-type': 'application/json' };

let mock: RunningMock;
let dataDir: string;
let t: TestApp;
let account: () => PergamumAccountClient;

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-loans-'));
  account = () =>
    new PergamumAccountClient({
      http: createFetchHttpClient({ userAgent: 't' }),
      baseUrl: `${mock.url}/pergamum/`,
    });
  t = await createTestApp({
    config: { ...loadConfig({}), dataDir, webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank') },
    syncRunner: () => Promise.resolve(),
    createPergamumAccountClient: () => account(),
  });
});
afterEach(async () => {
  await t.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const get = () => t.app.request(`${ORIGIN}/api/library/loans`, { headers: API });
const renew = (items: unknown) =>
  t.app.request(`${ORIGIN}/api/library/loans/renew`, {
    method: 'POST',
    headers: MUT,
    body: JSON.stringify({ items }),
  });
const scenario = (name: string) =>
  fetch(`${mock.url}/__scenario`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });

/** Token do mock no cofre e o retrato lido, com o relógio do mock no dia de hoje. */
async function connect() {
  mock.state.clockNow = Date.now();
  t.ctx.pergamumTokens.save({
    refresh: (await account().login('0000000000', 'senha-teste')).refreshToken,
    savedAt: 0,
  });
  await t.ctx.pergamumLoans.maybeRun(Math.floor(Date.now() / 1000));
  return (
    (await (await get()).json()) as {
      loans: { codExemplar: string; codBibliotecaExemplar: string; renewable: boolean; reserved: boolean }[];
    }
  ).loans;
}

describe('GET /api/library/loans', () => {
  it('sem token: not_connected; com reconnect_required: reconnect_required', async () => {
    expect(await (await get()).json()).toEqual({ status: 'not_connected', syncedAt: null, loans: [] });
    await setMeta(t.ctx.db, 'pergamum_auth_problem', 'reconnect_required');
    expect(await (await get()).json()).toEqual({ status: 'reconnect_required', syncedAt: null, loans: [] });
  });

  it('com token: o retrato com renewable', async () => {
    const loans = await connect();
    expect(loans.map((l) => [l.codExemplar, l.reserved, l.renewable])).toEqual([
      ['900001', false, true],
      ['900002', true, false],
      ['900003', false, true],
    ]);
    const body = (await (await get()).json()) as { status: string; syncedAt: number };
    expect(body.status).toBe('ok');
    expect(body.syncedAt).toBeGreaterThan(0);
  });
});

describe('POST /api/library/loans/renew', () => {
  it('corpo acima de 4 KiB: 413 payload_too_large, sem chamar o Pergamum', async () => {
    const big = JSON.stringify({ items: [{ codExemplar: '1', codBibliotecaExemplar: 'x'.repeat(5000) }] });
    const before = (await (await fetch(`${mock.url}/__state`)).json()) as { pergamumRequests: unknown[] };
    const res = await t.app.request(`${ORIGIN}/api/library/loans/renew`, { method: 'POST', headers: { ...MUT, 'content-length': String(big.length) }, body: big });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: 'payload_too_large' });
    const after = (await (await fetch(`${mock.url}/__state`)).json()) as { pergamumRequests: unknown[] };
    expect(after.pergamumRequests).toHaveLength(before.pergamumRequests.length);
  });

  it('renovação confirmada: uma chamada ao Pergamum com o item e o retrato relido', async () => {
    const [first] = await connect();
    const res = await renew([
      { codExemplar: first!.codExemplar, codBibliotecaExemplar: first!.codBibliotecaExemplar },
    ]);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      results: [{ codExemplar: '900001', ok: true, message: 'Renovação efetuada.' }],
    });
    expect(mock.state.pergamumAccount.renewCalls).toBe(1);
    const after = (
      (await (await get()).json()) as { loans: { codExemplar: string; renewals: number }[] }
    ).loans.find((l) => l.codExemplar === '900001');
    expect(after!.renewals).toBe(1);
  });

  it('reservado ou fora do retrato: 400 not_renewable sem chamar o Pergamum', async () => {
    const loans = await connect();
    const reserved = loans.find((l) => l.reserved)!;
    expect(
      (
        await renew([
          { codExemplar: reserved.codExemplar, codBibliotecaExemplar: reserved.codBibliotecaExemplar },
        ])
      ).status,
    ).toBe(400);
    expect(await (await renew([{ codExemplar: '1', codBibliotecaExemplar: '7' }])).json()).toEqual({
      error: 'not_renewable',
    });
    expect((await renew([])).status).toBe(400);
    expect(mock.state.pergamumAccount.renewCalls).toBe(0);
  });

  it('sem token: 409 pergamum_reconnect; refresh recusado também, e marca reconnect_required', async () => {
    const [first] = await connect();
    const item = [{ codExemplar: first!.codExemplar, codBibliotecaExemplar: first!.codBibliotecaExemplar }];
    await scenario('pergamum-refresh-denied');
    const res = await renew(item);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'pergamum_reconnect' });
    expect(await getMeta(t.ctx.db, 'pergamum_auth_problem')).toBe('reconnect_required');
    expect((await renew(item)).status).toBe(409);
    expect(mock.state.pergamumAccount.renewCalls).toBe(0);
  });

  it('Pergamum fora do ar no refresh: 502 pergamum_unavailable, nada renovado, sequência de falhas intacta', async () => {
    const [first] = await connect();
    await scenario('pergamum-down');
    const res = await renew([
      { codExemplar: first!.codExemplar, codBibliotecaExemplar: first!.codBibliotecaExemplar },
    ]);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'pergamum_unavailable' });
    expect(await getMeta(t.ctx.db, 'pergamum_fail_streak')).toBe('0');
  });

  it('timeout na renovação: 502 pergamum_renew_unknown', async () => {
    const [first] = await connect();
    const base = account;
    account = () => {
      const c = base();
      c.renew = () => Promise.reject(new Error('timeout'));
      return c;
    };
    const res = await renew([
      { codExemplar: first!.codExemplar, codBibliotecaExemplar: first!.codBibliotecaExemplar },
    ]);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'pergamum_renew_unknown' });
  });

  it('falha ao reler depois de renovar: 200 com os resultados e o retrato antigo', async () => {
    const [first] = await connect();
    const base = account;
    account = () => {
      const c = base();
      c.loans = () => Promise.reject(new Error('rede'));
      return c;
    };
    const res = await renew([
      { codExemplar: first!.codExemplar, codBibliotecaExemplar: first!.codBibliotecaExemplar },
    ]);
    expect(res.status).toBe(200);
    expect(mock.state.pergamumAccount.renewCalls).toBe(1);
  });
});

describe('POST /api/library/loans/renew com itens repetidos', () => {
  it('o mesmo exemplar duas vezes: 400 invalid_body sem chamar o Pergamum', async () => {
    const [first] = await connect();
    const item = { codExemplar: first!.codExemplar, codBibliotecaExemplar: first!.codBibliotecaExemplar };
    const res = await renew([item, item]);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_body' });
    expect(mock.state.pergamumAccount.renewCalls).toBe(0);
  });
});
