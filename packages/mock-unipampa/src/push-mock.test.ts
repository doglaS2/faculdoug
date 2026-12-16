// Serviço de push fictício (design §12.2 da change add-push-notifications).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from './server';

let mock: RunningMock;
beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
});

const push = (id: string) =>
  fetch(`${mock.url}/push/${id}`, {
    method: 'POST',
    headers: { TTL: '60', Urgency: 'high', Topic: 'abc', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream' },
    body: new Uint8Array([1, 2, 3, 4, 5]),
  });

describe('push fictício', () => {
  it('POST /push/:id grava os cabeçalhos e o tamanho, nunca o corpo, e responde 201', async () => {
    expect((await push('e2e-1')).status).toBe(201);
    const list = (await (await fetch(`${mock.url}/__push`)).json()) as unknown[];
    expect(list).toEqual([{ id: 'e2e-1', ttl: '60', urgency: 'high', topic: 'abc', encoding: 'aes128gcm', length: 5 }]);
    expect(JSON.stringify(mock.state.push)).not.toContain('[1,2,3');
  });

  it('push-gone responde 410; DELETE /__push limpa', async () => {
    await fetch(`${mock.url}/__scenario`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'push-gone' }) });
    expect((await push('e2e-1')).status).toBe(410);
    expect((await fetch(`${mock.url}/__push`, { method: 'DELETE' })).status).toBe(204);
    expect(await (await fetch(`${mock.url}/__push`)).json()).toEqual([]);
  });
});
