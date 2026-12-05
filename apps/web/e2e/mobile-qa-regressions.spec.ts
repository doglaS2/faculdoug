// Regressões de QA mobile (390×844 e 360×800): ISSUE-001, ISSUE-002, ISSUE-003, ISSUE-004 e ISSUE-006.
import { describe, expect, it } from 'vitest';
import { click, count, evalJs, open, theme, viewport, wait } from './support/ab';
import { connectGoogle } from './support/fixture';

describe('QA mobile — regressões', () => {
  it('ISSUE-001: aba Frequência em Cadeira Detalhe fica visível (opacity 1) sem rolar no mobile 390×844', async () => {
    await viewport(390, 844);
    await theme('dark');
    await open('/app/cadeiras/m101');
    await wait('[data-course-detail]');
    await evalJs("window.scrollTo(0, 0); document.querySelectorAll('[role=\"tab\"]')[3]?.click()");
    await wait(400);
    const opacity = await evalJs<string>("getComputedStyle(document.querySelector('[data-section=\"frequencia\"]')).opacity");
    expect(opacity).toBe('1');
  });

  it('ISSUE-002: GradePage não inicia arraste de pan com toque (pointerType="touch")', async () => {
    await viewport(390, 844);
    await theme('dark');
    await open('/app/grade');
    await wait('[data-grade-page]');
    const isPanning = await evalJs<boolean>(`(() => {
      const board = document.querySelector('#grade-board');
      if (!board) return false;
      board.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 200, pointerType: 'touch', button: 0 }));
      const active = board.classList.contains('is-panning');
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
      return active;
    })()`);
    expect(isPanning).toBe(false);
  });

  it('ISSUE-003: Chat com ?space inexistente no mobile mostra botão Voltar e sai da sobreposição', async () => {
    await connectGoogle();
    await viewport(390, 844);
    await theme('dark');
    await open('/app/caixa/chat?space=spaces%2Fnao-existe');
    await wait('section[aria-label="Conversa"]');
    await wait(400);
    expect(await count('section[aria-label="Conversa"] [data-chat-back]')).toBe(1);
    await click('section[aria-label="Conversa"] [data-chat-back]');
    await wait(250);
    expect(await evalJs<string>('location.search')).toBe('');
  });

  it('ISSUE-004: LinkSelect em Configurações limita altura com rolagem e fecha em pointerdown fora no mobile 360px', async () => {
    await viewport(360, 800);
    await theme('dark');
    await open('/app/configuracoes');
    await wait('[data-link-select]');
    await evalJs("document.querySelector('[data-link-select]').click()");
    await wait(250);
    const menuState = await evalJs<{ maxHeight: string; overflowY: string; fitsParent: boolean }>(`(() => {
      const wrap = document.querySelector('.glass-select-wrap');
      const menu = document.querySelector('.glass-select-menu.open');
      const cs = getComputedStyle(menu);
      const wr = wrap.getBoundingClientRect();
      const mr = menu.getBoundingClientRect();
      return { maxHeight: cs.maxHeight, overflowY: cs.overflowY, fitsParent: mr.left >= wr.left - 1 && mr.right <= wr.right + 1 };
    })()`);
    expect(menuState.maxHeight).not.toBe('none');
    expect(['auto', 'scroll']).toContain(menuState.overflowY);
    expect(menuState.fitsParent).toBe(true);

    // Fecha ao disparar pointerdown fora (toque mobile sem mousedown)
    await evalJs("document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }))");
    await wait(150);
    expect(await count('.glass-select-menu.open')).toBe(0);
  });

  it('ISSUE-006: RulesSheet ocupa largura total no mobile 390px (sem travar em 75%)', async () => {
    await connectGoogle();
    await viewport(390, 844);
    await theme('dark');
    await open('/app/caixa/email');
    await wait('[data-mail-toolbar]');
    await evalJs("[...document.querySelectorAll('button')].find(b => /Regras/i.test(b.textContent || ''))?.click()");
    await wait('[data-mail-rules]');
    await wait(300);
    const width = await evalJs<number>("Math.round(document.querySelector('[data-mail-rules]').getBoundingClientRect().width)");
    expect(width).toBeGreaterThanOrEqual(380);
  });
});
