// Teto do corpo e prazo para o corpo chegar (design §5.1 da change harden-pentest-findings).
import type { Server } from 'node:http';
import { connect, type AddressInfo, type Socket } from 'node:net';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { afterEach, describe, expect, it } from 'vitest';
import { JSON_BODY_LIMIT, releaseBodyDeadline, requestGuard } from './request-guard';

function guarded(bodyDeadlineMs = 30_000): Hono {
  const app = new Hono();
  app.use('*', requestGuard({ jsonBodyLimit: JSON_BODY_LIMIT, bodyDeadlineMs }));
  app.post('/api/chat/spaces/:id/attachments', async (c) => {
    releaseBodyDeadline(c);
    await c.req.text();
    return c.text('ok');
  });
  app.all('*', async (c) => {
    await c.req.text();
    return c.text('ok');
  });
  return app;
}

const BIG = String(JSON_BODY_LIMIT + 1);

describe('requestGuard com app.request', () => {
  it.each([
    ['POST', '/api/notes'],
    ['POST', '/api/session'],
    ['PUT', '/api/links'],
  ])('%s %s com Content-Length 262145 dá 413 body_too_large e connection: close', async (method, path) => {
    const res = await guarded().request(path, { method, headers: { 'content-length': BIG, 'content-type': 'application/json' } });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: 'body_too_large' });
    expect(res.headers.get('connection')).toBe('close');
  });

  it('transfer-encoding chunked sem Content-Length dá 411', async () => {
    const res = await guarded().request('/api/notes', { method: 'POST', headers: { 'transfer-encoding': 'chunked' } });
    expect(res.status).toBe(411);
    expect(await res.json()).toEqual({ error: 'length_required' });
    expect(res.headers.get('connection')).toBe('close');
  });

  it.each([
    ['/api/assignments/12/submission', 'application/octet-stream'],
    ['/api/mail/send', 'multipart/form-data; boundary=x'],
    ['/api/chat/spaces/abc/attachments', 'application/octet-stream'],
  ])('a rota de upload %s com Content-Length acima de 256 KiB passa pelo guard', async (path, type) => {
    const res = await guarded().request(path, { method: 'POST', headers: { 'content-length': BIG, 'content-type': type } });
    expect(res.status).toBe(200);
  });

  it('POST /api/mail/send com JSON acima de 256 KiB dá 413', async () => {
    const res = await guarded().request('/api/mail/send', { method: 'POST', headers: { 'content-length': BIG, 'content-type': 'application/json' } });
    expect(res.status).toBe(413);
  });
});

describe('requestGuard com servidor real', () => {
  let server: Server | null = null;
  const sockets: Socket[] = [];

  afterEach(async () => {
    for (const s of sockets.splice(0)) s.destroy();
    if (server) await new Promise<void>((r) => server!.close(() => r()));
    server = null;
  });

  async function listen(): Promise<number> {
    return new Promise((resolve) => {
      server = serve({ fetch: guarded(200).fetch, hostname: '127.0.0.1', port: 0 }, (info: AddressInfo) => resolve(info.port)) as Server;
    });
  }

  function open(port: number, path: string): { socket: Socket; closed: Promise<number>; data: () => string } {
    const started = Date.now();
    let received = '';
    const socket = connect(port, '127.0.0.1');
    sockets.push(socket);
    socket.on('data', (d) => (received += d.toString('utf8')));
    socket.on('error', () => undefined);
    socket.write(`POST ${path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nContent-Type: application/octet-stream\r\nContent-Length: 1000\r\n\r\n`);
    const closed = new Promise<number>((r) => socket.once('close', () => r(Date.now() - started)));
    return { socket, closed, data: () => received };
  }

  it('um socket que manda só o cabeçalho com Content-Length: 1000 é fechado em menos de 2 s', async () => {
    const port = await listen();
    const { closed } = open(port, '/api/notes');
    expect(await closed).toBeLessThan(2000);
  });

  it('um socket que manda o corpo em 50 ms recebe a resposta', async () => {
    const port = await listen();
    const { socket, data } = open(port, '/api/notes');
    await new Promise((r) => setTimeout(r, 50));
    socket.write('x'.repeat(1000));
    await new Promise((r) => setTimeout(r, 300));
    expect(data()).toMatch(/^HTTP\/1\.1 200/);
  });

  it('numa rota de upload, depois de releaseBodyDeadline, o socket sobrevive a 500 ms parado', async () => {
    const port = await listen();
    const { socket } = open(port, '/api/chat/spaces/abc/attachments');
    await new Promise((r) => setTimeout(r, 500));
    expect(socket.destroyed).toBe(false);
    expect(socket.readyState).toBe('open');
  });
});
