// Desligamento ordenado (design §6.5 e §16.3 da change add-multi-user-sessions): SIGTERM fecha os contextos e o
// processo sai com 0. O Windows não entrega SIGTERM a processos Node, então o teste é pulado lá.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { REPO_ROOT } from './config';

const SERVER_DIR = fileURLToPath(new URL('..', import.meta.url));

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

async function waitHealth(port: number, deadline: number): Promise<void> {
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`, { headers: { 'X-Faculdoug': '1' } });
      if (res.status === 200) return;
    } catch {
      // ainda subindo
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('o servidor não respondeu /api/health');
}

let root: string | null = null;
afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = null;
});

describe('desligamento', () => {
  it.skipIf(process.platform === 'win32')('SIGTERM: o processo sai com código 0 em até 30 s', async () => {
    root = mkdtempSync(join(tmpdir(), 'faculdoug-shutdown-'));
    const keyFile = join(root, 'master.key');
    writeFileSync(keyFile, randomBytes(32).toString('hex'));
    const port = await freePort();
    const closed = await freePort(); // porta fechada: nenhuma requisição sai para a Unipampa real
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/main.ts'], {
      cwd: SERVER_DIR,
      env: {
        ...process.env,
        FACULDOUG_MASTER_KEY_FILE: keyFile,
        FACULDOUG_DATA_DIR: join(root, 'data'),
        FACULDOUG_PORT: String(port),
        FACULDOUG_WEB_DIST: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'),
        MOODLE_BASE_URL: `http://127.0.0.1:${closed}/moodle`,
        GURI_BASE_URL: `http://127.0.0.1:${closed}/guri/`,
        PERGAMUM_BASE_URL: `http://127.0.0.1:${closed}/pergamum/`,
      },
      stdio: 'ignore',
    });
    const exited = new Promise<number | null>((resolve) => child.once('exit', (code) => resolve(code)));
    try {
      await waitHealth(port, Date.now() + 20_000);
      const started = Date.now();
      child.kill('SIGTERM');
      expect(await exited).toBe(0);
      expect(Date.now() - started).toBeLessThan(30_000);
    } finally {
      if (child.exitCode === null) child.kill('SIGKILL');
    }
  }, 60_000);
});
