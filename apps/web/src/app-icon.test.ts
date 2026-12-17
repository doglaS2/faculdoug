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
      lang: string;
      dir: string;
      icons: { src: string }[];
    };
    expect(manifest.name).toBe('FaculDoug');
    expect(manifest.lang).toBe('pt-BR');
    expect(manifest.dir).toBe('ltr');
    for (const icon of manifest.icons) expect(existsSync(join(WEB, 'public', icon.src))).toBe(true);
    expect(existsSync(join(WEB, 'public', 'favicon.ico'))).toBe(true);
  });
});

describe('prévia de link e robots', () => {
  const PREVIEW = [
    '<meta name="description" content="GURI e Moodle reunidos em um só sistema. Acompanhe prazos, frequência, horas complementares e o calendário de entregas sem trocar de aba." />',
    '<meta property="og:type" content="website" />',
    '<meta property="og:site_name" content="FaculDoug" />',
    '<meta property="og:locale" content="pt_BR" />',
    '<meta property="og:title" content="FaculDoug" />',
    '<meta property="og:description" content="GURI e Moodle reunidos em um só sistema. Acompanhe prazos, frequência, horas complementares e o calendário de entregas sem trocar de aba." />',
    '<meta name="twitter:card" content="summary_large_image" />',
  ];

  it('index.html tem as tags de prévia sem URL', () => {
    for (const line of PREVIEW) expect(html).toContain(line);
  });

  it('index.html não tem og:image, og:url nem twitter:image, que só o servidor põe', () => {
    for (const tag of ['og:image', 'og:url', 'twitter:image']) expect(html).not.toContain(tag);
  });

  it('robots.txt libera o apple-touch-icon e bloqueia /app, /api, /admin e /login', () => {
    expect(readFileSync(join(WEB, 'public', 'robots.txt'), 'utf8').replace(/\r\n/g, '\n')).toBe(
      'User-agent: *\nAllow: /apple-touch-icon.png\nDisallow: /app\nDisallow: /api\nDisallow: /admin\nDisallow: /login\n',
    );
  });

  it('og-image.png é um PNG 1200×630', () => {
    const png = readFileSync(join(WEB, 'public', 'og-image.png'));
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
  });
});
