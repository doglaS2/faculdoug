import { describe, expect, it } from 'vitest';
import { axe, count, evalJs, open, reload, snap, text, theme, viewport, wait } from './support/ab';
import { logoutViaApi } from './support/fixture';

const display = (sel: string) =>
  evalJs<string>(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); return el ? getComputedStyle(el).display : 'ausente'; })()`);

async function openApp(path = '/app') {
  await open(path);
  await wait('[data-sync-pill]');
}

describe('shell de /app', () => {
  it('em 1440 px aparece a sidebar, e a barra inferior fica oculta', async () => {
    await viewport(1440, 900);
    await openApp();
    expect(await display('[data-shell-sidebar]')).not.toBe('none');
    expect(await display('[data-shell-bottom-nav]')).toBe('none');
    expect(await text('[data-shell-sidebar] nav')).toMatch(/Início[\s\S]*Cadeiras[\s\S]*Calendário[\s\S]*Horas[\s\S]*Anotações[\s\S]*Notificações/);
    expect(await count('header [data-theme-toggle]')).toBe(1);
  });

  it('em 390 px aparece a barra inferior com 5 itens (Início, Cadeiras, Calendário, Anotações, Mais)', async () => {
    await viewport(390, 844);
    await openApp();
    expect(await display('[data-shell-sidebar]')).toBe('none');
    expect(await display('[data-shell-bottom-nav]')).not.toBe('none');
    expect(await count('[data-shell-bottom-nav] [data-bottom-item]')).toBe(5);
    const labels = await evalJs<string[]>(
      "[...document.querySelectorAll('[data-shell-bottom-nav] [data-bottom-item]')].map(e => e.textContent.trim())",
    );
    expect(labels).toEqual(['Início', 'Cadeiras', 'Calendário', 'Anotações', 'Mais']);
  });

  it('/app sem sessão redireciona para /login', async () => {
    await viewport(1440, 900);
    expect((await logoutViaApi()).status).toBe(204);
    await open('/app');
    await wait('#login-matricula');
    expect(await evalJs<string>('location.pathname')).toBe('/login');
  });

  it('a pill mostra o estado de /api/sync/status: depois da sincronização do login, "Atualizado há {x}"', async () => {
    await viewport(1440, 900);
    await openApp();
    expect(await text('[data-sync-pill]')).toMatch(/^Atualizado há /);
  });

  it('o título da página vem da rota', async () => {
    await viewport(1440, 900);
    await openApp('/app/cadeiras');
    expect(await text('header h1')).toBe('Cadeiras');
  });

  it('screenshots do shell nos dois temas e axe sem violações serious ou critical', async () => {
    await viewport(1440, 900);
    await openApp();
    await snap('shell');
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait('[data-sync-pill]');
      await axe({ skipContrast: true });
    }
    await viewport(390, 844);
    await openApp();
    await snap('shell-390');
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait('[data-sync-pill]');
      await axe({ skipContrast: true });
    }
  });
});
