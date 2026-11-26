// Autostart no Linux (design.md §7.6): unidade `systemd --user` `faculdoug.service`.
import { posix } from 'node:path';
import { STATUS_TEXT, type ServiceImpl } from './types';

export const UNIT_NAME = 'faculdoug.service';

export const unitPath = (homeDir: string): string => posix.join(homeDir, '.config', 'systemd', 'user', UNIT_NAME);

/** Conteúdo exato da unidade. */
export function systemdUnit(repoRoot: string, nodePath: string): string {
  const serverDir = posix.join(posix.resolve(repoRoot), 'apps', 'server');
  return [
    '[Unit]',
    'Description=faculdoug',
    '[Service]',
    `WorkingDirectory=${serverDir}`,
    `ExecStart=${nodePath} --import tsx src/main.ts`,
    'Restart=on-failure',
    'Environment=NODE_ENV=production',
    '[Install]',
    'WantedBy=default.target',
    '',
  ].join('\n');
}

export const linuxService: ServiceImpl = {
  install(env) {
    env.fs.mkdir(posix.dirname(unitPath(env.homeDir)));
    env.fs.writeFile(unitPath(env.homeDir), systemdUnit(env.repoRoot, env.nodePath));
    const reload = env.exec('systemctl', ['--user', 'daemon-reload']);
    const enable = reload.code === 0 ? env.exec('systemctl', ['--user', 'enable', '--now', UNIT_NAME]) : reload;
    if (enable.code !== 0) {
      env.print('Não consegui habilitar o serviço do systemd --user.');
      return 1;
    }
    env.print('faculdoug vai iniciar sozinho no próximo logon.');
    return 0;
  },
  uninstall(env) {
    env.exec('systemctl', ['--user', 'disable', '--now', UNIT_NAME]);
    env.fs.removeFile(unitPath(env.homeDir));
    env.exec('systemctl', ['--user', 'daemon-reload']);
    env.print('Inicialização automática removida.');
    return 0;
  },
  async status(env) {
    const enabled = env.exec('systemctl', ['--user', 'is-enabled', UNIT_NAME]);
    if (enabled.code !== 0 || enabled.stdout.trim() !== 'enabled') {
      env.print(STATUS_TEXT.notInstalled);
      return 0;
    }
    const active = env.exec('systemctl', ['--user', 'is-active', UNIT_NAME]);
    env.print(active.stdout.trim() === 'active' ? STATUS_TEXT.running : STATUS_TEXT.stopped);
    return 0;
  },
};
