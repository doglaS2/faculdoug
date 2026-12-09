// R1.8 e R1.9: situação real na Grade e quadros novos nas Horas (design.md §8 e §12 de add-academic-record).
import { describe, expect, it } from 'vitest';
import { attr, axe, click, count, evalJs, open, snap, text, theme, viewport, wait } from './support/ab';
import { loginViaApi, logoutViaApi, mockScenario, waitSyncIdle } from './support/fixture';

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
    const bg = (id: string) =>
      evalJs<string>(`getComputedStyle(document.querySelector('[data-course-id="${id}"]')).backgroundColor`);
    expect(await bg('md')).not.toBe(await bg('rp2'));
    expect(await bg('lm')).toBe(await bg('rp2'));
    expect(await bg('ap')).toBe(await bg('rp2'));
    expect(
      await evalJs<string>(`getComputedStyle(document.querySelector('[data-course-id="md"]')).boxShadow`),
    ).toContain('rgb(190, 18, 60)');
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
    expect(
      await evalJs<string[]>(
        "[...document.querySelectorAll('[data-academic-attempt]')].map(e => e.textContent.trim())",
      ),
    ).toEqual(['2024/1 · Reprovado por Frequência · Média 0,00']);
    // lm: reprovada em 2024/1 e em matrícula em 2026/2, da mais antiga para a mais nova.
    await click('[data-course-id="lm"]');
    await wait('[data-academic][data-academic-status="cursando"]');
    expect(
      await evalJs<string[]>(
        "[...document.querySelectorAll('[data-academic-attempt]')].map(e => e.textContent.trim())",
      ),
    ).toEqual(['2024/1 · Reprovado com nota · Média 3,40', '2026/2 · Matrícula · Sem média']);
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
    // Configurações não consulta /api/academic (a Home consulta), então a Grade não acha cache.
    await open('/app/configuracoes');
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
    for (const id of ['ed', 'aps', 'apa', 'rp4', 'rp5', 'rp6'])
      expect(await nodeState(id), id).toBe('Bloqueada');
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
      // Os selos novos nas caixas rodam com contraste ligado.
      await axe({ include: '[data-status-mark]' });
      await click('[data-course-id="lm"]');
      await wait('[data-academic]');
      // O bloco novo do inspetor roda com contraste ligado.
      await axe({ include: '[data-academic]' });
    }
    await theme('light');
  });
});

const texts = (sel: string) =>
  evalJs<string[]>(
    `[...document.querySelectorAll('${sel}')].map(e => e.textContent.replace(/\\s+/g, ' ').trim())`,
  );
const row = (key: string) => `[data-graduation-row="${key}"]`;

describe('Horas: o que falta para se formar', () => {
  it('"Pra se formar" com as seis linhas, os "Faltam" do mock, a ACEV e o total', async () => {
    await viewport(1440, 900);
    await theme('light');
    await open('/app/horas');
    await wait('[data-graduation-total]');
    expect(
      await evalJs<string[]>(
        "[...document.querySelectorAll('[data-graduation-row]')].map(e => e.getAttribute('data-graduation-row'))",
      ),
    ).toEqual(['acg', 'acee', 'cccg', 'obrigatorias', 'tcc', 'estagio', 'acev']);
    const line = async (key: string) => [
      await text(`${row(key)} [data-graduation-hours]`),
      await text(`${row(key)} [data-graduation-missing]`),
    ];
    expect(await line('acg')).toEqual(['20 / 360 h', 'Faltam 340 h']);
    expect(await line('acee')).toEqual(['60 / 60 h', 'Concluído']);
    expect(await line('cccg')).toEqual(['60 / 480 h', 'Faltam 420 h']);
    expect(await line('obrigatorias')).toEqual(['360 / 1920 h', 'Faltam 1560 h']);
    expect(await line('tcc')).toEqual(['0 / 240 h', 'Faltam 240 h']);
    expect(await line('estagio')).toEqual(['0 / 240 h', 'Faltam 240 h']);
    expect(await text(`${row('acg')}`)).toContain('Atividades complementares (ACG)');
    expect(await attr(`${row('acg')} [data-graduation-progress]`, 'data-graduation-progress')).toBe('6');
    expect(await attr(`${row('acee')} [data-graduation-progress]`, 'data-graduation-progress')).toBe('100');
    expect(await text(row('acev'))).toBe('Extensão nas cadeiras obrigatórias (ACEV): 75 / 300 h');
    // 3300 h exigidas nas seis linhas, 500 h vencidas.
    expect(await text('[data-graduation-total]')).toBe('500 / 3300 h · Faltam 2800 h para se formar');
  });

  it('lista CCCG: AL9001 em curso no 6º semestre antes da CCCG de inverno, com período e média', async () => {
    await viewport(1440, 900);
    await open('/app/horas');
    await wait('[data-cccg]');
    expect(
      await evalJs<string[]>(
        "[...document.querySelectorAll('[data-cccg]')].map(e => e.getAttribute('data-cccg'))",
      ),
    ).toEqual(['AL9001', 'AL9002']);
    expect(await text('[data-cccg="AL9001"] [data-cccg-status]')).toBe('Cursando');
    expect(await text('[data-cccg="AL9001"]')).toContain('TÓPICOS FICTÍCIOS DE COMPUTAÇÃO');
    expect(await text('[data-cccg="AL9001"] [data-cccg-period]')).toBe('6º semestre · 2026/2');
    expect(await text('[data-cccg="AL9002"] [data-cccg-status]')).toBe('Aprovada');
    expect(await text('[data-cccg="AL9002"] [data-cccg-period]')).toBe(
      'Período Letivo Especial - Inverno/2026',
    );
    expect(await text('[data-cccg="AL9002"]')).toContain('AL9002 · 60 h');
    expect(await text('[data-cccg="AL9002"]')).toContain('Média 9,00');
  });

  it('"ACG por grupo" com os mínimos do PPC, sem o grupo ACEE, e nenhum card de grupo com o texto da tabela de solicitações', async () => {
    await viewport(1440, 900);
    await open('/app/horas');
    await wait('[data-acg-group="I"]');
    const group = async (id: string) => [
      await text(`[data-acg-group="${id}"] [data-acg-group-label]`),
      await text(`[data-acg-group="${id}"] [data-acg-group-hours]`),
    ];
    expect(await group('I')).toEqual(['I – Ensino', '20 / 36 h']);
    expect(await group('II')).toEqual(['II – Pesquisa', '0 / 36 h']);
    expect(await group('III')).toEqual(['III – Extensão', '0 h']);
    expect(await group('IV')).toEqual(['IV – Culturais, sociais e de gestão', '0 / 36 h']);
    expect(await count('[data-acg-group="outros"]')).toBe(0);
    expect(await text('[data-acg-groups]')).not.toContain('ACEE');
    expect(await text('[data-acg-groups]')).toContain('Horas da Unipampa Cidadã não contam como ACG.');
    // Os 3 grupos do aproveitamento continuam abaixo, e nenhum é a tabela de solicitações.
    expect(await count('[data-hour-group]')).toBe(3);
    expect((await texts('[data-hour-group]')).some((t) => t.includes('Código'))).toBe(false);
  });

  it('"Como pedir ACG" começa fechado e abre os quatro passos', async () => {
    await viewport(1440, 900);
    await open('/app/horas');
    await wait('[data-acg-howto]');
    expect(await evalJs<boolean>("document.querySelector('[data-acg-howto]').open")).toBe(false);
    await click('[data-acg-howto] summary');
    await wait(200);
    expect(await evalJs<boolean>("document.querySelector('[data-acg-howto]').open")).toBe(true);
    expect(await texts('[data-acg-howto] li')).toEqual([
      'Guarde o certificado ou comprovante com a carga horária.',
      'Preencha o Formulário de Solicitação de ACG do curso.',
      'Entregue na Secretaria Acadêmica dentro do prazo do calendário acadêmico.',
      'O coordenador de ACG avalia, e as horas aparecem aqui depois da próxima sincronização.',
    ]);
  });

  it('antes da primeira leitura da Integralização: "Sincronize o GURI…" no quadro', async () => {
    await mockScenario('guri-report-broken');
    await logoutViaApi();
    await loginViaApi();
    await waitSyncIdle();
    await viewport(1440, 900);
    await open('/app/horas');
    await wait('[data-graduation]');
    await wait('[data-hour-group]');
    expect(await text('[data-graduation]')).toContain(
      'Sincronize o GURI para ver o que falta para se formar.',
    );
    expect(await count('[data-graduation-row]')).toBe(0);
  });

  it('axe sem serious/critical nos dois temas, com contraste ligado nos blocos novos, e screenshots', async () => {
    await viewport(1440, 900);
    await open('/app/horas');
    await wait('[data-graduation-total]');
    await snap('horas-formatura', { settleMs: 1000 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await open('/app/horas');
      await wait('[data-graduation-total]');
      await click('[data-acg-howto] summary');
      await axe({ skipContrast: true });
      for (const sel of ['[data-graduation]', '[data-cccg-list]', '[data-acg-groups]', '[data-acg-howto]'])
        await axe({ include: sel });
    }
    await viewport(390, 844);
    await open('/app/horas');
    await wait('[data-graduation-total]');
    await snap('horas-formatura-390', { settleMs: 1000 });
    await theme('light');
  });
});
