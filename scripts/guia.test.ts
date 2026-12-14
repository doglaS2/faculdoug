// G5.8 (change improve-chat-people, design §10): o passo 3 da seção "Conta Google" lista as quatro APIs, e a nota
// de reconexão para nomes e fotos no Chat existe. Essas seções saíram do README para docs/guia-de-configuracao.md;
// o README ficou com o resumo, os screenshots e o link para o guia.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const readme = read('../docs/guia-de-configuracao.md');
const shortReadme = read('../README.md');
const section = readme.slice(readme.indexOf('## Conta Google'), readme.indexOf('## Onde ficam os seus dados'));
/** Texto com quebras de linha e recuo do Markdown juntados num espaço só. */
const flat = (s: string) => s.replace(/\s+/g, ' ');

describe('Guia: Conta Google (G5)', () => {
  it('o passo 3 ativa a Gmail API, a Google Calendar API, a Google Chat API e a Google People API', () => {
    expect(flat(section)).toContain(
      '3. Em "APIs e serviços" → "Biblioteca", ative a **Gmail API**, a **Google Calendar API**, a **Google Chat API** e a **Google People API**.',
    );
  });

  it('a nota de reconexão para ver nomes e fotos no Chat existe', () => {
    expect(flat(section)).toContain('Quem já tinha conectado antes precisa reconectar uma vez para ver nomes e fotos no Chat.');
  });
});

// V1.7 (change add-vps-hosting, design §9): a seção da VPS, opcional, depois de "O que fica guardado".
describe('Guia: Rodar numa VPS (opcional)', () => {
  const start = readme.indexOf('## Rodar numa VPS (opcional)');
  const vps = readme.slice(start, readme.indexOf('\n## ', start + 1));
  const stored = readme.slice(readme.indexOf('## O que fica guardado'), start);

  it('a seção existe logo depois de "O que fica guardado"', () => {
    expect(start).toBeGreaterThan(readme.indexOf('## O que fica guardado'));
    expect(readme.indexOf('## O que fica guardado')).toBeGreaterThan(-1);
    expect(readme.slice(readme.indexOf('## O que fica guardado') + 1, start)).not.toMatch(/\n## /);
  });

  it('diz que é opcional, cita MOODLE_PROXY_URL e que cada aluno entra com a própria matrícula', () => {
    expect(flat(vps)).toContain('Esta parte é **opcional**.');
    expect(vps).toContain('MOODLE_PROXY_URL=http://127.0.0.1:1056');
    expect(flat(vps)).toContain('Cada aluno entra com a própria matrícula, e o app guarda só as sessões, nunca a senha.');
    expect(flat(vps)).toContain('A rede Tailscale continua sendo a fronteira de rede, e cada aluno só vê os próprios dados.');
  });

  it('o risco residual cita a rede Tailscale e a chave mestra, e a senha não é guardada', () => {
    expect(flat(stored)).toContain('Na VPS, quem está na rede Tailscale chega à tela de login, mas só vê dados depois de entrar com a própria matrícula.');
    expect(flat(stored)).toContain('Os cofres de cada aluno são cifrados com uma chave derivada da chave mestra (`FACULDOUG_MASTER_KEY_FILE`).');
    expect(flat(stored)).toContain('**A sua senha não é guardada.**');
    expect(flat(stored)).toContain('Nunca vai para arquivo, banco, log ou variável de ambiente.');
  });

  it('a seção grava FACULDOUG_TRUSTED_PROXY_HOPS=1 junto da origem', () => {
    expect(vps).toContain("'FACULDOUG_TRUSTED_PROXY_HOPS=1'");
  });

  it('os exemplos usam só o host fictício e 127.0.0.1', () => {
    expect(vps.match(/[\w-]+\.[\w-]+\.ts\.net/g)?.every((h) => h === 'faculdoug.exemplo.ts.net')).toBe(true);
    expect(vps).not.toMatch(/\b(?!127\.0\.0\.1\b)\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
  });
});

// D1.3 (change add-vps-auto-deploy, design §4): a subseção "Atualização automática" no fim da seção da VPS.
describe('Guia: Atualização automática', () => {
  const start = readme.indexOf('## Rodar numa VPS (opcional)');
  const vps = readme.slice(start, readme.indexOf('\n## ', start + 1));
  const auto = vps.slice(vps.indexOf('### Atualização automática'));

  it('a subseção existe dentro da seção da VPS e é a última dela', () => {
    expect(vps).toContain('\n### Atualização automática\n');
    expect(auto.slice(1)).not.toMatch(/\n### /);
  });

  it('o que faz e o aviso de que a main vai para a VPS', () => {
    expect(flat(auto)).toContain('A cada 5 minutos, a VM confere a `main`.');
    expect(flat(auto)).toContain('só o implanta com a CI verde no GitHub');
    expect(flat(auto)).toContain('volta sozinha para o commit anterior');
    expect(flat(auto)).toContain('**Aviso:** com o timer ativo, tudo o que entra na `main` vai para a VPS em até uns 10 minutos.');
  });

  it('ativação, acompanhamento, checagem forçada e como tentar de novo um commit que falhou', () => {
    expect(auto).toContain('faculdoug-deploy.service');
    expect(auto).toContain('faculdoug-deploy.timer /etc/systemd/system/');
    expect(auto).toContain('sudo systemctl daemon-reload');
    expect(auto).toContain('sudo systemctl enable --now faculdoug-deploy.timer');
    expect(auto).toContain('journalctl -u faculdoug-deploy');
    expect(auto).toContain('systemctl status faculdoug-deploy');
    expect(auto).toContain('sudo systemctl start faculdoug-deploy');
    expect(auto).toContain('sudo rm /var/lib/faculdoug-deploy/state.json');
  });
});

describe('README: resumo com link para o guia', () => {
  it('aponta para o guia de configuração e mostra screenshots que existem no repositório', () => {
    expect(shortReadme).toContain('[guia de configuração](docs/guia-de-configuracao.md)');
    const shots = [...shortReadme.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((m) => m[1]!);
    expect(shots.length).toBeGreaterThanOrEqual(3);
    for (const shot of shots) expect(existsSync(new URL(`../${shot}`, import.meta.url)), shot).toBe(true);
  });

  it('o README continua dizendo que o app não é oficial', () => {
    expect(shortReadme).toContain('**Não é um sistema oficial da Unipampa.**');
  });
});

// S1.4 (change add-server-status, design §7; change add-multi-user-sessions, design §18.1): o parágrafo do estado do
// servidor, agora na área do admin, na subseção "Atualização automática".
describe('Guia: seção Servidor', () => {
  const start = readme.indexOf('## Rodar numa VPS (opcional)');
  const vps = readme.slice(start, readme.indexOf('\n## ', start + 1));
  const auto = flat(vps.slice(vps.indexOf('### Atualização automática')));

  it('cita a área do admin, o aviso no sino, o disco e o reinício automático', () => {
    expect(auto).toContain('A área do admin (`/admin`) mostra o estado do servidor');
    expect(auto).toContain('O sino da área do admin avisa quando uma atualização falha, o disco passa de 90% ou o app reinicia sozinho.');
    expect(auto).toContain('`FACULDOUG_DEPLOY_STATE` e `FACULDOUG_SYSTEMD_UNIT`');
  });
});

// Change add-multi-user-sessions, design §18.1: as seções de operação do servidor multiusuário.
describe('Guia: multiusuário', () => {
  const sectionOf = (title: string) => {
    const start = readme.indexOf(`\n${title}\n`);
    return start < 0 ? '' : readme.slice(start, readme.indexOf('\n## ', start + 1));
  };

  it('tem as seções Administrador, Chave mestra e Homologação', () => {
    for (const title of ['## Administrador', '## Chave mestra', '## Homologação']) expect(readme.split('\n')).toContain(title);
  });

  it('Administrador traz o comando de criação', () => {
    expect(sectionOf('## Administrador')).toContain('pnpm --filter @faculdoug/server admin create <usuário>');
  });

  it('Chave mestra traz o comando e o aviso da cópia', () => {
    const key = sectionOf('## Chave mestra');
    expect(key).toContain('openssl rand -hex 32 > /etc/faculdoug/master.key');
    expect(flat(key)).toContain('Sem a chave mestra, os dados dos alunos não podem ser lidos. Guarde uma cópia fora da VPS.');
  });

  it('Homologação avisa que o Google só conecta contas institucionais', () => {
    expect(flat(sectionOf('## Homologação'))).toContain('O Google só conecta contas @unipampa.edu.br.');
  });
});

// Change harden-public-surface, design §7.2: a subseção "Proteger a VM", antes de "Atualização automática".
describe('Guia: proteger a VM', () => {
  const start = readme.indexOf('## Rodar numa VPS (opcional)');
  const vps = readme.slice(start, readme.indexOf('\n## ', start + 1));
  const protect = vps.slice(vps.indexOf('\n### Proteger a VM\n'), vps.indexOf('\n### Atualização automática\n'));

  it('a subseção existe na seção da VPS, antes de "Atualização automática"', () => {
    expect(vps).toContain('\n### Proteger a VM\n');
    expect(vps.indexOf('\n### Proteger a VM\n')).toBeLessThan(vps.indexOf('\n### Atualização automática\n'));
  });

  it('traz cada passo, verificação e rollback', () => {
    for (const text of [
      'PasswordAuthentication no',
      'PermitRootLogin no',
      'echo chave-ok',
      'Permission denied (publickey).',
      'sudo rm /etc/ssh/sshd_config.d/10-faculdoug.conf && sudo systemctl restart ssh',
      'sudo ufw allow OpenSSH',
      'sudo ufw disable',
      'apt-config dump APT::Periodic::Unattended-Upgrade',
      'APT::Periodic::Unattended-Upgrade "1";',
      '/etc/faculdoug/env',
      'strict-transport-security: max-age=31536000',
      'não use `tailscale funnel`',
    ])
      expect(flat(protect), text).toContain(text);
  });

  it('libera o SSH antes de ligar o ufw', () => {
    expect(protect.indexOf('sudo ufw allow OpenSSH')).toBeGreaterThan(-1);
    expect(protect.indexOf('sudo ufw allow OpenSSH')).toBeLessThan(protect.indexOf('sudo ufw enable'));
  });
});
