// Autostart no Windows (design.md §7.6): launcher VBS oculto + valor `faculdoug` na chave Run do usuário.
import { win32 } from 'node:path';
import { STATUS_TEXT, type ServiceEnv, type ServiceImpl } from './types';

export const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
export const VALUE_NAME = 'faculdoug';

export const launcherPath = (dataDir: string): string => win32.join(dataDir, 'launcher.vbs');

/** Conteúdo exato do `launcher.vbs` (duas linhas). */
export function launcherVbs(repoRoot: string, nodePath: string): string {
  const serverDir = win32.join(win32.resolve(repoRoot), 'apps', 'server');
  return (
    `Set sh = CreateObject("WScript.Shell") : sh.CurrentDirectory = "${serverDir}"\r\n` +
    `sh.Run """${nodePath}"" --import tsx src\\main.ts", 0, False\r\n`
  );
}

/** Dado gravado no valor da chave Run. */
export const runValueData = (dataDir: string): string => `wscript.exe "${launcherPath(dataDir)}"`;

export const regAddArgs = (dataDir: string): string[] => [
  'add',
  RUN_KEY,
  '/v',
  VALUE_NAME,
  '/t',
  'REG_SZ',
  '/d',
  runValueData(dataDir),
  '/f',
];

/** O comando `reg add` de §7.6, como ele aparece num terminal. */
export const regAddCommand = (dataDir: string): string =>
  `reg add "${RUN_KEY}" /v ${VALUE_NAME} /t REG_SZ /d "wscript.exe \\"${launcherPath(dataDir)}\\"" /f`;

export const regDeleteArgs = (): string[] => ['delete', RUN_KEY, '/v', VALUE_NAME, '/f'];
export const regQueryArgs = (): string[] => ['query', RUN_KEY, '/v', VALUE_NAME];

export const windowsService: ServiceImpl = {
  install(env) {
    env.fs.mkdir(env.dataDir);
    env.fs.writeFile(launcherPath(env.dataDir), launcherVbs(env.repoRoot, env.nodePath));
    const r = env.exec('reg', regAddArgs(env.dataDir));
    if (r.code !== 0) {
      env.print('Não consegui gravar a chave Run do usuário.');
      return 1;
    }
    env.print('faculdoug vai iniciar sozinho no próximo logon.');
    return 0;
  },
  uninstall(env) {
    env.exec('reg', regDeleteArgs());
    env.fs.removeFile(launcherPath(env.dataDir));
    env.print('Inicialização automática removida.');
    return 0;
  },
  async status(env: ServiceEnv) {
    const installed = env.exec('reg', regQueryArgs()).code === 0;
    if (!installed) {
      env.print(STATUS_TEXT.notInstalled);
      return 0;
    }
    env.print((await env.isRunning()) ? STATUS_TEXT.running : STATUS_TEXT.stopped);
    return 0;
  },
};
