import { formatTz, type CalendarResponse } from '@faculdoug/core';
import { describe, expect, it } from 'vitest';
import { APP_URL, attr, axe, click, count, evalJs, open, press, reload, snap, text, theme, viewport, wait } from './support/ab';
import { apiFetch, connectGoogle, mockScenario } from './support/fixture';
import { clickAt, waitBlurFrame } from './support/blur-frame';
import { SCROLLBAR, scrollbarOf } from './support/scrollbar';

async function firstDeadline(): Promise<{ eventId: number; dueAt: string }> {
  const res = await apiFetch('/api/dashboard', { headers: { 'X-Faculdoug': '1' } });
  const body = (await res.json()) as { upcoming: { eventId: number; dueAt: string }[] };
  return body.upcoming[0]!;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const LEGEND = 'Horário semanal do GURI; feriados e recessos não são considerados.';

// Cópia de notes.spec.ts:19-23 (design §10 de add-class-schedule): cabeçalhos de mutação e POST /api/notes.
const MUT = { Origin: APP_URL, 'X-Faculdoug': '1', 'content-type': 'application/json' };

async function createNote(body: { text: string; x: number; y: number; dueDate: string }): Promise<void> {
  const res = await apiFetch('/api/notes', { method: 'POST', headers: MUT, body: JSON.stringify({ color: 'amarelo', ...body }) });
  if (res.status !== 200) throw new Error(`POST /api/notes respondeu ${res.status}`);
}

async function calendarMonth(month: string): Promise<CalendarResponse> {
  const res = await apiFetch(`/api/calendar?month=${month}`, { headers: { 'X-Faculdoug': '1' } });
  return (await res.json()) as CalendarResponse;
}

const currentMonthKey = () => formatTz(new Date(), 'yyyy-MM');
const todayKey = () => formatTz(new Date(), 'yyyy-MM-dd');
const shownMonth = () => evalJs<string>("document.querySelector('[data-calendar-month]').getAttribute('data-calendar-month')");

/** Primeiro domingo do mês mostrado sem prazo, anotação, evento nem cardápio; `null` se não houver. */
const emptySunday = () =>
  evalJs<string | null>(
    `(() => {
      const el = [...document.querySelectorAll('[data-calendar-day]')].find((b) => {
        const [y, m, d] = b.getAttribute('data-calendar-day').split('-').map(Number);
        return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0
          && ['data-deadline-count', 'data-note-count', 'data-event-count', 'data-meal-count'].every((a) => b.getAttribute(a) === '0');
      });
      return el ? el.getAttribute('data-calendar-day') : null;
    })()`,
  );

describe('Calendário: painel lateral do dia (add-class-schedule)', () => {
  it('1440 px: o painel abre em hoje, mostra as aulas do dia clicado e um dia vazio só move o painel', async () => {
    await viewport(1440, 900);
    await theme('light');
    await open('/app/calendario');
    await wait('[data-side-panel]');
    expect(await attr('[data-side-panel]', 'data-side-panel')).toBe(todayKey());

    const cal = await calendarMonth(currentMonthKey());
    const day = cal.days.find((d) => d.classes.length > 0)!;
    expect(day).toBeDefined();
    await click(`[data-calendar-day="${day.date}"]`);
    await wait(`[data-side-panel="${day.date}"] [data-class-card]`);
    expect(await count(`[data-side-panel="${day.date}"] [data-class-card]`)).toBe(day.classes.length);
    const firstTime = await evalJs<string>(`document.querySelector('[data-side-panel="${day.date}"] [data-class-card] [data-class-time]').textContent.trim()`);
    expect(firstTime).toBe(`${day.classes[0]!.start} – ${day.classes[0]!.end}`);
    expect((await text(`[data-side-panel="${day.date}"] [data-classes-legend]`)).trim()).toBe(LEGEND);
    if (day.deadlines.length + day.notes.length + day.events.length === 0) expect(await count('[data-day-panel]')).toBe(0);
    else await press('Escape');
    await wait(300);

    let sunday = await emptySunday();
    if (sunday === null) {
      const before = await shownMonth();
      await click('[data-calendar-next]');
      await wait(300);
      expect(await shownMonth()).not.toBe(before);
      sunday = await emptySunday();
    }
    expect(sunday).not.toBeNull();
    expect(await attr(`[data-calendar-day="${sunday}"]`, 'disabled')).toBeNull();
    await click(`[data-calendar-day="${sunday}"]`);
    await wait(`[data-side-panel="${sunday}"] [data-classes-empty]`);
    expect((await text(`[data-side-panel="${sunday}"] [data-classes-empty]`)).trim()).toBe('Nenhuma aula neste dia.');
    await wait(300);
    expect(await count('[data-day-panel]')).toBe(0);
  });

  it('390 px: o pop-up segue a ordem Aulas, Prazos, Agenda, RU, Anotações, com Aulas, Agenda e RU em gavetas', async () => {
    await viewport(390, 844);
    await theme('light');
    const month = currentMonthKey();
    const before = await calendarMonth(month);
    const day = (before.days.find((d) => d.classes.length > 0 && d.meals.length + d.deadlines.length > 0) ?? before.days.find((d) => d.classes.length > 0))!;
    expect(day).toBeDefined();
    await createNote({ text: 'anotação fictícia', x: 0, y: 0, dueDate: day.date });
    const after = (await calendarMonth(month)).days.find((d) => d.date === day.date)!;
    const expected = (['classes', 'deadlines', 'events', 'meals', 'notes'] as const).filter((k) => after[k].length > 0);
    expect(expected.length).toBeGreaterThanOrEqual(3);

    await open('/app/calendario');
    await evalJs("localStorage.removeItem('faculdoug-day-sections')");
    await reload();
    await wait(`[data-calendar-day="${day.date}"]`);
    await click(`[data-calendar-day="${day.date}"]`);
    await wait('[data-day-panel] [data-day-section]');
    const sections = await evalJs<string[]>("[...document.querySelectorAll('[data-day-panel] [data-day-section]')].map((e) => e.getAttribute('data-day-section'))");
    expect(sections).toEqual(expected);
    expect(await count('[data-side-panel]')).toBe(0);

    // Gavetas: Aulas aberta por padrão, Agenda e RU fechadas; o toque alterna e o estado volta depois do reload.
    const toggle = '[data-day-panel] [data-drawer-toggle="classes"]';
    expect(await attr(toggle, 'aria-expanded')).toBe('true');
    const bodyId = await attr(toggle, 'aria-controls');
    expect(await evalJs<boolean>(`document.getElementById(${JSON.stringify(bodyId)}).hasAttribute('inert')`)).toBe(false);
    for (const k of ['events', 'meals'] as const) {
      if (after[k].length > 0) expect(await attr(`[data-day-panel] [data-drawer-toggle="${k}"]`, 'aria-expanded')).toBe('false');
    }
    expect((await text('[data-day-panel] [data-day-classes] [data-drawer-summary]')).trim()).toMatch(/^\d+ aulas? /);
    await click(toggle);
    expect(await attr(toggle, 'aria-expanded')).toBe('false');
    expect(await evalJs<boolean>(`document.getElementById(${JSON.stringify(bodyId)}).hasAttribute('inert')`)).toBe(true);
    await reload();
    await wait(`[data-calendar-day="${day.date}"]`);
    await click(`[data-calendar-day="${day.date}"]`);
    await wait(toggle);
    expect(await attr(toggle, 'aria-expanded')).toBe('false');
    await click(toggle);
    expect(await attr(toggle, 'aria-expanded')).toBe('true');
  });

  it('com a conta Google: e-mail único vira mailto, ambíguo fica sem e-mail e o aviso de pessoas não aparece', async () => {
    await viewport(1440, 900);
    await theme('light');
    await connectGoogle();
    const cal = await calendarMonth(currentMonthKey());
    const day = cal.days.find((d) => d.classes.some((c) => c.code === 'AL9001'))!;
    expect(day).toBeDefined();
    const email = `[data-side-panel="${day.date}"] [data-class-email]`;
    const start = Date.now();
    await open('/app/calendario');
    for (;;) {
      await wait(`[data-calendar-day="${day.date}"]`);
      await click(`[data-calendar-day="${day.date}"]`);
      await wait(`[data-side-panel="${day.date}"] [data-day-classes]`);
      if ((await count(email)) > 0) break;
      if (Date.now() - start > 30_000) throw new Error(`o e-mail do docente não apareceu em ${day.date} em 30 s`);
      await sleep(500);
      await reload();
    }
    if (day.deadlines.length + day.notes.length + day.events.length > 0) {
      await press('Escape');
      await wait(300);
    }
    expect(await attr(email, 'href')).toBe('mailto:docente.ficticia.dois@unipampa.edu.br');
    const tres = await evalJs<{ found: boolean; hasEmail: boolean }>(
      `(() => {
        const li = [...document.querySelectorAll('[data-side-panel="${day.date}"] [data-class-teacher]')].find((e) => e.textContent.includes('Docente Fictício Três'));
        return { found: !!li, hasEmail: !!li?.querySelector('[data-class-email]') };
      })()`,
    );
    expect(tres).toEqual({ found: true, hasEmail: false });
    expect(await count('[data-calendar-pessoas-scope]')).toBe(0);
  });

  it('conta Google sem o bloco pessoas: aviso com o link Reconectar para Configurações', async () => {
    await viewport(1440, 900);
    await mockScenario('google-no-people-scope');
    await connectGoogle();
    await open('/app/calendario');
    await wait('[data-calendar-pessoas-scope]');
    expect(await text('[data-calendar-pessoas-scope]')).toContain('Reconecte sua conta Google em Configurações para ver o e-mail dos professores.');
    expect(await attr('[data-calendar-pessoas-scope] a', 'href')).toBe('/app/configuracoes');
  });

  it('sem conta Google: o aviso de pessoas não aparece', async () => {
    await viewport(1440, 900);
    await open('/app/calendario');
    await wait('[data-side-panel] [data-day-classes]');
    expect(await count('[data-calendar-pessoas-scope]')).toBe(0);
  });

  it('axe no painel nos dois temas', async () => {
    await viewport(1440, 900);
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await open('/app/calendario');
      await wait('[data-side-panel] [data-day-classes]');
      await axe({ skipContrast: true, include: '[data-side-panel]' });
    }
    await theme('light');
  });

  for (const [w, h] of [
    [1440, 900],
    [1366, 768],
  ] as const) {
    it(`${w}×${h}: o painel cabe na tela, alinha com a coluna da grade e rola só por dentro`, async () => {
      await viewport(w, h);
      await theme('light');
      await open('/app/calendario');
      await wait('[data-side-panel] [data-day-classes]');
      await wait(400);
      const m = await evalJs<{ panelTop: number; panelBottom: number; columnTop: number; gridBottom: number; gridTop: number; innerHeight: number; overflowY: string }>(
        `(() => {
          const p = document.querySelector('[data-side-panel]').getBoundingClientRect();
          const c = document.querySelector('[data-calendar-column]').getBoundingClientRect();
          const g = document.querySelector('#calendar-grid').getBoundingClientRect();
          return { panelTop: p.top, panelBottom: p.bottom, columnTop: c.top, gridBottom: g.bottom, gridTop: g.top, innerHeight, overflowY: getComputedStyle(document.querySelector('[data-side-panel-body]')).overflowY };
        })()`,
      );
      expect(Math.round(m.panelBottom)).toBeLessThanOrEqual(m.innerHeight - 16);
      expect(m.panelBottom).toBeLessThanOrEqual(m.gridBottom + 1);
      expect(Math.abs(m.panelTop - m.columnTop)).toBeLessThanOrEqual(1);
      expect(m.overflowY).toBe('auto');
      const after = await evalJs<{ scrollY: number; gridTop: number }>(
        `new Promise((res) => {
          const b = document.querySelector('[data-side-panel-body]');
          b.scrollTop = b.scrollHeight;
          setTimeout(() => res({ scrollY, gridTop: document.querySelector('#calendar-grid').getBoundingClientRect().top }), 300);
        })`,
      );
      expect(after.scrollY).toBe(0);
      expect(Math.abs(after.gridTop - m.gridTop)).toBeLessThanOrEqual(0.5);
    });
  }
});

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
    // "Ver no quadro" leva ao cartão da atividade (add-task-board, Deadlines And Calendar Lead To The Board).
    await click(`[data-day-deadline="${d.eventId}"] [data-board-link]`);
    await wait('[data-board-detail]');
    expect(await evalJs<string>('location.pathname')).toBe('/app/tarefas');
  });

  it('tarefa própria com prazo aparece no dia em "Minhas tarefas" e abre o cartão no quadro', async () => {
    await viewport(1440, 900);
    await theme('light');
    const date = todayKey();
    const res = await apiFetch('/api/board/cards', { method: 'POST', headers: MUT, body: JSON.stringify({ title: 'Levar o pendrive', due: { date, time: '23:00' } }) });
    expect(res.status).toBe(201);
    const card = (await res.json()) as { id: number };
    const cal = await calendarMonth(currentMonthKey());
    expect(cal.days.find((d) => d.date === date)?.tasks.map((t) => t.id)).toContain(card.id);
    await open('/app/calendario');
    await wait(`[data-calendar-day="${date}"]`);
    expect(Number(await attr(`[data-calendar-day="${date}"]`, 'data-task-count'))).toBeGreaterThanOrEqual(1);
    await click(`[data-calendar-day="${date}"]`);
    await wait(`[data-day-task="${card.id}"]`);
    await click(`[data-day-task="${card.id}"]`);
    await wait(`[data-board-detail="${card.id}"]`);
    expect(await evalJs<string>('location.search')).toContain(`cartao=${card.id}`);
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
      const day = await evalJs<string>("document.querySelector('[data-calendar-day][data-day-opens=\"true\"]').getAttribute('data-calendar-day')");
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
    const day = await evalJs<string>("document.querySelector('[data-calendar-day][data-day-opens=\"true\"]').getAttribute('data-calendar-day')");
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
    const day = await evalJs<string>("document.querySelector('[data-calendar-day][data-day-opens=\"true\"]').getAttribute('data-calendar-day')");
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
