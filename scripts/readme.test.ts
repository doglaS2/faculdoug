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
