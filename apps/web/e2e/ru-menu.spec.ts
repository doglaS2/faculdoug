// RU1.5: cardápio do RU de Alegrete no painel do dia do Calendário (design §6 e §8 de add-ru-menu).
import { describe, expect, it } from 'vitest';
import { attr, axe, click, count, evalJs, open, reload, shot, snap, text, theme, viewport, wait } from './support/ab';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Quarta-feira (YYYY-MM-DD) da semana servida pelo mock em America/Sao_Paulo (regra do design §7). */
function mockWednesday(now = Date.now()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(now));
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  const dayUtc = Date.UTC(get('year'), get('month') - 1, get('day'));
  const wd = new Date(dayUtc).getUTCDay();
  const mondayUtc = dayUtc - ((wd + 6) % 7) * 86_400_000;
  return new Date(mondayUtc + 2 * 86_400_000).toISOString().slice(0, 10);
}

/** Abre o Calendário no mês da data informada (navega para trás ou para frente se for outro mês). */
async function openCalendarAt(date: string): Promise<void> {
  const targetMonth = date.slice(0, 7);
  await open('/app/calendario');
  await wait('[data-calendar-day]');
  for (let i = 0; i < 3; i++) {
    const month = await attr('[data-calendar-month]', 'data-calendar-month');
    if (month === targetMonth) break;
    await click(month !== null && month > targetMonth ? '[data-calendar-prev]' : '[data-calendar-next]');
    await wait(300);
  }
  await wait(`[data-calendar-day="${date}"]`);
}

/** Espera até 30 s, recarregando a página, até o dia mostrar `data-meal-count` > 0. */
async function waitDayMeals(date: string, timeoutMs = 30_000): Promise<void> {
  const start = Date.now();
  await openCalendarAt(date);
  while (Date.now() - start < timeoutMs) {
    const n = Number(await attr(`[data-calendar-day="${date}"]`, 'data-meal-count'));
    if (n > 0) return;
    await sleep(500);
    await reload();
    await wait('[data-calendar-day]');
    const targetMonth = date.slice(0, 7);
    const month = await attr('[data-calendar-month]', 'data-calendar-month');
    if (month !== targetMonth) {
      await click(month !== null && month > targetMonth ? '[data-calendar-prev]' : '[data-calendar-next]');
      await wait(`[data-calendar-day="${date}"]`);
    }
  }
  throw new Error(`cardápio do RU não apareceu em ${date} em ${timeoutMs / 1000} s`);
}

describe('Cardápio do RU no Calendário (RU1.5)', () => {
  it('abre quarta-feira do mock, mostra Almoço antes de Janta, omite Guarnição nula, exclui Bagé e não marca dia só com cardápio', async () => {
    await viewport(1440, 900);
    await theme('light');
    const wed = mockWednesday();
    await waitDayMeals(wed);

    expect(Number(await attr(`[data-calendar-day="${wed}"]`, 'data-meal-count'))).toBe(2);

    // Dia só com cardápio (sem prazo, anotação nem evento): habilitado, sr-only do painel lateral e sem day-tile-marked
    // (em 1440 px o RU fica no painel do dia, design §8.3 de add-class-schedule).
    const mealOnlyDay = await evalJs<{ date: string; marked: boolean; disabled: boolean; sr: string } | null>(
      `(() => {
        const el = [...document.querySelectorAll('[data-calendar-day]')].find(
          (b) => Number(b.getAttribute('data-meal-count')) > 0
            && b.getAttribute('data-deadline-count') === '0'
            && b.getAttribute('data-note-count') === '0'
            && b.getAttribute('data-event-count') === '0'
        );
        if (!el) return null;
        return {
          date: el.getAttribute('data-calendar-day'),
          marked: el.classList.contains('day-tile-marked'),
          disabled: el.hasAttribute('disabled'),
          sr: el.querySelector('.sr-only')?.textContent ?? '',
        };
      })()`,
    );
    expect(mealOnlyDay).not.toBeNull();
    expect(mealOnlyDay!.marked).toBe(false);
    expect(mealOnlyDay!.disabled).toBe(false);
    expect(mealOnlyDay!.sr).toContain(', mostrar o dia no painel');
    expect(await count(`[data-calendar-day="${mealOnlyDay!.date}"] [data-calendar-event-dot], [data-calendar-day="${mealOnlyDay!.date}"] [data-calendar-note-icon]`)).toBe(0);

    // Clicar no dia só com cardápio leva o painel lateral até ele, mostrando o RU, sem abrir o pop-up.
    await click(`[data-calendar-day="${mealOnlyDay!.date}"]`);
    await wait(`[data-side-panel="${mealOnlyDay!.date}"] [data-day-meals]`);
    await wait(300);
    expect(await count('[data-day-panel]')).toBe(0);

    // Abre a quarta-feira do mock e confere Almoço, Janta, rótulos, item nulo omitido e ausência de Bagé.
    await click(`[data-calendar-day="${wed}"]`);
    await wait('[data-day-meals]');
    await wait(800);

    const mealsText = await text('[data-day-meals]');
    expect(mealsText).toContain('Restaurante Universitário');
    expect(mealsText).not.toContain('Bagé');

    const mealOrder = await evalJs<string[]>(
      "[...document.querySelectorAll('[data-day-meals] [data-day-meal]')].map((el) => el.getAttribute('data-day-meal'))",
    );
    expect(mealOrder).toEqual(['lunch', 'dinner']);

    const lunchText = await text('[data-day-meal="lunch"]');
    expect(lunchText).toContain('Almoço');
    expect(lunchText).toContain('Prato principal');
    expect(lunchText).toContain('Prato teste quarta almoço');
    expect(lunchText).toContain('Acompanhamento');
    expect(lunchText).toContain('Arroz e feijão quarta');
    expect(lunchText).not.toContain('Guarnição');
    expect(lunchText).toContain('Opção vegetariana');
    expect(lunchText).toContain('Omelete fictício ou PTS quarta almoço');
    expect(lunchText).toContain('Salada');
    expect(lunchText).toContain('Sobremesa');
    expect(lunchText).toContain('Suco');

    const dinnerText = await text('[data-day-meal="dinner"]');
    expect(dinnerText).toContain('Janta');
    expect(dinnerText).toContain('Prato teste quarta janta');
    expect(dinnerText).toContain('Guarnição');
    expect(dinnerText).toContain('Guarnição teste quarta janta');
    expect(await count('[data-day-meal="dinner"] dt')).toBe(7);
    expect(await count('[data-day-meal="lunch"] dt')).toBe(6);
  });

  it('screenshots nos dois temas e axe na tela e com contraste em [data-day-meals]', async () => {
    await viewport(1440, 900);
    const wed = mockWednesday();
    await waitDayMeals(wed);

    await snap('calendario-ru', { settleMs: 1200 });

    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await openCalendarAt(wed);
      await click(`[data-calendar-day="${wed}"]`);
      await wait('[data-day-meals]');
      await wait(800);
      await axe({ skipContrast: true });
      await axe({ include: '[data-side-panel] [data-day-meals]' });
      await shot(`calendario-ru-dia-${t}.png`);
    }
    await theme('light');
  });
});
