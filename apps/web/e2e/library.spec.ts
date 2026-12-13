// L1.5: aba Biblioteca (design §6 e §8 da change add-library).
import { describe, expect, it } from 'vitest';
import { attr, axe, click, count, evalJs, fill, open, reload, snap, text, theme, viewport, wait } from './support/ab';
import { mockScenario } from './support/fixture';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until(what: string, check: () => Promise<boolean>, timeoutMs = 20000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) return;
    await sleep(250);
  }
  throw new Error(`${what} não aconteceu em ${timeoutMs / 1000} s`);
}

describe('Biblioteca (/app/biblioteca)', () => {
  it('1. desktop (1440×900): trilho tem [data-rail-item="/app/biblioteca"] e abre a página', async () => {
    await viewport(1440, 900);
    await theme('light');
    await open('/app');
    await wait('[data-rail-item="/app/biblioteca"]');
    await click('[data-rail-item="/app/biblioteca"]');
    await wait('[data-library]');
    expect(await evalJs<string>('location.pathname')).toBe('/app/biblioteca');
    expect(await text('header h1')).toBe('Biblioteca');
  });

  it('2. mobile (390×844): folha Mais tem [data-more-item="biblioteca"] e barra inferior mantém 5 rótulos', async () => {
    await viewport(390, 844);
    await theme('light');
    await open('/app');
    await wait('[data-shell-bottom-nav]');
    const labels = await evalJs<string[]>(
      "[...document.querySelectorAll('[data-shell-bottom-nav] [data-bottom-item]')].map((e) => e.textContent.trim())",
    );
    expect(labels).toEqual(['Início', 'Cadeiras', 'Calendário', 'Anotações', 'Mais']);
    await click('[data-shell-bottom-nav] button[data-bottom-item]');
    await wait('[data-more-item="biblioteca"]');
    await click('[data-more-item="biblioteca"]');
    await wait('[data-library]');
    expect(await evalJs<string>('location.pathname')).toBe('/app/biblioteca');
    const labelsAfter = await evalJs<string[]>(
      "[...document.querySelectorAll('[data-shell-bottom-nav] [data-bottom-item]')].map((e) => e.textContent.trim())",
    );
    expect(labelsAfter).toEqual(['Início', 'Cadeiras', 'Calendário', 'Anotações', 'Mais']);
  });

  it('3. bibliografia mostra AL9001 e AL9003, nota missing cita AL9002 e AL9999, e abrir AL9001 mostra exemplares', async () => {
    await viewport(1440, 900);
    await theme('light');
    await open('/app/biblioteca');
    await wait('[data-library-course="AL9001"]');
    expect(await count('[data-library-course="AL9003"]')).toBe(1);
    const missingText = await text('[data-library-missing]');
    expect(missingText).toContain('Cálculo Numérico');
    expect(missingText).toContain('Resolução de Problemas VI');

    // Itens só montam ao abrir o <details>
    expect(await count('[data-library-course="AL9001"] [data-library-title]')).toBe(0);
    await click('[data-library-course="AL9001"] summary');
    await wait('[data-library-course="AL9001"] [data-library-title="900002"]');
    await until('exemplares de AL9001 carregarem', async () => {
      const t = await text('[data-library-course="AL9001"] [data-library-title="900002"] [data-library-copies]');
      return t.includes('1 de 3 disponível em Alegrete');
    });
    const copies900002 = await text('[data-library-course="AL9001"] [data-library-title="900002"] [data-library-copies]');
    expect(copies900002).toContain('1 de 3 disponível em Alegrete');
    expect(copies900002).toContain('1 emprestado (devolução prevista 14/12/2026)');
  });

  it('4 & 5. busca "dados" traz 10 itens, mostra exemplares/outro campus/e-book e "Mostrar mais" leva a 12 e some', async () => {
    await viewport(1440, 900);
    await theme('light');
    await open('/app/biblioteca');
    await wait('[data-library-search-input]');
    await fill('[data-library-search-input]', 'dados');
    await wait('[data-library-results] [data-library-title="900001"]');

    expect(await count('[data-library-results] [data-library-title]')).toBe(10);
    expect(await count('[data-library-more]')).toBe(1);

    await until('exemplares da página 1 carregarem', async () => {
      const t2 = await text('[data-library-results] [data-library-title="900002"] [data-library-copies]');
      const t6 = await text('[data-library-results] [data-library-title="900006"] [data-library-copies]');
      return t2.includes('1 de 3 disponível em Alegrete') && t6.includes('Nenhum exemplar em Alegrete');
    });

    const mixed = await text('[data-library-results] [data-library-title="900002"] [data-library-copies]');
    expect(mixed).toContain('1 de 3 disponível em Alegrete');
    expect(mixed).toContain('1 emprestado (devolução prevista 14/12/2026)');

    const otherCampus = await text('[data-library-results] [data-library-title="900006"] [data-library-copies]');
    expect(otherCampus).toContain('Nenhum exemplar em Alegrete');
    expect(otherCampus).toContain('Também em: Bagé (2)');

    const openHref = await attr('[data-library-results] [data-library-title="900003"] [data-library-open]', 'href');
    const openTarget = await attr('[data-library-results] [data-library-title="900003"] [data-library-open]', 'target');
    expect(openHref).toMatch(/\/pergamum\/acesso-restrito\/900003$/);
    expect(openTarget).toBe('_blank');

    await click('[data-library-more]');
    await until('12 resultados e botão Mostrar mais sumir', async () => {
      const n = await count('[data-library-results] [data-library-title]');
      const more = await count('[data-library-more]');
      return n === 12 && more === 0;
    });
    expect(await count('[data-library-results] [data-library-title]')).toBe(12);
    expect(await count('[data-library-more]')).toBe(0);
  });

  it('6. pergamum-down: busca por termo exclusivo mostra role="alert" com texto de pergamum_unreachable', async () => {
    await viewport(1440, 900);
    await theme('light');
    await open('/app/biblioteca');
    await wait('[data-library-search-input]');
    await mockScenario('pergamum-down');
    await fill('[data-library-search-input]', 'termoexclusivofalha');
    await wait('[data-library-search] [role="alert"]');
    expect(await text('[data-library-search] [role="alert"]')).toContain(
      'O Pergamum da UNIPAMPA está fora do ar e não respondeu. Não é um problema do app. Tente de novo em alguns minutos; se continuar, avise a biblioteca do campus.',
    );
  });

  // `applyScenario` do mock não volta ao normal sozinho entre testes deste arquivo: o cenário
  // aplicado aqui troca o pergamum-down do teste 6 e o `default` no fim devolve o Pergamum
  // respondendo para os testes seguintes.
  it('6b. pergamum-broken: busca por termo exclusivo mostra a mensagem genérica, sem culpar o Pergamum', async () => {
    await viewport(1440, 900);
    await theme('light');
    await open('/app/biblioteca');
    await wait('[data-library-search-input]');
    await mockScenario('pergamum-broken');
    try {
      await fill('[data-library-search-input]', 'termoexclusivoquebrado');
      await wait('[data-library-search] [role="alert"]');
      const alert = await text('[data-library-search] [role="alert"]');
      expect(alert).toContain('Não consegui carregar. Tente de novo em instantes.');
      expect(alert).not.toContain('fora do ar');
    } finally {
      await mockScenario('default');
    }
  });

  it('7 & 8. axe com contraste em [data-library] e snaps library-desktop e library-mobile nos dois temas', async () => {
    await viewport(1440, 900);
    await theme('light');
    await open('/app/biblioteca');
    await wait('[data-library-course="AL9001"]');
    await fill('[data-library-search-input]', 'dados');
    await until('exemplares prontos para axe', async () => {
      const n = await count('[data-library-results] [data-library-title="900006"] [data-library-copies]');
      if (n === 0) return false;
      const t = await text('[data-library-results] [data-library-title="900006"] [data-library-copies]');
      return t.includes('Também em: Bagé (2)');
    });
    await axe({ include: '[data-library]' });
    await theme('dark');
    await reload();
    await wait('[data-library-course="AL9001"]');
    await fill('[data-library-search-input]', 'dados');
    await until('exemplares prontos para axe escuro', async () => {
      const n = await count('[data-library-results] [data-library-title="900006"] [data-library-copies]');
      if (n === 0) return false;
      const t = await text('[data-library-results] [data-library-title="900006"] [data-library-copies]');
      return t.includes('Também em: Bagé (2)');
    });
    await axe({ include: '[data-library]' });

    await snap('library-desktop', { settleMs: 600 });

    await viewport(390, 844);
    await open('/app/biblioteca');
    await wait('[data-library-course="AL9001"]');
    await snap('library-mobile', { settleMs: 600 });
    await theme('light');
  });
});
