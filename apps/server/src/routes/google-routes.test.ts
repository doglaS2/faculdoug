// G1.5: rotas da conta Google, listener efêmero e limpeza (design §5 e §10 da change add-google-workspace-integration).
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { getMeta, type GoogleStatus } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../../packages/mock-unipampa/src/server';
import { createApp } from '../app';
import { loadConfig, REPO_ROOT, type Config } from '../config';
import { createContext, type AppContext } from '../context';
import type { KeyringEntry } from '../credentials';
import type { GoogleEntryName } from '../google/credentials';
import { createLogger } from '../security';

const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}` };
const MUT = { ...API, Origin: ORIGIN, 'content-type': 'application/json' };
const SECRET = 'mock-secret-que-nao-pode-vazar';
const CLIENT_JSON = JSON.stringify({ installed: { client_id: 'mock-client.apps.googleusercontent.com', client_secret: SECRET, redirect_uris: ['http://localhost'] } });

let mock: RunningMock;
let dataDir: string;
let ctx: AppContext;
let app: ReturnType<typeof createApp>;
let logs: string[];
/** Relógio do listener: o teste dispara o timeout na mão. */
let timeouts: (() => void)[];

function config(over: Partial<Config> = {}): Config {
  return {
    ...loadConfig({}),
    port: PORT,
    dataDir,
    moodleBaseUrl: `${mock.url}/moodle`,
    guriBaseUrl: `${mock.url}/guri/`,
    googleBaseUrl: `${mock.url}/google`,
    credentials: 'memory',
    webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'),
    ...over,
  };
}

async function build(over: Partial<Config> = {}, googleEntryFactory?: (name: GoogleEntryName) => KeyringEntry) {
  logs = [];
  timeouts = [];
  const logger = createLogger(
    new Writable({
      write(chunk: Buffer, _enc, cb) {
        logs.push(chunk.toString('utf8'));
        cb();
      },
    }),
  );
  ctx = await createContext({
    config: config(over),
    logger,
    syncRunner: () => Promise.resolve(),
    googleEntryFactory,
    google: {
      loopback: {
        schedule: (fn) => {
          timeouts.push(fn);
          return () => undefined;
        },
      },
    },
  });
  app = createApp(ctx);
}

const req = (path: string, init: RequestInit = {}) => app.request(`${ORIGIN}${path}`, init);
const status = async () => (await (await req('/api/google/status', { headers: API })).json()) as GoogleStatus;
const putClient = (json: string) => req('/api/google/client', { method: 'PUT', headers: MUT, body: JSON.stringify({ json }) });
const connect = async () => {
  const res = await req('/api/google/connect', { method: 'POST', headers: MUT });
  return { res, authUrl: res.status === 200 ? ((await res.json()) as { authUrl: string }).authUrl : '' };
};
const scenario = (name: string) => fetch(`${mock.url}/__scenario`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
const count = async (table: string) => (await ctx.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n;

/** O papel do navegador: abre a URL do Google (mock), segue o redirect até o loopback e lê a página. */
async function browse(authUrl: string): Promise<{ html: string; status: number }> {
  const res = await fetch(authUrl, { redirect: 'manual' });
  const loopback = await fetch(res.headers.get('location')!);
  return { status: loopback.status, html: await loopback.text() };
}

/** Conecta pela rota e espera a sincronização disparada pelo callback. */
async function connectFully() {
  await putClient(CLIENT_JSON);
  const { authUrl } = await connect();
  const page = await browse(authUrl);
  await ctx.google.scheduler.idle();
  return page;
}

function loopbackOf(authUrl: string) {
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
  await ctx.google.cancelConnect();
  await ctx.google.scheduler.stop();
  await ctx.scheduler.stop();
  ctx.db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('PUT /api/google/client', () => {
  it('JSON válido: 204, client present, e nenhum arquivo do data dir contém o segredo', async () => {
    expect((await status()).client).toBe('missing');
    expect((await putClient(CLIENT_JSON)).status).toBe(204);
    expect(await status()).toMatchObject({ client: 'present', connected: false });
    for (const f of filesUnder(dataDir)) expect(readFileSync(f).includes(SECRET)).toBe(false);
    expect(logs.join('')).not.toContain(SECRET);
  });

  it('inválidos: web, sem client_id, sufixo errado, segredo vazio ou não JSON dão 400 invalid_client_json', async () => {
    const bad = [
      JSON.stringify({ web: { client_id: 'x.apps.googleusercontent.com', client_secret: 's' } }),
      JSON.stringify({ installed: { client_secret: 's' } }),
      JSON.stringify({ installed: { client_id: 'x.exemplo.org', client_secret: 's' } }),
      JSON.stringify({ installed: { client_id: '.apps.googleusercontent.com', client_secret: 's' } }),
      JSON.stringify({ installed: { client_id: 'x.apps.googleusercontent.com', client_secret: '' } }),
      'não é json',
      'null',
    ];
    for (const json of bad) {
      const res = await putClient(json);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_client_json' });
    }
    expect((await status()).client).toBe('missing');
  });

  it('corpo fora do contrato dá 400 invalid_body', async () => {
    for (const body of [{}, { json: '' }, { json: 'x'.repeat(20001) }, { json: CLIENT_JSON, extra: 1 }]) {
      const res = await req('/api/google/client', { method: 'PUT', headers: MUT, body: JSON.stringify(body) });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_body' });
    }
  });

  it('segue o MVP §7.2: sem Origin é 403', async () => {
    expect((await req('/api/google/client', { method: 'PUT', headers: { ...API, 'content-type': 'application/json' }, body: JSON.stringify({ json: CLIENT_JSON }) })).status).toBe(403);
  });
});

describe('POST /api/google/connect e o listener', () => {
  it('sem cliente: 409 client_missing', async () => {
    const { res } = await connect();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'client_missing' });
  });

  it('fluxo completo contra o mock: authUrl com loopback e PKCE, callback, "Conectado" e sincronização', async () => {
    await putClient(CLIENT_JSON);
    const { authUrl } = await connect();
    const u = new URL(authUrl);
    expect(u.origin + u.pathname).toBe(`${mock.url}/google/oauth/auth`);
    expect(u.searchParams.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(u.searchParams.get('scope')).toBe(
      'openid email https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/chat.spaces.readonly https://www.googleapis.com/auth/chat.messages.readonly https://www.googleapis.com/auth/chat.messages.create https://www.googleapis.com/auth/chat.memberships.readonly https://www.googleapis.com/auth/directory.readonly',
    );
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    expect(u.searchParams.get('prompt')).toBe('select_account consent');
    expect(u.searchParams.get('access_type')).toBe('offline');
    expect((await status()).connecting).toBe(true);
    const page = await browse(authUrl);
    expect(page.status).toBe(200);
    expect(page.html).toContain('Conta Google conectada. Pode fechar esta aba e voltar ao FaculDoug.');
    expect(page.html).not.toContain('aluno.teste');
    await ctx.google.scheduler.idle();
    const s = await status();
    expect(s).toMatchObject({ connected: true, email: 'aluno.teste@unipampa.edu.br', connecting: false, connectError: null, problem: null, grantedFeatures: ['agenda', 'email', 'chat', 'pessoas'], missingFeatures: [], implementedFeatures: ['agenda', 'email', 'chat', 'pessoas'] });
    expect(s.lastRun).toMatchObject({ ok: true });
    expect(await getMeta(ctx.db, 'google_email')).toBe('aluno.teste@unipampa.edu.br');
    expect(await getMeta(ctx.db, 'google_sub')).toBe('100000000000000000001');
    expect(await count('google_events')).toBe(4);
    // o listener fechou: a porta não responde mais
    await expect(fetch(`${loopbackOf(authUrl).redirect}/?state=x`)).rejects.toThrow();
    // nenhum token, código ou segredo no log
    const all = logs.join('');
    for (const leak of [SECRET, 'mock-refresh-', 'mock-access-', 'mock-code-']) expect(all).not.toContain(leak);
    for (const f of filesUnder(dataDir)) {
      const bytes = readFileSync(f);
      expect(bytes.includes(SECRET) || bytes.includes('mock-refresh-')).toBe(false);
    }
  });

  it('GET / sem state responde 400 e não fecha; outro path é 404; o fluxo segue funcionando', async () => {
    await putClient(CLIENT_JSON);
    const { authUrl } = await connect();
    const { redirect } = loopbackOf(authUrl);
    expect((await fetch(`${redirect}/`)).status).toBe(400);
    expect((await fetch(`${redirect}/favicon.ico`)).status).toBe(404);
    expect((await status()).connecting).toBe(true);
    expect((await browse(authUrl)).html).toContain('Conta Google conectada.');
  });

  it('state errado: não troca o código, mostra a falha e continua desconectado', async () => {
    await putClient(CLIENT_JSON);
    const { authUrl } = await connect();
    const before = mock.state.counters.googleTokenCalls;
    const res = await fetch(`${loopbackOf(authUrl).redirect}/?code=x&state=outro`);
    expect(await res.text()).toContain('Não deu para conectar. Feche esta aba e tente de novo em Configurações.');
    expect(mock.state.counters.googleTokenCalls).toBe(before);
    expect(await status()).toMatchObject({ connected: false, connecting: false, connectError: 'state_mismatch' });
  });

  it('google-denied: "Você cancelou a conexão" e connectError access_denied', async () => {
    await scenario('google-denied');
    await putClient(CLIENT_JSON);
    const { authUrl } = await connect();
    expect((await browse(authUrl)).html).toContain('Você cancelou a conexão. Pode fechar esta aba.');
    expect(await status()).toMatchObject({ connected: false, connectError: 'access_denied' });
  });

  it('admin_policy_enforced e org_internal mostram o bloqueio da Unipampa; outro erro, a falha genérica', async () => {
    await putClient(CLIENT_JSON);
    for (const [error, text] of [
      ['admin_policy_enforced', 'A Unipampa bloqueou este app para a sua conta. Veja a seção Conta Google do guia de configuração.'],
      ['org_internal', 'A Unipampa bloqueou este app para a sua conta.'],
      ['server_error', 'Não deu para conectar. Feche esta aba e tente de novo em Configurações.'],
    ] as const) {
      const { authUrl } = await connect();
      const { redirect, state } = loopbackOf(authUrl);
      expect(await (await fetch(`${redirect}/?error=${error}&state=${encodeURIComponent(state)}`)).text()).toContain(text);
      expect((await status()).connectError).toBe(error);
    }
  });

  it('timeout de 5 min (relógio injetado): o listener fecha e connecting volta a false', async () => {
    await putClient(CLIENT_JSON);
    const { authUrl } = await connect();
    expect(timeouts).toHaveLength(1);
    timeouts[0]!();
    await new Promise((r) => setTimeout(r, 50));
    expect((await status()).connecting).toBe(false);
    await expect(fetch(`${loopbackOf(authUrl).redirect}/?state=x`)).rejects.toThrow();
  });

  it('connect de novo fecha o listener anterior e abre outro', async () => {
    await putClient(CLIENT_JSON);
    const first = loopbackOf((await connect()).authUrl);
    const second = loopbackOf((await connect()).authUrl);
    expect(second.redirect).not.toBe(first.redirect);
    await expect(fetch(`${first.redirect}/?state=${first.state}`)).rejects.toThrow();
    expect((await status()).connecting).toBe(true);
  });

  it('connect/cancel durante uma reconexão mantém token e dados', async () => {
    await connectFully();
    const { authUrl } = await connect();
    expect((await status()).connecting).toBe(true);
    expect((await req('/api/google/connect/cancel', { method: 'POST', headers: MUT })).status).toBe(204);
    expect(await status()).toMatchObject({ connecting: false, connected: true, email: 'aluno.teste@unipampa.edu.br' });
    expect(await count('google_events')).toBe(4);
    await expect(fetch(`${loopbackOf(authUrl).redirect}/?state=x`)).rejects.toThrow();
    // sem listener, cancelar responde 204 do mesmo jeito
    expect((await req('/api/google/connect/cancel', { method: 'POST', headers: MUT })).status).toBe(204);
  });

  it('reconectar com google-other-account revoga o token antigo, apaga os dados da conta anterior e mantém mail_rules', async () => {
    await connectFully();
    expect(await count('mail_messages')).toBe(9);
    // regra criada pelo aluno, no topo da lista
    await ctx.db.run("INSERT INTO mail_rules (position, field, pattern, category) VALUES (0, 'from_email', 'bruno.exemplo@unipampa.edu.br', 'professores')");
    await ctx.db.run("INSERT INTO mail_messages (id, thread_id, from_name, from_email, to_json, cc_json, subject, snippet, internal_date, unread, category, first_seen_at) VALUES ('velha-mail', 't', 'A', 'a@exemplo.org', '[]', '[]', 'Só da conta antiga', '', 1, 0, 'outros', 1)");
    await ctx.db.run("INSERT INTO google_events (id, calendar_id, calendar_name, title, all_day, organizer_self, series_key, first_seen_at) VALUES ('velha|x', 'velha', 'Antiga', 'Só da conta antiga', 0, 1, 'x', 1)");
    const revokes = mock.state.counters.googleRevokes;
    await scenario('google-other-account');
    const { authUrl } = await connect();
    await browse(authUrl);
    await ctx.google.scheduler.idle();
    expect(mock.state.counters.googleRevokes).toBe(revokes + 1);
    expect(await status()).toMatchObject({ connected: true, email: 'outra.conta@unipampa.edu.br' });
    expect(await getMeta(ctx.db, 'google_sub')).toBe('100000000000000000002');
    expect(await ctx.db.get("SELECT id FROM google_events WHERE id = 'velha|x'")).toBeUndefined();
    expect(await count('mail_rules')).toBe(8);
    expect(await ctx.db.get("SELECT field, pattern, category FROM mail_rules WHERE position = 0")).toEqual({ field: 'from_email', pattern: 'bruno.exemplo@unipampa.edu.br', category: 'professores' });
    // os e-mails da conta anterior foram apagados; os 9 que existem agora vieram da sincronização da conta nova
    expect(await ctx.db.get("SELECT id FROM mail_messages WHERE id = 'velha-mail'")).toBeUndefined();
    expect(await ctx.db.get("SELECT category FROM mail_messages WHERE from_email = 'bruno.exemplo@unipampa.edu.br'")).toEqual({ category: 'professores' });
  });

  it('reconectar com a mesma conta revoga o token antigo e mantém os dados', async () => {
    await connectFully();
    const first = ctx.google.store.token.load()!.refreshToken;
    const { authUrl } = await connect();
    await browse(authUrl);
    await ctx.google.scheduler.idle();
    expect(mock.state.counters.googleRevokes).toBe(1);
    expect(ctx.google.store.token.load()!.refreshToken).not.toBe(first);
    expect(await count('google_events')).toBe(4);
  });

  it('reconectar limpa a pausa reconnect_required', async () => {
    await connectFully();
    await scenario('google-revoked');
    expect((await req('/api/google/sync', { method: 'POST', headers: MUT })).status).toBe(202);
    await ctx.google.scheduler.idle();
    expect((await status()).problem).toBe('reconnect_required');
    expect((await req('/api/google/sync', { method: 'POST', headers: MUT })).status).toBe(409);
    await browse((await connect()).authUrl);
    await ctx.google.scheduler.idle();
    expect(await status()).toMatchObject({ problem: null, connected: true });
    expect(await getMeta(ctx.db, 'google_auth_problem')).toBeNull();
  });
});

describe('concorrência (auditoria da fatia)', () => {
  /** Abre o authUrl no mock, segue até o loopback e devolve a página sem esperar (a troca fica em voo). */
  async function startCallback(authUrl: string) {
    const res = await fetch(authUrl, { redirect: 'manual' });
    return fetch(res.headers.get('location')!).then((r) => r.text());
  }

  it('desconectar durante a troca do código: o callback em voo não grava token e o token novo é revogado', async () => {
    await putClient(CLIENT_JSON);
    const { authUrl } = await connect();
    await scenario('slow'); // cada resposta do mock atrasa 1,5 s: a troca fica em voo
    const page = startCallback(authUrl);
    await new Promise((r) => setTimeout(r, 2000)); // o callback já chegou ao loopback e espera a troca
    await req('/api/google/connection', { method: 'DELETE', headers: MUT });
    expect(await page.catch(() => 'socket fechado')).not.toContain('Conta Google conectada');
    await new Promise((r) => setTimeout(r, 2500));
    expect(await status()).toMatchObject({ connected: false });
    expect(ctx.google.store.token.load()).toBeNull();
    expect(await getMeta(ctx.db, 'google_sub')).toBeNull();
  }, 20000);

  it('Sair e apagar dados durante a troca do código: nada é regravado depois da limpeza', async () => {
    await putClient(CLIENT_JSON);
    const { authUrl } = await connect();
    await scenario('slow');
    const page = startCallback(authUrl);
    await new Promise((r) => setTimeout(r, 2000));
    expect((await req('/api/session', { method: 'DELETE', headers: MUT })).status).toBe(204);
    await page.catch(() => undefined);
    await new Promise((r) => setTimeout(r, 2500));
    expect(await status()).toMatchObject({ connected: false, client: 'missing' });
    expect(await getMeta(ctx.db, 'google_email')).toBeNull();
  }, 20000);

  it('aba fechada durante a troca do código: o listener fecha e connecting volta a false', async () => {
    await putClient(CLIENT_JSON);
    const { authUrl } = await connect();
    await scenario('slow');
    const location = (await fetch(authUrl, { redirect: 'manual' })).headers.get('location')!;
    const tab = new AbortController();
    const pending = fetch(location, { signal: tab.signal }).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 300));
    tab.abort();
    await pending;
    await new Promise((r) => setTimeout(r, 300));
    expect((await status()).connecting).toBe(false);
    await expect(fetch(`${loopbackOf(authUrl).redirect}/?state=x`)).rejects.toThrow();
    await new Promise((r) => setTimeout(r, 2500)); // a troca termina e a conta conecta mesmo assim
    expect((await status()).connected).toBe(true);
  }, 20000);

  it('dois connect simultâneos deixam um único listener vivo', async () => {
    await putClient(CLIENT_JSON);
    const [a, b] = await Promise.all([connect(), connect()]);
    const live = await Promise.all(
      [a, b].map((x) =>
        fetch(`${loopbackOf(x.authUrl).redirect}/`).then(
          () => true,
          () => false,
        ),
      ),
    );
    expect(live.filter(Boolean)).toHaveLength(1);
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
    const cal = (await (await req('/api/calendar?month=2026-12', { headers: API })).json()) as { days: { events: unknown[] }[] };
    expect(cal.days.every((d) => d.events.length === 0)).toBe(true);
  });

  it('revogação que falha só gera log google_revoke_failed, sem token, e desconecta mesmo assim', async () => {
    await connectFully();
    const token = ctx.google.store.token.load()!.refreshToken;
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

  it('DELETE /api/google/client desconecta e apaga o cliente', async () => {
    await connectFully();
    expect((await req('/api/google/client', { method: 'DELETE', headers: MUT })).status).toBe(204);
    expect(await status()).toMatchObject({ connected: false, client: 'missing' });
    expect(mock.state.counters.googleRevokes).toBe(1);
  });

  it('DELETE /api/session apaga as duas entradas Google do chaveiro, com revogação', async () => {
    const store = new Map<string, string>();
    const deleted: string[] = [];
    const factory = (name: GoogleEntryName): KeyringEntry => ({
      getPassword: () => store.get(name) ?? null,
      setPassword: (v) => void store.set(name, v),
      deletePassword: () => {
        deleted.push(name);
        return store.delete(name);
      },
    });
    ctx.db.close();
    await build({ credentials: 'keyring' }, factory);
    expect((await status()).keyring).toBe('available');
    await connectFully();
    expect([...store.keys()].sort()).toEqual(['google-client', 'google-token']);
    expect(JSON.parse(store.get('google-client')!)).toEqual({ clientId: 'mock-client.apps.googleusercontent.com', clientSecret: SECRET });
    expect((await req('/api/session', { method: 'DELETE', headers: MUT })).status).toBe(204);
    expect(store.size).toBe(0);
    expect(deleted.sort()).toEqual(['google-client', 'google-token']);
    expect(mock.state.counters.googleRevokes).toBe(1);
    expect(await status()).toMatchObject({ connected: false, client: 'missing', problem: null });
  });

  it('modo memory: DELETE /api/session também esquece as entradas Google', async () => {
    await connectFully();
    expect((await req('/api/session', { method: 'DELETE', headers: MUT })).status).toBe(204);
    expect(await status()).toMatchObject({ connected: false, client: 'missing' });
  });

  it('sem chaveiro: keyring unavailable e as entradas ficam só em memória', async () => {
    ctx.db.close();
    await build({ credentials: 'keyring' }, () => {
      throw new Error('sem Secret Service');
    });
    expect((await status()).keyring).toBe('unavailable');
    expect((await putClient(CLIENT_JSON)).status).toBe(204);
    expect((await status()).client).toBe('present');
  });
});

describe('POST /api/google/connect/callback (design §6 da change add-vps-hosting)', () => {
  const PUBLIC = 'https://faculdoug.exemplo.ts.net';
  const paste = (url: unknown) => req('/api/google/connect/callback', { method: 'POST', headers: MUT, body: JSON.stringify({ url }) });

  /** O papel do aluno num aparelho que não é a VM: autoriza no Google (mock) e copia o endereço que não abre. */
  async function authorize(authUrl: string): Promise<string> {
    const res = await fetch(authUrl, { redirect: 'manual' });
    return res.headers.get('location')!;
  }

  async function rebuildPublic() {
    await ctx.google.scheduler.stop();
    await ctx.scheduler.stop();
    ctx.db.close();
    await build({ publicOrigin: PUBLIC });
  }

  it('conecta colando o endereço que o mock gera: 204, e logo depois o status já mostra connected', async () => {
    await rebuildPublic();
    await putClient(CLIENT_JSON);
    const { authUrl } = await connect();
    const pasted = await authorize(authUrl);
    expect(pasted).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/\?code=mock-code-\d+&state=/);
    expect((await status()).connectMode).toBe('paste');
    const res = await paste(pasted);
    expect(res.status).toBe(204);
    // Sem esperar nada: a rota só responde depois da troca do código e da adoção do token.
    expect(await status()).toMatchObject({ connected: true, connecting: false, connectError: null, email: 'aluno.teste@unipampa.edu.br' });
    expect(mock.state.counters.googleTokenCalls).toBe(1);
    // O listener fechou: a porta não responde mais.
    await expect(fetch(`${loopbackOf(authUrl).redirect}/?state=x`)).rejects.toThrow();
    await ctx.google.scheduler.idle();
  });

  it('400 invalid_callback_url para outra porta, outro host, https, sem state e sem error e outro caminho, sem encerrar a conexão; depois a URL certa conecta', async () => {
    await putClient(CLIENT_JSON);
    const { authUrl } = await connect();
    const pasted = await authorize(authUrl);
    const u = new URL(pasted);
    const otherPort = new URL(pasted);
    otherPort.port = String(Number(u.port) === 65535 ? 65534 : Number(u.port) + 1);
    const wrong = [
      otherPort.toString(),
      pasted.replace('127.0.0.1', 'outro.exemplo'),
      pasted.replace('http://', 'https://'),
      `${u.origin}/?code=${u.searchParams.get('code')}`,
      `${u.origin}/outro?${u.searchParams.toString()}`,
      'não é uma url',
      `ftp://127.0.0.1:${u.port}/?state=x`,
    ];
    for (const url of wrong) {
      const res = await paste(url);
      expect(res.status, url).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_callback_url' });
    }
    expect(mock.state.counters.googleTokenCalls).toBe(0);
    expect(await status()).toMatchObject({ connecting: true, connected: false });
    // localhost também é o host do listener.
    expect((await paste(pasted.replace('127.0.0.1', 'localhost'))).status).toBe(204);
    expect((await status()).connected).toBe(true);
    await ctx.google.scheduler.idle();
  });

  it('409 no_connect_in_progress sem conexão em andamento, mesmo com URL inválida', async () => {
    const res = await paste('http://127.0.0.1:1/?code=x&state=y');
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'no_connect_in_progress' });
    expect((await paste('lixo')).status).toBe(409);
  });

  it('409 depois do uso: colar de novo o mesmo endereço não troca o código outra vez', async () => {
    await putClient(CLIENT_JSON);
    const { authUrl } = await connect();
    const pasted = await authorize(authUrl);
    expect((await paste(pasted)).status).toBe(204);
    await ctx.google.scheduler.idle();
    const calls = mock.state.counters.googleTokenCalls;
    const again = await paste(pasted);
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: 'no_connect_in_progress' });
    expect(mock.state.counters.googleTokenCalls).toBe(calls);
  });

  it('409 depois que o listener HTTP já consumiu o callback', async () => {
    await putClient(CLIENT_JSON);
    const { authUrl } = await connect();
    const pasted = await authorize(authUrl);
    expect(await (await fetch(pasted)).text()).toContain('Conta Google conectada.');
    await ctx.google.scheduler.idle();
    const calls = mock.state.counters.googleTokenCalls;
    expect((await paste(pasted)).status).toBe(409);
    expect(mock.state.counters.googleTokenCalls).toBe(calls);
  });

  it('409 depois do timeout do listener', async () => {
    await putClient(CLIENT_JSON);
    const { authUrl } = await connect();
    const pasted = await authorize(authUrl);
    timeouts[0]!();
    await new Promise((r) => setTimeout(r, 50));
    expect((await paste(pasted)).status).toBe(409);
  });

  it('state trocado: 204, sem troca de código, e connectError state_mismatch', async () => {
    await putClient(CLIENT_JSON);
    const { authUrl } = await connect();
    const pasted = new URL(await authorize(authUrl));
    pasted.searchParams.set('state', 'outro');
    expect((await paste(pasted.toString())).status).toBe(204);
    expect(mock.state.counters.googleTokenCalls).toBe(0);
    expect(await status()).toMatchObject({ connected: false, connecting: false, connectError: 'state_mismatch' });
  });

  it('error=access_denied colado termina com connectError access_denied', async () => {
    await scenario('google-denied');
    await putClient(CLIENT_JSON);
    const { authUrl } = await connect();
    expect((await paste(await authorize(authUrl))).status).toBe(204);
    expect(await status()).toMatchObject({ connected: false, connectError: 'access_denied' });
  });

  it('error fora do formato de código vira callback_error, sem o texto colado no status nem no log', async () => {
    await putClient(CLIENT_JSON);
    const { authUrl } = await connect();
    const { redirect, state } = loopbackOf(authUrl);
    const junk = `<b>texto-colado-${'x'.repeat(200)}</b>`;
    expect((await paste(`${redirect}/?error=${encodeURIComponent(junk)}&state=${encodeURIComponent(state)}`)).status).toBe(204);
    expect((await status()).connectError).toBe('callback_error');
    expect(logs.join('')).not.toContain('texto-colado');
  });

  it('connectMode: loopback sem publicOrigin, paste com publicOrigin', async () => {
    expect((await status()).connectMode).toBe('loopback');
    await rebuildPublic();
    expect((await status()).connectMode).toBe('paste');
  });

  it('corpo fora do contrato dá 400 invalid_body', async () => {
    await putClient(CLIENT_JSON);
    await connect();
    for (const body of [{ url: 1 }, { url: 'x', extra: 1 }, { url: `http://127.0.0.1/?state=${'a'.repeat(4000)}` }, {}]) {
      const res = await req('/api/google/connect/callback', { method: 'POST', headers: MUT, body: JSON.stringify(body) });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_body' });
    }
  });

  it('nada da URL colada aparece no log', async () => {
    await putClient(CLIENT_JSON);
    const { authUrl } = await connect();
    const pasted = await authorize(authUrl);
    const u = new URL(pasted);
    await paste(`${u.origin}/outro?${u.searchParams.toString()}`);
    await paste(pasted);
    await paste(pasted);
    await ctx.google.scheduler.idle();
    const all = logs.join('');
    for (const leak of [u.searchParams.get('code')!, u.searchParams.get('state')!, encodeURIComponent(u.searchParams.get('state')!), `:${u.port}`]) {
      expect(all).not.toContain(leak);
    }
  });
});
