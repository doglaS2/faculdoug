// Sequência de antes de cada teste (design.md §10 e §17.1 da change add-multi-user-sessions): reset do mock, saída e
// exclusão de todas as contas pelo admin, sem cliente Google, login via API com o cookie do aluno nos dois lados (fixture
// e navegador) e a espera da sincronização ociosa disparada pelo login.
import { afterAll, afterEach, beforeEach, expect } from 'vitest';
import { ab, APP_URL, close, cspViolations, MOCK_URL, watchCsp } from './ab';
import { adminFetch } from './admin';

export const TEST_USER = { username: '0000000000', password: 'senha-teste' } as const;
export const TEST_STUDENT_2 = { username: '0000000001', password: 'senha-teste-2' } as const;

/** Um aluno fictício por curso (design §7.1 e §8.4 da change add-multi-course-curricula). */
export const COURSE_STUDENTS = {
  cc: { username: '0000000011', password: 'senha-teste-cc' },
  civil: { username: '0000000012', password: 'senha-teste-civil' },
  eletrica: { username: '0000000013', password: 'senha-teste-eletrica' },
  mecanica: { username: '0000000014', password: 'senha-teste-mecanica' },
  telecom: { username: '0000000015', password: 'senha-teste-telecom' },
  desconhecido: { username: '0000000016', password: 'senha-teste-outro' },
} as const;

const HEADERS = { Origin: APP_URL, 'X-Faculdoug': '1' };

/** Cookie `faculdoug_session` do aluno atual, usado por `apiFetch`. */
let studentCookie: string | null = null;

export async function resetMock(): Promise<Response> {
  return fetch(`${MOCK_URL}/__reset`, { method: 'POST', headers: HEADERS });
}

/** `fetch` da API do app com `X-Faculdoug`, `Origin` e o cookie do aluno atual. */
export function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${APP_URL}${path}`, {
    ...init,
    headers: {
      ...HEADERS,
      ...(studentCookie !== null ? { cookie: `faculdoug_session=${studentCookie}` } : {}),
      ...(init.headers as Record<string, string> | undefined),
    },
  });
}

async function forgetStudentCookie(): Promise<void> {
  studentCookie = null;
  await ab(['cookies', 'clear']);
}

/** `DELETE /api/session`: apaga a conta do aluno atual. */
export async function logoutViaApi(): Promise<Response> {
  const res = await apiFetch('/api/session', { method: 'DELETE' });
  if (res.status === 204) await forgetStudentCookie();
  return res;
}

/** `POST /api/session/logout`: sai e mantém a conta e os termos. */
export async function signOutViaApi(): Promise<Response> {
  const res = await apiFetch('/api/session/logout', { method: 'POST' });
  if (res.status === 204) await forgetStudentCookie();
  return res;
}

/** Login via API com os termos aceitos; o cookie novo vai para a fixture e para o navegador. */
export async function loginViaApi(user: { username: string; password: string } = TEST_USER): Promise<Response> {
  const res = await fetch(`${APP_URL}/api/session`, {
    method: 'POST',
    headers: { ...HEADERS, 'content-type': 'application/json' },
    body: JSON.stringify({ ...user, acceptTerms: '1' }),
  });
  const set = res.headers.getSetCookie().find((c) => c.startsWith('faculdoug_session='));
  if (set) {
    studentCookie = set.split(';')[0]!.slice('faculdoug_session='.length);
    await ab(['cookies', 'set', 'faculdoug_session', studentCookie, '--url', APP_URL, '--httpOnly']);
  }
  return res;
}

/** Depois de um login pela tela: copia o cookie do navegador para a fixture. */
export async function captureBrowserCookie(): Promise<void> {
  const { cookies } = (await ab(['cookies', 'get'])) as { cookies: { name: string; value: string }[] };
  const found = cookies.find((c) => c.name === 'faculdoug_session');
  if (!found) throw new Error('cookie do navegador ausente');
  studentCookie = found.value;
}

interface SyncStatusBody {
  running: boolean;
  lastRun: { moodle?: unknown; guri?: unknown };
}

export async function getSyncStatus(): Promise<SyncStatusBody> {
  const res = await apiFetch('/api/sync/status');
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
  const res = await apiFetch('/api/sync', { method: 'POST' });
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

/** JSON fictício do cliente OAuth Web (design §17.1 da change add-multi-user-sessions): só aceito pelo mock. */
export const MOCK_CLIENT_JSON = JSON.stringify({
  web: {
    client_id: 'mock-client.apps.googleusercontent.com',
    client_secret: 'mock-secret',
    redirect_uris: ['https://faculdoug.exemplo.ts.net/api/google/callback', 'http://127.0.0.1:4317/api/google/callback'],
  },
});

interface GoogleStatusBody {
  connected: boolean;
  problem: 'reconnect_required' | null;
  lastRun: { startedAt: string; finishedAt: string | null } | null;
  grantedFeatures: string[];
  missingFeatures: string[];
  chatMarkRead: boolean;
}

export async function getGoogleStatus(): Promise<GoogleStatusBody> {
  const res = await apiFetch('/api/google/status');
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
    const res = await apiFetch('/api/google/sync', { method: 'POST' });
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

/** O admin envia o cliente OAuth Web fictício (design §17.1 da change add-multi-user-sessions). */
export async function putMockGoogleClient(): Promise<void> {
  const put = await adminFetch('/api/admin/google/client', {
    method: 'PUT',
    body: JSON.stringify({ json: MOCK_CLIENT_JSON }),
    headers: { 'content-type': 'application/json' },
  });
  if (put.status !== 204) throw new Error(`PUT /api/admin/google/client respondeu ${put.status}`);
}

/**
 * Conecta a conta Google fictícia: o admin envia o cliente, POST connect, o agent-browser abre o `authUrl` (o mock
 * volta para /api/google/callback com o cookie do navegador), polling até `connected` com a sincronização do retorno
 * terminada, depois uma sincronização Google. Devolve o `authUrl` usado.
 */
export async function connectGoogle(): Promise<string> {
  await putMockGoogleClient();
  const res = await apiFetch('/api/google/connect', { method: 'POST' });
  if (res.status !== 200) throw new Error(`POST /api/google/connect respondeu ${res.status}`);
  const { authUrl } = (await res.json()) as { authUrl: string };
  await ab(['open', authUrl]);
  await pollUntil('o navegador voltar do Google', async () => {
    // Sucesso vira toast e o card conectado; erro mostra a caixa de resultado.
    const { result } = (await ab([
      'eval',
      'location.href + " " + !!document.querySelector("[data-google-result], [data-google-state=\\"connected\\"]")',
    ])) as { result: string };
    return result.includes('/app/configuracoes?google=') || result.endsWith(' true');
  });
  await pollUntil('conta Google conectar', async () => {
    const s = await getGoogleStatus();
    return s.connected && s.lastRun !== null;
  });
  await googleSyncNow();
  return authUrl;
}

/** Resultado do último login da fixture, para o spec conferir. */
export const lastFixture: { loginStatus: number | null } = { loginStatus: null };

beforeEach(async () => {
  const reset = await resetMock();
  if (!reset.ok) throw new Error(`POST /__reset respondeu ${reset.status}`);
  const logout = await apiFetch('/api/session', { method: 'DELETE' });
  if (logout.status !== 204 && logout.status !== 401) throw new Error(`DELETE /api/session respondeu ${logout.status}`);
  studentCookie = null;
  // Todo teste começa sem nenhuma conta e sem cliente Google.
  const students = (await (await adminFetch('/api/admin/students')).json()) as { id: string }[];
  for (const s of students) {
    const del = await adminFetch(`/api/admin/students/${s.id}`, { method: 'DELETE' });
    if (del.status !== 204) throw new Error(`DELETE /api/admin/students respondeu ${del.status}`);
  }
  const client = await adminFetch('/api/admin/google/client', { method: 'DELETE' });
  if (client.status !== 204) throw new Error(`DELETE /api/admin/google/client respondeu ${client.status}`);
  await ab(['cookies', 'clear']);
  const login = await loginViaApi();
  lastFixture.loginStatus = login.status;
  if (login.status !== 200) throw new Error(`login via API respondeu ${login.status}`);
  await waitSyncIdle();
  await watchCsp();
});

// Toda a suíte falha em qualquer violação de CSP (change harden-public-surface, design §3.8).
afterEach(async () => {
  expect(await cspViolations()).toEqual([]);
});

afterAll(async () => {
  await close().catch(() => undefined);
});
