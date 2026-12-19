import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { getMeta, setMeta } from '@faculdoug/core';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../packages/mock-unipampa/src/server';
import { loadConfig, REPO_ROOT, type Config } from './config';
import { saveAuthProblem, type AppContext } from './context';
import { startServer } from './main';
import { accessLog, createLogger } from './security';
import { appPageCsp, DEFAULT_CSP } from './public-headers';
import { createTestApp, type TestApp } from './test-support/context';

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
let t: TestApp;
let logs: string[];

function testConfig(over: Partial<Config> = {}): Config {
  return {
    ...loadConfig({}),
    port: PORT,
    dataDir,
    moodleBaseUrl: `${mock.url}/moodle`,
    guriBaseUrl: `${mock.url}/guri/`,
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
async function build(over: Partial<Config> = {}, masterKey?: Buffer) {
  t = await createTestApp({ config: testConfig(over), logger: captureLogger(), masterKey, syncRunner: () => Promise.resolve() });
  ctx = t.ctx;
}

/** Reinício sobre o mesmo `dataDir` e a mesma chave mestra. */
async function restart(over: Partial<Config> = {}) {
  const masterKey = t.masterKey;
  await t.close();
  await build(over, masterKey);
}

const req = (path: string, init: RequestInit = {}) => t.app.request(`${ORIGIN}${path}`, init);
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
  await t.close();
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
    await restart({ nodeEnv: 'development' });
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
      await restart({ publicOrigin: PUBLIC });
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

describe('Cache-Control: no-store na API (design §5.3 da change harden-pentest-findings)', () => {
  it('em /api/health', async () => {
    const res = await req('/api/health', { headers: API });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('num 401 do despacho', async () => {
    const res = await req('/api/notes', { headers: { ...API, cookie: 'faculdoug_session=invalido' } });
    expect(res.status).toBe(401);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('no 302 do callback do Google', async () => {
    const res = await req('/api/google/callback?code=x&state=y', { headers: { Host: `127.0.0.1:${PORT}`, cookie: 'faculdoug_session=invalido' } });
    expect(res.status).toBe(302);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('no 403 de POST /api/session sem X-Faculdoug', async () => {
    const res = await req('/api/session', { method: 'POST', headers: { Host: `127.0.0.1:${PORT}`, Origin: ORIGIN, 'content-type': 'application/json' }, body: '{}' });
    expect(res.status).toBe(403);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('no 413 de Content-Length: 262145', async () => {
    const res = await req('/api/notes', { method: 'POST', headers: { ...MUT, 'content-length': '262145' } });
    expect(res.status).toBe(413);
    expect(res.headers.get('cache-control')).toBe('no-store');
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
    expect(await res.json()).toEqual({ ok: true, app: 'faculdoug' });
  });

  it('404 com DEFAULT_CSP para caminhos com ponto e para /assets/ ausente (design §6 da change harden-pentest-findings)', async () => {
    for (const path of ['/.vite/manifest.json', '/%2evite/manifest.json', '/.env', '/assets/nao-existe.js']) {
      const res = await req(path, { headers: API });
      expect(res.status, path).toBe(404);
      expect(res.headers.get('content-security-policy'), path).toBe(DEFAULT_CSP);
    }
  });

  it('um arquivo que existe em /assets/ continua 200', async () => {
    const webDist = mkdtempSync(join(tmpdir(), 'faculdoug-webdist-'));
    try {
      writeFileSync(join(webDist, 'index.html'), '<!doctype html><title>t</title>');
      mkdirSync(join(webDist, 'assets'));
      writeFileSync(join(webDist, 'assets', 'x.js'), 'console.log(1);');
      await restart({ webDist });
      const res = await req('/assets/x.js', { headers: API });
      expect(res.status).toBe(200);
      expect(await res.text()).toBe('console.log(1);');
    } finally {
      rmSync(webDist, { recursive: true, force: true });
    }
  });

  it('/sw.js com os cabeçalhos do service worker; ausente no build dá 404, nunca a SPA (add-push-notifications §4.3)', async () => {
    const webDist = mkdtempSync(join(tmpdir(), 'faculdoug-webdist-'));
    try {
      writeFileSync(join(webDist, 'index.html'), '<!doctype html><title>t</title>');
      await restart({ webDist });
      const missing = await req('/sw.js', { headers: API });
      expect(missing.status).toBe(404);
      expect(await missing.text()).not.toContain('<title>');
      writeFileSync(join(webDist, 'sw.js'), 'self.addEventListener(\'push\', () => {});');
      const res = await req('/sw.js', { headers: API });
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
      expect(res.headers.get('cache-control')).toBe('no-cache');
      expect(res.headers.get('service-worker-allowed')).toBe('/');
      expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'");
      expect(await res.text()).toContain('push');
      const page = await req('/app', { headers: API });
      expect(page.headers.get('content-security-policy')).toContain("worker-src 'self'");
    } finally {
      rmSync(webDist, { recursive: true, force: true });
    }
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

// Os cenários de conta, termos, limite e cookie ficam em session-routes.test.ts (design §16.3 da change
// add-multi-user-sessions); aqui ficam os desfechos do login e da sessão da fase S, por aluno.
describe('sessão', () => {
  it('POST válido (mock) responde 200 e grava as sessões no cofre do aluno', async () => {
    const res = await login();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ authenticated: true, firstName: null, sources: { moodle: 'ok', guri: 'ok' } });
    const saved = ctx.sessions.load();
    expect(saved).not.toBeNull();
    expect(saved?.username).toBe('0000000000');
    expect(saved?.moodle).not.toBeNull();
    expect(saved?.guri).not.toBeNull();
    expect(JSON.stringify(saved)).not.toContain('senha-teste');
    const session = (await (await req('/api/session', { headers: API })).json()) as Record<string, unknown>;
    expect(session).toMatchObject({ authenticated: true, username: '0000000000', termsAccepted: true, termsVersion: '1', authProblem: { moodle: null, guri: null } });
  });

  it('GET /api/session sem cookie', async () => {
    t.setCookie(null);
    const session = await (await req('/api/session', { headers: API })).json();
    expect(session).toEqual({ authenticated: false, termsVersion: '1', authProblem: { moodle: null, guri: null } });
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
    await restart({ moodleBaseUrl: 'http://127.0.0.1:1/moodle', guriBaseUrl: 'http://127.0.0.1:1/guri/' });
    const res = await login();
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'unipampa_unreachable' });
    expect(ctx.sessions.load()).toBeNull();
  }, 60000);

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
    await restart();
    expect(ctx.authProblem).toEqual({ moodle: null, guri: 'captcha_required' });
  });

  it('redação de log: a senha e o cookie não aparecem em nenhuma linha', async () => {
    await login('0000000000', 'senha-teste');
    await login('0000000000', 'senha-teste-errada');
    await req('/api/session', { headers: API });
    expect(logs.length).toBeGreaterThan(0);
    const all = logs.join('\n');
    expect(all.split('senha-teste').length - 1).toBe(0);
    expect(all).not.toContain(t.cookie()!);
  });

  it('logger redige password, senha, token e set-cookie', () => {
    const logger = captureLogger();
    logger.info({ password: 'p1', senha: 'p2', body: { password: 'p3' }, session: { token: 'p4' }, res: { headers: { 'set-cookie': 'p5' } } }, 'x');
    expect(logs.join('')).not.toMatch(/p1|p2|p3|p4|p5/);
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

describe('inicialização', () => {
  it('com FACULDOUG_WEB_DIST inexistente imprime "Rode `pnpm build` primeiro." e retorna 1', async () => {
    const lines: string[] = [];
    const code = await startServer({ config: testConfig({ webDist: join(dataDir, 'nao-existe') }), masterKey: randomBytes(32), print: (l) => lines.push(l) });
    expect(code).toBe(1);
    expect(lines).toEqual(['Rode `pnpm build` primeiro.']);
  });

  it('instância única: a segunda execução imprime "já está rodando" e retorna 0', async () => {
    const lines: string[] = [];
    const opened: string[] = [];
    const port = await freePort();
    const config = testConfig({ port });
    const first = await startServer({ config, logger: captureLogger(), masterKey: randomBytes(32), print: (l) => lines.push(l) });
    expect(typeof first).toBe('object');
    try {
      const second = await startServer({
        config: testConfig({ port, dataDir: mkdtempSync(join(tmpdir(), 'faculdoug-test-')) }),
        open: true,
        masterKey: randomBytes(32),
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
    const running = await startServer({ config, logger: captureLogger(), masterKey: randomBytes(32), print: () => undefined });
    if (typeof running === 'number') throw new Error('não subiu');
    try {
      expect(running.address).toEqual({ address: '127.0.0.1', port });
      expect(running.server.config.port).toBe(port);
      expect(running.requestTimeoutMs).toBe(3_600_000);
      const res = await fetch(`http://127.0.0.1:${port}/api/health`, { headers: { 'X-Faculdoug': '1' } });
      expect(((await res.json()) as { app: string }).app).toBe('faculdoug');
    } finally {
      await running.close();
    }
  });

  describe('prazo do corpo pelo socket real (design §5.1 da change harden-pentest-findings)', () => {
    /** Abre um socket, manda só o cabeçalho e devolve o que chegou e em quanto tempo o socket fechou. */
    function stalled(port: number, path: string, headers: Record<string, string>): Promise<{ data: string; ms: number }> {
      return new Promise((resolve) => {
        const started = Date.now();
        let data = '';
        const socket = connect(port, '127.0.0.1');
        socket.on('data', (d) => (data += d.toString('utf8')));
        socket.on('error', () => undefined);
        socket.once('close', () => resolve({ data, ms: Date.now() - started }));
        const lines = Object.entries({ Host: `127.0.0.1:${port}`, 'Content-Length': '1000', ...headers }).map(([k, v]) => `${k}: ${v}`);
        socket.write(`POST ${path} HTTP/1.1\r\n${lines.join('\r\n')}\r\n\r\n`);
      });
    }

    async function withServer(run: (port: number) => Promise<void>) {
      const port = await freePort();
      const running = await startServer({ config: testConfig({ port }), logger: captureLogger(), masterKey: randomBytes(32), print: () => undefined, bodyDeadlineMs: 300 });
      if (typeof running === 'number') throw new Error('não subiu');
      try {
        await run(port);
      } finally {
        await running.close();
      }
    }

    it('rota de upload sem cookie: 401 e o socket fecha em menos de 2 s', async () => {
      await withServer(async (port) => {
        const r = await stalled(port, '/api/chat/spaces/x/attachments', { 'X-Faculdoug': '1', Origin: `http://127.0.0.1:${port}` });
        expect(r.data).toMatch(/^HTTP\/1\.1 401/);
        expect(r.ms).toBeLessThan(2000);
      });
    });

    it('POST /api/session com corpo parado: o socket fecha em menos de 2 s', async () => {
      await withServer(async (port) => {
        const r = await stalled(port, '/api/session', { 'X-Faculdoug': '1', Origin: `http://127.0.0.1:${port}`, 'Content-Type': 'application/json' });
        expect(r.ms).toBeLessThan(2000);
      });
    });

    it('POST /api/session sem X-Faculdoug e com corpo parado: 403 e o socket fecha em menos de 2 s', async () => {
      await withServer(async (port) => {
        const r = await stalled(port, '/api/session', { Origin: `http://127.0.0.1:${port}`, 'Content-Type': 'application/json' });
        expect(r.data).toMatch(/^HTTP\/1\.1 403/);
        expect(r.ms).toBeLessThan(2000);
      });
    });
  });

  it('startServer sem FACULDOUG_MASTER_KEY_FILE lança FACULDOUG_MASTER_KEY_FILE ausente', async () => {
    const port = await freePort();
    await expect(startServer({ config: testConfig({ port, masterKeyFile: null }), logger: captureLogger(), print: () => undefined })).rejects.toThrow(
      'FACULDOUG_MASTER_KEY_FILE ausente',
    );
  });
});

describe('cabeçalhos públicos (change harden-public-surface)', () => {
  const FIXED = {
    'x-frame-options': 'DENY',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'same-origin',
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-resource-policy': 'same-origin',
    'origin-agent-cluster': '?1',
    'permissions-policy': 'camera=(), microphone=(self), geolocation=()',
    'x-dns-prefetch-control': 'off',
    'x-download-options': 'noopen',
    'x-permitted-cross-domain-policies': 'none',
    'x-xss-protection': '0',
  };
  const PUBLIC = 'https://faculdoug.exemplo.ts.net';
  const PUBLIC_API = { 'X-Faculdoug': '1', Host: 'faculdoug.exemplo.ts.net' };
  function expectFixed(res: Response) {
    for (const [name, value] of Object.entries(FIXED)) expect(res.headers.get(name), name).toBe(value);
  }
  function expectDefault(res: Response) {
    expectFixed(res);
    expect(res.headers.get('content-security-policy')).toBe(DEFAULT_CSP);
  }

  it('A. GET /api/health: cabeçalhos, CSP padrão, sem HSTS', async () => {
    const res = await req('/api/health', { headers: API });
    expect(res.status).toBe(200);
    expectDefault(res);
    expect(res.headers.has('strict-transport-security')).toBe(false);
  });

  it('B. o 403 do Host estranho leva os cabeçalhos', async () => {
    const res = await req('/api/health', { headers: { 'X-Faculdoug': '1', Host: 'evil:4317' } });
    expect(res.status).toBe(403);
    expectDefault(res);
  });

  it('C. /, /index.html, /login, /admin e /app/qualquer levam a CSP da página', async () => {
    for (const path of ['/', '/index.html', '/login', '/admin', '/app/qualquer']) {
      const res = await req(path, { headers: API });
      expect(res.status, path).toBe(200);
      expectFixed(res);
      expect(res.headers.get('content-security-policy'), path).toBe(appPageCsp(await res.text()));
    }
  });

  it('D. o 302 do callback do Google leva os cabeçalhos', async () => {
    const res = await req('/api/google/callback?code=x&state=y', {
      headers: { Host: `127.0.0.1:${PORT}`, cookie: 'faculdoug_session=invalido' },
    });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/app/configuracoes?google=erro');
    expectDefault(res);
  });

  it('E. o 401 e o 404 das rotas de aluno levam os cabeçalhos', async () => {
    const unauth = await req('/api/notes', { headers: { ...API, cookie: 'faculdoug_session=invalido' } });
    expect(unauth.status).toBe(401);
    expectDefault(unauth);
    const missing = await req('/api/inexistente', { headers: API });
    expect(missing.status).toBe(404);
    expectDefault(missing);
  });

  it('F. o 400 do login do admin leva os cabeçalhos', async () => {
    const res = await req('/api/admin/session', { method: 'POST', headers: MUT, body: '{}' });
    expect(res.status).toBe(400);
    expectDefault(res);
  });

  it('G. login e logout levam os cabeçalhos', async () => {
    const res = await login();
    expect(res.status).toBe(200);
    expectDefault(res);
    expect(res.headers.get('set-cookie')).toMatch(/^faculdoug_session=/);
    const out = await req('/api/session/logout', { method: 'POST', headers: MUT });
    expect(out.status).toBe(204);
    expectDefault(out);
  });

  it('H. /index.html passa pelo mesmo handler de /', async () => {
    await restart({ publicOrigin: PUBLIC });
    const root = await (await req('/', { headers: API })).text();
    const index = await (await req('/index.html', { headers: API })).text();
    expect(index).toBe(root);
    expect(root).toContain('og:image');
    expect(index).toContain('og:image');
  });

  it('I. com origem pública, HSTS só no host público e tags de prévia em /', async () => {
    await restart({ publicOrigin: PUBLIC });
    const pub = await req('/api/health', { headers: PUBLIC_API });
    expect(pub.headers.get('strict-transport-security')).toBe('max-age=31536000');
    const local = await req('/api/health', { headers: API });
    expect(local.headers.has('strict-transport-security')).toBe(false);
    const page = await req('/', { headers: { Host: 'faculdoug.exemplo.ts.net' } });
    expect(page.headers.get('strict-transport-security')).toBe('max-age=31536000');
    expect(await page.text()).toContain('<meta property="og:image" content="https://faculdoug.exemplo.ts.net/og-image.png" />');
  });

  it('J. sem origem pública, nenhum host recebe HSTS', async () => {
    const pub = await req('/api/health', { headers: PUBLIC_API });
    expect(pub.status).toBe(403);
    expect(pub.headers.has('strict-transport-security')).toBe(false);
    const local = await req('/api/health', { headers: API });
    expect(local.status).toBe(200);
    expect(local.headers.has('strict-transport-security')).toBe(false);
  });

  it('K. o 404 de rota inexistente fora de /api leva os cabeçalhos', async () => {
    const res = await req('/nao-existe', { method: 'POST', headers: MUT });
    expect(res.status).toBe(404);
    expectDefault(res);
  });
});

describe('accessLog sem ids de espaço e de mensagem (add-chat-mail-attachments §14.5)', () => {
  it('mascara os ids do Chat e do Gmail nos quatro exemplos', async () => {
    const logger = captureLogger();
    const app = new Hono().use(accessLog(logger)).all('*', (c) => c.text('ok'));
    const paths = ['/api/chat/spaces/grupo-es/messages/abc/attachments/0', '/api/chat/spaces/grupo-es/attachments', '/api/mail/messages/m1/attachments/2', '/api/chat/spaces'];
    for (const p of paths) await app.request(p);
    const logged = logs.map((l) => (JSON.parse(l) as { path: string }).path);
    expect(logged).toEqual(['/api/chat/spaces/:id/messages/:msg/attachments/0', '/api/chat/spaces/:id/attachments', '/api/mail/messages/:id/attachments/2', '/api/chat/spaces']);
    expect(logs.join('')).not.toContain('grupo-es');
    expect(logs.join('')).not.toContain('abc');
  });
});

describe('accessLog sem o id do aparelho de push (harden-delta-review-findings)', () => {
  it('troca o id por :id na rota e em qualquer subcaminho; a lista de aparelhos fica igual', async () => {
    const logger = captureLogger();
    const app = new Hono().use(accessLog(logger)).all('*', (c) => c.text('ok'));
    const id = 'ab'.repeat(32);
    for (const p of [`/api/push/subscriptions/${id}`, `/api/push/subscriptions/${id}/x`, '/api/push/subscriptions']) await app.request(p, { method: 'DELETE' });
    const logged = logs.map((l) => (JSON.parse(l) as { path: string }).path);
    expect(logged).toEqual(['/api/push/subscriptions/:id', '/api/push/subscriptions/:id/x', '/api/push/subscriptions']);
    expect(logs.join('')).not.toContain(id);
  });
});
