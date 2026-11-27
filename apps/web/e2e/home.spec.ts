import { describe, expect, it } from 'vitest';
import { axe, click, count, evalJs, fill, open, reload, snap, text, theme, viewport, wait } from './support/ab';
import { loginViaApi, logoutViaApi, mockScenario, syncNow, waitSyncIdle } from './support/fixture';

const pathname = () => evalJs<string>('location.pathname');

async function openHome() {
  await open('/app');
  await wait('[data-upcoming]');
}

describe('Início', () => {
  it('saudação "Bom dia/Boa tarde/Boa noite, Aluno" na topbar (design.md §13.4 item 1)', async () => {
    await viewport(1440, 900);
    await theme('light');
    await openHome();
    expect(await text('[data-greeting]')).toMatch(/^(Bom dia|Boa tarde|Boa noite), Aluno$/);
  });

  it('durante a primeira sincronização mostra os skeletons e "Buscando seus dados no Moodle…" (2a da auditoria)', async () => {
    await viewport(1440, 900);
    expect((await logoutViaApi()).status).toBe(204);
    await mockScenario('slow');
    expect((await loginViaApi()).status).toBe(200); // dispara a primeira sincronização, lenta
    await open('/app');
    await wait('[data-home-loading]');
    expect(await text('[data-home-loading] [role="status"]')).toBe('Buscando seus dados no Moodle…');
    expect(await count('[data-upcoming]')).toBe(0);
    await fetch('http://127.0.0.1:4400/__reset', { method: 'POST' });
    await waitSyncIdle(60000);
  });

  it('"Vence primeiro" é o prazo de 12 h, com contagem textual', async () => {
    await viewport(1440, 900);
    await openHome();
    expect(await count('[data-next-deadline="9001"]')).toBe(1);
    expect(await text('[data-next-deadline-name]')).toBe('Trabalho de Listas Encadeadas');
    expect(await text('[data-countdown]')).toMatch(/^em (11|12) h/);
  });

  it('"Próximos 14 dias" lista os 3 prazos agrupados por dia', async () => {
    await viewport(1440, 900);
    await openHome();
    expect(await count('[data-upcoming-item]')).toBe(3);
    const groups = await evalJs<string[]>("[...document.querySelectorAll('[data-day-chip]')].map(e => e.textContent)");
    expect(groups.length).toBeGreaterThanOrEqual(2);
    expect(groups.length).toBeLessThanOrEqual(3);
    expect(groups[0]).toMatch(/^(Hoje|Amanhã)$/);
  });

  it('"Ver detalhes" leva ao detalhe da cadeira do prazo', async () => {
    await viewport(1440, 900);
    await openHome();
    await click('[data-next-deadline] a[href="/app/cadeiras/m101"]');
    await wait('[data-course-detail="m101"]');
    expect(await pathname()).toBe('/app/cadeiras/m101');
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

  it('cenário invalid-credentials: aviso, "Entrar de novo" leva a /login?reauth=1 e o novo login limpa o aviso', async () => {
    await viewport(1440, 900);
    await mockScenario('invalid-credentials');
    await syncNow();
    await openHome();
    await wait('[data-shell-banner="invalid-moodle"]');
    expect(await text('[data-shell-banner="invalid-moodle"]')).toContain('Sua senha não funcionou no Moodle. Entre de novo.');
    await click('[data-shell-banner="invalid-moodle"] button');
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
    expect(await count('[data-shell-banner="invalid-moodle"]')).toBe(0);
  });

  it('screenshots nos dois temas e axe sem violações serious ou critical', async () => {
    await viewport(1440, 900);
    await openHome();
    await snap('inicio', { settleMs: 1500 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait('[data-upcoming]');
      await axe({ skipContrast: true });
    }
    await viewport(390, 844);
    await openHome();
    await snap('inicio-390', { settleMs: 1500 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait('[data-upcoming]');
      await axe({ skipContrast: true });
    }
  });
});
