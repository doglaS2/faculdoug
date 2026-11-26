// Sequência de antes de cada teste (design.md §10): reset do mock, logout, login via API e, a partir
// da F1.5, a espera da sincronização ociosa disparada pelo login (com o GURI a partir da Fase 2).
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

interface SyncStatusBody {
  running: boolean;
  lastRun: { moodle?: unknown; guri?: unknown };
}

export async function getSyncStatus(): Promise<SyncStatusBody> {
  const res = await fetch(`${APP_URL}/api/sync/status`, { headers: { 'X-Faculdoug': '1' } });
  return (await res.json()) as SyncStatusBody;
}

/** Polling de `GET /api/sync/status` (250 ms, até 30 s) até `running = false` e `lastRun.moodle` e `lastRun.guri` presentes (Fase 2). */
export async function waitSyncIdle(timeoutMs = 30000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const s = await getSyncStatus();
    if (!s.running && s.lastRun.moodle !== undefined && s.lastRun.guri !== undefined) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('a sincronização não ficou ociosa em 30 s');
}

/** `POST /api/sync` manual (o E2E roda com intervalo mínimo 0) e espera terminar. */
export async function syncNow(): Promise<void> {
  const res = await fetch(`${APP_URL}/api/sync`, { method: 'POST', headers: HEADERS });
  if (res.status !== 202) throw new Error(`POST /api/sync respondeu ${res.status}`);
  await new Promise((r) => setTimeout(r, 100));
  await waitSyncIdle();
}

/** `POST /__scenario` no mock. */
export async function mockScenario(name: string): Promise<void> {
  const res = await fetch(`${MOCK_URL}/__scenario`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error(`POST /__scenario ${name} respondeu ${res.status}`);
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
  await waitSyncIdle();
});

afterAll(async () => {
  await close().catch(() => undefined);
});
