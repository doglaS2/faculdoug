// Despachante (design §8 e §12.1 da change add-push-notifications) com o envio trocado por um falso.
import {
  DEFAULT_PUSH_PREFS,
  insertPushEvent,
  pendingPushEvents,
  runMigrations,
  setMeta,
  setPushPrefs,
  type DbAdapter,
  type PushPlan,
  type PushPrefs,
} from '@faculdoug/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../db-node';
import { createLogger } from '../security';
import { createSemaphore, type Semaphore } from '../semaphore';
import { PushDispatcher, type PushDispatcherOptions } from './dispatcher';

const sp = (local: string) => Date.parse(`${local}-03:00`) / 1000;
let db: NodeDb;
let sent: PushPlan[];
let presence: number | null;
let active: boolean;

beforeEach(async () => {
  db = openNodeDb(':memory:');
  await runMigrations(db);
  sent = [];
  presence = null;
  active = true;
});
afterEach(() => {
  db.close();
});

function dispatcher(now: number, over: Partial<PushDispatcherOptions> = {}): PushDispatcher {
  return new PushDispatcher({
    userId: 'u1',
    db,
    logger: createLogger({ write: () => undefined }),
    isActive: () => active,
    hasSession: () => true,
    authProblem: () => ({ moodle: null, guri: null }),
    slots: createSemaphore(2),
    presenceAt: () => presence,
    send: (plan) => {
      sent.push(plan);
      return Promise.resolve();
    },
    now: () => now,
    ...over,
  });
}

const grade = (n: number, at: number) =>
  insertPushEvent(db, { kind: 'grade', dedupe_key: `g${n}`, data_json: JSON.stringify({ source: 'guri', code: `X${n}`, name: `Disciplina ${n}` }), created_at: at });

describe('PushDispatcher', () => {
  it('fora do conjunto ativo não toca a base', async () => {
    active = false;
    let calls = 0;
    const spy = new Proxy(db, {
      get(target, prop, receiver) {
        const v = Reflect.get(target, prop, receiver) as unknown;
        if (typeof v === 'function') return (...args: unknown[]) => (calls++, (v as (...a: unknown[]) => unknown).apply(target, args));
        return v;
      },
    }) as DbAdapter;
    await dispatcher(sp('2026-12-16T15:00:00'), { db: spy }).dispatch();
    expect(calls).toBe(0);
  });

  it('noite com silêncio: nada às 23:01; às 07:00 sai "2 notas novas"', async () => {
    const prefs: PushPrefs = { ...DEFAULT_PUSH_PREFS, quiet: { enabled: true, start: '22:00', end: '07:00' } };
    await setPushPrefs(db, prefs);
    await grade(1, sp('2026-12-16T23:00:00'));
    await grade(2, sp('2026-12-16T23:00:00'));
    await dispatcher(sp('2026-12-16T23:01:00')).dispatch();
    expect(sent).toEqual([]);
    await dispatcher(sp('2026-12-17T07:00:00')).dispatch();
    expect(sent.map((p) => p.message!.title)).toEqual(['2 notas novas']);
  });

  it('tipo desligado: evento tratado sem envio', async () => {
    await setPushPrefs(db, { ...DEFAULT_PUSH_PREFS, types: { ...DEFAULT_PUSH_PREFS.types, grade: false } });
    await grade(1, sp('2026-12-16T15:00:00'));
    await dispatcher(sp('2026-12-16T15:00:00')).dispatch();
    expect(sent).toEqual([]);
    expect(await pendingPushEvents(db, 'grade')).toEqual([]);
  });

  it('app aberto e visível há 20 s: a mensagem direta não sai e fica tratada', async () => {
    const now = sp('2026-12-16T15:00:00');
    await db.run("INSERT INTO chat_spaces (name, space_type, display_name, first_synced_at) VALUES ('spaces/dm-a', 'DIRECT_MESSAGE', 'Pessoa A', 0)");
    await insertPushEvent(db, {
      kind: 'chat_dm',
      dedupe_key: 'dm:1',
      data_json: JSON.stringify({ space: 'dm-a', sender: 'Pessoa A', count: 1, lastCreateTime: now - 30, lastMessage: 'm' }),
      created_at: now - 30,
    });
    presence = now - 20;
    await dispatcher(now).dispatch();
    expect(sent).toEqual([]);
    expect(await pendingPushEvents(db, 'chat_dm')).toEqual([]);
  });

  it('um aviso por tipo, na ordem; cinco atividades novas viram uma mensagem', async () => {
    const now = sp('2026-12-16T15:00:00');
    await setMeta(db, 'google_auth_problem', 'reconnect_required');
    await grade(1, now);
    for (let i = 1; i <= 5; i++) {
      await insertPushEvent(db, { kind: 'new_activity', dedupe_key: `n${i}`, data_json: JSON.stringify({ cmid: i, courseId: 1, name: `T${i}`, modname: 'assign' }), created_at: now });
    }
    await dispatcher(now).dispatch();
    expect(sent.map((p) => p.message!.kind)).toEqual(['connection', 'new_activity', 'grade']);
    expect(sent[1]!.message!.title).toBe('5 atividades novas');
  });

  it('chamada durante uma rodada é descartada; close() espera a rodada e fecha', async () => {
    const now = sp('2026-12-16T15:00:00');
    await grade(1, now);
    let release!: () => void;
    const slow = dispatcher(now, {
      send: (plan) => {
        sent.push(plan);
        return new Promise<void>((r) => (release = r));
      },
    });
    const first = slow.dispatch();
    await new Promise((r) => setTimeout(r, 20));
    await slow.dispatch(); // descartada, resolve na hora
    let closed = false;
    const closing = slow.close().then(() => (closed = true));
    await new Promise((r) => setTimeout(r, 20));
    expect(closed).toBe(false);
    release();
    await Promise.all([first, closing]);
    expect(closed).toBe(true);
    expect(sent).toHaveLength(1);
    await grade(2, now);
    await slow.dispatch();
    expect(sent).toHaveLength(1);
  });

  it('erro no envio só vira log; a rodada termina', async () => {
    const now = sp('2026-12-16T15:00:00');
    await grade(1, now);
    await dispatcher(now, { send: () => Promise.reject(new Error('rede')) }).dispatch();
    expect(await pendingPushEvents(db, 'grade')).toEqual([]);
  });

  it('no máximo 2 rodadas ao mesmo tempo no servidor', async () => {
    const now = sp('2026-12-16T15:00:00');
    const slots: Semaphore = createSemaphore(2);
    let running = 0;
    let peak = 0;
    const dbs: NodeDb[] = [];
    const runs: Promise<void>[] = [];
    for (let i = 0; i < 5; i++) {
      const own = openNodeDb(':memory:');
      dbs.push(own);
      await runMigrations(own);
      await insertPushEvent(own, { kind: 'grade', dedupe_key: 'g', data_json: JSON.stringify({ source: 'guri', code: 'X', name: 'D' }), created_at: now });
      runs.push(
        dispatcher(now, {
          db: own,
          slots,
          send: async () => {
            running++;
            peak = Math.max(peak, running);
            await new Promise((r) => setTimeout(r, 30));
            running--;
          },
        }).dispatch(),
      );
    }
    await Promise.all(runs);
    for (const d of dbs) d.close();
    expect(peak).toBe(2);
  });

  it('afterRound roda depois do corpo, fora do que close() espera', async () => {
    const order: string[] = [];
    const d = dispatcher(sp('2026-12-16T15:00:00'), { afterRound: () => order.push('after') });
    await d.dispatch();
    order.push('done');
    expect(order).toEqual(['after', 'done']);
  });
});
