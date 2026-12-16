// Envio contra um servidor HTTP local (design §5 e §12.1 da change add-push-notifications).
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { base64UrlEncode, vapidKeysFromJwk, type PushMessage, type VapidJwk, type VapidKeys } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startTestServer, type TestServer } from '../../../../packages/core/src/http/test-server';
import type { NodeDb } from '../db-node';
import { openRegistry } from '../registry/db';
import { insertUser } from '../registry/users';
import { createLogger } from '../security';
import { PushSender } from './sender';
import { listSubscriptions, upsertSubscription } from './subscriptions';

const MESSAGE: PushMessage = { kind: 'grade', title: 'Nota nova em Cadeira Fictícia', body: 'Toque para ver.', tag: 'nota-1', url: '/app', actions: [] };

let server: TestServer;
let statusFor: Record<string, number | 'hang' | 'redirect'>;
let keys: VapidKeys;
let dir: string;
let db: NodeDb;
let logs: Record<string, unknown>[];
let gone: string[];
let sender: PushSender;

beforeAll(async () => {
  server = await startTestServer((req, res) => {
    const id = (req.url ?? '').split('/').pop()!;
    const s = statusFor[id] ?? 201;
    if (s === 'hang') return;
    if (s === 'redirect') {
      res.writeHead(302, { location: `${server.base}/push/outro` });
      res.end();
      return;
    }
    res.writeHead(s);
    res.end();
  });
  const jwk = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' }) as VapidJwk;
  keys = await vapidKeysFromJwk(jwk);
});
afterAll(async () => {
  await server.close();
});
beforeEach(async () => {
  statusFor = {};
  server.hits.length = 0;
  dir = mkdtempSync(join(tmpdir(), 'faculdoug-sender-'));
  db = await openRegistry(dir);
  await insertUser(db, { id: 'u1', matricula: '0000000000', now: 1 });
  logs = [];
  gone = [];
  sender = new PushSender({
    registry: db,
    keys,
    subject: 'https://faculdoug.exemplo.ts.net',
    testOrigin: server.base,
    logger: createLogger({ write: (line: string) => logs.push(JSON.parse(line) as Record<string, unknown>) }),
    onGone: (u) => gone.push(u),
    timeoutMs: 300,
  });
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

/** Inscrição com uma chave P-256 real de "navegador" e um endpoint no servidor local. */
function add(name: string) {
  const jwk = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).publicKey.export({ format: 'jwk' }) as VapidJwk;
  const p256dh = base64UrlEncode(new Uint8Array([4, ...Buffer.from(jwk.x!, 'base64url'), ...Buffer.from(jwk.y!, 'base64url')]));
  return upsertSubscription(db, 'u1', { endpoint: `${server.base}/push/${name}`, p256dh, auth: base64UrlEncode(new Uint8Array(16).fill(1)), label: 'Navegador' }, 1);
}

describe('PushSender', () => {
  it('201: grava last_success_at; 410 e 404 apagam; 503 mantém; o log não tem endpoint', async () => {
    await add('ok');
    await add('gone');
    await add('notfound');
    await add('down');
    statusFor = { gone: 410, notfound: 404, down: 503 };
    const result = await sender.send('u1', MESSAGE);
    expect(result).toEqual({ devices: 4, ok: 1, gone: 2 });
    const rows = await listSubscriptions(db, 'u1');
    expect(rows.map((r) => r.endpoint.split('/').pop()).sort()).toEqual(['down', 'ok']);
    expect(rows.find((r) => r.endpoint.endsWith('/ok'))!.last_success_at).not.toBeNull();
    expect(gone).toEqual(['u1']);
    expect(logs.find((l) => l.event === 'push_send_failed')).toEqual(expect.objectContaining({ status: 503, kind: 'grade' }));
    expect(logs.find((l) => l.event === 'push_sent')).toEqual(expect.objectContaining({ kind: 'grade', devices: 4, ok: 1, gone: 2 }));
    const text = JSON.stringify(logs);
    expect(text).not.toContain(server.base);
    expect(text).not.toContain('Cadeira Fictícia');
    expect(text).not.toContain('u1');
    // cabeçalhos do envio
    const hit = server.hits.find((h) => h.url.endsWith('/ok'))!;
    expect(hit.method).toBe('POST');
  });

  it('timeout e redirect não seguido viram falha mantida, sem reenvio', async () => {
    await add('hang');
    await add('redirect');
    statusFor = { hang: 'hang', redirect: 'redirect' };
    expect(await sender.send('u1', MESSAGE)).toEqual({ devices: 2, ok: 0, gone: 0 });
    const statuses = logs.filter((l) => l.event === 'push_send_failed').map((l) => l.status);
    expect(statuses.sort()).toEqual([302, 'timeout']);
    expect(server.hits.filter((h) => h.url.endsWith('/outro'))).toEqual([]);
    expect(server.hits.filter((h) => h.url.endsWith('/hang'))).toHaveLength(1);
    expect(await listSubscriptions(db, 'u1')).toHaveLength(2);
  });

  it('só o aparelho pedido no teste; endpoint fora da lista não recebe', async () => {
    await add('x');
    const target = await add('alvo');
    expect(await sender.send('u1', MESSAGE, { deviceId: target.id })).toEqual({ devices: 1, ok: 1, gone: 0 });
    expect(server.hits.map((h) => h.url)).toEqual(['/push/alvo']);
    const closed = new PushSender({ registry: db, keys, subject: 'https://faculdoug.exemplo.ts.net', testOrigin: null, logger: createLogger({ write: () => undefined }) });
    expect(await closed.send('u1', MESSAGE, { deviceId: target.id })).toEqual({ devices: 1, ok: 0, gone: 0 });
    expect(server.hits).toHaveLength(1);
  });
});
