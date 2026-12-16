// Teto de custo do push (design §17 da change add-push-notifications): um aluno de banco realista, com o envio trocado
// por um falso sem rede e sem criptografia. Roda no projeto `budget` do vitest, com `--expose-gc`.
import {
  insertPushEvent,
  insertPushMark,
  runMigrations,
  setMeta,
  type DbAdapter,
  type PushPlan,
} from '@faculdoug/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppContext } from '../context';
import { openNodeDb, type NodeDb } from '../db-node';
import { createLogger } from '../security';
import { createSemaphore } from '../semaphore';
import { ServerPush, type OpenContexts } from './active';
import { PushDispatcher } from './dispatcher';

const gc = (globalThis as { gc?: () => void }).gc;
const NOW = Date.parse('2026-12-16T15:00:00-03:00') / 1000;
const DEVICES = 10;
const logger = createLogger({ write: () => undefined });

let db: NodeDb;
let deliveries = 0;
let now = NOW;

/** 300 prazos, 2000 mensagens de Chat, 500 marcas e um sync do Moodle recente. */
async function realisticStudent(target: NodeDb): Promise<void> {
  await runMigrations(target);
  await target.transaction(async (tx) => {
    for (let c = 1; c <= 8; c++) await tx.run("INSERT INTO courses (id, shortname, fullname, view_url, updated_at) VALUES (?, ?, ?, 'u', 0)", [c, `CF${c}`, `Cadeira Fictícia ${c}`]);
    for (let i = 0; i < 300; i++) {
      await tx.run(
        "INSERT INTO deadlines (event_id, course_id, cmid, name, modname, event_type, due_at, overdue, actionable, url, synced_at) VALUES (?, ?, ?, ?, 'assign', 'due', ?, 0, 1, 'u', 0)",
        [i + 1, (i % 8) + 1, 10_000 + i, `Tarefa ${i}`, NOW - 30 * 86400 + i * 3 * 3600],
      );
    }
    await tx.run("INSERT INTO chat_spaces (name, space_type, display_name, first_synced_at) VALUES ('spaces/dm-a', 'DIRECT_MESSAGE', 'Pessoa Fictícia', 0)");
    for (let i = 0; i < 2000; i++) {
      await tx.run("INSERT INTO chat_messages (name, space_name, sender_id, sender_name, text, create_time) VALUES (?, 'spaces/dm-a', 'users/x', 'Pessoa Fictícia', 'texto fictício', ?)", [
        `spaces/dm-a/messages/${i}`,
        NOW - 2000 + i,
      ]);
    }
    for (let i = 0; i < 500; i++) await insertPushMark(tx, `p24:${i}:${i}`, NOW - i * 3600);
    await tx.run("INSERT INTO sync_runs (source, started_at, finished_at, ok) VALUES ('moodle', ?, ?, 1)", [NOW - 1800, NOW - 1700]);
  });
  await setMeta(target, 'push_active', '1');
}

function dispatcher(target: DbAdapter, isActive = () => true): PushDispatcher {
  return new PushDispatcher({
    userId: 'u1',
    db: target,
    logger,
    isActive,
    hasSession: () => true,
    authProblem: () => ({ moodle: null, guri: null }),
    slots: createSemaphore(2),
    presenceAt: () => null,
    send: (plan: PushPlan) => {
      // fake: um "envio" por aparelho, sem rede e sem criptografia
      if (plan.message) deliveries += DEVICES;
      return Promise.resolve();
    },
    now: () => now,
  });
}

/** Rodada com o que uma sincronização típica deixa: uma nota e uma mensagem direta novas. */
async function round(d: PushDispatcher, n: number): Promise<void> {
  now = NOW + n * 300;
  await insertPushEvent(db, { kind: 'grade', dedupe_key: `g${n}`, data_json: JSON.stringify({ source: 'guri', code: `X${n}`, name: 'Disciplina Fictícia' }), created_at: now });
  await insertPushEvent(db, {
    kind: 'chat_dm',
    dedupe_key: `d${n}`,
    data_json: JSON.stringify({ space: 'dm-a', sender: 'Pessoa Fictícia', count: 1, lastCreateTime: now, lastMessage: 'spaces/dm-a/messages/1999' }),
    created_at: now,
  });
  await d.dispatch();
}

const cpuMs = () => {
  const u = process.cpuUsage();
  return (u.user + u.system) / 1000;
};

beforeAll(async () => {
  db = openNodeDb(':memory:');
  await realisticStudent(db);
});
afterAll(() => {
  db.close();
});

describe('custo do push (§17)', () => {
  it('mediana de CPU por rodada dentro de 50 ms (3 de aquecimento, 20 medidas)', async () => {
    const d = dispatcher(db);
    for (let i = 0; i < 3; i++) await round(d, i);
    const samples: number[] = [];
    const batchStart = cpuMs();
    for (let i = 3; i < 23; i++) {
      const before = cpuMs();
      await round(d, i);
      samples.push(cpuMs() - before);
    }
    // O relógio de CPU do Windows tem passo de ~15 ms: a média do lote completa a mediana.
    const mean = (cpuMs() - batchStart) / 20;
    samples.sort((a, b) => a - b);
    const median = (samples[9]! + samples[10]!) / 2;
    console.log(`push budget: CPU por rodada, mediana = ${median.toFixed(2)} ms, média do lote = ${mean.toFixed(2)} ms`);
    expect(deliveries).toBeGreaterThan(0);
    expect(median).toBeLessThanOrEqual(50);
    expect(mean).toBeLessThanOrEqual(50);
  });

  it('o heap cresce no máximo 5 MB em 100 rodadas', async () => {
    expect(gc, 'rode no projeto budget (--expose-gc)').toBeTypeOf('function');
    const d = dispatcher(db);
    gc!();
    const before = process.memoryUsage().heapUsed;
    for (let i = 100; i < 200; i++) await round(d, i);
    gc!();
    const growth = (process.memoryUsage().heapUsed - before) / (1024 * 1024);
    console.log(`push budget: crescimento do heap em 100 rodadas = ${growth.toFixed(2)} MB`);
    expect(growth).toBeLessThanOrEqual(5);
  });

  it('aluno fora do conjunto ativo: a rodada não toca a base', async () => {
    let calls = 0;
    const spy: DbAdapter = {
      all: (...a) => (calls++, db.all(...a)),
      get: (...a) => (calls++, db.get(...a)),
      run: (...a) => (calls++, db.run(...a)),
      transaction: (fn) => (calls++, db.transaction(fn)),
    };
    await dispatcher(spy, () => false).dispatch();
    expect(calls).toBe(0);
  });

  it('relógio: com 200 alunos abertos e 10 ativos, só os 10 rodam e só os bancos deles são lidos', async () => {
    const dispatched: string[] = [];
    const peeked: string[] = [];
    const contexts = new Map<string, AppContext>();
    for (let i = 0; i < 200; i++) {
      const userId = `u${i}`;
      contexts.set(userId, { userId, push: { dispatch: () => (dispatched.push(userId), Promise.resolve()) } } as unknown as AppContext);
    }
    const open: OpenContexts = {
      peek: (userId) => (peeked.push(userId), contexts.get(userId) ?? null),
      withLockIfOpen: (userId, fn) => fn(contexts.get(userId) ?? null),
    };
    const push = new ServerPush({
      registry: db,
      keys: { privateKey: undefined as never, publicKey: 'k' },
      subject: 'https://faculdoug.exemplo.ts.net',
      testOrigin: null,
      logger,
      contexts: () => open,
    });
    for (let i = 0; i < 10; i++) push.active.add(`u${i * 20}`);
    await push.tick();
    expect(dispatched.sort()).toEqual([...push.active].sort());
    expect(peeked).toHaveLength(10);
  });
});
