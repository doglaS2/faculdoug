// F5.9: seletor de data do dialog "Definir data" das Anotações (design.md §13.4 item 5).
import { describe, expect, it } from 'vitest';
import { addMonthsKey, displayDate, monthLabel, moveDays, todayKey } from '../src/lib/date-picker';
import { APP_URL, attr, axe, click, count, evalJs, focus, open, press, shot, text, theme, viewport, wait } from './support/ab';
import { apiFetch } from './support/fixture';

const MUT = { Origin: APP_URL, 'X-Faculdoug': '1', 'content-type': 'application/json' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function createNote(text: string): Promise<{ id: number }> {
  const res = await apiFetch('/api/notes', { method: 'POST', headers: MUT, body: JSON.stringify({ text, color: 'amarelo', x: 120, y: 120 }) });
  return (await res.json()) as { id: number };
}

async function getNote(id: number): Promise<{ dueDate: string | null }> {
  const res = await apiFetch('/api/notes', { headers: { 'X-Faculdoug': '1' } });
  return ((await res.json()) as { id: number; dueDate: string | null }[]).find((n) => n.id === id)!;
}

/** Abre o dialog "Definir data" do post-it e o painel do seletor. */
async function openPanel(id: number) {
  await open('/app/anotacoes');
  await wait(`[data-note-id="${id}"]`);
  await click(`[data-note-menu="${id}"]`);
  await wait('[data-note-action="date"]');
  await click('[data-note-action="date"]');
  await wait('[data-note-date-dialog]');
  await click('[data-date-picker-trigger]');
  await wait('[data-date-picker-panel]');
  await sleep(200);
}

const activeDay = () => evalJs<string | null>("document.activeElement?.getAttribute('data-day') ?? null");

describe('seletor de data das Anotações', () => {
  it('navega pelo botão e por PageDown, escolhe pelo teclado, salva e a data aparece no post-it e no Calendário', async () => {
    await viewport(1440, 900);
    await theme('light');
    const n = await createNote('Entregar o relatório');
    await openPanel(n.id);
    const today = todayKey();
    // ao abrir sem valor, o foco vai para hoje
    expect(await activeDay()).toBe(today);
    expect(await text('[data-date-picker-month]')).toBe(monthLabel(today));
    expect(await attr('[data-date-picker-panel] [role="grid"]', 'aria-label')).toBe(monthLabel(today));
    expect(await count('[data-date-picker-panel] [role="gridcell"]')).toBe(42);
    expect(await count('[data-date-picker-panel] [role="columnheader"]')).toBe(7);

    await click('[data-date-picker-next]');
    const plus1 = addMonthsKey(today, 1);
    expect(await text('[data-date-picker-month]')).toBe(monthLabel(plus1));
    await focus('[data-date-picker-panel] [role="gridcell"][tabindex="0"]');
    expect(await activeDay()).toBe(plus1);
    await press('PageDown');
    const plus2 = addMonthsKey(plus1, 1);
    expect(await text('[data-date-picker-month]')).toBe(monthLabel(plus2));
    expect(await activeDay()).toBe(plus2);
    await press('ArrowRight');
    const chosen = moveDays(plus2, 1);
    expect(await activeDay()).toBe(chosen);
    expect(await count('[data-date-picker-panel] [role="gridcell"][tabindex="0"]')).toBe(1);
    await press('Enter');
    await sleep(300);
    expect(await count('[data-date-picker-panel]')).toBe(0);
    expect(await attr('[data-date-picker-trigger]', 'data-value')).toBe(chosen);
    expect(await text('[data-date-picker-trigger]')).toBe(displayDate(chosen));

    await click('[data-note-date-save]');
    await sleep(500);
    expect((await getNote(n.id)).dueDate).toBe(chosen);
    expect(await text(`[data-note-id="${n.id}"]`)).toContain(displayDate(chosen));

    await open('/app/calendario');
    await wait('[data-calendar-day]');
    for (let i = 0; i < 4; i++) {
      const month = await attr('[data-calendar-month]', 'data-calendar-month');
      if (month === chosen.slice(0, 7)) break;
      await click('[data-calendar-next]');
      await sleep(300);
    }
    await wait(`[data-calendar-day="${chosen}"][data-note-count="1"]`);
  });

  it('Esc com o painel aberto fecha só o painel, sem mudar o valor, e devolve o foco ao campo; o dialog continua', async () => {
    await viewport(1440, 900);
    const n = await createNote('Esc fecha o painel');
    await openPanel(n.id);
    await press('ArrowRight');
    await press('Escape');
    await sleep(300);
    expect(await count('[data-date-picker-panel]')).toBe(0);
    expect(await count('[data-note-date-dialog]')).toBe(1);
    expect(await attr('[data-date-picker-trigger]', 'data-value')).toBe('');
    expect(await evalJs<boolean>("document.activeElement?.hasAttribute('data-date-picker-trigger') ?? false")).toBe(true);
  });

  it('"Hoje" seleciona hoje e "Limpar" zera o valor', async () => {
    await viewport(1440, 900);
    const n = await createNote('Hoje e Limpar');
    await openPanel(n.id);
    await click('[data-date-picker-today]');
    await sleep(300);
    expect(await attr('[data-date-picker-trigger]', 'data-value')).toBe(todayKey());
    expect(await count('[data-date-picker-panel]')).toBe(0);
    await click('[data-date-picker-trigger]');
    await wait('[data-date-picker-panel]');
    // o dia selecionado vem marcado
    expect(await attr(`[data-day="${todayKey()}"]`, 'aria-selected')).toBe('true');
    await click('[data-date-picker-clear]');
    await sleep(300);
    expect(await attr('[data-date-picker-trigger]', 'data-value')).toBe('');
    expect(await text('[data-date-picker-trigger]')).toBe('Escolha uma data');
    expect(await attr('[data-note-date-save]', 'disabled')).not.toBeNull();
  });

  it('axe com o painel aberto e screenshots do painel nos dois temas', async () => {
    await viewport(1440, 900);
    const n = await createNote('Screenshot do seletor');
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await openPanel(n.id);
      await sleep(600);
      await axe({ skipContrast: true });
      await shot(`anotacoes-seletor-data-${t}.png`);
    }
    await theme('light');
  });
});
