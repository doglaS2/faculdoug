// F2.5: tela Horas e Configurações → Metas de horas.
import { describe, expect, it } from 'vitest';
import { attr, axe, click, count, evalJs, fill, open, reload, snap, text, theme, viewport, wait } from './support/ab';

const GROUP = 'ACEE - Unipampa Cidadã';
const groupSel = `[data-hour-group="${GROUP}"]`;

describe('Horas', () => {
  it('mostra o grupo do GURI, a solicitação e o link para lançar horas', async () => {
    await viewport(1440, 900);
    await theme('light');
    await open('/app/horas');
    await wait(groupSel);
    expect(await text(`${groupSel} [data-hour-approved]`)).toBe('60 h aprovadas');
    expect(await text(`${groupSel} [data-hour-requested]`)).toBe('60 h solicitadas');
    expect(await count(`${groupSel} [data-hour-progress]`)).toBe(0);
    const row = await evalJs<string[]>("[...document.querySelectorAll('[data-hour-request=\"A1\"] td')].map(e => e.textContent.trim())");
    expect(row).toEqual(['A1', 'Projeto de extensão fictício', '60 h', 'Deferido', '60 h']);
    expect(await attr('[data-guri-hours-link]', 'href')).toBe('https://guri.unipampa.edu.br/pta/aproveitamento');
  });

  it('meta de 120 h em Configurações mostra "60 h aprovadas de 120 h" e a barra em 50%', async () => {
    await viewport(1440, 900);
    await open('/app/configuracoes');
    await wait(`[data-hour-target="${GROUP}"]`);
    await fill(`[data-hour-target="${GROUP}"]`, '120');
    await click('[data-save-hour-targets]');
    await wait('[data-settings-section="metas"] [role="status"]');
    await open('/app/horas');
    await wait(`${groupSel} [data-hour-progress]`);
    expect(await text(`${groupSel} [data-hour-approved]`)).toBe('60 h aprovadas de 120 h');
    expect(await attr(`${groupSel} [data-hour-progress]`, 'data-hour-progress')).toBe('50');
    // A barra do Radix Progress fica deslocada em 50%.
    expect(await evalJs<string>(`document.querySelector('${groupSel} [data-slot="progress-indicator"]').style.transform`)).toBe('translateX(-50%)');
  });

  it('item Horas na sidebar e na sheet "Mais"', async () => {
    await viewport(1440, 900);
    await open('/app');
    await wait('[data-shell-sidebar]');
    expect(await text('[data-shell-sidebar] nav')).toMatch(/Calendário[\s\S]*Horas[\s\S]*Notificações/);
    await viewport(390, 844);
    await reload();
    await wait('[data-shell-bottom-nav]');
    await click('[data-shell-bottom-nav] button[data-bottom-item]');
    await wait('[role="dialog"] a[href="/app/horas"]');
    expect(await count('[role="dialog"] a[href="/app/horas"]')).toBe(1);
  });

  it('screenshots nos dois temas e axe', async () => {
    await viewport(1440, 900);
    await open('/app/configuracoes');
    await wait(`[data-hour-target="${GROUP}"]`);
    await fill(`[data-hour-target="${GROUP}"]`, '120');
    await click('[data-save-hour-targets]');
    await wait('[data-settings-section="metas"] [role="status"]');
    await open('/app/horas');
    await wait(`${groupSel} [data-hour-progress]`);
    await snap('horas', { settleMs: 1000 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait(groupSel);
      await axe();
    }
  });
});
