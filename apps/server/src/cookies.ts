// Cookies de sessão do app (design §8.1 da change add-multi-user-sessions).
import type { Context } from 'hono';
import { getCookie } from 'hono/cookie';
import type { Config } from './config';

export const STUDENT_COOKIE = 'faculdoug_session';
export const ADMIN_COOKIE = 'faculdoug_admin';

/**
 * `<name>=<token>; Path=/; HttpOnly; SameSite=Lax; Max-Age=<n>`, com `; Secure` quando a requisição chega pelo host de
 * `publicOrigin`. Para expirar: valor vazio e `Max-Age=0`.
 */
export function cookieHeader(c: Context, name: string, token: string, maxAgeSeconds: number, config: Pick<Config, 'publicOrigin'>): string {
  const secure = config.publicOrigin !== null && c.req.header('host') === new URL(config.publicOrigin).host;
  return `${name}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
}

export function readCookie(c: Context, name: string): string | null {
  return getCookie(c, name) ?? null;
}
