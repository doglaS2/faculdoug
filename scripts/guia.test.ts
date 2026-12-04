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

// V1.7 (change add-vps-hosting, design §9): a seção da VPS, opcional, depois de "Onde fica a sua senha".
describe('Guia: Rodar numa VPS (opcional)', () => {
  const start = readme.indexOf('## Rodar numa VPS (opcional)');
  const vps = readme.slice(start, readme.indexOf('\n## ', start + 1));
  const password = readme.slice(readme.indexOf('## Onde fica a sua senha'), start);

  it('a seção existe logo depois de "Onde fica a sua senha"', () => {
    expect(start).toBeGreaterThan(readme.indexOf('## Onde fica a sua senha'));
    expect(readme.indexOf('## Onde fica a sua senha')).toBeGreaterThan(-1);
    expect(readme.slice(readme.indexOf('## Onde fica a sua senha') + 1, start)).not.toMatch(/\n## /);
  });

  it('diz que é opcional, cita MOODLE_PROXY_URL e avisa que o app não tem login', () => {
    expect(flat(vps)).toContain('Esta parte é **opcional**.');
    expect(vps).toContain('MOODLE_PROXY_URL=http://127.0.0.1:1056');
    expect(flat(vps)).toContain('**O app não tem login próprio.** Na VPS, quem está na sua rede Tailscale acessa tudo');
    expect(flat(vps)).toContain('A rede Tailscale é a única fronteira de acesso.');
  });

  it('o risco residual cita a rede Tailscale, e a senha pode ficar num arquivo cifrado, nunca em texto puro', () => {
    expect(flat(password)).toContain('Na VPS, qualquer dispositivo da sua rede Tailscale acessa o app, que não tem login próprio.');
    expect(flat(password)).toContain('Com `FACULDOUG_CREDENTIALS=file`');
    expect(flat(password)).toContain('nunca é gravada em texto puro, no banco, em log ou em variável de ambiente.');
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

// S1.4 (change add-server-status, design §7): o parágrafo da seção "Servidor" na subseção "Atualização automática".
describe('Guia: seção Servidor', () => {
  const start = readme.indexOf('## Rodar numa VPS (opcional)');
  const vps = readme.slice(start, readme.indexOf('\n## ', start + 1));
  const auto = flat(vps.slice(vps.indexOf('### Atualização automática')));

  it('cita a seção Servidor, o aviso no sino, o disco e o reinício automático', () => {
    expect(auto).toContain('Configurações mostra a seção **Servidor**');
    expect(auto).toContain(
      'O sino avisa quando uma atualização falha, o backup atrasa, o disco passa de 90% ou o app reinicia sozinho.',
    );
    expect(auto).toContain('`FACULDOUG_DEPLOY_STATE`, `FACULDOUG_BACKUP_DIR` e `FACULDOUG_SYSTEMD_UNIT`');
  });
});
