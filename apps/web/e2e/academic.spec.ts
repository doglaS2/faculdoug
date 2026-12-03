// R1.8 e R1.9: situação real na Grade e quadros novos nas Horas (design.md §8 e §12 de add-academic-record).
import { describe, expect, it } from 'vitest';
import { attr, axe, click, count, evalJs, open, snap, text, theme, viewport, wait } from './support/ab';

const status = (id: string) => attr(`[data-course-id="${id}"]`, 'data-status');
const nodeState = (id: string) => attr(`[data-course-id="${id}"]`, 'data-node-state');

/** Espera até `js` (expressão booleana) valer na página, em passos de 200 ms. */
async function until(js: string, timeoutMs = 10000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await evalJs<boolean>(js)) return;
    await wait(200);
  }
  throw new Error(`condição não atingida: ${js}`);
}

describe('Grade com a situação do GURI', () => {
  it('md e lf reprovadas, lm cursando (refeita) e ap concluída, com os selos e a legenda', async () => {
    await viewport(1440, 900);
    await theme('light');
    await open('/app/grade');
    await wait('[data-course-id="md"][data-status]');
    expect(await status('md')).toBe('reprovada');
    expect(await status('lf')).toBe('reprovada');
    expect(await status('lm')).toBe('cursando');
    expect(await status('ap')).toBe('concluida');
    expect(await status('rp2')).toBe('nao_cursada');
    expect(await text('[data-course-id="md"] [data-status-mark]')).toBe('Reprovada');
    expect(await text('[data-course-id="lm"] [data-status-mark]')).toBe('Cursando');
    expect(await attr('[data-course-id="ap"] [data-status-mark]', 'aria-label')).toBe('Concluída');
    expect(await count('[data-course-id="rp2"] [data-status-mark]')).toBe(0);
    // CCCGs não ganham situação.
    for (const id of ['cccg5', 'cccg6', 'cccg7', 'cccg8']) expect(await status(id), id).toBeNull();
    // Reprovada em vermelho; cursando e concluída na cor normal da caixa.
    const bg = (id: string) => evalJs<string>(`getComputedStyle(document.querySelector('[data-course-id="${id}"]')).backgroundColor`);
    expect(await bg('md')).not.toBe(await bg('rp2'));
    expect(await bg('lm')).toBe(await bg('rp2'));
    expect(await bg('ap')).toBe(await bg('rp2'));
    expect(await evalJs<string>(`getComputedStyle(document.querySelector('[data-course-id="md"]')).boxShadow`)).toContain('rgb(190, 18, 60)');
    expect(await text('[data-status-legend]')).toMatch(/Concluída.*Cursando.*Reprovada/);
  });

  it('clicar em Matemática Discreta mostra "Reprovada" e a tentativa 2024/1 no inspetor; CCCG não tem o bloco', async () => {
    await viewport(1440, 900);
    await open('/app/grade');
    await wait('[data-course-id="md"][data-status]');
    await click('[data-course-id="md"]');
    await wait('[data-inspector] [data-academic]');
    expect(await attr('[data-academic]', 'data-academic-status')).toBe('reprovada');
    expect(await text('[data-academic] > span')).toBe('Reprovada');
    expect(await evalJs<string[]>("[...document.querySelectorAll('[data-academic-attempt]')].map(e => e.textContent.trim())")).toEqual([
      '2024/1 · Reprovado por Frequência · Média 0,00',
    ]);
    // lm: reprovada em 2024/1 e em matrícula em 2026/2, da mais antiga para a mais nova.
    await click('[data-course-id="lm"]');
    await wait('[data-academic][data-academic-status="cursando"]');
    expect(await evalJs<string[]>("[...document.querySelectorAll('[data-academic-attempt]')].map(e => e.textContent.trim())")).toEqual([
      '2024/1 · Reprovado com nota · Média 3,40',
      '2026/2 · Matrícula · Sem média',
    ]);
    await click('[data-course-id="rp2"]');
    await wait('[data-academic][data-academic-status="nao_cursada"]');
    expect(await text('[data-academic]')).toContain('Não cursada');
    expect(await text('[data-academic]')).toContain('Nenhuma tentativa no histórico.');
    await click('[data-course-id="cccg5"]');
    await wait('[data-insp-title]');
    expect(await count('[data-academic]')).toBe(0);
    // A seleção continua com a prioridade visual: a reprovada selecionada vira "Selecionada".
    await click('[data-course-id="md"]');
    await wait('[data-course-id="md"][data-node-state="Selecionada"]');
    expect(await status('md')).toBe('reprovada');
  });

  it('com /api/academic respondendo 500, a Grade abre sem data-status e a seleção funciona como antes', async () => {
    await viewport(1440, 900);
    await open('/app');
    await wait('[data-shell-sidebar]');
    // Troca o fetch da página antes de abrir a Grade pela SPA: /api/academic responde 500.
    await evalJs(`(() => {
      window.__academicCalls = 0;
      const real = window.fetch.bind(window);
      window.fetch = (input, init) => {
        if (String(input).includes('/api/academic')) {
          window.__academicCalls++;
          return Promise.resolve(new Response('{"error":"internal"}', { status: 500, headers: { 'content-type': 'application/json' } }));
        }
        return real(input, init);
      };
      return true;
    })()`);
    await click('[data-shell-sidebar] a[href="/app/grade"]');
    await wait('[data-grade-page]');
    // retry: 1 do React Query: duas chamadas e a consulta fica em erro.
    await until('window.__academicCalls >= 2', 15000);
    await wait(500);
    expect(await count('[data-course-id][data-status]')).toBe(0);
    expect(await count('[data-status-legend]')).toBe(0);
    await click('[data-course-id="poo"]');
    await wait('[data-inspector] [data-insp-title]');
    expect(await nodeState('poo')).toBe('Selecionada');
    expect(await nodeState('ap')).toBe('Pré-requisito');
    for (const id of ['ed', 'aps', 'apa', 'rp4', 'rp5', 'rp6']) expect(await nodeState(id), id).toBe('Bloqueada');
    expect(await text('[data-academic]')).toBe('Sincronize o GURI para ver a situação desta cadeira.');
  });

  it('axe sem serious/critical nos dois temas e screenshots', async () => {
    await viewport(1440, 900);
    await open('/app/grade');
    await wait('[data-course-id="md"][data-status]');
    await snap('grade-situacao', { settleMs: 800 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await open('/app/grade');
      await wait('[data-course-id="md"][data-status]');
      await axe({ skipContrast: true });
      await click('[data-course-id="lm"]');
      await wait('[data-academic]');
      // O bloco novo do inspetor roda com contraste ligado.
      await axe({ include: '[data-academic]' });
    }
    await theme('light');
  });
});
