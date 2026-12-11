// Endereço de retorno do OAuth Web (design §10.3 da change add-multi-user-sessions).
import type { Context } from 'hono';
import type { Config } from '../config';

export const GOOGLE_CALLBACK_PATH = '/api/google/callback';

/** Com o `Host` da origem pública, o retorno é `${publicOrigin}/api/google/callback`; senão `http://${Host}/api/google/callback`. */
export function redirectUriFor(c: Context, config: Pick<Config, 'publicOrigin'>): string {
  const host = c.req.header('host') ?? '';
  if (config.publicOrigin !== null && host === new URL(config.publicOrigin).host) return `${config.publicOrigin}${GOOGLE_CALLBACK_PATH}`;
  return `http://${host}${GOOGLE_CALLBACK_PATH}`;
}
