// Início (design.md §8.5 e, a partir da F5.9, §13.4 item 12).
import { describe, expect, it } from 'vitest';
import { attr, axe, click, count, evalJs, fill, open, reload, snap, text, theme, viewport, wait } from './support/ab';
import { loginViaApi, logoutViaApi, mockScenario, syncNow, waitSyncIdle, apiFetch } from './support/fixture';

const MUT = { 'X-Faculdoug': '1', 'content-type': 'application/json' };
const pathname = () => evalJs<string>('location.pathname');
const getApi = async <T>(path: string) => (await (await apiFetch(path, { headers: { 'X-Faculdoug': '1' } })).json()) as T;

async function openHome() {
  await open('/app');
  await wait('[data-home-courses] [data-home-course]');
}

describe('Início', () => {
  it('saudação "Bom dia/Boa tarde/Boa noite, Aluno" e a linha do resumo (design.md §13.4 itens 1 e 12)', async () => {
    await viewport(1440, 900);
    await theme('light');
    await openHome();
    expect(await text('[data-greeting]')).toMatch(/^(Bom dia|Boa tarde|Boa noite), Aluno$/);
    expect(await text('header p')).toBe('Resumo completo do seu semestre · GURI + Moodle');
    expect(await text('[data-sync-pill]')).toMatch(/^Atualizado há /);
  });

  it('durante a primeira sincronização mostra os skeletons e "Buscando seus dados no Moodle…" (2a da auditoria)', async () => {
    await viewport(1440, 900);
    expect((await logoutViaApi()).status).toBe(204);
    await mockScenario('slow');
    expect((await loginViaApi()).status).toBe(200); // dispara a primeira sincronização, lenta
    await open('/app');
    await wait('[data-home-loading]');
    expect(await text('[data-home-loading] [role="status"]')).toBe('Buscando seus dados no Moodle…');
    expect(await text('[data-sync-pill="running"]')).toBe('Sincronizando…'); // visual-system, "Estado de sincronização visível"
    expect(await count('[data-home-courses]')).toBe(0);
    await fetch('http://127.0.0.1:4400/__reset', { method: 'POST' });
    await waitSyncIdle(60000);
  });

  it('"Vence primeiro" é o prazo de 12 h, com contagem textual, "Entregar" e "Abrir no Moodle"', async () => {
    await viewport(1440, 900);
    await openHome();
    expect(await count('[data-next-deadline="9001"]')).toBe(1);
    expect(await text('[data-next-deadline-name]')).toBe('Trabalho de Listas Encadeadas');
    expect(await text('[data-countdown]')).toMatch(/^em (11|12) h/);
    expect(await count('[data-next-deadline] a[target="_blank"]')).toBe(1);
    // O nome leva ao cartão no quadro (add-task-board, Deadlines And Calendar Lead To The Board).
    await click('[data-next-deadline-name] [data-board-link]');
    await wait('[data-board-detail]');
    expect(await evalJs<string>('location.pathname')).toBe('/app/tarefas');
  });

  it('os cinco blocos com o mock: faixa, cadeiras, horas, calendário da semana e novidades', async () => {
    await viewport(1440, 900);
    await openHome();
    const courses = await getApi<{ id: string; name: string; attendance: { frequencia: number | null } | null }[]>('/api/courses?scope=current');
    expect(await count('[data-home-course]')).toBe(courses.length);
    expect(await text('[data-home-courses] h2 + span')).toBe(`${courses.length} ${courses.length === 1 ? 'cadeira' : 'cadeiras'}`);
    const withGuri = courses.find((c) => c.attendance?.frequencia != null)!;
    const blocks = Math.max(1, Math.min(10, Math.round(withGuri.attendance!.frequencia! / 10)));
    expect(await attr(`[data-home-course="${withGuri.id}"] [data-meter-blocks]`, 'data-meter-blocks')).toBe(String(blocks));
    const noGuri = courses.find((c) => c.attendance === null);
    if (noGuri) {
      expect(await text(`[data-home-course="${noGuri.id}"]`)).toContain('Sem frequência do GURI');
      expect(await count(`[data-home-course="${noGuri.id}"] [data-home-course-status]`)).toBe(0);
    }

    const hours = await getApi<{ groups: { grupo: string; chSolicitada: number }[] }>('/api/hours');
    const requested = hours.groups.reduce((a, g) => a + g.chSolicitada, 0);
    expect(await text('[data-hours-requested]')).toBe(`${requested} h`);
    expect(await count('[data-hours-group]')).toBe(new Set(hours.groups.map((g) => g.grupo)).size);

    expect(await count('[data-day-tile]')).toBe(5);
    expect(await count('[data-day-tile][aria-pressed="true"]')).toBe(1);
    const weekdays = await evalJs<string[]>("[...document.querySelectorAll('[data-day-tile]')].map(e => e.querySelector('span').textContent)");
    expect(weekdays).toEqual(['SEG', 'TER', 'QUA', 'QUI', 'SEX']);

    const notifications = await getApi<unknown[]>('/api/notifications');
    expect(await count('[data-recent-item]')).toBe(Math.min(3, notifications.length));
  });

  it('clicar numa linha de "Cadeiras do semestre" abre o Detalhe', async () => {
    await viewport(1440, 900);
    await openHome();
    const id = await evalJs<string>("document.querySelector('[data-home-course]').getAttribute('data-home-course')");
    await click(`[data-home-course="${id}"]`);
    await wait(`[data-course-detail="${id}"]`);
    expect(await pathname()).toBe(`/app/cadeiras/${id}`);
  });

  it('clicar num post-it do "Calendário da Semana" marca, a marcação sobrevive a um reload e um novo clique desmarca', async () => {
    await viewport(1440, 900);
    await openHome();
    const day = (await attr('[data-day-tile][aria-pressed="true"]', 'data-day-tile'))!;
    const res = await apiFetch('/api/notes', {
      method: 'POST',
      headers: MUT,
      body: JSON.stringify({ text: 'Revisar a lista 4\nsegunda linha', color: 'amarelo', x: 100, y: 100, courseId: 101, dueDate: day }),
    });
    const note = (await res.json()) as { id: number; done: boolean };
    expect(note.done).toBe(false);
    await reload();
    const row = `[data-agenda-item="n${note.id}"]`;
    await wait(row);
    expect(await text(row)).toContain('Revisar a lista 4');
    expect(await text(row)).not.toContain('segunda linha');
    expect(await text(row)).toContain('Anotação');
    expect(await attr(row, 'data-done')).toBe('false');
    expect(await attr(`[data-day-tile="${day}"] [data-day-dot]`, 'data-day-dot')).toBe('true');

    await click(row);
    await wait(`${row}[data-done="true"]`);
    await wait(500);
    expect((await getApi<{ id: number; done: boolean }[]>('/api/notes')).find((n) => n.id === note.id)!.done).toBe(true);
    await reload();
    await wait(`${row}[data-done="true"]`);

    await click(row);
    await wait(`${row}[data-done="false"]`);
    await wait(500);
    expect((await getApi<{ id: number; done: boolean }[]>('/api/notes')).find((n) => n.id === note.id)!.done).toBe(false);
  });

  it('trocar de dia mostra a agenda dele; dia sem itens mostra o vazio', async () => {
    await viewport(1440, 900);
    await openHome();
    const days = await evalJs<string[]>("[...document.querySelectorAll('[data-day-tile]')].map(e => e.getAttribute('data-day-tile'))");
    const empty = await evalJs<string | null>(
      "([...document.querySelectorAll('[data-day-tile]')].find(e => e.querySelector('[data-day-dot]').getAttribute('data-day-dot') === 'false') || {}).getAttribute?.('data-day-tile') ?? null",
    );
    const target = empty ?? days[0]!;
    await click(`[data-day-tile="${target}"]`);
    await wait(`[data-day-agenda="${target}"]`);
    expect(await attr(`[data-day-tile="${target}"]`, 'aria-pressed')).toBe('true');
    if (empty) expect(await text(`[data-day-agenda="${target}"]`)).toBe('Sem prazos ou anotações para este dia.');
  });

  it('sem prazo, a faixa mostra só "Nada vencendo nos próximos 14 dias."', async () => {
    await viewport(1440, 900);
    // O relógio do mock 30 dias atrás põe todos os prazos no passado do servidor (o __reset do beforeEach desfaz).
    await fetch('http://127.0.0.1:4400/__clock', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ now: Date.now() - 30 * 86400_000 }),
    });
    await syncNow();
    expect((await getApi<{ nextDeadline: unknown }>('/api/dashboard')).nextDeadline).toBeNull();
    await openHome();
    await wait('[data-next-deadline-empty]');
    expect(await text('[data-next-deadline="none"]')).toBe('Nada vencendo nos próximos 14 dias.');
    expect(await count('[data-next-deadline] [data-countdown]')).toBe(0);
    expect(await count('[data-next-deadline] button, [data-next-deadline] a')).toBe(0);
  });

  it('toast com o título da notificação nova depois de new-activity + Sincronizar', async () => {
    await viewport(1440, 900);
    await openHome();
    await wait(500);
    await mockScenario('new-activity');
    await click('[data-sync-button]');
    await wait('[data-sonner-toast]');
    // O design mostra também o toast de sincronização iniciada; espera o da notificação nova chegar.
    let toasts: string[] = [];
    for (let i = 0; i < 40; i++) {
      toasts = await evalJs<string[]>("[...document.querySelectorAll('[data-sonner-toast]')].map(e => e.textContent)");
      if (toasts.join(' | ').includes('Nova tarefa em')) break;
      await wait(250);
    }
    expect(toasts.join(' | ')).toContain('Nova tarefa em Calculo Numerico: Trabalho Final');
  });

  it('cenário expired-session: aviso de sessão expirada, "Entrar de novo" leva a /login?reauth=1 e o novo login limpa o aviso', async () => {
    await viewport(1440, 900);
    await mockScenario('expired-session');
    await syncNow();
    await openHome();
    await wait('[data-shell-banner="expired-moodle"]');
    expect(await text('[data-shell-banner="expired-moodle"]')).toContain(
      'Sua sessão do Moodle expirou. Entre de novo para voltar a sincronizar.',
    );
    await click('[data-shell-banner="expired-moodle"] button');
    await wait('#login-matricula');
    await wait(300);
    expect(await evalJs<string>('location.pathname + location.search')).toBe('/login?reauth=1');
    expect(await evalJs<string>("document.querySelector('#login-matricula').value")).toBe('0000000000');
    await fetch('http://127.0.0.1:4400/__reset', { method: 'POST' });
    await fill('#login-password', 'senha-teste');
    await click('button[type="submit"]');
    await wait('[data-sync-pill]');
    expect(await pathname()).toBe('/app');
    await wait(1000);
    expect(await count('[data-shell-banner="expired-moodle"]')).toBe(0);
  });

  it('screenshots nos dois temas e axe sem violações serious ou critical', async () => {
    await viewport(1440, 900);
    await openHome();
    await snap('inicio', { settleMs: 1500 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait('[data-home-course]');
      await axe({ skipContrast: true });
    }
    await viewport(390, 844);
    await openHome();
    await snap('inicio-390', { settleMs: 1500 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait('[data-home-course]');
      await axe({ skipContrast: true });
    }
  });
});
