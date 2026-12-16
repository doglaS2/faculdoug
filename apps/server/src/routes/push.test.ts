// Rotas de push do aluno (design §9.3 da change add-push-notifications), com um serviço de push local.
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { base64UrlEncode, DEFAULT_PUSH_PREFS, getMeta, vapidKeysFromJwk, type VapidJwk } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startTestServer, type TestServer } from '../../../../packages/core/src/http/test-server';
import { loadConfig, REPO_ROOT } from '../config';
import { listSubscriptions } from '../push/subscriptions';
import { deleteStudent } from '../students';
import { createTestApp, type TestApp } from '../test-support/context';

const ORIGIN = 'http://127.0.0.1:4317';
const API = { 'X-Faculdoug': '1', Host: '127.0.0.1:4317' };
const MUT = { ...API, Origin: ORIGIN, 'content-type': 'application/json' };

let pushService: TestServer;
let status: Record<string, number>;
let dataDir: string;
let t: TestApp;

beforeAll(async () => {
  pushService = await startTestServer((req, res) => {
    res.writeHead(status[(req.url ?? '').split('/').pop()!] ?? 201);
    res.end();
  });
});
afterAll(async () => {
  await pushService.close();
});

async function build(withKey = true) {
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-push-routes-'));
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
    vapid: withKey ? await vapidKeysFromJwk(jwk) : null,
  });
}

beforeEach(() => {
  status = {};
  pushService.hits.length = 0;
});
afterEach(async () => {
  await t.close();
  rmSync(dataDir, { recursive: true, force: true });
});

function browserKeys() {
  const jwk = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).publicKey.export({ format: 'jwk' }) as VapidJwk;
  return {
    p256dh: base64UrlEncode(new Uint8Array([4, ...Buffer.from(jwk.x!, 'base64url'), ...Buffer.from(jwk.y!, 'base64url')])),
    auth: base64UrlEncode(new Uint8Array(16).fill(2)),
  };
}

const req = (path: string, init: RequestInit = {}, cookie?: string) =>
  t.app.request(`${ORIGIN}${path}`, { ...init, headers: { ...(init.method && init.method !== 'GET' ? MUT : API), ...(cookie ? { cookie: `faculdoug_session=${cookie}` } : {}) } });
const subscribe = (name: string, cookie?: string, endpoint = `${pushService.base}/push/${name}`) =>
  req('/api/push/subscriptions', { method: 'POST', body: JSON.stringify({ endpoint, keys: browserKeys(), label: 'Windows · Chrome' }) }, cookie);
const settings = async (cookie?: string) => (await (await req('/api/push/settings', {}, cookie)).json()) as { prefs: unknown; devices: { id: string; label: string }[] };

describe('push desligado no servidor', () => {
  it('config diz enabled false e a inscrição responde 503 push_disabled', async () => {
    await build(false);
    expect(await (await req('/api/push/config')).json()).toEqual({ enabled: false, publicKey: null });
    const res = await subscribe('a');
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'push_disabled' });
    expect((await req('/api/push/test', { method: 'POST', body: JSON.stringify({ id: 'a'.repeat(64) }) })).status).toBe(503);
  });
});

describe('rotas de push', () => {
  beforeEach(async () => {
    await build();
  });

  it('corpo acima de 4 KiB: 413 payload_too_large nas três rotas que leem corpo, sem gravar nada', async () => {
    const big = JSON.stringify({ pad: 'x'.repeat(5000) });
    for (const [method, path] of [['PUT', '/api/push/settings'], ['POST', '/api/push/subscriptions'], ['POST', '/api/push/test']] as const) {
      const res = await t.app.request(`${ORIGIN}${path}`, { method, headers: { ...MUT, 'content-length': String(big.length) }, body: big });
      expect(res.status, path).toBe(413);
      expect(await res.json()).toEqual({ error: 'payload_too_large' });
    }
    expect(await t.ctx.pushSubscriptions.list()).toEqual([]);
  });

  it('config devolve a chave pública; inscrever, listar e reinscrever', async () => {
    const config = (await (await req('/api/push/config')).json()) as { enabled: boolean; publicKey: string };
    expect(config.enabled).toBe(true);
    expect(config.publicKey).toBe(t.server.vapid!.publicKey);
    const first = await subscribe('a');
    expect(first.status).toBe(201);
    const { id } = (await first.json()) as { id: string };
    expect((await subscribe('a')).status).toBe(200);
    expect((await settings()).devices).toEqual([{ id, label: 'Windows · Chrome', createdAt: expect.any(Number) as unknown, lastSuccessAt: null }]);
    expect(t.server.push!.active.has(t.ctx.userId)).toBe(true);
    expect(await getMeta(t.ctx.db, 'push_active')).toBe('1');
  });

  it('endpoint fora da lista: 400 invalid_endpoint e nada gravado; chave errada: 400 invalid_keys', async () => {
    const res = await subscribe('x', undefined, 'https://fcm.googleapis.com.exemplo.org/x');
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_endpoint' });
    const bad = await req('/api/push/subscriptions', {
      method: 'POST',
      body: JSON.stringify({ endpoint: `${pushService.base}/push/b`, keys: { p256dh: 'abc', auth: 'def' }, label: 'N' }),
    });
    expect(await bad.json()).toEqual({ error: 'invalid_keys' });
    expect(await listSubscriptions(t.server.registry, t.ctx.userId)).toEqual([]);
  });

  it('preferências: padrão, grava, e start igual a end dá 400 sem mudar nada', async () => {
    expect((await settings()).prefs).toEqual(DEFAULT_PUSH_PREFS);
    const prefs = { ...DEFAULT_PUSH_PREFS, types: { ...DEFAULT_PUSH_PREFS.types, grade: false }, quiet: { enabled: true, start: '23:00', end: '06:00' } };
    const put = await req('/api/push/settings', { method: 'PUT', body: JSON.stringify(prefs) });
    expect(put.status).toBe(200);
    expect((await settings()).prefs).toEqual(prefs);
    const invalid = await req('/api/push/settings', { method: 'PUT', body: JSON.stringify({ ...prefs, quiet: { enabled: true, start: '22:00', end: '22:00' } }) });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({ error: 'invalid_prefs' });
    expect((await settings()).prefs).toEqual(prefs);
  });

  it('tudo desligado tira o aluno do conjunto ativo', async () => {
    await subscribe('a');
    const off = { ...DEFAULT_PUSH_PREFS, types: Object.fromEntries(Object.keys(DEFAULT_PUSH_PREFS.types).map((k) => [k, false])) };
    await req('/api/push/settings', { method: 'PUT', body: JSON.stringify(off) });
    expect(t.server.push!.active.has(t.ctx.userId)).toBe(false);
    expect(await getMeta(t.ctx.db, 'push_active')).toBe('0');
  });

  it('enviar teste: só para o aparelho, TTL 60; segundo em menos de 30 s: 429 too_soon', async () => {
    const { id } = (await (await subscribe('a')).json()) as { id: string };
    await subscribe('b');
    const res = await req('/api/push/test', { method: 'POST', body: JSON.stringify({ id }) });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ delivered: true });
    expect(pushService.hits.map((h) => h.url)).toEqual(['/push/a']);
    const again = await req('/api/push/test', { method: 'POST', body: JSON.stringify({ id }) });
    expect(again.status).toBe(429);
    expect(await again.json()).toEqual({ error: 'too_soon' });
  });

  it('teste num aparelho que o serviço diz 410: o aparelho some', async () => {
    const { id } = (await (await subscribe('morto')).json()) as { id: string };
    status = { morto: 410 };
    expect(await (await req('/api/push/test', { method: 'POST', body: JSON.stringify({ id }) })).json()).toEqual({ delivered: false });
    expect((await settings()).devices).toEqual([]);
    expect(t.server.push!.active.has(t.ctx.userId)).toBe(false);
  });

  it('isolamento: A não lista, não testa nem apaga o aparelho de B', async () => {
    const b = await t.addStudent('0000000001');
    const { id } = (await (await subscribe('do-b', b.cookie)).json()) as { id: string };
    expect((await settings()).devices).toEqual([]);
    expect((await req(`/api/push/subscriptions/${id}`, { method: 'DELETE' })).status).toBe(404);
    expect((await req('/api/push/test', { method: 'POST', body: JSON.stringify({ id }) })).status).toBe(404);
    expect((await settings(b.cookie)).devices.map((d) => d.id)).toEqual([id]);
    expect((await req(`/api/push/subscriptions/${id}`, { method: 'DELETE' }, b.cookie)).status).toBe(204);
  });

  it('aparelho compartilhado: B inscreve o endpoint de A e A perde o aparelho', async () => {
    await subscribe('compartilhado');
    const b = await t.addStudent('0000000001');
    expect((await subscribe('compartilhado', b.cookie)).status).toBe(201);
    expect((await settings()).devices).toEqual([]);
    expect(t.server.push!.active.has(t.ctx.userId)).toBe(false);
  });

  it('presença só com o aluno ativo', async () => {
    expect((await req('/api/push/presence', { method: 'POST' })).status).toBe(204);
    expect(t.server.push!.presence.at(t.ctx.userId)).toBeNull();
    await subscribe('a');
    await req('/api/push/presence', { method: 'POST' });
    expect(t.server.push!.presence.at(t.ctx.userId)).not.toBeNull();
  });

  it('"Sair de todos os aparelhos" apaga as três inscrições', async () => {
    for (const n of ['a', 'b', 'c']) await subscribe(n);
    expect((await req('/api/session/logout-all', { method: 'POST' })).status).toBe(204);
    expect(await listSubscriptions(t.server.registry, t.ctx.userId)).toEqual([]);
    expect(t.server.push!.active.has(t.ctx.userId)).toBe(false);
  });

  it('excluir a conta apaga as inscrições em cascata', async () => {
    await subscribe('a');
    const userId = t.ctx.userId;
    await deleteStudent(t.server, userId, 'self');
    expect(await listSubscriptions(t.server.registry, userId)).toEqual([]);
  });
});
