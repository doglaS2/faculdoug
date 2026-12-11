// F2.5: frequência no Início, nos cards de Cadeiras e no Detalhe; aviso de captcha do GURI (F2.3).
import { describe, expect, it } from 'vitest';
import { axe, click, count, evalJs, fill, open, reload, snap, text, theme, viewport, wait } from './support/ab';
import { mockScenario, TEST_USER } from './support/fixture';

describe('Frequência', () => {
  it('Início (F5.9): "Cadeiras do semestre" mostra 86,4% em 9 blocos para Estruturas de Dados II, e a pílula do status', async () => {
    await viewport(1440, 900);
    await theme('light');
    const res = await fetch('http://127.0.0.1:4317/api/courses?scope=current', { headers: { 'X-Faculdoug': '1' } });
    const courses = (await res.json()) as { id: string; attendance: { guriPlanoId: number } | null }[];
    const idOf = (plano: number) => courses.find((c) => c.attendance?.guriPlanoId === plano)!.id;
    await open('/app');
    await wait('[data-home-courses] [data-home-course]');
    const row = `[data-home-course="${idOf(100101)}"]`;
    expect(await text(row)).toContain('86,4%');
    expect(await text(row)).toContain('8 faltas · 59 aulas lançadas');
    expect(await evalJs<string>(`document.querySelector('${row} [data-meter-blocks]').getAttribute('data-meter-blocks')`)).toBe('9');
    expect(await evalJs<string>(`document.querySelector('[data-home-course="${idOf(100103)}"] [data-home-course-status]').getAttribute('data-home-course-status')`)).toBe('atencao');
  });

  it('cards de Cadeiras trazem o resumo; a turma só do GURI aparece com o selo "Sem Moodle"', async () => {
    await viewport(1440, 900);
    await open('/app/cadeiras');
    await wait('[data-tab-panel="atual"] [data-course-card]');
    // No design, a frequência e as faltas ficam em duas linhas.
    expect(
      await evalJs<string>(
        `[...document.querySelector('[data-course-card="m101"] [data-attendance-mini]').children].map(e => e.textContent).join(' · ')`,
      ),
    ).toBe(
      'Frequência 86,4% · 8 faltas · 59 aulas lançadas',
    );
    expect(await count('[data-course-card="m104"] [data-attendance-mini]')).toBe(0);
    expect(await text('[data-course-card="g100001"]')).toContain('Sem Moodle');
    expect(await text('[data-course-card="g100001"] [data-attendance-mini]')).toContain('96,7%');
  });

  it('Detalhe mostra o resumo e a tabela de registros com data, tipo, conteúdo e status', async () => {
    await viewport(1440, 900);
    await open('/app/cadeiras/m101');
    await wait('[data-section="frequencia"]');
    expect(await text('[data-attendance-summary] [data-attendance-percent]')).toBe('86,4%');
    expect(await count('[data-attendance-list] [data-attendance-record]')).toBe(59);
    expect(await count('[data-attendance-record="falta"]')).toBe(8);
    const first = await evalJs<string[]>(
      "[...document.querySelector('[data-attendance-record]').querySelectorAll('[data-record-date], [data-record-type], [data-record-content], [data-record-status]')].map(e => e.textContent.trim())",
    );
    expect(first).toEqual(['17/08/2026', 'Aula Teórica', '[Ambos] Apresentação do plano de ensino.', 'Presença']);
    // Ordem de §8.5: Tarefas, Conteúdo e Frequência; a partir da Fase 5 sem Anotações (§13.4 item 11).
    const order = await evalJs<string[]>("[...document.querySelectorAll('[data-section]')].map(e => e.getAttribute('data-section'))");
    expect(order).toEqual(['tarefas', 'conteudo', 'frequencia']);
  });

  it('turma só do GURI abre o detalhe com a frequência e sem Tarefas e Conteúdo', async () => {
    await viewport(1440, 900);
    await open('/app/cadeiras');
    await wait('[data-course-card="g100001"]');
    await click('[data-course-card="g100001"]');
    await wait('[data-course-detail="g100001"]');
    await wait('[data-section="frequencia"]');
    expect(await count('[data-section="tarefas"]')).toBe(0);
    expect(await count('[data-attendance-list] [data-attendance-record]')).toBe(30);
    // §13.4 item 11: sem as abas "Tarefas" e "Conteúdo", sem a seção de conteúdo, com o chip "Sem Moodle" e só "GURI" nas fontes
    const tabs = await evalJs<string[]>("[...document.querySelectorAll('[role=\"tab\"]')].map(e => e.textContent.trim())");
    expect(tabs.some((l) => l.startsWith('Tarefas'))).toBe(false);
    expect(tabs.some((l) => l.startsWith('Conteúdo'))).toBe(false);
    expect(tabs.some((l) => l.startsWith('Frequência'))).toBe(true);
    expect(await count('[data-section="conteudo"]')).toBe(0);
    expect(await text('[data-sem-moodle]')).toBe('Sem Moodle');
    expect(await text('[data-course-sources]')).toBe('GURI');
  });

  it('captcha no login: aviso no painel e banner com Entrar de novo', async () => {
    await viewport(1440, 900);
    await mockScenario('captcha');
    await open('/login?reauth=1');
    await wait('#login-matricula');
    await wait(300);
    await fill('#login-password', TEST_USER.password);
    await click('#login-form button[type="submit"]');
    await wait('[data-login-partial]');
    expect(await text('[data-login-partial-text]')).toContain('Entrei no Moodle, mas o GURI pediu captcha.');
    await click('[data-login-continue]');
    await wait('[data-shell-banner="captcha-guri"]');
    expect(await text('[data-shell-banner="captcha-guri"]')).toContain(
      'O GURI pediu captcha. Entre uma vez em guri.unipampa.edu.br pelo navegador e depois entre de novo aqui.',
    );
    expect(await text('[data-shell-banner="captcha-guri"] button')).toBe('Entrar de novo');
  });

  it('screenshots nos dois temas e axe no Início e no Detalhe', async () => {
    await viewport(1440, 900);
    await open('/app/cadeiras/m103');
    await wait('[data-section="frequencia"]');
    await snap('detalhe-frequencia', { settleMs: 1200 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait('[data-section="frequencia"]');
      await axe({ skipContrast: true });
      await open('/app');
      await wait('[data-home-course]');
      await axe({ skipContrast: true });
      await open('/app/cadeiras/m103');
      await wait('[data-section="frequencia"]');
    }
    await open('/app');
    await wait('[data-home-course]');
    await snap('inicio-frequencia', { settleMs: 1500 });
  });
});
