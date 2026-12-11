// F5.3/F5.4/F5.6/F5.7: telas portadas dos `.html` de docs/designs (design.md §13.4).
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ab, attr, click, count, evalJs, open, reducedMotion, REPO_ROOT, shot, theme, toBrowserPath, viewport, wait } from './support/ab';

const SCREENS: [path: string, ready: string][] = [
  ['/app', '[data-home-course]'],
  ['/app/cadeiras', '[data-tab-panel="atual"] [data-course-card]'],
  ['/app/calendario', '[data-calendar-day]'],
  ['/app/horas', '[data-hour-group]'],
  ['/app/anotacoes', '[data-notes-page]'],
  ['/app/notificacoes', '[data-notification-list]'],
  ['/app/configuracoes', '[data-link-row]'],
  ['/app/cadeiras/m101', '[data-course-detail]'],
  ['/app/grade', '[data-grade-page]'],
];

// Textos de exemplo dos arquivos de docs/designs (aluna "Ana", cadeiras, horas e matrícula de exemplo).
const EXAMPLES = [
  /\bAna\b/,
  /Computação Gráfica/i,
  /Engenharia de Requisitos/i,
  /Projeto Integrador/i,
  /Extensão comunitária/i,
  /1234567890/,
  // cadeira_detalhe.html
  /curvas de Bézier/i,
  /OpenGL/,
  /nome da dupla/i,
  // inicio-v2/inicio.html (F5.9)
  /Estudar para a prova/i,
  /Roteiro da entrevista/i,
  /código-fonte/i,
  /Sync ativo/,
  /Revisar curvas/i,
];

describe('port dos designs sem dado de exemplo', () => {
  it('com o mock, nenhuma tela portada mostra "Ana" nem dado de exemplo dos designs', async () => {
    await viewport(1440, 900);
    await theme('light');
    for (const [path, ready] of SCREENS) {
      await open(path);
      await wait(ready);
      await wait(500);
      const body = await evalJs<string>('document.body.innerText');
      for (const re of EXAMPLES) expect(body, `${path} contém ${re}`).not.toMatch(re);
    }
  });

  it('Notificações não oferece "Marcar como não lida" (a API só marca como lida)', async () => {
    await viewport(1440, 900);
    await open('/app/notificacoes');
    await wait('[data-notification-list]');
    expect(await evalJs<string>('document.body.innerHTML')).not.toContain('Marcar como não lida');
    expect(await count('[data-mark-read]')).toBeGreaterThan(0);
  });
});

describe('CloudBackdrop (§13.4 item 9)', () => {
  it('o canvas existe nas nove rotas /app/* cobrindo toda a viewport atrás do conteúdo', async () => {
    await viewport(1440, 900);
    for (const [path, ready] of SCREENS) {
      await open(path);
      await wait(ready);
      expect(await count('canvas[data-cloud-backdrop]'), path).toBe(1);
      const box = await evalJs<{ top: number; height: number; width: number }>(
        "(() => { const r = document.querySelector('canvas[data-cloud-backdrop]').getBoundingClientRect(); return { top: r.top + scrollY, height: r.height, width: r.width }; })()",
      );
      expect(box.top, path).toBe(0);
      expect(box.width, path).toBe(1440);
      expect(box.height, path).toBeGreaterThanOrEqual(900);
    }
  });

  it('com reducedMotion(), fica parado em todas as rotas', async () => {
    await viewport(1440, 900);
    await reducedMotion();
    for (const [path, ready] of SCREENS) {
      await open(path);
      await wait(ready);
      expect(await attr('canvas[data-cloud-backdrop]', 'data-shader-speed'), path).toBe('0');
    }
    await theme('light');
  });

  it('anda por padrão e fica parado com reducedMotion()', async () => {
    await viewport(1440, 900);
    await open('/app');
    await wait('canvas[data-cloud-backdrop]');
    expect(await attr('canvas[data-cloud-backdrop]', 'data-shader-speed')).toBe('1');
    await reducedMotion();
    await open('/app');
    await wait('canvas[data-cloud-backdrop]');
    expect(await attr('canvas[data-cloud-backdrop]', 'data-shader-speed')).toBe('0');
    await theme('light');
  });

  it('o vidro líquido entra uma vez, com os filtros e a classe svg-glass-ok no Chrome', async () => {
    await viewport(1440, 900);
    await open('/app');
    await wait('[data-home-course]');
    // o <svg> tem 0 × 0 px: conta em vez de esperar visível
    expect(await count('svg[data-liquid-glass-filters]')).toBe(1);
    expect(await count('filter#meta-glass-dock')).toBe(1);
    expect(await count('filter#meta-glass-btn')).toBe(1);
    expect(await evalJs<boolean>("document.documentElement.classList.contains('svg-glass-ok')")).toBe(true);
  });
});

/** Pares de screenshot .html x app (F5.6 e F5.7), 1440 px, nos dois temas. */
const PAIRS: [screen: string, path: string, ready: string][] = [
  ['inicio', '/app', '[data-home-course]'],
  ['cadeiras', '/app/cadeiras', '[data-tab-panel="atual"] [data-course-card]'],
  ['calendario', '/app/calendario', '[data-calendar-day]'],
  ['horas', '/app/horas', '[data-hour-group]'],
  ['anotacoes', '/app/anotacoes', '[data-notes-page]'],
  ['notificacoes', '/app/notificacoes', '[data-notification-list]'],
  ['configuracoes', '/app/configuracoes', '[data-link-row]'],
  ['cadeira-detalhe', '/app/cadeiras/m101', '[data-course-detail]'],
  ['grade', '/app/grade', '[data-grade-page]'],
];
// O Início vem de inicio-v2 desde a emenda F5.9 (§13.4 item 12).
const HTML_FILE: Record<string, string> = {
  inicio: 'inicio-v2/inicio.html',
  'cadeira-detalhe': 'cadeira-detalhe/cadeira_detalhe.html',
  grade: 'grade-curricular/grade_curricular.html',
};

describe('pares de screenshot .html x app', () => {
  it(
    'grava par-<tela>-html-<tema>.png e par-<tela>-app-<tema>.png para as nove telas',
    async () => {
      await viewport(1440, 900);
      for (const [screen, path, ready] of PAIRS) {
        // O .html precisa de rede (Tailwind, lucide e fontes por CDN).
        const file = await toBrowserPath(join(REPO_ROOT, 'docs', 'designs', ...(HTML_FILE[screen] ?? `${screen}/${screen}.html`).split('/')));
        await ab(['open', `file://${file}`]);
        await wait(2500);
        for (const t of ['light', 'dark'] as const) {
          await click(`#theme-${t}-btn`);
          await wait(1200);
          await shot(`par-${screen}-html-${t}.png`);
        }
        for (const t of ['light', 'dark'] as const) {
          await theme(t);
          await open(path);
          await wait(ready);
          await wait(1200);
          await shot(`par-${screen}-app-${t}.png`);
        }
      }
      await theme('light');
    },
    420000,
  );
});
