// Sequência de antes de cada teste (design.md §10): reset do mock, logout e login via API.
import { afterAll, beforeEach } from 'vitest';
import { APP_URL, close, MOCK_URL } from './ab';

export const TEST_USER = { username: '0000000000', password: 'senha-teste' } as const;

const HEADERS = { Origin: APP_URL, 'X-Faculdoug': '1' };

export async function resetMock(): Promise<Response> {
  return fetch(`${MOCK_URL}/__reset`, { method: 'POST', headers: HEADERS });
}

export async function logoutViaApi(): Promise<Response> {
  return fetch(`${APP_URL}/api/session`, { method: 'DELETE', headers: HEADERS });
}

export async function loginViaApi(): Promise<Response> {
  return fetch(`${APP_URL}/api/session`, {
    method: 'POST',
    headers: { ...HEADERS, 'content-type': 'application/json' },
    body: JSON.stringify(TEST_USER),
  });
}

/** Resultado do último login da fixture, para o spec conferir. */
export const lastFixture: { loginStatus: number | null } = { loginStatus: null };

beforeEach(async () => {
  const reset = await resetMock();
  if (!reset.ok) throw new Error(`POST /__reset respondeu ${reset.status}`);
  const logout = await logoutViaApi();
  if (logout.status !== 204) throw new Error(`DELETE /api/session respondeu ${logout.status}`);
  const login = await loginViaApi();
  lastFixture.loginStatus = login.status;
  if (login.status !== 200) throw new Error(`login via API respondeu ${login.status}`);
});

afterAll(async () => {
  await close().catch(() => undefined);
});
