import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { getMeta, MIGRATIONS, setMeta } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../packages/mock-unipampa/src/server';
import { createApp } from './app';
import { loadConfig, REPO_ROOT, type Config } from './config';
import { createContext, DB_FILES, deleteDbFiles, saveAuthProblem, type AppContext } from './context';
import type { KeyringEntry } from './credentials';
import { startServer } from './main';
import { createLogger } from './security';

const BLANK = join(REPO_ROOT, 'apps/web/e2e/fixtures/blank');

/**
 * Porta livre pedida ao sistema (listen na porta 0, lê a porta, fecha). Portas fixas falhavam com EADDRINUSE nesta
 * máquina: com o WSL em networkingMode=mirrored, o Windows reserva a faixa temporária do WSL
 * (ip_local_port_range = 44620–48715), onde caíam as antigas 47317 e 47318.
 */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as AddressInfo;
      srv.close(() => resolve(port));
    });
  });
}
const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}` };
const MUT = { ...API, Origin: ORIGIN, 'content-type': 'application/json' };

let mock: RunningMock;
let dataDir: string;
let ctx: AppContext;
let app: ReturnType<typeof createApp>;
let logs: string[];

function testConfig(over: Partial<Config> = {}): Config {
  return {
    ...loadConfig({}),
    port: PORT,
    dataDir,
    moodleBaseUrl: `${mock.url}/moodle`,
    guriBaseUrl: `${mock.url}/guri/`,
    credentials: 'memory',
    webDist: BLANK,
    ...over,
  };
}

function captureLogger() {
  logs = [];
  return createLogger(
    new Writable({
      write(chunk: Buffer, _enc, cb) {
        logs.push(chunk.toString('utf8'));
        cb();
      },
    }),
  );
}

// A sincronização disparada pelo login é testada em sync.test.ts; aqui o executor é um no-op.
function fakeGoogleEntries(): (name: string) => KeyringEntry {
  const stored = new Map<string, string>();
  return (name) => ({
    getPassword: () => stored.get(name) ?? null,
    setPassword: (p: string) => void stored.set(name, p),
    deletePassword: () => stored.delete(name),
  });
}

async function build(over: Partial<Config> = {}, entryFactory?: () => KeyringEntry) {
  // As entradas Google ficam sempre num chaveiro falso: com `credentials: 'keyring'`, a fábrica padrão apagaria as
  // entradas reais `faculdoug`/`google-client` e `google-token` do usuário no DELETE /api/session.
  ctx = await createContext({ config: testConfig(over), logger: captureLogger(), entryFactory, googleEntryFactory: fakeGoogleEntries(), syncRunner: () => Promise.resolve() });
  app = createApp(ctx);
}

const req = (path: string, init: RequestInit = {}) => app.request(`${ORIGIN}${path}`, init);
/** Login via API; espera a sincronização que o login dispara terminar, para o teste seguir determinístico. */
const login = async (username = '0000000000', password = 'senha-teste') => {
  const res = await req('/api/session', { method: 'POST', headers: MUT, body: JSON.stringify({ username, password }) });
  await ctx.scheduler.idle();
  return res;
};
const scenario = (name: string) =>
  fetch(`${mock.url}/__scenario`, { method: 'POST', body: JSON.stringify({ name }), headers: { 'content-type': 'application/json' } });

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-test-'));
  await build();
});
afterEach(async () => {
  await ctx.scheduler.stop();
  ctx.db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('segurança da API', () => {
  it('403 para Host estranho, inclusive com X-Faculdoug', async () => {
    const res = await req('/api/health', { headers: { 'X-Faculdoug': '1', Host: 'evil:4317' } });
    expect(res.status).toBe(403);
    expect((await req('/', { headers: { Host: 'evil.example:4317' } })).status).toBe(403);
  });

  it('aceita Host localhost:<porta>', async () => {
    expect((await req('/api/health', { headers: { 'X-Faculdoug': '1', Host: `localhost:${PORT}` } })).status).toBe(200);
  });

  it('403 sem X-Faculdoug em /api/*', async () => {
    expect((await req('/api/session', { headers: { Host: `127.0.0.1:${PORT}` } })).status).toBe(403);
  });

  it('403 para POST com Origin estranho e para POST sem Origin', async () => {
    const body = JSON.stringify({ username: '0000000000', password: 'senha-teste' });
    const evil = await req('/api/session', { method: 'POST', headers: { ...MUT, Origin: 'https://evil.example' }, body });
    expect(evil.status).toBe(403);
    const noOrigin = await req('/api/session', { method: 'POST', headers: { ...API, 'content-type': 'application/json' }, body });
    expect(noOrigin.status).toBe(403);
    expect(ctx.sessions.load()).toBeNull();
  });

  it('libera http://localhost:5173 só em development', async () => {
    const headers = { ...MUT, Origin: 'http://localhost:5173' };
    const body = JSON.stringify({ username: '0000000000', password: 'senha-teste' });
    expect((await req('/api/session', { method: 'POST', headers, body })).status).toBe(403);
    ctx.db.close();
    await build({ nodeEnv: 'development' });
    expect((await req('/api/session', { method: 'POST', headers, body })).status).toBe(200);
  });

  it('nenhum header CORS em nenhuma resposta', async () => {
    const responses = [
      await req('/api/health', { headers: API }),
      await req('/api/health', { headers: { ...API, Origin: 'https://evil.example' } }),
      await req('/api/health', { method: 'OPTIONS', headers: { ...API, Origin: 'https://evil.example' } }),
      await req('/api/session', { headers: { Host: `127.0.0.1:${PORT}` } }),
      await login(),
      await req('/', { headers: API }),
    ];
    for (const res of responses) {
      for (const key of res.headers.keys()) expect(key.toLowerCase().startsWith('access-control-')).toBe(false);
    }
  });

  describe('origem pública (design §3 da change add-vps-hosting)', () => {
    const PUBLIC = 'https://faculdoug.exemplo.ts.net';
    const publicNote = () =>
      req('/api/notes', {
        method: 'POST',
        headers: { 'X-Faculdoug': '1', Host: 'faculdoug.exemplo.ts.net', Origin: PUBLIC, 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'nota', color: 'amarelo', x: 10, y: 10 }),
      });
    const rebuildWithPublicOrigin = async () => {
      await ctx.scheduler.stop();
      ctx.db.close();
      await build({ publicOrigin: PUBLIC });
    };

    it('com publicOrigin, o host público passa, e o Origin público passa em POST', async () => {
      await rebuildWithPublicOrigin();
      const res = await publicNote();
      expect(res.status).toBe(200);
      expect((await req('/api/notes', { headers: { 'X-Faculdoug': '1', Host: 'faculdoug.exemplo.ts.net' } })).status).toBe(200);
    });

    it('com publicOrigin, os hosts e origens locais continuam aceitos', async () => {
      await rebuildWithPublicOrigin();
      expect((await req('/api/health', { headers: API })).status).toBe(200);
      expect((await req('/api/notes', { method: 'POST', headers: MUT, body: JSON.stringify({ text: 'n', color: 'rosa', x: 0, y: 0 }) })).status).toBe(200);
    });

    it('com publicOrigin, outro host continua 403, e outro Origin em POST também', async () => {
      await rebuildWithPublicOrigin();
      expect((await req('/api/health', { headers: { 'X-Faculdoug': '1', Host: 'outro.exemplo.ts.net' } })).status).toBe(403);
      const evil = await req('/api/notes', {
        method: 'POST',
        headers: { 'X-Faculdoug': '1', Host: 'faculdoug.exemplo.ts.net', Origin: 'https://outro.exemplo.ts.net', 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'nota', color: 'amarelo', x: 10, y: 10 }),
      });
      expect(evil.status).toBe(403);
      // A origem pública em http não é a publicada.
      const http = await req('/api/notes', {
        method: 'POST',
        headers: { 'X-Faculdoug': '1', Host: 'faculdoug.exemplo.ts.net', Origin: 'http://faculdoug.exemplo.ts.net', 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'nota', color: 'amarelo', x: 10, y: 10 }),
      });
      expect(http.status).toBe(403);
    });

    it('sem publicOrigin, o host público dá 403, e o Origin público em POST também', async () => {
      expect((await req('/api/health', { headers: { 'X-Faculdoug': '1', Host: 'faculdoug.exemplo.ts.net' } })).status).toBe(403);
      expect((await publicNote()).status).toBe(403);
      expect((await req('/api/notes', { method: 'POST', headers: { ...MUT, Origin: PUBLIC }, body: JSON.stringify({ text: 'n', color: 'rosa', x: 0, y: 0 }) })).status).toBe(403);
    });
  });

  it('corpo inválido responde 400 invalid_body', async () => {
    const bad = await req('/api/session', { method: 'POST', headers: MUT, body: JSON.stringify({ username: 'abc', password: '' }) });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: 'invalid_body' });
    const notJson = await req('/api/session', { method: 'POST', headers: MUT, body: 'x' });
    expect(notJson.status).toBe(400);
  });
});

describe('sync/status sem sincronização', () => {
  it('antes de qualquer execução: lastRun vazio e agendador parado', async () => {
    const res = await req('/api/sync/status', { headers: API });
    expect(await res.json()).toEqual({ running: false, lastRun: {}, nextRunAt: null, authProblem: { moodle: null, guri: null } });
  });
});

describe('health e estático', () => {
  it('GET /api/health', async () => {
    const res = await req('/api/health', { headers: API });
    expect(await res.json()).toEqual({ ok: true, app: 'faculdoug', version: '0.1.0' });
  });

  it('serve a fixture blank em / e /app/qualquer; /api/inexistente dá 404', async () => {
    const index = readFileSync(join(BLANK, 'index.html'), 'utf8');
    const root = await req('/', { headers: API });
    expect(root.status).toBe(200);
    expect(await root.text()).toBe(index);
    const spa = await req('/app/qualquer', { headers: API });
    expect(spa.status).toBe(200);
    expect(await spa.text()).toBe(index);
    const api = await req('/api/inexistente', { headers: API });
    expect(api.status).toBe(404);
    expect(await api.text()).not.toBe(index);
  });
});

describe('sessão', () => {
  it('POST válido (mock) responde 200 e grava no store memory', async () => {
    const res = await login();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ authenticated: true, firstName: null, sources: { moodle: 'ok', guri: 'ok' } });
    expect(ctx.sessions.mode).toBe('memory');
    const saved = ctx.sessions.load();
    expect(saved).not.toBeNull();
    expect(saved?.username).toBe('0000000000');
    expect(saved?.moodle).not.toBeNull();
    expect(saved?.guri).not.toBeNull();
    expect(JSON.stringify(saved)).not.toContain('senha-teste');
    const session = (await (await req('/api/session', { headers: API })).json()) as Record<string, unknown>;
    expect(session).toMatchObject({ authenticated: true, username: '0000000000', authProblem: { moodle: null, guri: null } });
  });

  it('GET /api/session sem login', async () => {
    const session = await (await req('/api/session', { headers: API })).json();
    expect(session).toEqual({ authenticated: false, authProblem: { moodle: null, guri: null } });
  });

  it('POST inválido responde 401 e nada é gravado', async () => {
    const res = await login('0000000000', 'errada');
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'invalid_credentials' });
    expect(ctx.sessions.load()).toBeNull();
    expect(await getMeta(ctx.db, 'username')).toBeNull();
  });

  it("login_unexpected do Moodle com o GURI ok responde 200 com sources.moodle 'unavailable' e authProblem.moodle 'session_expired'", async () => {
    await scenario('login-unexpected');
    const res = await login();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ authenticated: true, sources: { moodle: 'unavailable', guri: 'ok' } });
    expect(ctx.authProblem.moodle).toBe('session_expired');
    expect(ctx.authProblem.guri).toBeNull();
  });

  it('as duas fontes inalcançáveis respondem 502 unipampa_unreachable', async () => {
    ctx.db.close();
    await build({ moodleBaseUrl: 'http://127.0.0.1:1/moodle', guriBaseUrl: 'http://127.0.0.1:1/guri/' });
    const res = await login();
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'unipampa_unreachable' });
    expect(ctx.sessions.load()).toBeNull();
  }, 60000);

  it('DELETE apaga a credencial, apaga faculdoug.db, -wal e -shm e recria o banco', async () => {
    await login();
    await setMeta(ctx.db, 'first_name', 'Aluno');
    for (const f of ['faculdoug.db-wal', 'faculdoug.db-shm']) {
      if (!existsSync(join(dataDir, f))) writeFileSync(join(dataDir, f), '');
    }
    ctx.authProblem = { moodle: 'invalid_credentials', guri: 'captcha_required' };
    const before = ctx.db;
    const res = await req('/api/session', { method: 'DELETE', headers: MUT });
    expect(res.status).toBe(204);
    expect(ctx.sessions.load()).toBeNull();
    expect(mock.state.counters.moodleLogouts).toBe(1);
    expect(mock.state.counters.guriLogouts).toBe(1);
    expect(ctx.db).not.toBe(before);
    expect(existsSync(join(dataDir, 'faculdoug.db'))).toBe(true);
    expect(await getMeta(ctx.db, 'schema_version')).toBe(String(MIGRATIONS.length));
    expect(await getMeta(ctx.db, 'first_name')).toBeNull();
    expect(await getMeta(ctx.db, 'username')).toBeNull();
    expect(ctx.authProblem).toEqual({ moodle: null, guri: null });
    expect(ctx.moodle.currentSession).toBeNull();
  });

  it('deleteDbFiles apaga faculdoug.db, -wal e -shm', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'faculdoug-files-'));
    for (const f of DB_FILES) writeFileSync(join(dir, f), 'x');
    deleteDbFiles(dir);
    for (const f of DB_FILES) expect(existsSync(join(dir, f))).toBe(false);
    rmSync(dir, { recursive: true, force: true });
  });

  it('DELETE segue a ordem de §7.4: trava, fecha, apaga os arquivos, apaga credencial e cookies, zera, reabre, destrava', async () => {
    await login();
    const order: string[] = [];
    const filesPresent = () => DB_FILES.filter((f) => existsSync(join(dataDir, f))).join(',') || 'nenhum';
    const oldDb = ctx.db;
    const closeQueued = oldDb.closeQueued.bind(oldDb);
    oldDb.closeQueued = () => {
      order.push('close');
      return closeQueued();
    };
    const clearCred = ctx.sessions.clear.bind(ctx.sessions);
    ctx.sessions.clear = () => {
      order.push(`clear-credential(arquivos:${filesPresent()})`);
      clearCred();
    };
    const clearCookies = ctx.moodle.http.clearCookies.bind(ctx.moodle.http);
    ctx.moodle.http.clearCookies = () => {
      order.push('clear-cookies');
      return clearCookies();
    };
    ctx.authProblem = { moodle: 'invalid_credentials', guri: null };
    ctx.syncGate = {
      lockAndWait: () => {
        order.push('lock');
        return Promise.resolve();
      },
      unlock: () => {
        order.push(`unlock(authProblem:${String(ctx.authProblem.moodle)},db:${ctx.db === oldDb ? 'antigo' : 'novo'})`);
      },
    };
    expect((await req('/api/session', { method: 'DELETE', headers: MUT })).status).toBe(204);
    expect(order).toEqual([
      'lock',
      'clear-cookies',
      'close',
      'clear-credential(arquivos:nenhum)',
      'clear-cookies',
      'unlock(authProblem:null,db:novo)',
    ]);
    expect(await getMeta(ctx.db, 'schema_version')).toBe(String(MIGRATIONS.length));
  });

  it('falha no chaveiro ao apagar: DELETE não responde 204, termina a limpeza, destrava e o banco segue utilizável', async () => {
    await login();
    ctx.authProblem = { moodle: 'invalid_credentials', guri: null };
    const unlocked: boolean[] = [];
    ctx.syncGate = { lockAndWait: () => Promise.resolve(), unlock: () => void unlocked.push(true) };
    ctx.sessions.clear = () => {
      throw new Error('chaveiro negou');
    };
    const res = await req('/api/session', { method: 'DELETE', headers: MUT });
    expect(res.status).toBe(500);
    expect(unlocked).toEqual([true]);
    expect(ctx.moodle.currentSession).toBeNull();
    expect(ctx.authProblem).toEqual({ moodle: null, guri: null });
    expect(await getMeta(ctx.db, 'schema_version')).toBe(String(MIGRATIONS.length));
    expect((await req('/api/session', { headers: API })).status).toBe(200);
  });

  it('dois DELETE concorrentes não se atropelam', async () => {
    await login();
    const [a, b] = await Promise.all([
      req('/api/session', { method: 'DELETE', headers: MUT }),
      req('/api/session', { method: 'DELETE', headers: MUT }),
    ]);
    expect([a.status, b.status]).toEqual([204, 204]);
    expect(await getMeta(ctx.db, 'schema_version')).toBe(String(MIGRATIONS.length));
  });

  it('POST com matrícula diferente da gravada apaga os dados anteriores antes de gravar', async () => {
    await login();
    await setMeta(ctx.db, 'username', '1111111111');
    await setMeta(ctx.db, 'first_name', 'Outro');
    await ctx.db.run("INSERT INTO sync_runs (source, started_at) VALUES ('moodle', 1)");
    const res = await login();
    expect(res.status).toBe(200);
    expect(await getMeta(ctx.db, 'username')).toBe('0000000000');
    expect(await getMeta(ctx.db, 'first_name')).toBeNull();
    expect(await ctx.db.all('SELECT * FROM sync_runs')).toHaveLength(0);
  });

  it('mesma matrícula não apaga os dados', async () => {
    await login();
    await setMeta(ctx.db, 'first_name', 'Aluno');
    await login();
    expect(await getMeta(ctx.db, 'first_name')).toBe('Aluno');
  });

  it('POST bem-sucedido com as duas fontes ok zera as duas pausas', async () => {
    ctx.authProblem = { moodle: 'session_expired', guri: 'captcha_required' };
    await saveAuthProblem(ctx);
    await login();
    expect(ctx.authProblem).toEqual({ moodle: null, guri: null });
    expect(await getMeta(ctx.db, 'auth_problem_moodle')).toBe('');
    expect(await getMeta(ctx.db, 'auth_problem_guri')).toBe('');
  });

  it('authProblem persistido é carregado ao iniciar', async () => {
    await setMeta(ctx.db, 'auth_problem_guri', 'captcha_required');
    ctx.db.close();
    await build();
    expect(ctx.authProblem).toEqual({ moodle: null, guri: 'captcha_required' });
  });

  it('redação de log: a senha não aparece em nenhuma linha', async () => {
    await login('0000000000', 'senha-teste');
    await login('0000000000', 'senha-teste-errada');
    await req('/api/session', { headers: API });
    expect(logs.length).toBeGreaterThan(0);
    const all = logs.join('\n');
    expect(all.split('senha-teste').length - 1).toBe(0);
  });

  it('logger redige password e senha', () => {
    const logger = captureLogger();
    logger.info({ password: 'p1', senha: 'p2', body: { password: 'p3' } }, 'x');
    expect(logs.join('')).not.toMatch(/p1|p2|p3/);
  });

  it("guri-down responde 200 com guri 'unavailable' e authProblem.guri 'session_expired'", async () => {
    await scenario('guri-down');
    const res = await login();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ authenticated: true, sources: { moodle: 'ok', guri: 'unavailable' } });
    expect(ctx.authProblem).toEqual({ moodle: null, guri: 'session_expired' });
  });

  it("moodle-down com o GURI ok responde 200 com moodle 'unavailable'", async () => {
    await scenario('moodle-down');
    const res = await login();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ authenticated: true, sources: { moodle: 'unavailable', guri: 'ok' } });
    expect(ctx.authProblem).toEqual({ moodle: 'session_expired', guri: null });
  });

  it("captcha responde 200 com guri 'captcha_required' e authProblem.guri 'captcha_required'", async () => {
    await scenario('captcha');
    const res = await login();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ authenticated: true, sources: { moodle: 'ok', guri: 'captcha_required' } });
    expect(ctx.authProblem).toEqual({ moodle: null, guri: 'captcha_required' });
  });

  it('POST /api/session/logout responde 204, chama os dois logouts, apaga as sessões e mantém a base', async () => {
    await login();
    const res = await req('/api/session/logout', { method: 'POST', headers: MUT });
    expect(res.status).toBe(204);
    expect(mock.state.counters.moodleLogouts).toBe(1);
    expect(mock.state.counters.guriLogouts).toBe(1);
    expect(ctx.sessions.load()).toBeNull();
    const s = (await (await req('/api/session', { headers: API })).json()) as { authenticated: boolean };
    expect(s.authenticated).toBe(false);
    expect(await getMeta(ctx.db, 'username')).toBe('0000000000');
  });

  it('GET /api/session não tem o campo keyring', async () => {
    const s = (await (await req('/api/session', { headers: API })).json()) as Record<string, unknown>;
    expect('keyring' in s).toBe(false);
  });
});

describe('chaveiro', () => {
  const entry = (over: Partial<KeyringEntry>): (() => KeyringEntry) => {
    let stored: string | null = null;
    return () => ({
      getPassword: () => stored,
      setPassword: (p: string) => {
        stored = p;
      },
      deletePassword: () => {
        stored = null;
        return true;
      },
      ...over,
    });
  };

  it('grava no chaveiro quando disponível', async () => {
    ctx.db.close();
    let saved = '';
    await build({ credentials: 'keyring' }, entry({ setPassword: (p) => void (saved = p) }));
    expect(ctx.sessions.keyring).toBe('available');
    expect((await login()).status).toBe(200);
    const parsed = JSON.parse(saved) as Record<string, unknown>;
    expect(parsed.username).toBe('0000000000');
    expect(typeof parsed.moodle).toBe('string');
    expect(typeof parsed.guri).toBe('string');
    expect('password' in parsed).toBe(false);
  });

  it('Entry lançando erro ao ler leva a keyring unavailable e memória', async () => {
    ctx.db.close();
    await build(
      { credentials: 'keyring' },
      entry({
        getPassword: () => {
          throw new Error('sem Secret Service');
        },
      }),
    );
    expect((await login()).status).toBe(200);
    const s = (await (await req('/api/session', { headers: API })).json()) as Record<string, unknown>;
    expect(s).toMatchObject({ authenticated: true });
    expect(ctx.sessions.mode).toBe('memory');
  });

  it('Entry lançando erro ao gravar leva a keyring unavailable, sessão só em memória', async () => {
    ctx.db.close();
    await build(
      { credentials: 'keyring' },
      entry({
        setPassword: () => {
          throw new Error('negado');
        },
      }),
    );
    expect((await login()).status).toBe(200);
    expect(ctx.sessions.keyring).toBe('unavailable');
    expect(ctx.sessions.load()?.username).toBe('0000000000');
  });

  it('carrega sessão existente do chaveiro e apaga no DELETE', async () => {
    ctx.db.close();
    let stored: string | null = JSON.stringify({ username: '0000000000', moodle: '[]', guri: null, savedAt: 0 });
    await build(
      { credentials: 'keyring' },
      entry({
        getPassword: () => stored,
        deletePassword: () => {
          stored = null;
          return true;
        },
      }),
    );
    expect(ctx.sessions.load()?.username).toBe('0000000000');
    await req('/api/session', { method: 'DELETE', headers: MUT });
    expect(stored).toBeNull();
    expect(ctx.sessions.load()).toBeNull();
  });

  it('falha real do chaveiro ao apagar faz o DELETE falhar em vez de responder 204', async () => {
    ctx.db.close();
    await build(
      { credentials: 'keyring' },
      entry({
        deletePassword: () => {
          throw new Error('acesso negado');
        },
      }),
    );
    await login();
    expect((await req('/api/session', { method: 'DELETE', headers: MUT })).status).toBe(500);
  });

  it('depois de cair para memory, o DELETE ainda tenta apagar o que foi gravado no chaveiro', async () => {
    ctx.db.close();
    let stored: string | null = JSON.stringify({ username: '0000000000', moodle: '[]', guri: null, savedAt: 0 });
    let writes = 0;
    await build(
      { credentials: 'keyring' },
      entry({
        getPassword: () => stored,
        setPassword: () => {
          writes++;
          throw new Error('negado');
        },
        deletePassword: () => {
          stored = null;
          return true;
        },
      }),
    );
    await login();
    expect(writes).toBe(1);
    expect(ctx.sessions.keyring).toBe('unavailable');
    expect((await req('/api/session', { method: 'DELETE', headers: MUT })).status).toBe(204);
    expect(stored).toBeNull();
  });

  it('leitura ok, gravação cai para memory e exclusão falha: DELETE não responde 204', async () => {
    ctx.db.close();
    await build(
      { credentials: 'keyring' },
      entry({
        getPassword: () => null,
        setPassword: () => {
          throw new Error('gravação negada');
        },
        deletePassword: () => {
          throw new Error('exclusão negada');
        },
      }),
    );
    expect((await login()).status).toBe(200);
    expect(ctx.sessions.keyring).toBe('unavailable');
    const res = await req('/api/session', { method: 'DELETE', headers: MUT });
    expect(res.status).not.toBe(204);
    expect(res.status).toBe(500);
  });

  it('chaveiro inteiramente indisponível não trava o DELETE', async () => {
    ctx.db.close();
    await build({ credentials: 'keyring' }, () => {
      throw new Error('sem Secret Service');
    });
    await login();
    expect((await req('/api/session', { method: 'DELETE', headers: MUT })).status).toBe(204);
    expect(ctx.sessions.load()).toBeNull();
  });
});

describe('inicialização', () => {
  it('com FACULDOUG_WEB_DIST inexistente imprime "Rode `pnpm build` primeiro." e retorna 1', async () => {
    const lines: string[] = [];
    const code = await startServer({ config: testConfig({ webDist: join(dataDir, 'nao-existe') }), print: (l) => lines.push(l) });
    expect(code).toBe(1);
    expect(lines).toEqual(['Rode `pnpm build` primeiro.']);
  });

  it('instância única: a segunda execução imprime "já está rodando" e retorna 0', async () => {
    const lines: string[] = [];
    const opened: string[] = [];
    const port = await freePort();
    const config = testConfig({ port });
    const first = await startServer({ config, logger: captureLogger(), print: (l) => lines.push(l) });
    expect(typeof first).toBe('object');
    try {
      const second = await startServer({
        config: testConfig({ port, dataDir: mkdtempSync(join(tmpdir(), 'faculdoug-test-')) }),
        open: true,
        print: (l) => lines.push(l),
        openBrowser: (u) => opened.push(u),
      });
      expect(second).toBe(0);
      expect(lines.at(-1)).toBe(`faculdoug já está rodando em http://127.0.0.1:${port}`);
      expect(opened).toEqual([`http://127.0.0.1:${port}`]);
    } finally {
      if (typeof first === 'object') await first.close();
    }
  });

  it('escuta só em 127.0.0.1 e responde health pelo socket real', async () => {
    const port = await freePort();
    const config = testConfig({ port });
    const running = await startServer({ config, logger: captureLogger(), print: () => undefined });
    if (typeof running === 'number') throw new Error('não subiu');
    try {
      expect(running.address).toEqual({ address: '127.0.0.1', port });
      const res = await fetch(`http://127.0.0.1:${port}/api/health`, { headers: { 'X-Faculdoug': '1' } });
      expect(((await res.json()) as { app: string }).app).toBe('faculdoug');
    } finally {
      await running.close();
    }
  });
});
