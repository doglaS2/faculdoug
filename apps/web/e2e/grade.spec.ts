// F5.8: Grade curricular (design.md §13.4 item 11). Desde add-multi-course-curricula (design §8.2, §8.3), a grade
// vem da Integralização do mock (aluno de ES) e os ids são os códigos do GURI.
import { describe, expect, it } from 'vitest';
import { attr, axe, click, count, evalJs, open, reload, snap, text, theme, viewport, wait } from './support/ab';

const nodeState = (id: string) => attr(`[data-course-id="${id}"]`, 'data-node-state');

describe('Grade curricular', () => {
  it('abre pela sidebar em 1440 px, com o item entre Cadeiras e Calendário', async () => {
    await viewport(1440, 900);
    await theme('light');
    await open('/app');
    await wait('[data-shell-sidebar]');
    // trilho de ícones (F5.9): o rótulo fica no title
    const labels = await evalJs<string[]>(
      "[...document.querySelectorAll('[data-shell-sidebar] nav a')].map(a => a.getAttribute('title'))",
    );
    expect(labels.slice(0, 5)).toEqual(['Início', 'Tarefas', 'Cadeiras', 'Grade', 'Calendário']);
    await click('[data-shell-sidebar] a[href="/app/grade"]');
    await wait('[data-grade-page]');
    expect(await evalJs<string>('location.pathname')).toBe('/app/grade');
    expect(await count('[data-course-id]')).toBe(37);
  });

  it('abre pela sheet "Mais" em 390 px, e "Mais" fica ativo', async () => {
    await viewport(390, 844);
    await open('/app');
    await wait('[data-shell-bottom-nav]');
    await click('[data-shell-bottom-nav] button[data-bottom-item]');
    await wait('[data-more-item="grade"]');
    await click('[data-more-item="grade"]');
    await wait('[data-grade-page]');
    expect(await evalJs<string>('location.pathname')).toBe('/app/grade');
    expect(
      await evalJs<string>(
        "getComputedStyle(document.querySelector('[data-shell-bottom-nav] button[data-bottom-item]')).fontWeight",
      ),
    ).toBe('600');
    await viewport(1440, 900);
  });

  it('cadeira selecionada: POO "Selecionada", Algoritmos "Pré-requisito" e o que ela tranca "Bloqueada"; "Limpar" desfaz', async () => {
    await viewport(1440, 900);
    await open('/app/grade');
    await wait('[data-course-id="AL0330"]');
    await click('[data-course-id="AL0330"]');
    await wait('[data-inspector] [data-insp-title]');
    expect(await nodeState('AL0330')).toBe('Selecionada');
    expect(await nodeState('AL0323')).toBe('Pré-requisito');
    for (const id of ['AL0343', 'AL0346', 'AL0347']) expect(await nodeState(id), id).toBe('Bloqueada');
    // Pré-requisitos do PPC 2025 (Anexo A): POO não é pré-requisito destas.
    for (const id of ['AL0334', 'AL0332', 'AL0338']) expect(await nodeState(id), id).toBeNull();
    expect(await nodeState('AL0324')).toBeNull();
    expect(await count('svg#dep-svg [data-dep-edge]')).toBeGreaterThan(0);
    await click('[data-clear-selection]');
    await wait(300);
    expect(await count('[data-node-tag]')).toBe(0);
    expect(await count('[data-insp-title]')).toBe(0);
  });

  it('selo do curso, dica, atalhos, filtros de área e oferta Ímpar/Par de ES', async () => {
    await viewport(1440, 900);
    await open('/app/grade');
    await wait('[data-course-id="AL0330"]');
    expect(await text('[data-course-badge]')).toBe('Engenharia de Software');
    expect(await count('[data-grade-hint]')).toBe(1);
    expect(await text('[data-grade-hint]')).toBe('Clique em uma cadeira para ver requisitos e o que ela tranca.');
    expect(
      await evalJs<[string | null, string][]>(
        "[...document.querySelectorAll('[data-quick-select]')].map(e => [e.getAttribute('data-quick-select'), e.textContent.trim()])",
      ),
    ).toEqual([
      ['AL0330', 'Testar POO'],
      ['AL0334', 'Testar Estruturas'],
      ['AL0326', 'Testar RP I'],
    ]);
    expect(
      await evalJs<(string | null)[]>(
        "[...document.querySelectorAll('[data-area-filter]')].map(e => e.getAttribute('data-area-filter'))",
      ),
    ).toEqual(['all', 'math', 'comp', 'es', 'prof', 'undef']);
    expect(await count('[data-semester-offer]')).toBe(9);
    expect(await text('[data-semester="2"] [data-semester-offer]')).toBe('Par');
    await click('[data-course-id="AL0330"]');
    await wait('[data-insp-sem]');
    expect(await text('[data-insp-sem]')).toBe('2º Semestre · Oferta Par');
    expect(await text('[data-insp-impact]')).toContain('só reabre em semestre par');
  });

  it('abrir a Grade não chama /api/courses, /api/dashboard nem /api/calendar', async () => {
    await viewport(1440, 900);
    await open('/app/grade');
    await wait('[data-grade-page]');
    await wait(800);
    const urls = await evalJs<string[]>("performance.getEntriesByType('resource').map(e => e.name)");
    expect(urls.filter((u) => /\/api\/(courses|dashboard|calendar)/.test(u))).toEqual([]);
  });

  it('screenshots nos dois temas e axe', async () => {
    await viewport(1440, 900);
    await open('/app/grade');
    await wait('[data-grade-page]');
    await snap('grade', { settleMs: 800 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait('[data-grade-page]');
      await axe({ skipContrast: true });
    }
    await theme('light');
  });
});
