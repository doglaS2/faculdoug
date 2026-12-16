// Landing ScrollCraft v14 em / e /sobre (change port-scrollcraft-landing, design §12.1).
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ab, attr, axe, count, evalJs, fill, open, REPO_ROOT, reducedMotion, reload, text, theme, toBrowserPath, viewport, wait } from './support/ab';
import { signOutViaApi, TEST_USER } from './support/fixture';

const pathname = () => evalJs<string>('location.pathname');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ACTS = ['abertura', 'inicio', 'grade', 'travessia', 'calendario', 'entrar'] as const;
const SHOTS_DIR = join(REPO_ROOT, '.e2e-screenshots', 'lp1');

async function openLanding(path = '/') {
  // 401: a sessão já tinha saído (segunda chamada no mesmo teste).
  expect([204, 401]).toContain((await signOutViaApi()).status);
  await open(path);
  await wait('[data-landing]');
  await evalJs('document.fonts.ready.then(() => true)');
}

/** Espera `scrollY` ficar igual em duas leituras seguidas, com `gapMs` de intervalo. */
async function waitScrollStill(gapMs: number) {
  const start = Date.now();
  let last = await evalJs<number>('scrollY');
  while (Date.now() - start < 10000) {
    await sleep(gapMs);
    const now = await evalJs<number>('scrollY');
    if (now === last) return;
    last = now;
  }
  throw new Error('a rolagem não assentou');
}

/** Rolagem instantânea (sem o scroll-behavior suave do <html>) até `y`, e espera assentar. */
async function jump(y: number) {
  await evalJs(`window.scrollTo({ top: ${y}, behavior: 'instant' })`);
  await waitScrollStill(300);
}

const maxScroll = () => evalJs<number>('document.documentElement.scrollHeight - innerHeight');

/** Desce do topo ao fim em passos de uma altura de tela, chamando `each` depois de cada passo. */
async function scrollToEnd(each?: () => Promise<void>) {
  const step = await evalJs<number>('innerHeight');
  for (let y = 0; y < (await maxScroll()); y += step) {
    await jump(y);
    if (each) await each();
  }
  await jump(await maxScroll());
  if (each) await each();
}

/** Posição de cada ato: no desktop, o meio do trecho pinado (progresso 0,5); no celular, o topo da seção. */
const actY = (id: string, phone: boolean) =>
  evalJs<number>(
    phone
      ? `document.getElementById('${id}').offsetTop`
      : `(() => { const s = document.getElementById('${id}'); return Math.round(s.offsetTop + (s.offsetHeight - innerHeight) / 2); })()`,
  );

async function shotTo(file: string) {
  mkdirSync(SHOTS_DIR, { recursive: true });
  await ab(['screenshot', await toBrowserPath(join(SHOTS_DIR, file))]);
}

const enabledSheetsWith = (needle: string, topLevelExact: boolean) =>
  evalJs<number>(
    `(() => {
      const walk = (rules) => [...rules].some((r) => (${topLevelExact ? 'false' : "r.cssRules && walk(r.cssRules)"}) || (${
        topLevelExact ? `r.selectorText === ${JSON.stringify(needle)}` : `(r.selectorText || '').includes(${JSON.stringify(needle)})`
      }));
      return [...document.styleSheets].filter((s) => { try { return !s.disabled && walk(s.cssRules); } catch { return false; } }).length;
    })()`,
  );

describe('landing', () => {
  it('visitante em / vê o título "O semestre numa tela só" e continua em /', async () => {
    await viewport(1440, 900);
    await openLanding('/');
    expect(await pathname()).toBe('/');
    expect(await text('[data-landing] h1')).toBe('O semestre numa tela só');
  });

  it('autenticado em / vai para /app', async () => {
    await viewport(1440, 900);
    await open('/');
    await wait('[data-sync-pill]');
    expect(await pathname()).toBe('/app');
  });

  it('/sobre mostra a landing com e sem sessão', async () => {
    await viewport(1440, 900);
    await open('/sobre');
    await wait('[data-landing]');
    expect(await pathname()).toBe('/sobre');
    await openLanding('/sobre');
    expect(await pathname()).toBe('/sobre');
  });

  it('os seis atos existem na ordem, e o trilho tem uma parada nomeada por ato', async () => {
    await viewport(1440, 900);
    await openLanding('/');
    expect(await evalJs<string[]>("[...document.querySelectorAll('[data-landing] section[id]')].map((s) => s.id)")).toEqual([...ACTS]);
    expect(await count('nav.divider a.rail__stop')).toBe(6);
    const labels = await evalJs<string[]>("[...document.querySelectorAll('nav.divider a.rail__stop')].map((a) => a.getAttribute('aria-label'))");
    for (const l of labels) expect(l).toMatch(/^Ir para /);
  });

  it('a 4ª parada do trilho leva ao topo de #travessia', async () => {
    await viewport(1440, 900);
    await openLanding('/');
    // O trilho mostra só a parada atual (.rail com overflow: clip): o clique vai pelo DOM.
    await evalJs("document.querySelectorAll('nav.divider a.rail__stop')[3].click()");
    await sleep(300);
    await waitScrollStill(300);
    const top = await evalJs<number>("document.getElementById('travessia').getBoundingClientRect().top");
    expect(Math.abs(top)).toBeLessThanOrEqual(2);
  });

  it('os dois "Entrar" apontam para /login, e o do fecho abre o login', async () => {
    await viewport(1440, 900);
    await openLanding('/');
    const ctas = await evalJs<{ k: string; t: string; h: string }[]>(
      "[...document.querySelectorAll('[data-open-login]')].map((a) => ({ k: a.dataset.openLogin, t: a.textContent.trim(), h: a.getAttribute('href') }))",
    );
    expect(ctas).toEqual([
      { k: 'hero', t: 'Entrar', h: '/login' },
      { k: 'close', t: 'Entrar', h: '/login' },
    ]);
    await evalJs("document.querySelector('[data-open-login=\"close\"]').click()");
    await wait('#login-matricula');
    expect(await pathname()).toBe('/login');
  });

  it('no celular, depois de rolar 300 px, um clique de mouse no Entrar da abertura abre o login', async () => {
    await viewport(390, 844);
    await theme('light');
    await openLanding('/');
    await jump(300);
    // Clique de verdade no centro do botão: um .click() por JS passaria mesmo com o botão sem pointer-events.
    const c = await evalJs<{ x: number; y: number }>(
      "(() => { const r = document.querySelector('[data-open-login=\"hero\"]').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()",
    );
    expect(c.y).toBeGreaterThan(0);
    expect(c.y).toBeLessThan(844);
    await ab(['mouse', 'move', String(c.x), String(c.y)]);
    await ab(['mouse', 'down']);
    await ab(['mouse', 'up']);
    await wait('#login-matricula');
    expect(await pathname()).toBe('/login');
  });

  it('no celular, a camada das abas da travessia prende junto com o bloco escuro em toda a rolagem', { timeout: 120000 }, async () => {
    await viewport(390, 844);
    await theme('light');
    await openLanding('/');
    // a medida tardia do useScrollStory roda 1,2 s depois das fontes
    await sleep(1500);
    const y0 = await evalJs<number>('document.getElementById(\'travessia\').offsetTop');
    const gaps: { off: number; gap: number }[] = [];
    for (const off of [-400, -100, 0, 200, 400, 600, 800, 1000, 1400]) {
      await jump(y0 + off);
      const gap = await evalJs<number>(
        "(() => { const t = document.getElementById('travessia'); return Math.abs(t.querySelector('.tabs-layer').getBoundingClientRect().top - t.querySelector('.trav > .sem').getBoundingClientRect().top); })()",
      );
      gaps.push({ off, gap: Math.round(gap) });
    }
    expect(gaps.filter((g) => g.gap > 1)).toEqual([]);
  });

  it('no celular, enquanto o bloco claro sobe, o bloco escuro cobre a tela de borda a borda e por trás dos cantos', { timeout: 120000 }, async () => {
    await viewport(390, 844);
    await theme('light');
    await openLanding('/');
    // a medida tardia do useScrollStory roda 1,2 s depois das fontes
    await sleep(1500);
    const leaks: string[] = [];
    for (const id of ['abertura', 'inicio', 'grade', 'calendario', 'entrar']) {
      // o topo do bloco claro a 60% da tela: o escuro já está preso e parcialmente coberto
      await jump(await evalJs<number>(`(() => { const c = document.getElementById('${id}').querySelector('.com'); return Math.round(c.getBoundingClientRect().top + scrollY - innerHeight * 0.6); })()`));
      // O que está pintado nas bordas laterais, logo acima do bloco claro e no vão dos cantos arredondados
      // dele tem que ser o bloco escuro; o fundo claro do body ali é o defeito.
      leaks.push(
        ...(await evalJs<string[]>(
          `(() => {
            const sec = document.getElementById('${id}');
            const sem = sec.querySelector('.sem');
            const top = Math.round(sec.querySelector('.com').getBoundingClientRect().top);
            const w = innerWidth;
            const pts = [[0, 120], [w - 1, 120], [0, top - 2], [w - 1, top - 2], [Math.round(w / 2), top - 2], [2, top + 2], [w - 3, top + 2]];
            return pts
              .filter(([x, y]) => { const e = document.elementFromPoint(x, y); return !e || e.closest('.sem') !== sem; })
              .map(([x, y]) => '${id} ' + x + ',' + y + ' ' + (document.elementFromPoint(x, y)?.tagName ?? 'nada'));
          })()`,
        )),
      );
    }
    expect(leaks).toEqual([]);
  });

  it('a marca é texto "FaculDoug" em Syne, sem imagem, e o rodapé leva ao GitHub do autor', async () => {
    await viewport(1440, 900);
    await openLanding('/');
    expect(await text('.signature__name')).toBe('FaculDoug');
    expect(await evalJs<string>("getComputedStyle(document.querySelector('.signature__name')).fontFamily")).toMatch(/^"Syne Variable"/);
    expect(await count('[data-landing] img')).toBe(0);
    expect(await evalJs<string>("document.querySelector('.foot').textContent.replace(/\\s+/g, ' ').trim()")).toBe('Projeto independente de Douglas Siqueira');
    expect(await attr('.foot a', 'href')).toBe('https://github.com/doglaS2');
    expect(await attr('.foot a', 'target')).toBe('_blank');
    expect(await attr('.foot a', 'rel')).toBe('noopener noreferrer');
    expect(await text('.foot a')).toBe('Douglas Siqueira');
  });

  it('fundo: 3 canvas no desktop, nenhum com ?bg=off, 3 com ?bg=full, contador com ?fps e nenhum no celular', async () => {
    await viewport(1440, 900);
    await openLanding('/');
    expect(await count('[data-landing] canvas')).toBe(3);
    await openLanding('/?bg=off');
    expect(await count('[data-landing] canvas')).toBe(0);
    await openLanding('/?bg=full');
    expect(await count('[data-landing] canvas')).toBe(3);
    await openLanding('/?fps');
    expect(await text('.fps')).toMatch(/^medindo$|fps/);
    await viewport(390, 844);
    await openLanding('/');
    expect(await count('[data-landing] canvas')).toBe(0);
    // A barra é o ::before de 4 px do .mrail, que tem altura 0.
    expect(
      await evalJs<boolean>("(() => { const m = document.querySelector('.mrail'); const r = m.getBoundingClientRect(); return getComputedStyle(m).display !== 'none' && r.width > 0 && getComputedStyle(m, '::before').height === '4px'; })()"),
    ).toBe(true);
  });

  it('rolando até o fim, todo recurso é da mesma origem, a única API é /api/session e não sobra espaço depois do rodapé', { timeout: 180000 }, async () => {
    await viewport(1440, 900);
    await openLanding('/');
    await scrollToEnd();
    const resources = await evalJs<string[]>("performance.getEntriesByType('resource').map((e) => e.name)");
    expect(resources.length).toBeGreaterThan(0);
    const origin = await evalJs<string>('location.origin');
    expect(resources.filter((n) => new URL(n).origin !== origin)).toEqual([]);
    expect(resources.filter((n) => new URL(n).pathname.startsWith('/api/') && new URL(n).pathname !== '/api/session')).toEqual([]);
    expect(await evalJs<number>('Math.round(scrollY + innerHeight - document.documentElement.scrollHeight)')).toBeGreaterThanOrEqual(-2);
    expect(
      await evalJs<number>("(() => { const s = document.getElementById('entrar'); return Math.round(document.documentElement.scrollHeight - (s.offsetTop + s.offsetHeight)); })()"),
    ).toBeLessThanOrEqual(2);
  });

  it('a folha e a classe da landing só valem na landing, inclusive depois do login sem reload', { timeout: 120000 }, async () => {
    await viewport(1440, 900);
    await openLanding('/');
    expect(await enabledSheetsWith('html.sc-landing', true)).toBe(1);
    expect(await evalJs<boolean>("document.documentElement.classList.contains('sc-landing')")).toBe(true);
    await evalJs("document.querySelector('[data-open-login=\"hero\"]').click()");
    await wait('#login-matricula');
    await fill('#login-matricula', TEST_USER.username);
    await fill('#login-password', TEST_USER.password);
    await evalJs("document.querySelector('#login-form button[type=\"submit\"]').click()");
    await wait('[data-sync-pill]');
    // A navegação até o detalhe é pelo cliente: as folhas da landing e do login continuam no documento.
    await evalJs("document.querySelector('a[href=\"/app/cadeiras\"]').click()");
    await wait('[data-course-card="m101"]');
    await evalJs("document.querySelector('[data-course-card=\"m101\"]').click()");
    await wait('[data-section="tarefas"] h2');
    expect(await enabledSheetsWith('sc-landing', false)).toBe(0);
    expect(await evalJs<string>('document.documentElement.className')).not.toMatch(/\bsc-(landing|ready)\b/);
    expect(await evalJs<string>("document.documentElement.style.getPropertyValue('--sz')")).toBe('');
    expect(await evalJs<number>('window.ScrollCraft.instances.length')).toBe(0);
    expect(await evalJs<string>("getComputedStyle(document.querySelector('[data-section=\"tarefas\"] h2')).fontSize")).toBe('16px');
  });

  it('o tema do app não muda a landing', async () => {
    await viewport(1440, 900);
    const read = () =>
      evalJs<string[]>(`(() => {
        const c = (sel, p) => getComputedStyle(document.querySelector(sel))[p];
        const num = [...document.querySelectorAll('.num')].find((e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden');
        return [c('#abertura .side.com', 'backgroundColor'), c('#abertura .side.sem', 'backgroundColor'), c('.hero-h1', 'color'), getComputedStyle(num).color];
      })()`);
    await theme('light');
    await openLanding('/');
    const light = await read();
    await theme('dark');
    await reload();
    await wait('[data-landing]');
    expect(await evalJs<boolean>("document.documentElement.classList.contains('dark')")).toBe(true);
    expect(await read()).toEqual(light);
    await theme('light');
  });

  it('screenshots no topo e em cada ato em 1863, 1440 e 390 px, e axe em 1440 e 390', { timeout: 600000 }, async () => {
    await theme('light');
    for (const [w, h] of [
      [1863, 925],
      [1440, 900],
      [390, 844],
    ] as const) {
      const phone = w <= 860;
      await viewport(w, h);
      await openLanding('/?bg=off');
      await sleep(2000);
      await shotTo(`landing-${w}-topo.png`);
      if (w !== 1863) await axe({ skipContrast: true });
      for (const id of ACTS) {
        await jump(await actY(id, phone));
        await sleep(2000);
        await shotTo(`landing-${w}-${id}.png`);
      }
    }
  });
  it('movimento reduzido no celular: todo cue e reveal fica visível depois de rolar até o fim', { timeout: 180000 }, async () => {
    await viewport(390, 844);
    await reducedMotion();
    await openLanding('/');
    await scrollToEnd();
    const hidden = await evalJs<string[]>(
      "[...document.querySelectorAll('[data-sc-cue], [data-sc-reveal]')].filter((e) => getComputedStyle(e).opacity !== '1').map((e) => e.outerHTML.slice(0, 80))",
    );
    expect(hidden).toEqual([]);
    await theme('light');
  });

  it('movimento reduzido no desktop: nenhum cue se desloca em nenhum passo da rolagem', { timeout: 180000 }, async () => {
    await viewport(1440, 900);
    await reducedMotion();
    await openLanding('/');
    await scrollToEnd(async () => {
      const moved = await evalJs<string[]>(
        "[...document.querySelectorAll('[data-sc-cue]')].filter((e) => e.style.transform !== '' && e.style.transform !== 'none').map((e) => e.style.transform)",
      );
      expect(moved).toEqual([]);
    });
    await theme('light');
  });
});
