// IP do cliente para o limite de tentativas (design §8.4 da change add-multi-user-sessions e §4.1 da change
// harden-pentest-findings). `X-Forwarded-For` só vale com proxies confiáveis declarados em `FACULDOUG_TRUSTED_PROXY_HOPS`.
import { isIP } from 'node:net';
import type { Context } from 'hono';

/**
 * IP do cliente para os limites (design §4.1 da change harden-pentest-findings). Com `trustedProxyHops = 0`, só o
 * endereço da conexão. Com N > 0, a N-ésima entrada de `X-Forwarded-For` contada do fim: cada proxy confiável
 * acrescenta (ou, como o `tailscale serve`, sobrescreve com) o endereço de quem falou com ele. Entrada ausente ou que
 * não é IP cai no endereço da conexão.
 */
export function clientIp(c: Context, trustedProxyHops: number): string {
  const env = c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined;
  const remote = env?.incoming?.socket?.remoteAddress ?? '127.0.0.1';
  if (trustedProxyHops === 0) return remote;
  const entries = (c.req.header('x-forwarded-for') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '');
  const candidate = entries.at(-trustedProxyHops);
  return candidate !== undefined && isIP(candidate) !== 0 ? candidate : remote;
}
