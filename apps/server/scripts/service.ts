// `pnpm service:install|uninstall|status` (design.md §7.6).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, REPO_ROOT } from '../src/config';
import { isFaculdougRunning } from '../src/main';
import { linuxService } from '../src/service/linux';
import type { ServiceEnv, ServiceImpl } from '../src/service/types';
import { windowsService } from '../src/service/windows';

export function serviceFor(platform: NodeJS.Platform): ServiceImpl | null {
  if (platform === 'win32') return windowsService;
  if (platform === 'linux') return linuxService;
  return null;
}

export function realEnv(): ServiceEnv {
  const config = loadConfig();
  return {
    repoRoot: resolve(REPO_ROOT),
    nodePath: process.execPath,
    dataDir: config.dataDir,
    homeDir: homedir(),
    exec: (cmd, args) => {
      const r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true });
      return { code: r.status ?? 1, stdout: r.stdout ?? '' };
    },
    fs: {
      writeFile: (p, c) => writeFileSync(p, c, 'utf8'),
      removeFile: (p) => rmSync(p, { force: true }),
      mkdir: (p) => mkdirSync(p, { recursive: true }),
      exists: (p) => existsSync(p),
    },
    isRunning: () => isFaculdougRunning(config.port),
    print: (line) => console.log(line),
  };
}

export async function runService(action: string, platform: NodeJS.Platform, env: ServiceEnv): Promise<number> {
  const impl = serviceFor(platform);
  if (!impl) {
    env.print('Inicialização automática disponível só no Windows e no Linux.');
    return 1;
  }
  if (action === 'install') return impl.install(env);
  if (action === 'uninstall') return impl.uninstall(env);
  if (action === 'status') return impl.status(env);
  env.print('Uso: service.ts install | uninstall | status');
  return 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exit(await runService(process.argv[2] ?? '', process.platform, realEnv()));
}
