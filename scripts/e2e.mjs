// `pnpm e2e`: confere o agent-browser, builda o web (se existir) e roda o Vitest E2E.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'tsx/esm/api';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// No Windows o pnpm é um .cmd: roda via shell, com a linha já montada (sem DEP0190).
const pnpm = (args) =>
  process.platform === 'win32'
    ? spawnSync(['pnpm', ...args].join(' '), { cwd: root, stdio: 'inherit', shell: true })
    : spawnSync('pnpm', args, { cwd: root, stdio: 'inherit' });

register();
const { execAgentBrowser } = await import('../apps/web/e2e/support/ab.ts');

let ok = false;
try {
  const { stdout, code } = await execAgentBrowser(['--version'], 30000);
  ok = code === 0 && /agent-browser/i.test(stdout);
} catch {
  ok = false;
}
if (!ok) {
  console.error('agent-browser não encontrado no WSL. Veja o guia de configuração.');
  process.exit(3);
}

if (existsSync(join(root, 'apps', 'web', 'package.json'))) {
  const build = pnpm(['--filter', '@faculdoug/web', 'build']);
  if (build.status !== 0) process.exit(build.status ?? 1);
}

const args = process.argv.slice(2);
const test = pnpm(['exec', 'vitest', 'run', '-c', 'vitest.e2e.config.ts', ...args]);
process.exit(test.status ?? 1);
