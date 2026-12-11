// Admin de teste do E2E (design §17.1 da change add-multi-user-sessions): dados fictícios, criados pelo global-setup.
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { APP_URL } from './ab';

export const E2E_ADMIN = { username: 'e2e-admin', password: 'e2e-admin-senha', totpSecret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP' } as const;

/** Arquivos que o global-setup grava e apaga no teardown. */
export const ADMIN_COOKIE_FILE = join(tmpdir(), 'faculdoug-e2e-admin-cookie');
export const DATA_DIR_FILE = join(tmpdir(), 'faculdoug-e2e-data-dir');

const HEADERS = { Origin: APP_URL, 'X-Faculdoug': '1' };

/** Valor do cookie `faculdoug_admin` do login feito no global-setup. */
export function adminCookie(): string {
  try {
    return readFileSync(ADMIN_COOKIE_FILE, 'utf8').trim();
  } catch {
    throw new Error('cookie de admin ausente');
  }
}

/** Como `apiFetch`, mas com o cookie de admin. */
export function adminFetch(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${APP_URL}${path}`, {
    ...init,
    headers: { ...HEADERS, cookie: `faculdoug_admin=${adminCookie()}`, ...(init.headers as Record<string, string> | undefined) },
  });
}
