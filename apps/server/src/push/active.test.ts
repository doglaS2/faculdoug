// Conjunto ativo e fechamento do aluno (design §8.1 e §17 da change add-push-notifications).
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  base64UrlEncode,
  getMeta,
  insertPushEvent,
  insertPushMark,
  pendingPushEvents,
  setPushActive,
  vapidKeysFromJwk,
  type VapidJwk,
} from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startTestServer, type TestServer } from '../../../../packages/core/src/http/test-server';
import { loadConfig, REPO_ROOT } from '../config';
import { deleteStudent } from '../students';
import { createTestApp, type TestApp } from '../test-support/context';
import { upsertSubscription } from './subscriptions';

let pushService: TestServer;
let hold: (() => void) | null;
let dataDir: string;
let t: TestApp;

beforeAll(async () => {
  // O serviço de push responde 410, devagar quando `hold` está armado.
  pushService = await startTestServer((_req, res) => {
    const answer = () => {
      res.writeHead(410);
      res.end();
    };
    if (hold === null) answer();
    else {
      const previous = hold;
      hold = () => {
        previous();
        answer();
      };
    }
  });
});
afterAll(async () => {
  await pushService.close();
});
beforeEach(async () => {
  hold = null;
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-push-active-'));
  const jwk = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' }) as VapidJwk;
  t = await createTestApp({
    config: {
      ...loadConfig({}),
      dataDir,
      webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'),
      publicOrigin: 'https://faculdoug.exemplo.ts.net',
      pushTestOrigin: pushService.base,
    },
    syncRunner: () => Promise.resolve(),
    vapid: await vapidKeysFromJwk(jwk),
  });
});
afterEach(async () => {
  await t.close();
  rmSync(dataDir, { recursive: true, force: true });
});

async function subscribeOnly(userId: string) {
  const jwk = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).publicKey.export({ format: 'jwk' }) as VapidJwk;
  const p256dh = base64UrlEncode(new Uint8Array([4, ...Buffer.from(jwk.x!, 'base64url'), ...Buffer.from(jwk.y!, 'base64url')]));
  await upsertSubscription(t.server.registry, userId, { endpoint: `${pushService.base}/push/ultimo`, p256dh, auth: base64UrlEncode(new Uint8Array(16)), label: 'N' }, 1);
  await t.server.push!.refreshActive(userId);
}

const pendingGrade = (n: number) =>
  insertPushEvent(t.ctx.db, { kind: 'grade', dedupe_key: `g${n}`, data_json: JSON.stringify({ source: 'guri', code: 'X', name: 'Disciplina Fictícia' }), created_at: Math.floor(Date.now() / 1000) });

const within = <T>(p: Promise<T>, ms = 4000) => Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('travou')), ms))]);

describe('conjunto ativo', () => {
  it('exclusão do aluno durante uma rodada com 410 termina sem travar', async () => {
    const { userId } = t.ctx;
    await subscribeOnly(userId);
    await pendingGrade(1);
    hold = () => undefined;
    const round = t.ctx.push!.dispatch();
    await new Promise((r) => setTimeout(r, 100));
    const deleting = deleteStudent(t.server, userId, 'self');
    await new Promise((r) => setTimeout(r, 50));
    hold();
    hold = null;
    await within(Promise.all([round, deleting]));
    expect(t.server.students.peek(userId)).toBeNull();
    // a reavaliação desacoplada roda depois, sem reabrir o contexto
    await new Promise((r) => setTimeout(r, 50));
    expect(t.server.students.peek(userId)).toBeNull();
    expect(t.server.push!.active.has(userId)).toBe(false);
  });

  it('close() não espera a reavaliação pós-rodada; ela não reabre o contexto nem grava na base fechada', async () => {
    const { userId } = t.ctx;
    await subscribeOnly(userId);
    await pendingGrade(1);
    const ctx = t.ctx;
    // Segura o lock do aluno: a reavaliação pós-rodada fica pendente atrás dele, e o fechamento roda com o lock.
    await within(
      t.server.students.withLockIfOpen(userId, async () => {
        await ctx.push!.dispatch(); // 410 no último aparelho: reavaliação disparada e pendente
        await t.server.students.closeLocked(userId);
      }),
    );
    await new Promise((r) => setTimeout(r, 50));
    expect(t.server.students.peek(userId)).toBeNull();
    expect(t.server.push!.active.has(userId)).toBe(false);
    // A próxima abertura reconcilia: push_active vira '0' e some o que estava pendente.
    const reopened = await t.server.students.get(userId);
    expect(await getMeta(reopened.db, 'push_active')).toBe('0');
  });

  it("a abertura reconcilia push_active com o calculado e, com '0', apaga pendentes e marcas cx:/cxs:", async () => {
    const { userId } = t.ctx;
    await setPushActive(t.ctx.db, true);
    await pendingGrade(1);
    await insertPushMark(t.ctx.db, 'cxs:google:auth', 1);
    await insertPushMark(t.ctx.db, 'cx:google:auth:2026-12-16', 1);
    await insertPushMark(t.ctx.db, 'resumo:2026-12-16', 1);
    await t.server.students.withLockIfOpen(userId, () => t.server.students.closeLocked(userId));
    const reopened = await t.server.students.get(userId);
    expect(await getMeta(reopened.db, 'push_active')).toBe('0');
    expect(await pendingPushEvents(reopened.db, 'grade')).toEqual([]);
    expect((await reopened.db.all<{ key: string }>('SELECT key FROM push_marks')).map((r) => r.key)).toEqual(['resumo:2026-12-16']);
  });

  it('ligar o push não reenvia o passado: sem aparelho, nenhum evento fica', async () => {
    expect(await getMeta(t.ctx.db, 'push_active')).not.toBe('1');
    expect(t.server.push!.active.has(t.ctx.userId)).toBe(false);
    await subscribeOnly(t.ctx.userId);
    expect(await getMeta(t.ctx.db, 'push_active')).toBe('1');
    expect(await pendingPushEvents(t.ctx.db, 'grade')).toEqual([]);
  });
});
