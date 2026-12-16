// Empréstimos do Meu Pergamum (design §16.2, §16.3 e §16.7 da change add-push-notifications), contra o mock.
import {
  createFetchHttpClient,
  createLock,
  getMeta,
  listLibraryLoans,
  PergamumAccountClient,
  runMigrations,
  setMeta,
} from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startMock, type RunningMock } from '../../../packages/mock-unipampa/src/server';
import { PergamumTokenStore, type KeyringEntry } from './credentials';
import { openNodeDb, type NodeDb } from './db-node';
import { PergamumLoans, withLockTimeout, type Lock } from './pergamum-loans';
import { createLogger } from './security';

const sp = (local: string) => Date.parse(`${local}-03:00`) / 1000;
const NOW = sp('2026-12-16T12:00:00');

let mock: RunningMock;
let db: NodeDb;
let entry: KeyringEntry & { value: string | null; writes: string[] };
let tokens: PergamumTokenStore;
let lock: Lock;
let loans: PergamumLoans;
let logs: Record<string, unknown>[];

function memoryEntry(): KeyringEntry & { value: string | null; writes: string[] } {
  const e = {
    value: null as string | null,
    writes: [] as string[],
    getPassword: () => e.value,
    setPassword: (v: string) => {
      e.value = v;
      e.writes.push(v);
    },
    deletePassword: () => {
      e.value = null;
      return true;
    },
  };
  return e;
}

const client = () =>
  new PergamumAccountClient({
    http: createFetchHttpClient({ userAgent: 't' }),
    baseUrl: `${mock.url}/pergamum`,
  });
const scenario = (name: string) =>
  fetch(`${mock.url}/__scenario`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });
const loginToken = async () => (await client().login('0000000000', 'senha-teste')).refreshToken;

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  mock.state.clockNow = NOW * 1000;
  db = openNodeDb(':memory:');
  await runMigrations(db);
  entry = memoryEntry();
  tokens = new PergamumTokenStore(entry);
  lock = createLock();
  logs = [];
  const logger = createLogger({
    write: (line: string) => logs.push(JSON.parse(line) as Record<string, unknown>),
  });
  loans = new PergamumLoans({ db, tokens, lock, client, logger });
});
afterEach(() => {
  db.close();
});

describe('PergamumLoans', () => {
  it('grava o refresh novo antes de ler os empréstimos e troca o retrato', async () => {
    const first = await loginToken();
    tokens.save({ refresh: first, savedAt: NOW });
    const requests = mock.state.pergamumRequests;
    await loans.maybeRun(NOW);
    const saved = tokens.load()!.refresh;
    expect(saved).not.toBe(first);
    // o cofre guarda só o refresh e a data, nunca senha nem access token
    expect(JSON.parse(entry.value!)).toEqual({ refresh: saved, savedAt: NOW });
    expect(entry.value).not.toContain('access');
    expect(requests.map((r) => `${r.method} ${r.path}`).slice(-2)).toEqual([
      'POST /pergamum/api/login',
      'GET /pergamum/api/emprestimo/titulos-pendentes',
    ]);
    expect((await listLibraryLoans(db)).map((l) => l.codExemplar)).toEqual(['900001', '900002', '900003']);
    expect(await getMeta(db, 'pergamum_loans_synced_at')).toBe(String(NOW));
    expect(await getMeta(db, 'pergamum_fail_streak')).toBe('0');
  });

  it('falha depois do refresh mantém o token novo e soma a sequência de falhas', async () => {
    const first = await loginToken();
    tokens.save({ refresh: first, savedAt: NOW });
    const failing = new PergamumLoans({
      db,
      tokens,
      lock,
      logger: createLogger({ write: () => undefined }),
      client: () => {
        const c = client();
        c.loans = () => Promise.reject(new Error('rede'));
        return c;
      },
    });
    await failing.maybeRun(NOW);
    expect(tokens.load()!.refresh).not.toBe(first);
    expect(await getMeta(db, 'pergamum_fail_streak')).toBe('1');
    expect(await getMeta(db, 'pergamum_fail_since')).toBe(String(NOW));
    await failing.maybeRun(NOW + 7 * 3600);
    expect(await getMeta(db, 'pergamum_fail_streak')).toBe('2');
    expect(await getMeta(db, 'pergamum_fail_since')).toBe(String(NOW));
  });

  it('401 no refresh apaga o token e grava reconnect_required; a próxima execução não chama nada', async () => {
    tokens.save({ refresh: await loginToken(), savedAt: NOW });
    await scenario('pergamum-refresh-denied');
    await loans.maybeRun(NOW);
    expect(tokens.load()).toBeNull();
    expect(entry.value).toBeNull();
    expect(await getMeta(db, 'pergamum_auth_problem')).toBe('reconnect_required');
    expect(await getMeta(db, 'pergamum_auth_since')).toBe(String(NOW));
    expect(await getMeta(db, 'pergamum_fail_streak')).toBeNull();
    const before = mock.state.pergamumRequests.length;
    await loans.maybeRun(NOW + 7 * 3600);
    expect(mock.state.pergamumRequests.length).toBe(before);
  });

  it('duas execuções em paralelo: uma de cada vez, cada refresh com o token gravado pela anterior', async () => {
    tokens.save({ refresh: await loginToken(), savedAt: NOW });
    await setMeta(db, 'pergamum_loans_synced_at', '1'); // velho: as duas querem ler
    await Promise.all([loans.maybeRun(NOW), lock(() => loans.refreshLocked(NOW))]);
    expect(await getMeta(db, 'pergamum_auth_problem')).toBeNull();
    expect(mock.state.pergamumRequests.filter((r) => r.path === '/pergamum/api/login')).toHaveLength(3); // login + 2 refresh
  });

  it('login concorrente com a leitura: o token novo fica e não vira reconnect_required', async () => {
    const old = await loginToken();
    tokens.save({ refresh: old, savedAt: NOW });
    // a leitura segura a trava com o token velho; o login do app grava um token novo logo depois
    let release!: () => void;
    const held = lock(() => new Promise<void>((r) => (release = r)));
    const reading = loans.maybeRun(NOW);
    const stored = loans.storeLoginToken(await loginToken(), NOW, 5000); // o login real roda o token do mock
    release();
    await held;
    await reading;
    expect(await stored).toBe(true);
    // A trava põe em ordem: a leitura usa o token velho (que o login novo já invalidou no Pergamum), recebe 401 e
    // marca o problema; o login grava o token novo depois e limpa o problema.
    expect(tokens.load()).not.toBeNull();
    expect(tokens.load()!.refresh).not.toBe(old);
    expect(await getMeta(db, 'pergamum_auth_problem')).toBeNull();
  });

  it('o login do app espera no máximo o teto pela trava e descarta o token', async () => {
    vi.useFakeTimers();
    try {
      let release!: () => void;
      const held = lock(() => new Promise<void>((r) => (release = r)));
      const stored = loans.storeLoginToken('refresh-novo', NOW, 5000);
      await vi.advanceTimersByTimeAsync(5000);
      expect(await stored).toBe(false);
      release();
      await held;
      await lock(() => Promise.resolve());
      expect(tokens.load()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('withLockTimeout com a trava livre roda na hora e propaga o erro', async () => {
    expect(await withLockTimeout(lock, () => Promise.resolve(1), 10)).toEqual({ ok: true, value: 1 });
    await expect(withLockTimeout(lock, () => Promise.reject(new Error('x')), 10)).rejects.toThrow('x');
  });

  it('"Sair" (forget) apaga o token e as quatro metas', async () => {
    tokens.save({ refresh: 'r', savedAt: NOW });
    for (const k of [
      'pergamum_auth_problem',
      'pergamum_auth_since',
      'pergamum_fail_streak',
      'pergamum_fail_since',
    ])
      await setMeta(db, k, '1');
    await loans.forget();
    expect(tokens.load()).toBeNull();
    for (const k of [
      'pergamum_auth_problem',
      'pergamum_auth_since',
      'pergamum_fail_streak',
      'pergamum_fail_since',
    ])
      expect(await getMeta(db, k)).toBeNull();
  });

  it('lê no máximo a cada 6 h, mais a leitura de depois das 06:30', async () => {
    tokens.save({ refresh: await loginToken(), savedAt: NOW });
    const reads = () =>
      mock.state.pergamumRequests.filter((r) => r.path.endsWith('titulos-pendentes')).length;
    await loans.maybeRun(sp('2026-12-16T20:00:00'));
    expect(reads()).toBe(1);
    await loans.maybeRun(sp('2026-12-17T01:00:00')); // 5 h depois
    expect(reads()).toBe(1);
    await loans.maybeRun(sp('2026-12-17T02:00:00')); // 6 h depois
    expect(reads()).toBe(2);
    await loans.maybeRun(sp('2026-12-17T06:00:00'));
    expect(reads()).toBe(2);
    await loans.maybeRun(sp('2026-12-17T06:31:00')); // antes das 06:30 de hoje → relê
    expect(reads()).toBe(3);
    await loans.maybeRun(sp('2026-12-17T07:00:00'));
    expect(reads()).toBe(3);
  });

  it('sem token não chama nada; exceção inesperada só vira log', async () => {
    await loans.maybeRun(NOW);
    expect(mock.state.pergamumRequests).toEqual([]);
    tokens.save({ refresh: 'r', savedAt: NOW });
    const broken = new PergamumLoans({
      db,
      tokens,
      lock,
      logger: createLogger({
        write: (line: string) => logs.push(JSON.parse(line) as Record<string, unknown>),
      }),
      client: () => {
        throw new TypeError('boom');
      },
    });
    await expect(broken.maybeRun(NOW)).resolves.toBeUndefined();
    expect(logs.find((l) => l.event === 'pergamum_loans_failed')).toMatchObject({ error: 'TypeError' });
    expect(JSON.stringify(logs)).not.toContain('"r"');
  });
});
