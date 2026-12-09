// F2.5: tela Horas e Configurações → Metas de horas.
import { describe, expect, it } from 'vitest';
import { attr, axe, click, count, evalJs, fill, open, reload, snap, text, theme, viewport, wait } from './support/ab';

const GROUP = 'ACEE - Unipampa Cidadã';
const groupSel = `[data-hour-group="${GROUP}"]`;
// O total do topo fica em dois spans (número e rótulo), como no design.
const hoursTotal = () =>
  evalJs<string>("[...document.querySelector('[data-hours-total]').children].map(e => e.textContent).join(' ')");

describe('Horas', () => {
  it('mostra o grupo do GURI, a solicitação e o link para lançar horas', async () => {
    await viewport(1440, 900);
    await theme('light');
    await open('/app/horas');
    await wait(groupSel);
    // No design, o card mostra o total aprovado e as solicitadas, sem meta nem barra (design §5).
    expect(await text(`${groupSel} [data-hour-approved]`)).toBe('60 h');
    expect(await text(`${groupSel} [data-hour-requested]`)).toBe('60 h solicitadas');
    expect(await count(`${groupSel} [data-hour-progress]`)).toBe(0);
    // O topo soma os 3 grupos do mock: 60 + 20 + 0, sem barra empilhada nem texto de metas.
    expect(await hoursTotal()).toBe('80 h aprovadas');
    expect(await count('#stacked-bar')).toBe(0);
    expect(await evalJs<string>('document.body.innerText')).not.toContain('As metas ficam em Configurações.');
    const row = await evalJs<string[]>(
      "['data-request-code','data-request-title','data-request-hours','data-request-status'].map(a => document.querySelector('[data-hour-request=\"90001\"] [' + a + ']').textContent.trim())",
    );
    expect(row).toEqual(['#90001', 'Unipampa Cidadã', '60 h / 60 h', 'Deferido']);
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
    expect(await text(`${groupSel} [data-hour-approved]`)).toBe('60 h');
    expect(await text(`${groupSel} [data-hour-requested]`)).toBe('60 h solicitadas · meta 120 h');
    expect(await hoursTotal()).toBe('60 h aprovadas de 120 h · 50% concluído');
    expect(await attr(`${groupSel} [data-hour-progress]`, 'data-hour-progress')).toBe('50');
    // A barra do design ocupa 50% da largura.
    expect(await evalJs<string>(`document.querySelector('${groupSel} [data-hour-progress]').style.width`)).toBe('50%');
  });

  it('na Home, o anel de horas complementares marca 19% (80 h sobre ACG 360 h + ACEE 60 h)', async () => {
    await viewport(1440, 900);
    await open('/app');
    await wait('[data-home-hours] [data-hours-arc]');
    expect(await attr('[data-home-hours] [data-hours-arc]', 'data-hours-arc')).toBe('19');
  });

  it('item Horas na sidebar e na sheet "Mais"', async () => {
    await viewport(1440, 900);
    await open('/app');
    await wait('[data-shell-sidebar]');
    // trilho de ícones (F5.9): o rótulo fica no title
    const rail = await evalJs<string[]>("[...document.querySelectorAll('[data-shell-sidebar] nav a')].map(a => a.getAttribute('title'))");
    expect(rail.join(' ')).toMatch(/Calendário.*Horas.*Notificações/);
    await viewport(390, 844);
    await reload();
    await wait('[data-shell-bottom-nav]');
    await click('[data-shell-bottom-nav] button[data-bottom-item]');
    await wait('[role="dialog"] [data-more-item="horas"]');
    expect(await count('[role="dialog"] [data-more-item="horas"]')).toBe(1);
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
      await axe({ skipContrast: true });
    }
    await viewport(390, 844);
    await open('/app/horas');
    await wait(groupSel);
    await snap('horas-390', { settleMs: 1000 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait(groupSel);
      await axe({ skipContrast: true });
    }
  });
});
