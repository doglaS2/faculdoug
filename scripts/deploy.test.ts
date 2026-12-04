// V1.7 (change add-vps-hosting, design §8): as unidades systemd e o update.sh de deploy/vps.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const DIR = new URL('../deploy/vps/', import.meta.url);
const read = (name: string) => readFileSync(new URL(name, DIR), 'utf8').replace(/\r\n/g, '\n');

/** Diretivas `Chave=valor` de uma unidade, sem comentários; chaves repetidas acumulam. */
function directives(unit: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const line of unit.split('\n')) {
    const m = /^([A-Za-z]+)=(.*)$/.exec(line.trim());
    if (!m) continue;
    map.set(m[1]!, [...(map.get(m[1]!) ?? []), m[2]!]);
  }
  return map;
}
const one = (d: Map<string, string[]>, key: string) => d.get(key)?.join('\n');

const app = directives(read('faculdoug.service'));
const backup = directives(read('faculdoug-backup.service'));
const timer = directives(read('faculdoug-backup.timer'));

describe('deploy/vps: unidades systemd', () => {
  it('StateDirectoryMode=0700 nas duas unidades', () => {
    expect(one(app, 'StateDirectoryMode')).toBe('0700');
    expect(one(backup, 'StateDirectoryMode')).toBe('0700');
  });

  it('ExecStart sem --open, com o mesmo comando do script start', () => {
    expect(one(app, 'ExecStart')).toBe('/usr/bin/node --import tsx src/main.ts');
    expect(one(app, 'ExecStart')).not.toContain('--open');
    expect(one(backup, 'ExecStart')).toBe('/usr/bin/node --import tsx src/backup.ts');
  });

  it('faculdoug.service tem as diretivas do design §8', () => {
    expect(Object.fromEntries([...app].map(([k, v]) => [k, v.join('\n')]))).toMatchObject({
      User: 'faculdoug-app',
      WorkingDirectory: '/opt/faculdoug/apps/server',
      Environment:
        'NODE_ENV=production FACULDOUG_PORT=4317 FACULDOUG_DATA_DIR=/var/lib/faculdoug FACULDOUG_CREDENTIALS=file FACULDOUG_CREDENTIALS_KEY_FILE=%d/faculdoug-key' +
        ' FACULDOUG_DEPLOY_STATE=/var/lib/faculdoug-deploy/state.json FACULDOUG_BACKUP_DIR=/var/lib/faculdoug-backup FACULDOUG_SYSTEMD_UNIT=faculdoug',
      EnvironmentFile: '-/etc/faculdoug/env',
      LoadCredential: 'faculdoug-key:/etc/faculdoug/credentials.key',
      StateDirectory: 'faculdoug',
      Restart: 'on-failure',
      NoNewPrivileges: 'yes',
      ProtectSystem: 'strict',
      ProtectHome: 'yes',
      PrivateTmp: 'yes',
      MemoryMax: '700M',
    });
  });

  // S1.4 (change add-server-status, design §1): as variáveis que ativam a seção Servidor.
  it('faculdoug.service traz FACULDOUG_DEPLOY_STATE, FACULDOUG_BACKUP_DIR e FACULDOUG_SYSTEMD_UNIT na linha Environment=', () => {
    const env = (one(app, 'Environment') ?? '').split(' ');
    expect(env).toContain('FACULDOUG_DEPLOY_STATE=/var/lib/faculdoug-deploy/state.json');
    expect(env).toContain('FACULDOUG_BACKUP_DIR=/var/lib/faculdoug-backup');
    expect(env).toContain('FACULDOUG_SYSTEMD_UNIT=faculdoug');
    // Uma linha Environment= só, sem FACULDOUG_SERVER_WATCH (o vigia fica ligado na VPS).
    expect(app.get('Environment')).toHaveLength(1);
    expect(one(app, 'Environment')).not.toContain('FACULDOUG_SERVER_WATCH');
  });

  it('faculdoug-backup.service e o timer têm as diretivas do design §8', () => {
    expect(Object.fromEntries([...backup].map(([k, v]) => [k, v.join('\n')]))).toMatchObject({
      User: 'faculdoug-app',
      WorkingDirectory: '/opt/faculdoug/apps/server',
      Environment: 'FACULDOUG_DATA_DIR=/var/lib/faculdoug FACULDOUG_BACKUP_DIR=/var/lib/faculdoug-backup',
      StateDirectory: 'faculdoug faculdoug-backup',
      UMask: '0077',
      NoNewPrivileges: 'yes',
      ProtectSystem: 'strict',
      ProtectHome: 'yes',
      PrivateTmp: 'yes',
    });
    expect(one(timer, 'OnCalendar')).toBe('*-*-* 04:00:00 UTC');
    expect(one(timer, 'Persistent')).toBe('true');
  });
});

// D1.2 (change add-vps-auto-deploy, design §3): a unidade e o timer da atualização automática.
describe('deploy/vps: atualização automática', () => {
  const deployUnit = read('faculdoug-deploy.service');
  const timerUnit = read('faculdoug-deploy.timer');
  const service = directives(deployUnit);
  const deployTimer = directives(timerUnit);
  const all = (d: Map<string, string[]>) => Object.fromEntries([...d].map(([k, v]) => [k, v.join('\n')]));

  it('faculdoug-deploy.service tem exatamente as diretivas do design §3', () => {
    expect(all(service)).toEqual({
      Description: 'FaculDoug: atualização automática a partir da main',
      Type: 'oneshot',
      User: 'faculdoug',
      WorkingDirectory: '/opt/faculdoug',
      ExecStart: '/usr/bin/node /opt/faculdoug/deploy/vps/auto-deploy.ts',
      StateDirectory: 'faculdoug-deploy',
      // S1.4 (change add-server-status, design §6): legível pelo app, que roda como outro usuário.
      StateDirectoryMode: '0755',
      TimeoutStartSec: '60min',
    });
  });

  it('o serviço não tem PATH próprio, ProtectHome nem NoNewPrivileges, e só o timer o ativa', () => {
    for (const key of ['Environment', 'ProtectHome', 'NoNewPrivileges', 'WantedBy']) expect(service.has(key), key).toBe(false);
    expect(deployUnit.indexOf('[Unit]')).toBeLessThan(deployUnit.indexOf('Description='));
    expect(deployUnit.indexOf('Description=')).toBeLessThan(deployUnit.indexOf('[Service]'));
    expect(deployUnit.indexOf('[Service]')).toBeLessThan(deployUnit.indexOf('Type='));
    expect(deployUnit).not.toMatch(/^\[Install\]$/m);
  });

  it('faculdoug-deploy.timer: 5 min depois do boot e do fim da rodada anterior, ativado por timers.target', () => {
    expect(all(deployTimer)).toEqual({
      Description: 'FaculDoug: confere a main a cada 5 minutos',
      OnBootSec: '5min',
      OnUnitInactiveSec: '5min',
      WantedBy: 'timers.target',
    });
    expect(timerUnit.indexOf('[Timer]')).toBeLessThan(timerUnit.indexOf('OnBootSec='));
    expect(timerUnit.indexOf('[Install]')).toBeLessThan(timerUnit.indexOf('WantedBy='));
  });
});

describe('deploy/vps: update.sh', () => {
  const script = read('update.sh');
  const steps = script.split('\n').filter((l) => l.trim() !== '' && !l.trim().startsWith('#'));

  it('para no primeiro erro e só reinicia o serviço depois do build', () => {
    expect(steps[0]).toBe('set -euo pipefail');
    const at = (s: string) => steps.findIndex((l) => l.includes(s));
    expect(at('git -C /opt/faculdoug pull --ff-only')).toBeGreaterThan(0);
    expect(at('pnpm install --frozen-lockfile')).toBeGreaterThan(at('pull --ff-only'));
    expect(at('pnpm build')).toBeGreaterThan(at('pnpm install'));
    expect(at('sudo systemctl restart faculdoug')).toBeGreaterThan(at('pnpm build'));
    // Só o restart usa sudo.
    expect(steps.filter((l) => l.includes('sudo'))).toEqual(['sudo systemctl restart faculdoug']);
    expect(at('rev-parse')).toBeGreaterThan(at('sudo systemctl restart faculdoug'));
  });
});

describe('deploy/vps: nenhum valor do aluno', () => {
  it('nenhum IP fora do loopback, host ts.net, e-mail ou chave nos arquivos', () => {
    for (const name of readdirSync(DIR)) {
      const text = read(name);
      expect(text, name).not.toMatch(/\b(?!127\.0\.0\.1\b)\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
      expect(text, name).not.toMatch(/\.ts\.net/);
      expect(text, name).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
      expect(text, name).not.toMatch(/\b[0-9a-f]{64}\b/i);
    }
  });
});
