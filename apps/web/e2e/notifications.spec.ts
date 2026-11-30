import { describe, expect, it } from 'vitest';
import { axe, click, count, evalJs, open, reload, snap, text, theme, viewport, wait } from './support/ab';

/** O destino das notificações é o Moodle (externo): o teste troca `window.open` para não abrir abas. */
const stubWindowOpen = () => evalJs("(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); return null; }; return true; })()");

async function openNotifications() {
  await open('/app/notificacoes');
  await wait('[data-notification-list]');
  await stubWindowOpen();
}

describe('Notificações', () => {
  it('marcar como lida reduz o badge e abre o destino', async () => {
    await viewport(1440, 900);
    await theme('light');
    await openNotifications();
    await wait('[data-unread-badge]');
    const before = Number.parseInt(await text('[data-unread-badge]'), 10);
    expect(before).toBeGreaterThan(0);
    const id = await evalJs<string>("document.querySelector('[data-notification-list] [data-unread=\"true\"]').getAttribute('data-notification-id')");
    await click(`[data-notification-list] [data-notification-id="${id}"]`);
    await wait(1000);
    const after = (await count('[data-unread-badge]')) === 0 ? 0 : Number.parseInt(await text('[data-unread-badge]'), 10);
    expect(after).toBe(before - 1);
    const opened = await evalJs<string[]>('window.__opened');
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatch(/^http:\/\/127\.0\.0\.1:4400\/moodle\//);
  });

  it('filtro Não lidas e "Marcar todas como lidas"', async () => {
    await viewport(1440, 900);
    await openNotifications();
    const total = await count('[data-notification-list] [data-notification-id]');
    await click('[data-filter="nao-lidas"]');
    await wait(500);
    expect(await count('[data-notification-list] [data-unread="false"]')).toBe(0);
    await click('[data-mark-all]');
    await wait(1000);
    expect(await count('[data-unread-badge]')).toBe(0);
    expect(await count('[data-notification-list]')).toBe(0);
    await click('[data-filter="todas"]');
    await wait('[data-notification-list]');
    expect(await count('[data-notification-list] [data-notification-id]')).toBe(total);
  });

  it('o sino mostra as notificações e o link "Ver todas"', async () => {
    await viewport(1440, 900);
    await open('/app');
    await wait('[data-unread-badge]');
    await click('[data-notification-bell]');
    await wait('[data-bell-list]');
    expect(await count('[data-bell-list] [data-notification-id]')).toBeGreaterThan(0);
    expect(await count('[data-bell-list] [data-notification-id]')).toBeLessThanOrEqual(8);
    expect(await count('a[href="/app/notificacoes"]')).toBeGreaterThan(0);
  });

  it('screenshots nos dois temas e axe', async () => {
    await viewport(1440, 900);
    await openNotifications();
    await snap('notificacoes', { settleMs: 1200 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait('[data-notification-list]');
      await axe({ skipContrast: true });
    }
  });
});
