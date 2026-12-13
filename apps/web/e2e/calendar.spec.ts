import { formatTz } from '@faculdoug/core';
import { describe, expect, it } from 'vitest';
import { axe, click, count, evalJs, open, press, reload, snap, theme, viewport, wait } from './support/ab';
import { apiFetch } from './support/fixture';
import { clickAt, waitBlurFrame } from './support/blur-frame';
import { SCROLLBAR, scrollbarOf } from './support/scrollbar';

async function firstDeadline(): Promise<{ eventId: number; dueAt: string }> {
  const res = await apiFetch('/api/dashboard', { headers: { 'X-Faculdoug': '1' } });
  const body = (await res.json()) as { upcoming: { eventId: number; dueAt: string }[] };
  return body.upcoming[0]!;
}

describe('Calendário', () => {
  it('o prazo aparece no dia certo e o painel do dia lista o prazo', async () => {
    await viewport(1440, 900);
    await theme('light');
    const d = await firstDeadline();
    const date = formatTz(new Date(d.dueAt), 'yyyy-MM-dd');
    await open('/app/calendario');
    await wait('[data-calendar-day]');
    if ((await evalJs<string>("document.querySelector('[data-calendar-month]').getAttribute('data-calendar-month')")) !== date.slice(0, 7)) {
      await click('[data-calendar-next]');
      await wait(`[data-calendar-day="${date}"]`);
    }
    const n = await evalJs<string>(`document.querySelector('[data-calendar-day="${date}"]').getAttribute('data-deadline-count')`);
    expect(Number(n)).toBeGreaterThanOrEqual(1);
    await click(`[data-calendar-day="${date}"]`);
    await wait(`[data-day-deadline="${d.eventId}"]`);
    expect(await count(`[data-day-deadline="${d.eventId}"]`)).toBe(1);
  });

  it('a semana começa no domingo e há um dia por data do mês', async () => {
    await viewport(1440, 900);
    await open('/app/calendario');
    await wait('[data-calendar-day]');
    const headers = await evalJs<string[]>("[...document.querySelectorAll('[data-weekday]')].map(e => e.textContent)");
    expect(headers[0]).toBe('dom');
    const month = await evalJs<string>("document.querySelector('[data-calendar-month]').getAttribute('data-calendar-month')");
    const [y, m] = month.split('-').map(Number) as [number, number];
    expect(await count('[data-calendar-day]')).toBe(new Date(Date.UTC(y, m, 0)).getUTCDate());
    await click('[data-calendar-prev]');
    await wait(300);
    expect(await evalJs<string>("document.querySelector('[data-calendar-month]').getAttribute('data-calendar-month')")).not.toBe(month);
    await click('[data-calendar-today]');
    await wait(300);
    expect(await evalJs<string>("document.querySelector('[data-calendar-month]').getAttribute('data-calendar-month')")).toBe(month);
  });

  it('screenshots nos dois temas e axe', async () => {
    await viewport(1440, 900);
    await open('/app/calendario');
    await wait('[data-calendar-day]');
    await snap('calendario', { settleMs: 1200 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait('[data-calendar-day]');
      await axe({ skipContrast: true });
      // painel do dia rola com a barra do tema (regra global de globals.css)
      const day = await evalJs<string>("document.querySelector('[data-calendar-day]:not([disabled])').getAttribute('data-calendar-day')");
      await click(`[data-calendar-day="${day}"]`);
      await wait('[data-day-panel]');
      expect(await scrollbarOf('[data-day-panel]')).toBe(SCROLLBAR[t]);
      await press('Escape');
      await wait(300);
    }
    await viewport(390, 844);
    await open('/app/calendario');
    await wait('[data-calendar-day]');
    await snap('calendario-390', { settleMs: 1200 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait('[data-calendar-day]');
      await axe({ skipContrast: true });
    }
  });

  // Emenda técnica (blur-frame.ts): o desfoque do design sai do fundo e vai para faixas em volta do painel, para
  // o painel rolar sem o Chromium refazer o blur a cada quadro.
  it('painel do dia: fundo sem backdrop-filter, quatro faixas com blur(8px) em volta e fechamento por Esc e clique fora', async () => {
    await viewport(1440, 900);
    await theme('dark');
    await open('/app/calendario');
    await wait('[data-calendar-day]');
    const day = await evalJs<string>("document.querySelector('[data-calendar-day]:not([disabled])').getAttribute('data-calendar-day')");
    await click(`[data-calendar-day="${day}"]`);
    await wait('[data-day-panel]');

    const state = await waitBlurFrame('[data-day-panel]');
    expect(state.overlayMode).toBe('strips');
    expect(state.overlayFilter).toBe('none');
    expect(state.strips.map((s) => s.side)).toEqual(['top', 'bottom', 'left', 'right']);
    expect(state.strips.every((s) => s.filter === 'blur(8px)')).toBe(true);
    expect(state.crossing).toEqual([]);

    // Teclado e foco continuam dentro do painel.
    await press('Tab');
    expect(await evalJs<boolean>("document.querySelector('[data-day-panel]').contains(document.activeElement)")).toBe(true);

    await press('Escape');
    await wait(300);
    expect(await count('[data-day-panel]')).toBe(0);
    expect(await count('[data-blur-strip]')).toBe(0);

    // Clique numa faixa (fora do painel) fecha como o clique no fundo.
    await click(`[data-calendar-day="${day}"]`);
    await wait('[data-day-panel]');
    const reopened = await waitBlurFrame('[data-day-panel]');
    const left = reopened.strips.find((s) => s.side === 'left')!;
    await clickAt((left.left + left.right) / 2, (left.top + left.bottom) / 2);
    await wait(300);
    expect(await count('[data-day-panel]')).toBe(0);
    expect(await count('[data-blur-strip]')).toBe(0);
  });

  it('painel do dia no celular (bottom sheet): sobra só a faixa de cima', async () => {
    await viewport(390, 844);
    await open('/app/calendario');
    await wait('[data-calendar-day]');
    const day = await evalJs<string>("document.querySelector('[data-calendar-day]:not([disabled])').getAttribute('data-calendar-day')");
    await click(`[data-calendar-day="${day}"]`);
    await wait('[data-day-panel]');
    const state = await waitBlurFrame('[data-day-panel]');
    expect(state.overlayFilter).toBe('none');
    expect(state.strips.map((s) => s.side)).toEqual(['top']);
    expect(state.strips[0]!.filter).toBe('blur(8px)');
    expect(state.crossing).toEqual([]);
    await press('Escape');
    await wait(300);
    expect(await count('[data-day-panel]')).toBe(0);
  });
});
