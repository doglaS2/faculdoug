// G1.6: eventos do Google Agenda no Calendário e no Início (design §12.3 da change add-google-workspace-integration).
import { formatTz } from '@faculdoug/core';
import { describe, expect, it } from 'vitest';
import { attr, axe, click, count, evalJs, open, reload, shot, text, theme, viewport, wait } from './support/ab';
import { connectGoogle, mockScenario } from './support/fixture';

const dayKey = (offsetDays: number) => formatTz(Date.now() + offsetDays * 86400_000, 'yyyy-MM-dd');
const PET = '[data-day-event$="|reuniao-pet"]';
const TCC = '[data-day-event$="|call-tcc"]';

/** Abre o Calendário no mês da data e espera o dia aparecer. */
async function openCalendarAt(date: string): Promise<void> {
  await open('/app/calendario');
  await wait('[data-calendar-day]');
  const month = await evalJs<string>("document.querySelector('[data-calendar-month]').getAttribute('data-calendar-month')");
  if (month !== date.slice(0, 7)) await click('[data-calendar-next]');
  await wait(`[data-calendar-day="${date}"]`);
}

async function openDay(date: string): Promise<void> {
  await openCalendarAt(date);
  await click(`[data-calendar-day="${date}"]`);
  await wait('[data-day-events]');
}

describe('Google Agenda no Calendário', () => {
  it('indicador na grade, seção Agenda antes dos prazos e "Entrar na call" em nova aba', async () => {
    await viewport(1440, 900);
    await theme('light');
    await connectGoogle();
    const tomorrow = dayKey(1);
    await openCalendarAt(tomorrow);
    expect(Number(await attr(`[data-calendar-day="${tomorrow}"]`, 'data-event-count'))).toBeGreaterThanOrEqual(1);
    expect(await count(`[data-calendar-day="${tomorrow}"] [data-calendar-event-dot]`)).toBe(1);
    // convite pendente em +2 dias: o ponto ganha anel
    const tcc = dayKey(2);
    await openCalendarAt(tcc);
    expect(await attr(`[data-calendar-day="${tcc}"] [data-calendar-event-dot]`, 'data-event-invite')).toBe('pending');
    await openCalendarAt(tomorrow);

    await click(`[data-calendar-day="${tomorrow}"]`);
    await wait(PET);
    // ordem fixa das seções do pop-up (design §8.4 de add-class-schedule): Prazos, Agenda, Anotações
    const sections = await evalJs<string[]>("[...document.querySelectorAll('[data-day-panel] [data-day-section]')].map((e) => e.getAttribute('data-day-section'))");
    expect(sections).toEqual(['deadlines', 'events', 'notes'].filter((s) => sections.includes(s)));
    expect(sections).toContain('events');
    expect(await text(`${PET} [data-event-time]`)).toBe('14:00–15:00');
    expect(await text(PET)).toContain('Reunião do PET');
    expect(await text(PET)).toContain('Aluno Teste');
    expect(await text(`${PET} [data-event-meet]`)).toBe('Entrar na call');
    expect(await attr(`${PET} [data-event-meet]`, 'href')).toBe('https://meet.google.com/pet-mock-abc');
    expect(await attr(`${PET} [data-event-meet]`, 'target')).toBe('_blank');
    expect(await attr(`${PET} [data-event-meet]`, 'rel')).toBe('noopener noreferrer');
    expect(await attr(`${PET} [data-event-link]`, 'href')).toBe('https://www.google.com/calendar/event?eid=reuniao-pet');
    expect(await count('[data-day-event$="|evento-cancelado"], [data-day-event$="|convite-recusado"], [data-day-event$="|feriado-ficticio"]')).toBe(0);
  });

  it('selo "Convite pendente" e dia inteiro', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openDay(dayKey(2));
    expect(await text(`${TCC} [data-event-invite="pending"]`)).toBe('Convite pendente');
    expect(await attr(`${TCC} [data-event-meet]`, 'href')).toBe('https://meet.google.com/tcc-mock-xyz');
    await openDay(dayKey(3));
    expect(await text('[data-day-event$="|prova-calculo"] [data-event-time]')).toBe('Dia inteiro');
  });

  it('google-bad-link: o evento aparece sem "Entrar na call"', async () => {
    await viewport(1440, 900);
    await mockScenario('google-bad-link');
    await connectGoogle();
    await openDay(dayKey(1));
    expect(await count(PET)).toBe(1);
    expect(await count(`${PET} [data-event-meet]`)).toBe(0);
    expect(await count(`${PET} [data-event-link]`)).toBe(1);
  });

  it('sem conta Google o Calendário continua como antes', async () => {
    await viewport(1440, 900);
    await openCalendarAt(dayKey(1));
    expect(await evalJs<number>("[...document.querySelectorAll('[data-calendar-day]')].filter(e => e.getAttribute('data-event-count') !== '0').length")).toBe(0);
    expect(await count('[data-calendar-event-dot]')).toBe(0);
  });

  it('axe com contraste nas partes novas, axe da tela e screenshots nos dois temas', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    // O mês com os eventos pode não ser o atual: em vez de snap (que recarrega no mês atual), navega e fotografa.
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await openCalendarAt(dayKey(2));
      await wait(1200);
      await shot(`google-calendario-${t}.png`);
      await axe({ skipContrast: true });
      await click(`[data-calendar-day="${dayKey(2)}"]`);
      await wait(TCC);
      await wait(800);
      await axe({ include: '[data-day-events]' });
      await shot(`google-calendario-dia-${t}.png`);
    }
  });
});

describe('Google Agenda no Início', () => {
  it('o primeiro item de amanhã é "Reunião do PET" com a etiqueta Agenda e abre a call em nova aba', async () => {
    await viewport(1440, 900);
    await theme('light');
    await connectGoogle();
    await open('/app');
    await wait('[data-day-tile]');
    const tomorrow = dayKey(1);
    const keys = await evalJs<string[]>("[...document.querySelectorAll('[data-day-tile]')].map(e => e.getAttribute('data-day-tile'))");
    // No fim de semana o Início mostra a semana seguinte; amanhã só não aparece na sexta. Na sexta, nenhum
    // dia da semana mostrada vem depois de amanhã, então o teste usa a própria sexta, que pode estar vazia.
    const target = keys.includes(tomorrow) ? tomorrow : (keys.find((k) => k > tomorrow) ?? keys.at(-1)!);
    const ready = target === tomorrow ? `[data-day-agenda="${target}"] [data-agenda-item]` : `[data-day-agenda="${target}"]`;
    await click(`[data-day-tile="${target}"]`);
    await wait(ready);
    if (target === tomorrow) {
      const first = '[data-day-agenda] [data-agenda-item]:first-child';
      expect(await attr(first, 'data-agenda-item')).toMatch(/\|reuniao-pet$/);
      expect(await text(first)).toContain('Reunião do PET');
      expect(await text(first)).toContain('Agenda');
      expect(await attr(first, 'href')).toBe('https://meet.google.com/pet-mock-abc');
      expect(await attr(first, 'target')).toBe('_blank');
      expect(await attr(first, 'data-done')).toBe('false');
      await axe({ include: '[data-agenda-item^="e"]' });
    }
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait('[data-day-tile]');
      await click(`[data-day-tile="${target}"]`);
      await wait(ready);
      await axe({ skipContrast: true });
      if ((await count('[data-agenda-item^="e"]')) > 0) await axe({ include: '[data-agenda-item^="e"]' });
      await shot(`google-inicio-${t}.png`);
    }
  });
});
