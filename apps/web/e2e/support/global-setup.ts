// globalSetup do Vitest E2E: sobe o mock e o servidor em modo mock (design.md §10 e §10.1).
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAdmin } from '../../../server/src/admin/accounts';
import { totpCode } from '../../../server/src/admin/totp';
import { openRegistry } from '../../../server/src/registry/db';
import { APP_URL, MOCK_URL, REPO_ROOT } from './ab';
import { ADMIN_COOKIE_FILE, DATA_DIR_FILE, E2E_ADMIN } from './admin';

const API_HEADERS = { 'X-Faculdoug': '1' };

export function webDistForE2E(): string {
  const dist = join(REPO_ROOT, 'apps', 'web', 'dist');
  return existsSync(join(dist, 'index.html')) ? dist : join(REPO_ROOT, 'apps', 'web', 'e2e', 'fixtures', 'blank');
}

async function responds(url: string, headers: Record<string, string> = {}): Promise<boolean> {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(1000) });
    return res.status < 500;
  } catch {
    return false;
  }
}

async function waitFor(url: string, headers: Record<string, string>, timeoutMs: number, what: string) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await responds(url, headers)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`${what} não respondeu em ${timeoutMs / 1000} s (${url})`);
}

function killTree(child: ChildProcess | undefined) {
  if (!child?.pid || child.exitCode !== null) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else child.kill('SIGTERM');
}

/** Base do Google no servidor do E2E: sempre o mock local (design §15: nenhum teste acessa o Google real). */
export const E2E_GOOGLE_BASE_URL = `${MOCK_URL}/google`;
export const E2E_PUBLIC_ORIGIN = 'https://faculdoug.exemplo.ts.net';

/** Falha se a base do Google do E2E não for o mock em 127.0.0.1. */
export function assertMockGoogle(base: string | undefined): void {
  if (!base || new URL(base).hostname !== '127.0.0.1') {
    throw new Error(`GOOGLE_BASE_URL do E2E precisa apontar para o mock em 127.0.0.1 (veio: ${base ?? 'vazio'})`);
  }
}

/**
 * Estado do servidor do E2E (design §10 da change add-server-status): um `state.json` `ok` numa pasta temporária.
 * Sem vigia (`FACULDOUG_SERVER_WATCH=off`) e sem `FACULDOUG_SYSTEMD_UNIT` (o E2E não roda sob systemd), nenhum aviso
 * entra no registro.
 */
export function createServerStatusFixture(dir: string, now: Date = new Date()): { deployState: string } {
  const deployDir = join(dir, 'deploy');
  mkdirSync(deployDir, { recursive: true });
  const deployState = join(deployDir, 'state.json');
  writeFileSync(deployState, JSON.stringify({ failedSha: null, step: null, at: now.toISOString(), inProgress: null }));
  return { deployState };
}

/** Admin de teste no registro, antes de o servidor subir (design §17.1 da change add-multi-user-sessions). */
async function createE2EAdmin(dataDir: string, masterKey: Buffer): Promise<void> {
  const registry = await openRegistry(dataDir);
  try {
    await createAdmin(registry, masterKey, E2E_ADMIN, Math.floor(Date.now() / 1000));
  } finally {
    registry.close();
  }
}

/** Um login de admin para a suíte inteira; o cookie vai para um arquivo lido por `adminCookie()`. */
async function loginE2EAdmin(): Promise<string> {
  const res = await fetch(`${APP_URL}/api/admin/session`, {
    method: 'POST',
    headers: { ...API_HEADERS, Origin: APP_URL, 'content-type': 'application/json' },
    body: JSON.stringify({ username: E2E_ADMIN.username, password: E2E_ADMIN.password, code: totpCode(E2E_ADMIN.totpSecret, Date.now()) }),
  });
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith('faculdoug_admin='));
  if (res.status !== 204 || !cookie) throw new Error(`login do admin do E2E respondeu ${res.status}`);
  return cookie.split(';')[0]!.slice('faculdoug_admin='.length);
}

export default async function setup() {
  assertMockGoogle(E2E_GOOGLE_BASE_URL);
  if (await responds(`${MOCK_URL}/__state`)) throw new Error('Porta 4400 já ocupada: encerre o mock antes do E2E.');
  if (await responds(`${APP_URL}/api/health`, API_HEADERS)) {
    throw new Error('Porta 4317 já ocupada: encerre o faculdoug antes do E2E.');
  }

  const dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-e2e-'));
  const serverDir = mkdtempSync(join(tmpdir(), 'faculdoug-e2e-server-'));
  const serverStatus = createServerStatusFixture(serverDir);
  const masterKey = randomBytes(32);
  const masterKeyFile = join(serverDir, 'master.key');
  writeFileSync(masterKeyFile, masterKey.toString('hex'), { mode: 0o600 });
  // Chave VAPID temporária do E2E (design §12.3 da change add-push-notifications): só existe nesta pasta e some no
  // teardown; o push vai para o serviço fictício do mock.
  const vapidKeyFile = join(serverDir, 'vapid.pem');
  const vapid = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  writeFileSync(vapidKeyFile, vapid.privateKey.export({ format: 'pem', type: 'sec1' }), { mode: 0o600 });
  const webDist = webDistForE2E();
  // Cópia do dist com o axe na mesma origem do app: a CSP da página só libera script de 'self' (change
  // harden-public-surface, design §3.9).
  const servedDist = mkdtempSync(join(tmpdir(), 'faculdoug-e2e-web-'));
  cpSync(webDist, servedDist, { recursive: true });
  copyFileSync(createRequire(join(REPO_ROOT, 'package.json')).resolve('axe-core/axe.min.js'), join(servedDist, '__axe.js'));
  const children: ChildProcess[] = [];
  const teardown = () => {
    for (const c of children) killTree(c);
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(serverDir, { recursive: true, force: true });
    rmSync(servedDist, { recursive: true, force: true });
    rmSync(ADMIN_COOKIE_FILE, { force: true });
    rmSync(DATA_DIR_FILE, { force: true });
  };
  // O servidor não herda variáveis da versão de um aluno só.
  const inherited = { ...process.env };
  delete inherited.FACULDOUG_CREDENTIALS;
  delete inherited.FACULDOUG_BACKUP_DIR;

  try {
    // Mesmo comando de `pnpm mock`, chamado direto no node para o teardown encerrar o processo certo.
    children.push(
      spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
        cwd: join(REPO_ROOT, 'packages', 'mock-unipampa'),
        stdio: 'ignore',
      }),
    );
    await waitFor(`${MOCK_URL}/__state`, {}, 30000, 'mock');
    await createE2EAdmin(dataDir, masterKey);

    children.push(
      spawn(process.execPath, ['--import', 'tsx', 'src/main.ts'], {
        cwd: join(REPO_ROOT, 'apps', 'server'),
        stdio: 'ignore',
        env: {
          ...inherited,
          FACULDOUG_PORT: '4317',
          FACULDOUG_MASTER_KEY_FILE: masterKeyFile,
          FACULDOUG_DATA_DIR: dataDir,
          FACULDOUG_WEB_DIST: servedDist,
          FACULDOUG_MANUAL_SYNC_MIN_INTERVAL_MS: '0',
          MOODLE_BASE_URL: `${MOCK_URL}/moodle`,
          GURI_BASE_URL: `${MOCK_URL}/guri/`,
          PERGAMUM_BASE_URL: `${MOCK_URL}/pergamum/`,
          GOOGLE_BASE_URL: E2E_GOOGLE_BASE_URL,
          // Origem pública para a suíte inteira (design §12 da change add-vps-hosting); o navegador segue em 127.0.0.1.
          FACULDOUG_PUBLIC_ORIGIN: E2E_PUBLIC_ORIGIN,
          FACULDOUG_DEPLOY_STATE: serverStatus.deployState,
          FACULDOUG_SERVER_WATCH: 'off',
          FACULDOUG_RU_MENU_SYNC_INTERVAL_MS: '5000',
          FACULDOUG_VAPID_KEY_FILE: vapidKeyFile,
          FACULDOUG_PUSH_TEST_ORIGIN: MOCK_URL,
          NODE_ENV: 'production',
        },
      }),
    );
    await waitFor(`${APP_URL}/api/health`, API_HEADERS, 30000, 'servidor');
    writeFileSync(ADMIN_COOKIE_FILE, await loginE2EAdmin(), { mode: 0o600 });
    writeFileSync(DATA_DIR_FILE, dataDir);
  } catch (err) {
    teardown();
    throw err;
  }
  return teardown;
}
