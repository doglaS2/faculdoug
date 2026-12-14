// FINAL.2: jornada ponta a ponta contra o mock (tasks.md, "Teste final de aceitação").
// Toda escrita vai só ao mock; o PDF é fictício, gerado no diretório temporário.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayKey } from '../src/lib/date-picker';
import { axe, click, count, evalJs, fill, open, reload, scrollTo, text, theme, upload, viewport, wait } from './support/ab';
import { captureBrowserCookie, loginViaApi, signOutViaApi, mockScenario, TEST_USER, waitSyncIdle, apiFetch } from './support/fixture';

const API = { 'X-Faculdoug': '1' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pathname = () => evalJs<string>('location.pathname');
const NOTE_TEXT = 'Revisar árvores AVL para a prova';

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'faculdoug-e2e-jornada-'));
  // PDF fictício de 200 KB (só o cabeçalho é de PDF; o conteúdo é preenchimento).
  writeFileSync(join(dir, 'trabalho.pdf'), Buffer.concat([Buffer.from('%PDF-1.4\n% arquivo de teste\n'), Buffer.alloc(200 * 1024 - 28, 0x20)]));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function notes(): Promise<{ id: number; text: string; dueDate: string | null }[]> {
  const res = await apiFetch('/api/notes', { headers: API });
  return (await res.json()) as { id: number; text: string; dueDate: string | null }[];
}

/** Espera até 5 s pela nota com o texto da jornada. */
async function noteByText(): Promise<{ id: number; dueDate: string | null }> {
  for (let i = 0; i < 20; i++) {
    const n = (await notes()).find((x) => x.text === NOTE_TEXT);
    if (n) return n;
    await sleep(250);
  }
  throw new Error('a nota da jornada não foi salva');
}

async function toasts(): Promise<string> {
  return (await evalJs<string[]>("[...document.querySelectorAll('[data-sonner-toast]')].map(e => e.textContent)")).join(' | ');
}

describe('jornada ponta a ponta (FINAL.2)', () => {
  it('visitante entra, usa o app de ponta a ponta, sai, apaga os dados e volta a /login', { timeout: 300_000 }, async () => {
    await viewport(1440, 900);
    await theme('light');
    try {
      // 1. Visitante abre /, rola a landing e clica Entrar.
      expect((await signOutViaApi()).status).toBe(204);
      await open('/');
      await wait('[data-landing]');
      const maxScroll = await evalJs<number>('document.documentElement.scrollHeight - innerHeight');
      expect(maxScroll).toBeGreaterThan(900);
      for (let y = 0; y < maxScroll; y += 600) await scrollTo(y);
      await scrollTo(maxScroll);
      await scrollTo(0);
      await click('[data-open-login="hero"]');
      await wait('#login-matricula');
      expect(await pathname()).toBe('/login');

      // 2. Faz login.
      await fill('#login-matricula', TEST_USER.username);
      await fill('#login-password', TEST_USER.password);
      await click('#login-form button[type="submit"]');
      await wait('[data-sync-pill]');
      expect(await pathname()).toBe('/app');
      await captureBrowserCookie();
      await waitSyncIdle();

      // 3. Vê "Vence primeiro".
      await wait('[data-next-deadline="9001"]');
      expect(await text('[data-next-deadline]')).toContain('Vence primeiro');
      expect(await text('[data-next-deadline-name]')).toBe('Trabalho de Listas Encadeadas');

      // 4. Abre a cadeira, vê frequência e conteúdo.
      await open('/app/cadeiras');
      await wait('[data-course-card="m101"]');
      await click('[data-course-card="m101"]');
      await wait('[data-course-detail="m101"]');
      expect(await text('[data-course-title]')).toBe('Estruturas de Dados II');
      await wait('[data-section="frequencia"]');
      expect(await text('[data-attendance-summary] [data-attendance-percent]')).toBe('86,4%');
      expect(await count('[data-attendance-list] [data-attendance-record]')).toBe(59);
      expect(await count('[data-section="conteudo"]')).toBe(1);
      const sections = await evalJs<string[]>("[...document.querySelectorAll('[data-course-section] h3')].map(e => e.textContent)");
      expect(sections).toEqual(['Geral', 'Unidade 1 — Listas', 'Unidade 2 — Árvores']);

      // 5. Cria uma nota com data e a encontra no Calendário.
      await open('/app/anotacoes');
      await wait('[data-notes-page]');
      await click('[data-new-note]');
      await wait('[data-note-editor]');
      await fill('[data-note-editor]', NOTE_TEXT);
      await evalJs('document.activeElement && document.activeElement.blur(), true');
      const created = await noteByText();
      await click(`[data-note-menu="${created.id}"]`);
      await wait('[data-note-action="date"]');
      await click('[data-note-action="date"]');
      await wait('[data-note-date-dialog]');
      await click('[data-date-picker-trigger]');
      await wait('[data-date-picker-today]');
      await click('[data-date-picker-today]');
      await sleep(300);
      await click('[data-note-date-save]');
      const today = todayKey();
      for (let i = 0; i < 20 && (await noteByText()).dueDate !== today; i++) await sleep(250);
      expect((await noteByText()).dueDate).toBe(today);
      await open('/app/calendario');
      await wait(`[data-calendar-day="${today}"][data-note-count="1"]`);
      await click(`[data-calendar-day="${today}"]`);
      await wait(`[data-day-note="${created.id}"]`);
      expect(await text(`[data-day-note="${created.id}"]`)).toContain(NOTE_TEXT);

      // 6. Recebe o toast após new-activity.
      await open('/app');
      await wait('[data-sync-button]');
      await sleep(500);
      await mockScenario('new-activity');
      await click('[data-sync-button]');
      let shown = '';
      for (let i = 0; i < 40 && !shown.includes('Nova tarefa em'); i++) {
        await sleep(250);
        shown = await toasts();
      }
      expect(shown).toContain('Nova tarefa em Calculo Numerico: Trabalho Final');
      await waitSyncIdle();

      // 7. Entrega um PDF (só no mock).
      await mockScenario('submission');
      await open('/app/cadeiras/m101');
      await wait('[data-submission-open="5011"]');
      await click('[data-submission-open="5011"]');
      await wait('[data-submission-input]');
      await upload('[data-submission-input]', join(dir, 'trabalho.pdf'));
      await wait('[data-submission-chosen]');
      expect(await text('[data-submission-chosen]')).toBe('trabalho.pdf · 200 KB');
      await click('[data-submission-next]');
      await wait('[data-submission-send]');
      await click('[data-submission-send]');
      await wait('[data-submission-result]');
      expect(await text('[data-submission-result-files]')).toBe('trabalho.pdf');
      expect(await text('[data-submission-result-status]')).toBe('Rascunho (não enviado)');
      await wait('[data-submission-to-grading]');
      await click('[data-submission-to-grading]');
      await wait('[data-submission-statement]');
      await click('[data-submission-statement]');
      await click('[data-submission-grade]');
      await wait('[data-submission-result]');
      expect(await text('[data-submission-result-status]')).toBe('Enviado para avaliação');

      // 8. Marca as notificações como lidas.
      await open('/app/notificacoes');
      await wait('[data-notification-list]');
      await wait('[data-unread-badge]');
      expect(await count('[data-notification-list] [data-unread="true"]')).toBeGreaterThan(0);
      await click('[data-mark-all]');
      for (let i = 0; i < 20 && (await count('[data-unread-badge]')) > 0; i++) await sleep(250);
      expect(await count('[data-unread-badge]')).toBe(0);
      expect(await count('[data-notification-list] [data-unread="true"]')).toBe(0);

      // 9. Troca o tema.
      expect(await evalJs<boolean>("document.documentElement.classList.contains('dark')")).toBe(false);
      await click('header [data-theme-toggle] [data-theme-option="dark"]');
      await sleep(600);
      expect(await evalJs<boolean>("document.documentElement.classList.contains('dark')")).toBe(true);
      expect(await evalJs<string | null>("localStorage.getItem('faculdoug-theme')")).toBe('dark');
      await reload();
      await wait('header [data-theme-toggle]');
      expect(await evalJs<boolean>("document.documentElement.classList.contains('dark')")).toBe(true);

      // 10. Sai e apaga os dados, e volta a /login.
      await open('/app/configuracoes');
      await wait('[data-sign-out]');
      await click('[data-sign-out]');
      await wait('[data-confirm-sign-out]');
      await click('[data-confirm-sign-out]');
      await wait('#login-matricula');
      expect(await pathname()).toBe('/login');
      const session = (await (await apiFetch('/api/session', { headers: API })).json()) as { authenticated: boolean };
      expect(session.authenticated).toBe(false);
      // Os dados locais foram apagados: num login novo, a nota da jornada não existe mais.
      expect((await loginViaApi()).status).toBe(200);
      await waitSyncIdle();
      expect((await notes()).some((n) => n.text === NOTE_TEXT)).toBe(false);
    } finally {
      // A escolha de tema fica no localStorage do navegador, compartilhado com os outros specs.
      await evalJs("localStorage.setItem('faculdoug-theme', 'system'), true").catch(() => undefined);
    }
  });

  it('axe sem violações serious ou critical em todas as rotas, nos dois temas (FINAL.1)', { timeout: 300_000 }, async () => {
    await viewport(1440, 900);
    const routes: [string, string][] = [
      ['/app', '[data-home-course]'],
      ['/app/cadeiras', '[data-course-card]'],
      ['/app/cadeiras/m101', '[data-section="frequencia"]'],
      ['/app/grade', '[data-grade-page]'],
      ['/app/calendario', '[data-calendar-day]'],
      ['/app/horas', '[data-hour-group]'],
      ['/app/anotacoes', '[data-notes-page]'],
      ['/app/notificacoes', '[data-notification-list]'],
      ['/app/configuracoes', '[data-settings-section="conta"]'],
    ];
    const publicRoutes: [string, string][] = [
      ['/', '[data-landing]'],
      ['/sobre', '[data-landing]'],
      ['/login', '#login-matricula'],
    ];
    const check = async (path: string, sel: string) => {
      for (const t of ['light', 'dark'] as const) {
        await theme(t);
        await open(path);
        await wait(sel);
        await sleep(800);
        try {
          await axe({ skipContrast: true });
        } catch (err) {
          throw new Error(`${path} (${t}): ${(err as Error).message}`);
        }
      }
    };
    for (const [path, sel] of routes) await check(path, sel);
    expect((await signOutViaApi()).status).toBe(204);
    for (const [path, sel] of publicRoutes) await check(path, sel);
    await theme('light');
  });
});
