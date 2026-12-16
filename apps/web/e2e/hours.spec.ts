// F2.5 / H1: tela Horas, anel na Home e ausência de metas manuais em Configurações.
import { describe, expect, it } from 'vitest';
import { attr, axe, click, count, dragBy, evalJs, open, press, reload, snap, text, theme, viewport, wait } from './support/ab';
import { clickAt, waitBlurFrame } from './support/blur-frame';

const GROUP = 'ACEE - Unipampa Cidadã';
const groupSel = `[data-hour-group="${GROUP}"]`;
// O total do topo fica em dois spans (número e rótulo), como no design.
const hoursTotal = () =>
  evalJs<string>("[...document.querySelector('[data-hours-total]').children].map(e => e.textContent).join(' ')");
// Os números de horas sobem animados (NumberTicker): espera o valor final em vez de ler no meio da animação.
async function settled(read: () => Promise<string>, expected: string): Promise<string> {
  let last = '';
  for (let i = 0; i < 40; i++) {
    last = await read();
    if (last === expected) return last;
    await new Promise((r) => setTimeout(r, 100));
  }
  return last;
}

describe('Horas', () => {
  it('mostra o grupo do GURI, a solicitação e o link para lançar horas', async () => {
    await viewport(1440, 900);
    await theme('light');
    await open('/app/horas');
    await wait(groupSel);
    // No design, o card mostra o total aprovado e as solicitadas, sem meta nem barra (design §5).
    // O NumberTicker só anima quando entra na tela: rola o card até a viewport antes de ler.
    await evalJs(`document.querySelector('${groupSel} [data-hour-approved]').scrollIntoView({ block: 'center' })`);
    expect(await settled(() => text(`${groupSel} [data-hour-approved]`), '60 h')).toBe('60 h');
    expect(await text(`${groupSel} [data-hour-requested]`)).toBe('60 h solicitadas');
    expect(await count(`${groupSel} [data-hour-progress]`)).toBe(0);
    // O topo soma os 3 grupos do mock: 60 + 20 + 0, sem barra empilhada nem texto de metas.
    await evalJs("document.querySelector('[data-hours-total]').scrollIntoView({ block: 'center' })");
    expect(await settled(hoursTotal, '80 h aprovadas')).toBe('80 h aprovadas');
    expect(await count('#stacked-bar')).toBe(0);
    expect(await evalJs<string>('document.body.innerText')).not.toContain('As metas ficam em Configurações.');
    const row = await evalJs<string[]>(
      "['data-request-code','data-request-title','data-request-hours','data-request-status'].map(a => document.querySelector('[data-hour-request=\"90001\"] [' + a + ']').textContent.trim())",
    );
    expect(row).toEqual(['#90001', 'Unipampa Cidadã', '60 h / 60 h', 'Deferido']);
    expect(await attr('[data-guri-hours-link]', 'href')).toBe('https://guri.unipampa.edu.br/pta/aproveitamento');
  });

  it('Configurações não exibe a seção de metas de horas', async () => {
    await viewport(1440, 900);
    await open('/app/configuracoes');
    await wait('[data-settings-section="vinculos"]');
    expect(await count('[data-settings-section="metas"]')).toBe(0);
    expect(await count('[data-hour-target]')).toBe(0);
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

  // Emenda técnica (blur-frame.ts): o mesmo desfoque do design, em faixas em volta do painel de detalhes.
  it('detalhes da solicitação: fundo sem backdrop-filter, quatro faixas com blur(8px) e fechamento por Esc e clique fora', async () => {
    await viewport(1440, 900);
    await theme('dark');
    await open('/app/horas');
    await wait('[data-hour-request="90001"]');
    await click('[data-hour-request="90001"]');
    await wait('[data-request-dialog="90001"]');

    const state = await waitBlurFrame('[data-request-dialog]');
    expect(state.overlayMode).toBe('strips');
    expect(state.overlayFilter).toBe('none');
    expect(state.strips.map((s) => s.side)).toEqual(['top', 'bottom', 'left', 'right']);
    expect(state.strips.every((s) => s.filter === 'blur(8px)')).toBe(true);
    expect(state.crossing).toEqual([]);

    await press('Escape');
    await wait(300);
    expect(await count('[data-request-dialog]')).toBe(0);
    expect(await count('[data-blur-strip]')).toBe(0);

    await click('[data-hour-request="90001"]');
    await wait('[data-request-dialog="90001"]');
    const reopened = await waitBlurFrame('[data-request-dialog]');
    const top = reopened.strips.find((s) => s.side === 'top')!;
    await clickAt((top.left + top.right) / 2, (top.top + top.bottom) / 2);
    await wait(300);
    expect(await count('[data-request-dialog]')).toBe(0);
    expect(await count('[data-blur-strip]')).toBe(0);
  });

  it('no celular, a bandeja de detalhes não tem X visível, volta com pouco arrasto e fecha arrastando ou tocando a alça', async () => {
    await viewport(390, 844);
    await open('/app/horas');
    await wait('[data-hour-request="90001"]');
    await click('[data-hour-request="90001"]');
    await wait('[data-request-dialog="90001"]');
    await waitBlurFrame('[data-request-dialog]');
    const handle = '[data-request-dialog] [data-sheet-handle]';
    expect(await attr(handle, 'aria-label')).toBe('Fechar');
    expect(await evalJs<string>(`getComputedStyle(document.querySelector('[aria-label="Fechar detalhes"]')).display`)).toBe('none');

    await dragBy(handle, 0, 30);
    await wait(500);
    expect(await count('[data-request-dialog]')).toBe(1);
    expect(await evalJs<string>("getComputedStyle(document.querySelector('[data-request-dialog]')).translate")).toBe('none');

    await dragBy(handle, 0, 300);
    await wait(500);
    expect(await count('[data-request-dialog]')).toBe(0);
    expect(await count('[data-blur-strip]')).toBe(0);

    await click('[data-hour-request="90001"]');
    await wait('[data-request-dialog="90001"]');
    await click(handle);
    await wait(500);
    expect(await count('[data-request-dialog]')).toBe(0);
  });

  it('screenshots nos dois temas e axe', async () => {
    await viewport(1440, 900);
    await open('/app/horas');
    await wait(groupSel);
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
