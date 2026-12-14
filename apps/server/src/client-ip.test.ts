// IP do cliente com saltos de proxy confiáveis (design §4.1 da change harden-pentest-findings).
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { clientIp } from './client-ip';

const REMOTE = '203.0.113.50';

async function ipFor(hops: number, xff?: string): Promise<string> {
  const app = new Hono().get('/', (c) => c.text(clientIp(c, hops)));
  const res = await app.request('/', { headers: xff === undefined ? {} : { 'x-forwarded-for': xff } }, { incoming: { socket: { remoteAddress: REMOTE } } });
  return res.text();
}

describe('clientIp', () => {
  it('0 saltos ignora o X-Forwarded-For', async () => {
    expect(await ipFor(0, '203.0.113.7, 100.64.0.7')).toBe(REMOTE);
  });

  it('1 salto com "a, b" dá b', async () => {
    expect(await ipFor(1, '203.0.113.7, 100.64.0.7')).toBe('100.64.0.7');
  });

  it('2 saltos com "a, b" dá a', async () => {
    expect(await ipFor(2, '203.0.113.7, 100.64.0.7')).toBe('203.0.113.7');
  });

  it('2 saltos com uma entrada só dá o endereço da conexão', async () => {
    expect(await ipFor(2, '100.64.0.7')).toBe(REMOTE);
  });

  it('entrada que não é IP dá o endereço da conexão', async () => {
    expect(await ipFor(1, '203.0.113.7, nao-e-ip')).toBe(REMOTE);
  });
});
