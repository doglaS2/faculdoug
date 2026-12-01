// Ícone e nome do app: favicon na aba, manifest para a janela de app do Edge mostrar o ícone na barra de tarefas.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const WEB = fileURLToPath(new URL('..', import.meta.url));
const html = readFileSync(join(WEB, 'index.html'), 'utf8');

describe('ícone e nome do app', () => {
  it('index.html tem o título FaculDoug e liga favicon e manifest', () => {
    expect(html).toContain('<title>FaculDoug</title>');
    expect(html).toContain('<link rel="icon" href="/favicon.ico"');
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest"');
  });

  it('o manifest aponta para ícones que existem em public', () => {
    const manifest = JSON.parse(readFileSync(join(WEB, 'public', 'manifest.webmanifest'), 'utf8')) as {
      name: string;
      icons: { src: string }[];
    };
    expect(manifest.name).toBe('FaculDoug');
    for (const icon of manifest.icons) expect(existsSync(join(WEB, 'public', icon.src))).toBe(true);
    expect(existsSync(join(WEB, 'public', 'favicon.ico'))).toBe(true);
  });
});
