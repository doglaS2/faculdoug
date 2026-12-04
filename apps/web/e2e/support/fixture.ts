// Sequência de antes de cada teste (design.md §10): reset do mock, logout, login via API e, a partir
// da F1.5, a espera da sincronização ociosa disparada pelo login (com o GURI a partir da Fase 2).
import { afterAll, beforeEach } from 'vitest';
import { ab, APP_URL, close, MOCK_URL } from './ab';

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

/** JSON fictício do cliente OAuth "App para computador" (design §14): só aceito pelo mock. */
export const MOCK_CLIENT_JSON = JSON.stringify({
  installed: { client_id: 'mock-client.apps.googleusercontent.com', client_secret: 'mock-secret', redirect_uris: ['http://localhost'] },
});

interface GoogleStatusBody {
  connected: boolean;
  connecting: boolean;
  connectMode: 'loopback' | 'paste';
  problem: 'reconnect_required' | null;
  lastRun: { startedAt: string; finishedAt: string | null } | null;
  grantedFeatures: string[];
  missingFeatures: string[];
}

export async function getGoogleStatus(): Promise<GoogleStatusBody> {
  const res = await fetch(`${APP_URL}/api/google/status`, { headers: { 'X-Faculdoug': '1' } });
  return (await res.json()) as GoogleStatusBody;
}

async function pollUntil(what: string, check: () => Promise<boolean>, timeoutMs = 30000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`${what} não aconteceu em ${timeoutMs / 1000} s`);
}

/**
 * `POST /api/google/sync` (repete enquanto outra execução roda) e espera terminar a execução que ele iniciou. O
 * `lastRun` tem resolução de segundo: antes do POST, a fixture espera virar o segundo em que a execução anterior
 * começou, e então a execução dela é a primeira com `startedAt` no segundo do POST ou depois (uma por vez).
 */
export async function googleSyncNow(): Promise<void> {
  let postedAt = 0;
  await pollUntil('POST /api/google/sync aceito', async () => {
    const previous = (await getGoogleStatus()).lastRun;
    const second = Math.floor(Date.now() / 1000) * 1000;
    if (previous && Date.parse(previous.startedAt) >= second) await new Promise((r) => setTimeout(r, second + 1000 - Date.now() + 20));
    postedAt = Math.floor(Date.now() / 1000) * 1000;
    const res = await fetch(`${APP_URL}/api/google/sync`, { method: 'POST', headers: HEADERS });
    if (res.status === 202) return true;
    const body = (await res.json()) as { error?: string };
    if (body.error !== 'already_running') throw new Error(`POST /api/google/sync respondeu ${res.status} ${body.error ?? ''}`);
    return false;
  });
  await pollUntil('sincronização Google terminar', async () => {
    const run = (await getGoogleStatus()).lastRun;
    return run !== null && run.finishedAt !== null && Date.parse(run.startedAt) >= postedAt;
  });
}

/**
 * Conecta a conta Google fictícia (design §14): PUT do cliente fictício, POST connect, o agent-browser abre o
 * `authUrl` (o mock redireciona para o loopback), polling até `connected`, depois uma sincronização Google.
 * Devolve o `authUrl` usado.
 */
export async function connectGoogle(): Promise<string> {
  const put = await fetch(`${APP_URL}/api/google/client`, {
    method: 'PUT',
    headers: { ...HEADERS, 'content-type': 'application/json' },
    body: JSON.stringify({ json: MOCK_CLIENT_JSON }),
  });
  if (put.status !== 204) throw new Error(`PUT /api/google/client respondeu ${put.status}`);
  const res = await fetch(`${APP_URL}/api/google/connect`, { method: 'POST', headers: HEADERS });
  if (res.status !== 200) throw new Error(`POST /api/google/connect respondeu ${res.status}`);
  const { authUrl } = (await res.json()) as { authUrl: string };
  await ab(['open', authUrl]);
  await pollUntil('conta Google conectar', async () => {
    const s = await getGoogleStatus();
    // conectada e com a sincronização disparada pelo callback já terminada
    return s.connected && !s.connecting && s.lastRun !== null;
  });
  await googleSyncNow();
  return authUrl;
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
