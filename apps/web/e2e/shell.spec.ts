import { describe, expect, it } from 'vitest';
import { attr, axe, click, count, dragBy, evalJs, open, press, reducedMotion, reload, shot, snap, text, theme, viewport, wait } from './support/ab';
import { signOutViaApi } from './support/fixture';

const display = (sel: string) =>
  evalJs<string>(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); return el ? getComputedStyle(el).display : 'ausente'; })()`);

// Em <640 px, o alternador de tema migra para a sheet "Mais"; o sino fica sempre visível na topbar.
async function openApp(path = '/app') {
  await open(path);
  await wait('header [data-notification-bell]');
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const railTitles = () => evalJs<string[]>("[...document.querySelectorAll('[data-shell-rail] nav a')].map(a => a.getAttribute('title'))");
const activeIn = (sel: string) => evalJs<boolean>(`!!document.activeElement?.closest(${JSON.stringify(sel)})`);

describe('shell de /app', () => {
  it('em 1440 px aparece a sidebar, e a barra inferior fica oculta', async () => {
    await viewport(1440, 900);
    await openApp();
    expect(await display('[data-shell-sidebar]')).not.toBe('none');
    expect(await display('[data-shell-bottom-nav]')).toBe('none');
    expect(await railTitles()).toEqual(['Início', 'Tarefas', 'Cadeiras', 'Grade', 'Calendário', 'Caixa de entrada', 'Horas', 'Anotações', 'Biblioteca', 'Notificações', 'Configurações', 'Avisos no celular']);
    expect(await count('header [data-theme-toggle]')).toBe(1);
  });

  it('em 390 px aparece a barra inferior com 5 itens e os controles de tema e sincronização ficam na sheet Mais', async () => {
    await viewport(390, 844);
    await openApp();
    expect(await display('[data-shell-sidebar]')).toBe('none');
    expect(await display('[data-shell-bottom-nav]')).not.toBe('none');
    expect(await display('header [data-theme-toggle]')).toBe('none');
    expect(await display('header [data-mobile-sync-trigger]')).not.toBe('none');
    expect(await count('[data-shell-bottom-nav] [data-bottom-item]')).toBe(5);
    const labels = await evalJs<string[]>(
      "[...document.querySelectorAll('[data-shell-bottom-nav] [data-bottom-item]')].map(e => e.textContent.trim())",
    );
    expect(labels).toEqual(['Início', 'Tarefas', 'Calendário', 'Anotações', 'Mais']);
    await click('[data-shell-bottom-nav] button[data-bottom-item]');
    await wait('[data-more-theme-toggle]');
    expect(await count('[data-more-sync-button]')).toBe(1);
    await press('Escape');
    await sleep(300);
  });

  it('em 390 px Cadeiras fica no Mais e o detalhe da cadeira acende o Mais (add-task-board D17)', async () => {
    await viewport(390, 844);
    await openApp();
    await click('[data-shell-bottom-nav] button[data-bottom-item]');
    await wait('[data-more-item="cadeiras"]');
    await click('[data-more-item="cadeiras"]');
    await wait('[data-course-card]');
    expect(await evalJs<string>('location.pathname')).toBe('/app/cadeiras');
    await openApp('/app/cadeiras/m101');
    await wait('[data-course-detail="m101"]');
    const active = await evalJs<string[]>(
      "[...document.querySelectorAll('[data-shell-bottom-nav] [data-bottom-item]')].filter(e => e.classList.contains('font-semibold')).map(e => e.textContent.trim())",
    );
    expect(active).toEqual(['Mais']);
  });

  it('em 390 px o painel Mais não tem X visível e fecha por Esc, pela alça e arrastando a alça para baixo', async () => {
    await viewport(390, 844);
    await openApp();
    const more = '[data-shell-bottom-nav] button[data-bottom-item]';
    const handle = '[data-more-panel] [data-sheet-handle]';
    await click(more);
    await wait('[data-more-panel]');
    expect(await count('[data-more-panel] [data-more-item]')).toBe(8);
    expect(await evalJs<string[]>("[...document.querySelectorAll('[data-more-panel] button[aria-label]')].map(b => b.getAttribute('aria-label')).filter(l => /fechar/i.test(l))")).toEqual(['Fechar']);
    expect(await attr(handle, 'aria-label')).toBe('Fechar');
    await press('Escape');
    await sleep(400);
    expect(await count('[data-more-panel]')).toBe(0);

    await click(more);
    await wait('[data-more-panel]');
    await sleep(700);
    await dragBy(handle, 0, 240);
    await sleep(400);
    expect(await count('[data-more-panel]')).toBe(0);

    await click(more);
    await wait('[data-more-panel]');
    await sleep(700);
    await click(handle);
    await sleep(400);
    expect(await count('[data-more-panel]')).toBe(0);
  });

  it('/app sem sessão redireciona para /login', async () => {
    await viewport(1440, 900);
    expect((await signOutViaApi()).status).toBe(204);
    await open('/app');
    await wait('#login-matricula');
    expect(await evalJs<string>('location.pathname')).toBe('/login');
  });

  it('trilho fixo (F5.9): depois de rolar até o fim do Detalhe, o trilho e Configurações continuam visíveis, logo depois de Notificações', async () => {
    await viewport(1440, 900);
    await openApp('/app/cadeiras/m101');
    await wait('[data-course-detail="m101"]');
    await evalJs('window.scrollTo(0, document.documentElement.scrollHeight)');
    await sleep(400);
    expect(await evalJs<number>('scrollY')).toBeGreaterThan(0);
    const rail = await evalJs<{ top: number; height: number }>(
      "(() => { const r = document.querySelector('[data-shell-rail]').getBoundingClientRect(); return { top: r.top, height: r.height }; })()",
    );
    expect(Math.abs(rail.top)).toBeLessThan(1);
    expect(Math.round(rail.height)).toBe(900);
    expect(await attr('[data-shell-rail]', 'class')).toContain('glass-sidebar');
    const settings = await evalJs<{ top: number; bottom: number }>(
      "(() => { const r = document.querySelector('[data-rail-item=\"/app/configuracoes\"]').getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; })()",
    );
    expect(settings.top).toBeGreaterThanOrEqual(0);
    expect(settings.bottom).toBeLessThanOrEqual(900);
    const titles = await railTitles();
    expect(titles.indexOf('Configurações')).toBe(titles.indexOf('Notificações') + 1);
  });

  it('"Abrir menu" mostra a sidebar com a camada escurecida e o foco preso; Esc fecha e o foco volta ao botão', async () => {
    await viewport(1440, 900);
    await openApp('/app/cadeiras');
    expect(await attr('[data-sidebar-open]', 'aria-expanded')).toBe('false');
    await click('[data-sidebar-open]');
    await wait('[data-shell-drawer]');
    await sleep(300);
    expect(await attr('[data-sidebar-open]', 'aria-expanded')).toBe('true');
    expect(await evalJs<string>("getComputedStyle(document.querySelector('[data-sidebar-backdrop]')).backgroundColor")).not.toBe('rgba(0, 0, 0, 0)');
    const labels = await evalJs<string[]>("[...document.querySelectorAll('[data-shell-drawer] nav a')].map(a => a.querySelector('span span').textContent.trim())");
    expect(labels).toEqual(['Início', 'Tarefas', 'Cadeiras', 'Grade', 'Calendário', 'Caixa de entrada', 'Horas', 'Anotações', 'Biblioteca', 'Notificações', 'Configurações', 'Avisos no celular']);
    expect(await text('[data-shell-drawer] [data-sidebar-name]')).toBe('Aluno');
    // foco no primeiro item e preso na sidebar
    expect(await evalJs<string | null>("document.activeElement?.getAttribute('data-sidebar-item') ?? null")).toBe('/app');
    for (let i = 0; i < 12; i++) {
      await press('Tab');
      expect(await activeIn('[data-shell-drawer]'), `Tab ${i + 1}`).toBe(true);
    }
    await press('Escape');
    await sleep(400);
    expect(await count('[data-shell-drawer]')).toBe(0);
    expect(await evalJs<boolean>("document.activeElement?.hasAttribute('data-sidebar-open') ?? false")).toBe(true);
  });

  it('o clique na camada, o botão "Fechar menu" e a navegação fecham a sidebar', async () => {
    await viewport(1440, 900);
    await openApp('/app/cadeiras');
    await click('[data-sidebar-open]');
    await wait('[data-shell-drawer]');
    await sleep(300);
    // centro da janela: fora dos 248 px da sidebar, sobre a camada
    await click('[data-sidebar-backdrop]');
    await sleep(400);
    expect(await count('[data-shell-drawer]')).toBe(0);

    await click('[data-sidebar-open]');
    await wait('[data-sidebar-close]');
    await click('[data-sidebar-close]');
    await sleep(400);
    expect(await count('[data-shell-drawer]')).toBe(0);

    await click('[data-sidebar-open]');
    await wait('[data-shell-drawer]');
    await click('[data-shell-drawer] a[href="/app/horas"]');
    await wait('[data-hour-group]');
    await sleep(400);
    expect(await evalJs<string>('location.pathname')).toBe('/app/horas');
    expect(await count('[data-shell-drawer]')).toBe(0);
  });

  it('com reducedMotion(), a sidebar abre sem deslizar', async () => {
    await viewport(1440, 900);
    await openApp('/app/cadeiras');
    await click('[data-sidebar-open]');
    await wait('[data-shell-drawer]');
    expect(await evalJs<string>("getComputedStyle(document.querySelector('[data-shell-drawer]')).animationName")).toBe('shell-drawer-in');
    await press('Escape');
    await sleep(400);
    await reducedMotion();
    await openApp('/app/cadeiras');
    await click('[data-sidebar-open]');
    await wait('[data-shell-drawer]');
    expect(await evalJs<string>("getComputedStyle(document.querySelector('[data-shell-drawer]')).animationName")).toBe('none');
    await press('Escape');
    await theme('light');
  });

  it('encolher a janela abaixo de 1024 px com a sidebar aberta a fecha (achado da revisão)', async () => {
    await viewport(1440, 900);
    await openApp('/app/cadeiras');
    await click('[data-sidebar-open]');
    await wait('[data-shell-drawer]');
    await viewport(900, 800);
    await sleep(400);
    expect(await count('[data-shell-drawer]')).toBe(0);
    expect(await count('[data-sidebar-backdrop]')).toBe(0);
  });

  it('em 390 px não há trilho nem botão de abrir, e a barra inferior segue igual', async () => {
    await viewport(390, 844);
    await openApp('/app/cadeiras');
    expect(await display('[data-shell-rail]')).toBe('none');
    expect(await count('[data-shell-bottom-nav] [data-bottom-item]')).toBe(5);
  });

  it('screenshots da sidebar fechada e aberta nos dois temas', async () => {
    await viewport(1440, 900);
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await openApp('/app');
      await wait('[data-home-course]');
      await sleep(1200);
      await shot(`sidebar-fechada-${t}.png`);
      await click('[data-sidebar-open]');
      await wait('[data-shell-drawer]');
      await sleep(600);
      await shot(`sidebar-aberta-${t}.png`);
      await press('Escape');
      await sleep(400);
    }
    await theme('light');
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
      await wait('header [data-notification-bell]');
      await axe({ skipContrast: true });
    }
  });
});
