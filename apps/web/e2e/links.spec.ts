// F2.5 (com F5.7): Configurações → Vínculos GURI↔Moodle, uma linha por turma do GURI como em configuracoes.html.
import { describe, expect, it } from 'vitest';
import { axe, click, count, evalJs, open, reload, snap, text, theme, viewport, wait } from './support/ab';
import { syncNow } from './support/fixture';

async function openLinks() {
  await open('/app/configuracoes');
  await wait('[data-link-row="100001"]');
}

const miniText = (sel: string) =>
  evalJs<string>(`[...document.querySelector(${JSON.stringify(sel)}).children].map(e => e.textContent).join(' · ')`);

describe('Vínculos', () => {
  it('mostra os vínculos automáticos e a turma de nome abreviado como pendente', async () => {
    await viewport(1440, 900);
    await theme('light');
    await openLinks();
    // Três turmas ligadas automaticamente e a pendente.
    expect(await count('[data-link-row]')).toBe(4);
    expect(await text('[data-link-row="100101"] [data-link-source]')).toBe('Automático');
    expect(await count('[data-link-row="100001"] [data-link-source]')).toBe(0);
    expect(await text('[data-links-count]')).toBe('3 de 4 vinculadas');
    expect(await text('[data-guri-unlinked-item="100001"]')).toContain('Resolução de Problemas VI');
  });

  it('vínculo manual de "RP VI 2026.2" faz a frequência aparecer no card e sobrevive a uma nova sincronização', async () => {
    await viewport(1440, 900);
    await openLinks();
    await click('[data-link-select="100001"]');
    await wait(300);
    await click('[data-link-row="100001"] [data-link-option="104"]');
    await wait('[data-link-row="100001"] [data-link-source="manual"]');
    expect(await count('[data-guri-unlinked-item]')).toBe(0);

    await open('/app/cadeiras');
    await wait('[data-course-card="m104"] [data-attendance-mini]');
    expect(await miniText('[data-course-card="m104"] [data-attendance-mini]')).toBe('Frequência 96,7% · 1 falta · 30 aulas lançadas');
    expect(await count('[data-course-card="g100001"]')).toBe(0);

    await syncNow();
    await openLinks();
    expect(await text('[data-link-row="100001"] [data-link-source]')).toBe('Manual');
  });

  it('"Não vincular" grava a recusa e a cadeira fica sem frequência', async () => {
    await viewport(1440, 900);
    await openLinks();
    await click('[data-link-select="100101"]');
    await wait(300);
    await click('[data-link-row="100101"] [data-link-option="none"]');
    await wait('[data-guri-unlinked-item="100101"]');
    await open('/app/cadeiras');
    await wait('[data-course-card="m101"]');
    expect(await count('[data-course-card="m101"] [data-attendance-mini]')).toBe(0);
    expect(await count('[data-course-card="g100101"]')).toBe(1);
  });

  it('screenshots nos dois temas e axe', async () => {
    await viewport(1440, 900);
    await openLinks();
    await snap('configuracoes-vinculos', { settleMs: 800 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait('[data-link-row]');
      await axe({ skipContrast: true });
    }
  });
});
