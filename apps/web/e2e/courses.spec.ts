import { describe, expect, it } from 'vitest';
import { axe, click, count, evalJs, open, reload, snap, text, theme, viewport, wait } from './support/ab';
import { syncNow } from './support/fixture';

async function openCourses() {
  await open('/app/cadeiras');
  await wait('[data-tab-panel="atual"] [data-course-card]');
}

describe('Cadeiras e detalhe', () => {
  it('Semestre atual tem as 4 cadeiras do Moodle, com "RP VI 2026.2" (shortname livre), e a turma só do GURI', async () => {
    await viewport(1440, 900);
    await theme('light');
    await openCourses();
    expect(await count('[data-tab-panel="atual"] [data-course-card]')).toBe(5);
    const ids = await evalJs<string[]>(
      "[...document.querySelectorAll('[data-tab-panel=\"atual\"] [data-course-card]')].map(e => e.getAttribute('data-course-card')).sort()",
    );
    expect(ids).toEqual(['g100001', 'm101', 'm102', 'm103', 'm104']);
    expect((await text('[data-course-card="m104"] [data-course-name]')).toUpperCase()).toBe('RP VI 2026.2');
    expect(await text('[data-course-card="m101"] [data-pending]')).toBe('1 pendência');
    expect(await text('[data-course-card="m104"] [data-pending]')).toBe('Nenhuma pendência');
  });

  it('Anteriores tem 6 cadeiras do Moodle e a turma antiga só do GURI, agrupadas por termo, com "Sem semestre" por último', async () => {
    await viewport(1440, 900);
    await openCourses();
    await click('[data-tab="anteriores"]');
    await wait('[data-tab-panel="anteriores"] [data-course-card]');
    expect(await count('[data-tab-panel="anteriores"] [data-course-card]')).toBe(7);
    const groups = await evalJs<string[]>(
      "[...document.querySelectorAll('[data-tab-panel=\"anteriores\"] [data-term-group]')].map(e => e.getAttribute('data-term-group'))",
    );
    expect(groups).toEqual(['1º semestre de 2026', '2º semestre de 2025', '1º semestre de 2025', '1º semestre de 2024', 'Sem semestre']);
    expect(await count('[data-term-group="1º semestre de 2025"] [data-course-card="m201"]')).toBe(1);
    // AL8002 entra sem selo; AL8001 tem homônima no Moodle do mesmo termo e não duplica.
    expect(await count('[data-term-group="1º semestre de 2025"] [data-course-card="g90002"]')).toBe(1);
    expect(await count('[data-course-card="g90001"]')).toBe(0);
    expect(await text('[data-course-card="g90002"]')).not.toContain('Sem Moodle');
  });

  it('detalhe mostra as seções em ordem e a tarefa com feedback e nota', async () => {
    await viewport(1440, 900);
    // A página da tarefa (nota e feedback) é lida por gatilho, até 10 por ciclo (add-task-board): mais dois ciclos.
    await syncNow();
    await syncNow();
    await openCourses();
    await click('[data-course-card="m101"]');
    await wait('[data-course-detail="m101"]');
    expect(await text('[data-course-title]')).toBe('Estruturas de Dados II');
    const sections = await evalJs<string[]>("[...document.querySelectorAll('[data-course-section] h3')].map(e => e.textContent)");
    expect(sections).toEqual(['Geral', 'Unidade 1 — Listas', 'Unidade 2 — Árvores']);
    expect(await text('[data-assignment="5012"] [data-grade]')).toBe('Nota: 8,50 / 10,00');
    expect(await text('[data-assignment="5012"] [data-feedback]')).toContain('Boa resolução. Revise a questão 4.');
    expect(await count('[data-activity="5002"]')).toBe(0); // label fica fora
    expect(await attrHref('a[data-activity="5003"]')).toMatch(/\/moodle\/mod\/resource\/view\.php\?id=5003$/);
  });

  it('screenshots nos dois temas e axe nas duas telas', async () => {
    await viewport(1440, 900);
    await openCourses();
    await snap('cadeiras', { settleMs: 1200 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait('[data-course-card]');
      await axe({ skipContrast: true });
    }
    await viewport(390, 844);
    await openCourses();
    await snap('cadeiras-390', { settleMs: 1200 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait('[data-course-card]');
      await axe({ skipContrast: true });
    }
    await viewport(1440, 900);
    await open('/app/cadeiras/m101');
    await wait('[data-course-detail]');
    await snap('detalhe', { settleMs: 1200 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait('[data-course-detail]');
      await axe({ skipContrast: true });
    }
  });
});

async function attrHref(sel: string): Promise<string> {
  return evalJs<string>(`document.querySelector(${JSON.stringify(sel)}).getAttribute('href')`);
}
