// F1.9: conteúdo gerado (VBS, reg add, unidade systemd) e comandos, sem executar nada no sistema.
import { describe, expect, it } from 'vitest';
import { runService, serviceFor } from '../../scripts/service';
import { systemdUnit, unitPath } from './linux';
import { STATUS_TEXT, type ServiceEnv } from './types';
import { launcherPath, launcherVbs, regAddArgs, regAddCommand, runValueData } from './windows';

const WIN = { repo: 'C:\\faculdoug\\', node: 'C:\\Program Files\\nodejs\\node.exe', data: 'C:\\Users\\aluno\\AppData\\Local\\faculdoug' };
const LNX = { repo: '/home/aluno/faculdoug/', node: '/usr/bin/node', home: '/home/aluno' };

function fakeEnv(over: Partial<ServiceEnv> & { codes?: Record<string, { code: number; stdout?: string }> } = {}) {
  const calls: string[] = [];
  const files = new Map<string, string>();
  const env: ServiceEnv = {
    repoRoot: WIN.repo,
    nodePath: WIN.node,
    dataDir: WIN.data,
    homeDir: LNX.home,
    exec: (cmd, args) => {
      const line = [cmd, ...args].join(' ');
      calls.push(line);
      const hit = Object.entries(over.codes ?? {}).find(([k]) => line.includes(k));
      return { code: hit?.[1].code ?? 0, stdout: hit?.[1].stdout ?? '' };
    },
    fs: {
      writeFile: (p, c) => void files.set(p, c),
      removeFile: (p) => void files.delete(p),
      mkdir: () => undefined,
      exists: (p) => files.has(p),
    },
    isRunning: () => Promise.resolve(true),
    print: (l) => void out.push(l),
    ...over,
  };
  const out: string[] = [];
  return { env, calls, files, out };
}

describe('Windows: launcher VBS e chave Run', () => {
  it('launcher.vbs com as duas linhas de §7.6', () => {
    expect(launcherVbs(WIN.repo, WIN.node)).toBe(
      'Set sh = CreateObject("WScript.Shell") : sh.CurrentDirectory = "C:\\faculdoug\\apps\\server"\r\n' +
        'sh.Run """C:\\Program Files\\nodejs\\node.exe"" --import tsx src\\main.ts", 0, False\r\n',
    );
    expect(launcherPath(WIN.data)).toBe('C:\\Users\\aluno\\AppData\\Local\\faculdoug\\launcher.vbs');
  });

  it('comando reg add da chave Run do usuário, sem elevação', () => {
    expect(regAddCommand(WIN.data)).toBe(
      'reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run" /v faculdoug /t REG_SZ /d "wscript.exe \\"C:\\Users\\aluno\\AppData\\Local\\faculdoug\\launcher.vbs\\"" /f',
    );
    expect(regAddArgs(WIN.data)).toEqual([
      'add',
      'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
      '/v',
      'faculdoug',
      '/t',
      'REG_SZ',
      '/d',
      'wscript.exe "C:\\Users\\aluno\\AppData\\Local\\faculdoug\\launcher.vbs"',
      '/f',
    ]);
    expect(runValueData(WIN.data)).toBe('wscript.exe "C:\\Users\\aluno\\AppData\\Local\\faculdoug\\launcher.vbs"');
  });

  it('install grava o VBS e roda reg add; uninstall roda reg delete e remove o VBS; status informa', async () => {
    const f = fakeEnv();
    expect(await runService('install', 'win32', f.env)).toBe(0);
    expect(f.files.get(launcherPath(WIN.data))).toBe(launcherVbs(WIN.repo, WIN.node));
    expect(f.calls).toEqual([`reg ${regAddArgs(WIN.data).join(' ')}`]);
    expect(await runService('status', 'win32', f.env)).toBe(0);
    expect(f.out.at(-1)).toBe(STATUS_TEXT.running);
    expect(await runService('uninstall', 'win32', f.env)).toBe(0);
    expect(f.calls.at(-1)).toBe('reg delete HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run /v faculdoug /f');
    expect(f.files.has(launcherPath(WIN.data))).toBe(false);
  });

  it('status sem o valor na chave: "não instalado"; instalado sem servidor: parado; reg add falhou: código 1', async () => {
    const missing = fakeEnv({ codes: { 'reg query': { code: 1 } } });
    await runService('status', 'win32', missing.env);
    expect(missing.out).toEqual([STATUS_TEXT.notInstalled]);
    const stopped = fakeEnv({ isRunning: () => Promise.resolve(false) });
    await runService('status', 'win32', stopped.env);
    expect(stopped.out).toEqual([STATUS_TEXT.stopped]);
    const fail = fakeEnv({ codes: { 'reg add': { code: 5 } } });
    expect(await runService('install', 'win32', fail.env)).toBe(1);
  });
});

describe('Linux: unidade systemd --user', () => {
  it('conteúdo exato da unidade', () => {
    expect(systemdUnit(LNX.repo, LNX.node)).toBe(
      [
        '[Unit]',
        'Description=faculdoug',
        '[Service]',
        'WorkingDirectory=/home/aluno/faculdoug/apps/server',
        'ExecStart=/usr/bin/node --import tsx src/main.ts',
        'Restart=on-failure',
        'Environment=NODE_ENV=production',
        '[Install]',
        'WantedBy=default.target',
        '',
      ].join('\n'),
    );
    expect(unitPath(LNX.home)).toBe('/home/aluno/.config/systemd/user/faculdoug.service');
  });

  it('install grava a unidade, daemon-reload e enable --now; uninstall desfaz; status por is-enabled/is-active', async () => {
    const f = fakeEnv({
      repoRoot: LNX.repo,
      nodePath: LNX.node,
      codes: { 'is-enabled': { code: 0, stdout: 'enabled\n' }, 'is-active': { code: 0, stdout: 'active\n' } },
    });
    expect(await runService('install', 'linux', f.env)).toBe(0);
    expect(f.files.get(unitPath(LNX.home))).toBe(systemdUnit(LNX.repo, LNX.node));
    expect(f.calls).toEqual(['systemctl --user daemon-reload', 'systemctl --user enable --now faculdoug.service']);
    await runService('status', 'linux', f.env);
    expect(f.out.at(-1)).toBe(STATUS_TEXT.running);
    await runService('uninstall', 'linux', f.env);
    expect(f.calls).toContain('systemctl --user disable --now faculdoug.service');
    expect(f.files.has(unitPath(LNX.home))).toBe(false);
  });

  it('status desabilitado: "não instalado"; enable falhou: código 1', async () => {
    const off = fakeEnv({ codes: { 'is-enabled': { code: 1, stdout: 'disabled\n' } } });
    await runService('status', 'linux', off.env);
    expect(off.out).toEqual([STATUS_TEXT.notInstalled]);
    const fail = fakeEnv({ codes: { 'enable --now': { code: 1 } } });
    expect(await runService('install', 'linux', fail.env)).toBe(1);
  });
});

describe('runService', () => {
  it('plataforma sem suporte e ação inválida saem com 1', async () => {
    expect(serviceFor('darwin')).toBeNull();
    const f = fakeEnv();
    expect(await runService('install', 'darwin', f.env)).toBe(1);
    expect(await runService('outra', 'win32', f.env)).toBe(1);
  });
});
