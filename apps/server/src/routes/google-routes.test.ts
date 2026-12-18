// Rotas da conta Google do aluno (design §5 e §10 da change add-google-workspace-integration) com o cliente OAuth Web
// global e o retorno GET /api/google/callback (design §10 e §16.3 da change add-multi-user-sessions), contra o mock.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { getMeta, type GoogleStatus } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../../packages/mock-unipampa/src/server';
import { loadConfig, REPO_ROOT, type Config } from '../config';
import type { AppContext } from '../context';
import { createLogger } from '../security';
import { createTestApp, type TestApp } from '../test-support/context';

const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}` };
const MUT = { ...API, Origin: ORIGIN, 'content-type': 'application/json' };
const SECRET = 'mock-secret-que-nao-pode-vazar';
const CLIENT = { clientId: 'mock-client.apps.googleusercontent.com', clientSecret: SECRET };
const SETTINGS = '/app/configuracoes';

let mock: RunningMock;
let dataDir: string;
let ctx: AppContext;
let t: TestApp;
let logs: string[];

function config(over: Partial<Config> = {}): Config {
  return {
    ...loadConfig({}),
    port: PORT,
    dataDir,
    moodleBaseUrl: `${mock.url}/moodle`,
    guriBaseUrl: `${mock.url}/guri/`,
    googleBaseUrl: `${mock.url}/google`,
    webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'),
    ...over,
  };
}

async function build(over: Partial<Config> = {}) {
  logs = [];
  const logger = createLogger(
    new Writable({
      write(chunk: Buffer, _enc, cb) {
        logs.push(chunk.toString('utf8'));
        cb();
      },
    }),
  );
  t = await createTestApp({ config: config(over), logger, syncRunner: () => Promise.resolve() });
  ctx = t.ctx;
}

const req = (path: string, init: RequestInit = {}) => t.app.request(`${ORIGIN}${path}`, init);
const status = async () => (await (await req('/api/google/status', { headers: API })).json()) as GoogleStatus;
const connect = async () => {
  const res = await req('/api/google/connect', { method: 'POST', headers: MUT });
  return { res, authUrl: res.status === 200 ? ((await res.json()) as { authUrl: string }).authUrl : '' };
};
const scenario = (name: string) => fetch(`${mock.url}/__scenario`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
const count = async (table: string) => (await ctx.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n;

/** O papel do Google (mock): abre a URL de autorização sem seguir o redirecionamento e devolve o endereço de retorno. */
async function authorize(authUrl: string): Promise<string> {
  const res = await fetch(authUrl, { redirect: 'manual' });
  return res.headers.get('location')!;
}

/** A volta do navegador ao app: GET no retorno com o cookie do pote (ou o `cookie` dado). */
async function callback(location: string, headers: Record<string, string> = API): Promise<string> {
  const res = await t.app.request(location, { headers });
  expect(res.status).toBe(302);
  return res.headers.get('location')!;
}

/** Conecta pela rota e espera a sincronização disparada pelo retorno. */
async function connectFully(): Promise<string> {
  t.server.googleClient.save(CLIENT);
  const { authUrl } = await connect();
  const where = await callback(await authorize(authUrl));
  await ctx.google.scheduler.idle();
  return where;
}

function paramsOf(authUrl: string) {
  const u = new URL(authUrl);
  return { redirect: u.searchParams.get('redirect_uri')!, state: u.searchParams.get('state')! };
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? filesUnder(p) : [p];
  });
}

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-google-routes-'));
  await build();
});
afterEach(async () => {
  await t.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('POST /api/google/connect e GET /api/google/callback', () => {
  it('connect sem cliente responde 409 client_missing', async () => {
    const { res } = await connect();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'client_missing' });
  });

  it('fluxo completo contra o mock: authUrl com o retorno do servidor e PKCE, ?google=conectado e sincronização', async () => {
    t.server.googleClient.save(CLIENT);
    const { authUrl } = await connect();
    const u = new URL(authUrl);
    expect(u.origin + u.pathname).toBe(`${mock.url}/google/oauth/auth`);
    expect(u.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/api/google/callback`);
    expect(u.searchParams.get('scope')).toBe(
      'openid email https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/chat.spaces.readonly https://www.googleapis.com/auth/chat.messages.readonly https://www.googleapis.com/auth/chat.messages.create https://www.googleapis.com/auth/chat.memberships.readonly https://www.googleapis.com/auth/directory.readonly https://www.googleapis.com/auth/chat.spaces.create https://www.googleapis.com/auth/chat.users.readstate',
    );
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    expect(u.searchParams.get('prompt')).toBe('select_account consent');
    expect(u.searchParams.get('access_type')).toBe('offline');
    expect(await callback(await authorize(authUrl))).toBe(`${SETTINGS}?google=conectado`);
    await ctx.google.scheduler.idle();
    const s = await status();
    expect(s).toMatchObject({ connected: true, email: 'aluno.teste@unipampa.edu.br', problem: null, grantedFeatures: ['agenda', 'email', 'chat', 'pessoas', 'conversas', 'leitura'], missingFeatures: [], implementedFeatures: ['agenda', 'email', 'chat', 'pessoas', 'conversas', 'leitura'], chatMarkRead: true });
    for (const gone of ['connecting', 'connectError', 'connectMode', 'keyring']) expect(gone in s).toBe(false);
    expect(s.lastRun).toMatchObject({ ok: true });
    expect(await getMeta(ctx.db, 'google_email')).toBe('aluno.teste@unipampa.edu.br');
    expect(await getMeta(ctx.db, 'google_sub')).toBe('100000000000000000001');
    expect(await count('google_events')).toBe(4);
    // nenhum token, código ou segredo no log nem em texto puro no disco
    const all = logs.join('');
    for (const leak of [SECRET, 'mock-refresh-', 'mock-access-', 'mock-code-']) expect(all).not.toContain(leak);
    for (const f of filesUnder(dataDir)) {
      const bytes = readFileSync(f);
      expect(bytes.includes(SECRET) || bytes.includes('mock-refresh-')).toBe(false);
    }
  });

  it('com o Host da origem pública, o retorno é a origem pública', async () => {
    const masterKey = t.masterKey;
    await t.close();
    t = await createTestApp({ config: config({ publicOrigin: 'https://faculdoug.exemplo.ts.net' }), masterKey, syncRunner: () => Promise.resolve() });
    ctx = t.ctx;
    t.server.googleClient.save(CLIENT);
    const res = await req('/api/google/connect', { method: 'POST', headers: { ...MUT, Host: 'faculdoug.exemplo.ts.net', Origin: 'https://faculdoug.exemplo.ts.net' } });
    const { authUrl } = (await res.json()) as { authUrl: string };
    expect(paramsOf(authUrl).redirect).toBe('https://faculdoug.exemplo.ts.net/api/google/callback');
  });

  it('o callback com o cookie de outro aluno redireciona com ?google=erro e não grava token em nenhum dos dois', async () => {
    t.server.googleClient.save(CLIENT);
    const other = await t.addStudent('0000000001');
    const { authUrl } = await connect();
    const location = await authorize(authUrl);
    expect(await callback(location, { ...API, cookie: `faculdoug_session=${other.cookie}` })).toBe(`${SETTINGS}?google=erro`);
    expect(ctx.google.token.load()).toBeNull();
    expect(other.ctx.google.token.load()).toBeNull();
    expect(existsSync(join(ctx.dataDir, 'vault', 'google-token.enc'))).toBe(false);
    expect(existsSync(join(other.ctx.dataDir, 'vault', 'google-token.enc'))).toBe(false);
    // O fluxo do primeiro aluno continua valendo: um GET de outra origem não cancela.
    expect(await callback(location)).toBe(`${SETTINGS}?google=conectado`);
  });

  it('error=access_denied redireciona com ?google=cancelado e não grava token', async () => {
    await scenario('google-denied');
    t.server.googleClient.save(CLIENT);
    const { authUrl } = await connect();
    expect(await callback(await authorize(authUrl))).toBe(`${SETTINGS}?google=cancelado`);
    expect(ctx.google.token.load()).toBeNull();
  });

  it('admin_policy_enforced e org_internal dão ?google=bloqueado; outro erro, ?google=erro', async () => {
    t.server.googleClient.save(CLIENT);
    for (const [error, result] of [
      ['admin_policy_enforced', 'bloqueado'],
      ['org_internal', 'bloqueado'],
      ['server_error', 'erro'],
    ] as const) {
      const { authUrl } = await connect();
      const { redirect, state } = paramsOf(authUrl);
      expect(await callback(`${redirect}?error=${error}&state=${encodeURIComponent(state)}`)).toBe(`${SETTINGS}?google=${result}`);
    }
    expect(logs.join('')).toContain('"reason":"blocked"');
  });

  it('state errado não troca o código e redireciona com ?google=erro', async () => {
    t.server.googleClient.save(CLIENT);
    const { authUrl } = await connect();
    const before = mock.state.counters.googleTokenCalls;
    expect(await callback(`${paramsOf(authUrl).redirect}?code=x&state=outro`)).toBe(`${SETTINGS}?google=erro`);
    expect(mock.state.counters.googleTokenCalls).toBe(before);
    expect((await status()).connected).toBe(false);
    expect(logs.join('')).toContain('"reason":"state_mismatch"');
  });

  it('callback sem cookie redireciona com ?google=erro', async () => {
    t.server.googleClient.save(CLIENT);
    const { authUrl } = await connect();
    const location = await authorize(authUrl);
    t.setCookie(null);
    expect(await callback(location)).toBe(`${SETTINGS}?google=erro`);
  });

  it('callback sem X-Faculdoug não responde 403', async () => {
    t.server.googleClient.save(CLIENT);
    const { authUrl } = await connect();
    const res = await t.app.request(await authorize(authUrl), { headers: { Host: `127.0.0.1:${PORT}` } });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(`${SETTINGS}?google=conectado`);
    // As outras rotas continuam exigindo o cabeçalho.
    expect((await t.app.request(`${ORIGIN}/api/google/status`, { headers: { Host: `127.0.0.1:${PORT}` } })).status).toBe(403);
  });

  it('reconectar com google-other-account revoga o token antigo, apaga os dados da conta anterior e mantém mail_rules', async () => {
    await connectFully();
    expect(await count('mail_messages')).toBe(9);
    await ctx.db.run("INSERT INTO mail_rules (position, field, pattern, category) VALUES (0, 'from_email', 'bruno.exemplo@unipampa.edu.br', 'professores')");
    await ctx.db.run("INSERT INTO google_events (id, calendar_id, calendar_name, title, all_day, organizer_self, series_key, first_seen_at) VALUES ('velha|x', 'velha', 'Antiga', 'Só da conta antiga', 0, 1, 'x', 1)");
    const revokes = mock.state.counters.googleRevokes;
    await scenario('google-other-account');
    await callback(await authorize((await connect()).authUrl));
    await ctx.google.scheduler.idle();
    expect(mock.state.counters.googleRevokes).toBe(revokes + 1);
    expect(await status()).toMatchObject({ connected: true, email: 'outra.conta@unipampa.edu.br' });
    expect(await getMeta(ctx.db, 'google_sub')).toBe('100000000000000000002');
    expect(await ctx.db.get("SELECT id FROM google_events WHERE id = 'velha|x'")).toBeUndefined();
    expect(await count('mail_rules')).toBe(8);
  });

  it('reconectar com a mesma conta revoga o token antigo e mantém os dados', async () => {
    await connectFully();
    const first = ctx.google.token.load()!.refreshToken;
    await callback(await authorize((await connect()).authUrl));
    await ctx.google.scheduler.idle();
    expect(mock.state.counters.googleRevokes).toBe(1);
    expect(ctx.google.token.load()!.refreshToken).not.toBe(first);
    expect(await count('google_events')).toBe(4);
  });

  it('reconectar limpa a pausa reconnect_required', async () => {
    await connectFully();
    await scenario('google-revoked');
    expect((await req('/api/google/sync', { method: 'POST', headers: MUT })).status).toBe(202);
    await ctx.google.scheduler.idle();
    expect((await status()).problem).toBe('reconnect_required');
    await callback(await authorize((await connect()).authUrl));
    await ctx.google.scheduler.idle();
    expect(await status()).toMatchObject({ problem: null, connected: true });
    expect(await getMeta(ctx.db, 'google_auth_problem')).toBeNull();
  });
});

describe('concorrência', () => {
  it('desconectar durante a troca do código: o retorno em voo não grava token e o token novo é revogado', async () => {
    t.server.googleClient.save(CLIENT);
    const location = await authorize((await connect()).authUrl);
    await scenario('slow'); // cada resposta do mock atrasa 1,5 s: a troca fica em voo
    const pending = callback(location);
    await new Promise((r) => setTimeout(r, 500));
    expect((await req('/api/google/connection', { method: 'DELETE', headers: MUT })).status).toBe(204);
    expect(await pending).toBe(`${SETTINGS}?google=erro`);
    expect(await status()).toMatchObject({ connected: false });
    expect(ctx.google.token.load()).toBeNull();
    expect(await getMeta(ctx.db, 'google_sub')).toBeNull();
    expect(mock.state.counters.googleRevokes).toBe(1);
  }, 20000);

  it('um connect novo invalida o fluxo anterior', async () => {
    t.server.googleClient.save(CLIENT);
    const old = await authorize((await connect()).authUrl);
    await connect();
    expect(await callback(old)).toBe(`${SETTINGS}?google=erro`);
    expect(ctx.google.token.load()).toBeNull();
  });
});

describe('POST /api/google/sync', () => {
  it('409 not_connected sem conta; 202 conectado; 409 already_running durante a execução', async () => {
    const res = await req('/api/google/sync', { method: 'POST', headers: MUT });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'not_connected' });
    await connectFully();
    expect((await req('/api/google/sync', { method: 'POST', headers: MUT })).status).toBe(202);
    const again = await req('/api/google/sync', { method: 'POST', headers: MUT });
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: 'already_running' });
    await ctx.google.scheduler.idle();
  });
});

describe('PUT /api/google/chat-mark-read (add-chat-read-sync §5.2)', () => {
  const put = (body: string) => req('/api/google/chat-mark-read', { method: 'PUT', headers: MUT, body });

  it('chatMarkRead é true por padrão; PUT false e true mudam o status; corpo inválido, 400', async () => {
    expect((await status()).chatMarkRead).toBe(true);
    expect((await put(JSON.stringify({ enabled: false }))).status).toBe(204);
    expect((await status()).chatMarkRead).toBe(false);
    expect((await put(JSON.stringify({ enabled: true }))).status).toBe(204);
    expect((await status()).chatMarkRead).toBe(true);
    for (const bad of ['{}', '{"enabled":"sim"}', '{"enabled":false,"x":1}', 'não é json']) {
      const res = await put(bad);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_body' });
    }
    expect((await status()).chatMarkRead).toBe(true);
  });

  it('google-no-leitura-scope: leitura fica em missingFeatures', async () => {
    await scenario('google-no-leitura-scope');
    await connectFully();
    const s = await status();
    expect(s.missingFeatures).toEqual(['leitura']);
    expect(s.grantedFeatures).not.toContain('leitura');
  });
});

describe('desconectar e apagar', () => {
  it('DELETE /api/google/connection revoga, apaga token, eventos e meta google_*, e mantém o cliente', async () => {
    await connectFully();
    await ctx.db.run("INSERT INTO notes (text, color, x, y, z, created_at, updated_at) VALUES ('fica', 'amarelo', 0, 0, 1, 1, 1)");
    expect((await req('/api/google/connection', { method: 'DELETE', headers: MUT })).status).toBe(204);
    expect(mock.state.counters.googleRevokes).toBe(1);
    expect(await status()).toMatchObject({ connected: false, client: 'present', email: null });
    expect(await count('google_events')).toBe(0);
    expect(await count('mail_messages')).toBe(0);
    expect(await count('mail_rules')).toBe(7);
    expect(await ctx.db.all("SELECT key FROM meta WHERE key LIKE 'google%' OR key = 'last_google_sync_at'")).toEqual([]);
    expect(await count('notes')).toBe(1);
  });

  it('DELETE /api/google/connection apaga users/<id>/vault/google-token.enc e mantém vault/google-client.enc', async () => {
    await connectFully();
    const token = join(dataDir, 'users', ctx.userId, 'vault', 'google-token.enc');
    const client = join(dataDir, 'vault', 'google-client.enc');
    expect(existsSync(token)).toBe(true);
    expect(existsSync(client)).toBe(true);
    expect((await req('/api/google/connection', { method: 'DELETE', headers: MUT })).status).toBe(204);
    expect(existsSync(token)).toBe(false);
    expect(existsSync(client)).toBe(true);
  });

  it('revogação que falha só gera log google_revoke_failed, sem token, e desconecta mesmo assim', async () => {
    await connectFully();
    const token = ctx.google.token.load()!.refreshToken;
    await mock.close();
    try {
      expect((await req('/api/google/connection', { method: 'DELETE', headers: MUT })).status).toBe(204);
    } finally {
      mock = await startMock({ port: Number(new URL(mock.url).port) });
    }
    expect((await status()).connected).toBe(false);
    const all = logs.join('');
    expect(all).toContain('google_revoke_failed');
    expect(all).not.toContain(token);
  });

  it('DELETE /api/session revoga e apaga o token do aluno, e o cliente do servidor fica', async () => {
    await connectFully();
    const userDir = join(dataDir, 'users', ctx.userId);
    expect((await req('/api/session', { method: 'DELETE', headers: MUT })).status).toBe(204);
    expect(mock.state.counters.googleRevokes).toBe(1);
    expect(existsSync(userDir)).toBe(false);
    expect(t.server.googleClient.load()).toEqual(CLIENT);
  });

  it('as rotas de cliente e de colar do aluno não existem mais', async () => {
    for (const [method, path] of [
      ['PUT', '/api/google/client'],
      ['DELETE', '/api/google/client'],
      ['POST', '/api/google/connect/callback'],
      ['POST', '/api/google/connect/cancel'],
    ] as const) {
      expect((await req(path, { method, headers: MUT, body: method === 'DELETE' ? undefined : '{}' })).status, `${method} ${path}`).toBe(404);
    }
  });
});
