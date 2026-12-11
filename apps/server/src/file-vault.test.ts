// Cofre em arquivo (design §5 e §12 da change add-vps-hosting). Tudo roda num diretório temporário, com chave gerada no
// teste; o chaveiro real continua bloqueado por test-support/keyring-guard.ts.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../packages/mock-unipampa/src/server';
import { createApp } from './app';
import { loadConfig, REPO_ROOT, type Config } from './config';
import { createContext, type AppContext } from './context';
import { fileEntryFactory } from './file-vault';
import { createLogger } from './security';

const POSIX = process.platform !== 'win32';
const SECRET = 'senha-teste-cofre';
/** A senha que o mock aceita no login. */
const MOCK_PASSWORD = 'senha-teste';

let root: string;
let dir: string;
let keyFile: string;

const newKey = (path = keyFile) => writeFileSync(path, `  ${randomBytes(32).toString('hex')}\n`);
const vault = () => fileEntryFactory({ dir, keyFile });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'faculdoug-vault-'));
  dir = join(root, 'credentials');
  keyFile = join(root, 'credentials.key');
  newKey();
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('fileEntryFactory', () => {
  it('ida e volta: o que foi gravado volta igual, inclusive depois de uma fábrica nova', () => {
    vault()('unipampa').setPassword(SECRET);
    expect(vault()('unipampa').getPassword()).toBe(SECRET);
    vault()('unipampa').setPassword('outra');
    expect(vault()('unipampa').getPassword()).toBe('outra');
  });

  it('cada entrada é o arquivo <dir>/<nome>.enc no formato v1:, sem o texto puro', () => {
    for (const name of ['unipampa', 'google-client', 'google-token']) vault()(name).setPassword(`${SECRET}-${name}`);
    for (const name of ['unipampa', 'google-client', 'google-token']) {
      const raw = readFileSync(join(dir, `${name}.enc`), 'utf8');
      expect(raw.startsWith('v1:')).toBe(true);
      expect(raw).not.toContain(SECRET);
      // iv (12) + tag (16) + texto cifrado do mesmo tamanho do texto
      expect(Buffer.from(raw.slice(3), 'base64').length).toBe(12 + 16 + Buffer.byteLength(`${SECRET}-${name}`));
    }
    expect(existsSync(join(dir, 'unipampa.enc.tmp'))).toBe(false);
  });

  it('o mesmo texto gravado duas vezes gera arquivos diferentes (iv novo a cada gravação)', () => {
    vault()('unipampa').setPassword(SECRET);
    const a = readFileSync(join(dir, 'unipampa.enc'), 'utf8');
    vault()('unipampa').setPassword(SECRET);
    expect(readFileSync(join(dir, 'unipampa.enc'), 'utf8')).not.toBe(a);
  });

  it('arquivo inexistente devolve null', () => {
    expect(vault()('unipampa').getPassword()).toBeNull();
  });

  it('chave errada lança', () => {
    vault()('unipampa').setPassword(SECRET);
    newKey();
    expect(() => vault()('unipampa').getPassword()).toThrow();
  });

  it('arquivo adulterado lança', () => {
    vault()('unipampa').setPassword(SECRET);
    const path = join(dir, 'unipampa.enc');
    const bytes = Buffer.from(readFileSync(path, 'utf8').slice(3), 'base64');
    bytes[bytes.length - 1] = (bytes[bytes.length - 1] ?? 0) ^ 1;
    writeFileSync(path, `v1:${bytes.toString('base64')}`);
    expect(() => vault()('unipampa').getPassword()).toThrow();
  });

  it('arquivo renomeado lança (o AAD é o nome da entrada)', () => {
    vault()('google-token').setPassword(SECRET);
    renameSync(join(dir, 'google-token.enc'), join(dir, 'google-client.enc'));
    expect(() => vault()('google-client').getPassword()).toThrow();
  });

  it('formato desconhecido lança', () => {
    vault()('unipampa').setPassword(SECRET);
    writeFileSync(join(dir, 'unipampa.enc'), 'v2:abc');
    expect(() => vault()('unipampa').getPassword()).toThrow();
    writeFileSync(join(dir, 'unipampa.enc'), 'v1:');
    expect(() => vault()('unipampa').getPassword()).toThrow();
  });

  it('chave ausente ou inválida lança na leitura e na gravação, sem a chave na mensagem', () => {
    rmSync(keyFile);
    expect(() => vault()('unipampa').getPassword()).toThrow();
    expect(() => vault()('unipampa').setPassword(SECRET)).toThrow();
    for (const bad of ['abc', 'z'.repeat(64), 'ab'.repeat(31), 'ab'.repeat(33)]) {
      writeFileSync(keyFile, bad);
      const err = (() => {
        try {
          vault()('unipampa').getPassword();
        } catch (e) {
          return e as Error;
        }
        return null;
      })();
      expect(err).toBeInstanceOf(Error);
      expect(err?.message).not.toContain(bad);
      expect(err?.message).not.toContain(keyFile);
    }
  });

  it('deletePassword apaga o arquivo e devolve true; arquivo inexistente devolve false', () => {
    vault()('unipampa').setPassword(SECRET);
    expect(vault()('unipampa').deletePassword()).toBe(true);
    expect(existsSync(join(dir, 'unipampa.enc'))).toBe(false);
    expect(vault()('unipampa').deletePassword()).toBe(false);
  });

  it('deletePassword não precisa da chave', () => {
    vault()('unipampa').setPassword(SECRET);
    rmSync(keyFile);
    expect(vault()('unipampa').deletePassword()).toBe(true);
  });

  it('a chave é lida a cada criação de entrada', () => {
    const factory = vault();
    factory('unipampa').setPassword(SECRET);
    newKey();
    expect(() => factory('unipampa').getPassword()).toThrow();
  });

  it('recusa nome de entrada fora do formato', () => {
    expect(() => vault()('../fora')).toThrow();
  });

  it.skipIf(!POSIX)('no POSIX, o arquivo tem modo 0600 e o diretório 0700', () => {
    vault()('unipampa').setPassword(SECRET);
    expect(statSync(join(dir, 'unipampa.enc')).mode & 0o777).toBe(0o600);
    expect(statSync(dir).mode & 0o777).toBe(0o700);
  });
});

describe('modo file no servidor', () => {
  let mock: RunningMock;
  let dataDir: string;
  let ctx: AppContext | undefined;
  const PORT = 4317;
  const ORIGIN = `http://127.0.0.1:${PORT}`;
  const MUT = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}`, Origin: ORIGIN, 'content-type': 'application/json' };
  const API = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}` };

  beforeAll(async () => {
    mock = await startMock({ port: 0 });
  });
  afterAll(async () => {
    await mock.close();
  });
  beforeEach(async () => {
    await fetch(`${mock.url}/__reset`, { method: 'POST' });
    dataDir = join(root, 'data');
  });
  afterEach(async () => {
    if (ctx) {
      await ctx.scheduler.stop();
      await ctx.google.scheduler.stop();
      ctx.db.close();
      ctx = undefined;
    }
  });

  function fileConfig(over: Partial<Config> = {}): Config {
    return {
      ...loadConfig({ FACULDOUG_CREDENTIALS: 'file', FACULDOUG_CREDENTIALS_KEY_FILE: keyFile }),
      port: PORT,
      dataDir,
      moodleBaseUrl: `${mock.url}/moodle`,
      guriBaseUrl: `${mock.url}/guri/`,
      googleBaseUrl: `${mock.url}/google`,
      webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'),
      ...over,
    };
  }

  async function start(over: Partial<Config> = {}) {
    if (ctx) {
      await ctx.scheduler.stop();
      await ctx.google.scheduler.stop();
      ctx.db.close();
    }
    ctx = await createContext({ config: fileConfig(over), logger: createLogger({ write: () => undefined }), syncRunner: () => Promise.resolve(), google: { syncRunner: () => Promise.resolve() } });
    return { ctx, app: createApp(ctx) };
  }

  const credentialsDir = () => join(dataDir, 'credentials');

  it('SessionStore(file) sobrevive a um novo createContext, e unipampa-sessions.enc não contém cookies nem senha em claro', async () => {
    const first = await start();
    const login = await first.app.request(`${ORIGIN}/api/session`, { method: 'POST', headers: MUT, body: JSON.stringify({ username: '0000000000', password: MOCK_PASSWORD }) });
    expect(login.status).toBe(200);
    const savedBefore = first.ctx.sessions.load()!;
    const rawEnc = readFileSync(join(credentialsDir(), 'unipampa-sessions.enc'), 'utf8');
    expect(rawEnc).not.toContain(MOCK_PASSWORD);
    expect(rawEnc).not.toContain('MoodleSession');
    expect(rawEnc).not.toContain('PHPSESSID');
    const second = await start();
    expect(second.ctx.sessions.load()).toEqual(savedBefore);
    expect(second.ctx.sessions.keyring).toBe('available');
  });

  it('com outra chave: sessões em memory, keyring unavailable, e o servidor segue respondendo', async () => {
    const first = await start();
    first.ctx.sessions.save({ username: '0000000000', moodle: '[{"key":"MoodleSession","value":"x"}]', guri: null, savedAt: 0 });
    first.ctx.google.saveClient({ clientId: 'mock-client.apps.googleusercontent.com', clientSecret: 'segredo-ficticio' });
    newKey();
    const second = await start();
    expect(second.ctx.sessions.load()).toBeNull();
    expect(second.ctx.sessions.keyring).toBe('unavailable');
    expect(second.ctx.google.store.keyring).toBe('unavailable');
    expect((await second.app.request(`${ORIGIN}/api/health`, { headers: API })).status).toBe(200);
    // Os arquivos antigos ficam no disco (design §11).
    expect(existsSync(join(credentialsDir(), 'unipampa-sessions.enc'))).toBe(true);
  });

  it('"Sair e apagar dados" apaga unipampa-sessions.enc, google-client.enc e google-token.enc', async () => {
    const { ctx: c, app } = await start();
    c.sessions.save({ username: '0000000000', moodle: '[]', guri: null, savedAt: 0 });
    c.google.saveClient({ clientId: 'mock-client.apps.googleusercontent.com', clientSecret: 'segredo-ficticio' });
    c.google.store.token.save({ refreshToken: 'rt-ficticio', scopes: ['openid'], email: 'aluno@exemplo.edu', sub: '1' });
    for (const n of ['unipampa-sessions', 'google-client', 'google-token']) expect(existsSync(join(credentialsDir(), `${n}.enc`))).toBe(true);
    expect((await app.request(`${ORIGIN}/api/session`, { method: 'DELETE', headers: MUT })).status).toBe(204);
    for (const n of ['unipampa-sessions', 'google-client', 'google-token']) expect(existsSync(join(credentialsDir(), `${n}.enc`))).toBe(false);
  });

  it('unipampa.enc antigo é sobrescrito e apagado no createContext e o log tem legacy_password_removed', async () => {
    mkdirSync(credentialsDir(), { recursive: true });
    const legacy = join(credentialsDir(), 'unipampa.enc');
    writeFileSync(legacy, 'v1:conteudo-antigo-da-senha');
    const logs: string[] = [];
    const logger = createLogger(
      new Writable({
        write(chunk: Buffer, _enc, cb) {
          logs.push(chunk.toString('utf8'));
          cb();
        },
      }),
    );
    const c = await createContext({ config: fileConfig(), logger, syncRunner: () => Promise.resolve(), google: { syncRunner: () => Promise.resolve() } });
    try {
      expect(existsSync(legacy)).toBe(false);
      expect(logs.some((l) => l.includes('legacy_password_removed'))).toBe(true);
    } finally {
      await c.scheduler.stop();
      await c.google.scheduler.stop();
      c.db.close();
    }
  });

  it('desconectar e apagar os dados Google apaga google-token.enc e google-client.enc', async () => {
    const { ctx: c, app } = await start();
    c.google.saveClient({ clientId: 'mock-client.apps.googleusercontent.com', clientSecret: 'segredo-ficticio' });
    c.google.store.token.save({ refreshToken: 'rt-ficticio', scopes: ['openid'], email: 'aluno@exemplo.edu', sub: '1' });
    expect((await app.request(`${ORIGIN}/api/google/connection`, { method: 'DELETE', headers: MUT })).status).toBe(204);
    expect(existsSync(join(credentialsDir(), 'google-token.enc'))).toBe(false);
    expect(existsSync(join(credentialsDir(), 'google-client.enc'))).toBe(true);
    expect((await app.request(`${ORIGIN}/api/google/client`, { method: 'DELETE', headers: MUT })).status).toBe(204);
    expect(existsSync(join(credentialsDir(), 'google-client.enc'))).toBe(false);
  });
});
