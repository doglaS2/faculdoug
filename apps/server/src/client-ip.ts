// IP do cliente para o limite de tentativas (design §8.4 da change add-multi-user-sessions). O `tailscale serve` da VPS
// conecta por loopback e põe o IP de tailnet do cliente em `X-Forwarded-For`.
import type { Context } from 'hono';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export function clientIp(c: Context): string {
  const env = c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined;
  const remote = env?.incoming?.socket?.remoteAddress ?? '127.0.0.1';
  const forwarded = c.req.header('x-forwarded-for');
  if (LOOPBACK.has(remote) && forwarded) {
    const last = forwarded.split(',').at(-1)?.trim();
    if (last) return last;
  }
  return remote;
}
