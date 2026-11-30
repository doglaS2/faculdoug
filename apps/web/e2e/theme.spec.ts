import { describe, expect, it } from 'vitest';
import { attr, click, evalJs, open, reload, theme, viewport, wait } from './support/ab';

const firstPaint = () => evalJs<string>('window.__themeAtFirstPaint');
const choose = (value: 'light' | 'dark' | 'system') =>
  evalJs(`localStorage.setItem('faculdoug-theme', '${value}')`);

describe('tema sem flash', () => {
  it('Escuro escolhido: depois de recarregar, <html> já tem a classe dark no primeiro paint', async () => {
    await theme('light');
    await open('/');
    await choose('dark');
    await reload();
    expect(await firstPaint()).toContain('dark');
    expect(await evalJs<boolean>("document.documentElement.classList.contains('dark')")).toBe(true);
  });

  it('Sistema com o SO escuro aplica o tema escuro', async () => {
    await theme('dark');
    await open('/');
    await choose('system');
    await reload();
    expect(await firstPaint()).toContain('dark');
  });

  it('Claro escolhido vence o SO escuro', async () => {
    await theme('dark');
    await open('/');
    await choose('light');
    await reload();
    expect(await firstPaint()).not.toContain('dark');
  });

  it('o registro do primeiro paint vem de um script inline marcado no index.html', async () => {
    await open('/');
    expect(await evalJs<number>('document.querySelectorAll("head script[data-theme-first-paint]:not([src])").length')).toBe(1);
  });
});

describe('alternador de tema do shell', () => {
  it('escolher Escuro no alternador persiste, aplica no primeiro paint e o alternador mostra Escuro', async () => {
    await viewport(1440, 900);
    await theme('light');
    await open('/app');
    await wait('[data-theme-toggle]');
    await click('header [data-theme-toggle] [data-theme-option="dark"]');
    expect(await evalJs<string | null>("localStorage.getItem('faculdoug-theme')")).toBe('dark');
    await reload();
    await wait('[data-theme-toggle]');
    expect(await firstPaint()).toContain('dark');
    expect(await attr('header [data-theme-option="dark"]', 'aria-pressed')).toBe('true');
    await click('header [data-theme-toggle] [data-theme-option="system"]');
  });
});
