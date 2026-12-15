// F5.3/F5.4/F5.6/F5.7: telas de /app (design.md §13.4).
import { describe, expect, it } from 'vitest';
import { attr, count, evalJs, open, reducedMotion, theme, viewport, wait } from './support/ab';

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

// Textos de exemplo dos designs originais (aluna "Ana", cadeiras, horas e matrícula de exemplo).
const EXAMPLES = [
  /\bAna\b/,
  /Computação Gráfica/i,
  /Engenharia de Requisitos/i,
  /Projeto Integrador/i,
  /Extensão comunitária/i,
  /1234567890/,
  // Detalhe da cadeira
  /curvas de Bézier/i,
  /OpenGL/,
  /nome da dupla/i,
  // Início (F5.9)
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
