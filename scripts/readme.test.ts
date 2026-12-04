// G5.8 (change improve-chat-people, design §10): o passo 3 da seção "Conta Google" lista as quatro APIs, e a nota
// de reconexão para nomes e fotos no Chat existe.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const section = readme.slice(readme.indexOf('## Conta Google'), readme.indexOf('## Onde ficam os seus dados'));
/** Texto com quebras de linha e recuo do Markdown juntados num espaço só. */
const flat = (s: string) => s.replace(/\s+/g, ' ');

describe('README: Conta Google (G5)', () => {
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
describe('README: Rodar numa VPS (opcional)', () => {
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
