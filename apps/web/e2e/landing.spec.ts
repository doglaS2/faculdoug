// F5.5: landing em / e /sobre (design.md §8.1 e §13.4 item 7) e o vídeo da rolagem da AC5.2.
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { attr, axe, click, count, evalJs, open, phaseArtifactsDir, record, reducedMotion, reload, scrollTo, snap, text, theme, viewport, wait } from './support/ab';
import { signOutViaApi } from './support/fixture';

const pathname = () => evalJs<string>('location.pathname');

async function openLanding(path = '/') {
  expect((await signOutViaApi()).status).toBe(204);
  await open(path);
  await wait('[data-landing]');
}

describe('landing', () => {
  it('visitante em / vê a landing com o botão "Entrar no sistema"', async () => {
    await viewport(1440, 900);
    await theme('light');
    await openLanding('/');
    expect(await pathname()).toBe('/');
    expect(await text('[data-open-login]')).toContain('Entrar no sistema');
    expect(await attr('#hero-wordmark', 'aria-label')).toBe('FACULDOUG');
  });

  it('autenticado em / vai para /app', async () => {
    await viewport(1440, 900);
    await open('/');
    await wait('[data-sync-pill]');
    expect(await pathname()).toBe('/app');
  });

  it('/sobre sempre mostra a landing, com ou sem sessão', async () => {
    await viewport(1440, 900);
    await open('/sobre');
    await wait('[data-landing]');
    expect(await pathname()).toBe('/sobre');
    await openLanding('/sobre');
    expect(await pathname()).toBe('/sobre');
  });

  it('a prévia só mostra recursos do app: sem nota, "Já feitas", "A cursar" nem progresso do curso', async () => {
    await viewport(1440, 900);
    await openLanding('/');
    const preview = await text('[data-preview-frame]');
    for (const forbidden of [/\bNota\b/, /Já feitas/, /A cursar/, /Progresso/, /Buscar matéria/, /Grade Curricular/, /Horários da Semana/]) {
      expect(preview).not.toMatch(forbidden);
    }
    const cards = await evalJs<string[]>("[...document.querySelectorAll('[data-preview-card]')].map(e => e.getAttribute('data-preview-card'))");
    expect(cards).toEqual(['cadeiras', 'horas', 'prazos', 'calendario']);
    expect(await count('[data-dash-view]')).toBe(2);
    expect(preview).toContain('Bom dia, Ana');
  });

  it('o rodapé mostra o aviso de projeto não oficial e o comando git clone do repositório', async () => {
    await viewport(1440, 900);
    await openLanding('/');
    expect(await text('[data-disclaimer]')).toBe('Projeto independente de um aluno. Não é um sistema oficial da Unipampa.');
    expect(await text('#clone-cmd')).toBe('git clone https://github.com/doglaS2/faculdoug.git');
    expect(await attr('footer a[href^="https://github.com"]', 'href')).toBe('https://github.com/doglaS2/faculdoug');
  });

  it('o shader pausa sem animação com reducedMotion(): data-shader-speed="0"', async () => {
    await viewport(1440, 900);
    await reducedMotion();
    await openLanding('/');
    await wait(300);
    expect(await attr('#cloud-shader-canvas', 'data-shader-speed')).toBe('0');
    await theme('light');
    await reload();
    await wait('[data-landing]');
    expect(await attr('#cloud-shader-canvas', 'data-shader-speed')).toBe('1');
  });

  it('o botão de tema flutuante alterna o tema e grava a escolha', async () => {
    await viewport(1440, 900);
    await theme('light');
    await openLanding('/');
    await evalJs("localStorage.setItem('faculdoug-theme', 'light')");
    await reload();
    await wait('[data-landing]');
    await click('#theme-toggle');
    await wait(900);
    expect(await evalJs<boolean>("document.documentElement.classList.contains('dark')")).toBe(true);
    expect(await evalJs<string | null>("localStorage.getItem('faculdoug-theme')")).toBe('dark');
    await evalJs("localStorage.removeItem('faculdoug-theme')");
  });

  it('screenshots nos dois temas, em 1440 e 390 px, e axe', async () => {
    expect((await signOutViaApi()).status).toBe(204);
    for (const [w, h, name] of [
      [1440, 900, 'landing'],
      [390, 844, 'landing-390'],
    ] as const) {
      await viewport(w, h);
      await open('/');
      await wait('[data-landing]');
      await snap(name, { settleMs: 2500 });
      for (const t of ['light', 'dark'] as const) {
        await theme(t);
        await reload();
        await wait('[data-landing]');
        // As seções com "reveal" aparecem ao rolar; o axe roda com tudo visível.
        await evalJs("document.querySelectorAll('.reveal').forEach(e => e.classList.add('visible'))");
        await wait(800);
        await axe({ skipContrast: true });
      }
    }
    await theme('light');
  });

  it('AC5.2: vídeo da rolagem completa, em passos de 200 px do topo ao rodapé', { timeout: 300000 }, async () => {
    await viewport(1440, 900);
    await theme('light');
    await openLanding('/');
    await wait(2500);
    const maxScroll = () => evalJs<number>('document.documentElement.scrollHeight - innerHeight');
    const video = join(phaseArtifactsDir(), 'landing-scroll.webm');
    rmSync(video, { force: true }); // o agent-browser não sobrescreve
    let gap = Number.NaN;
    // O record do agent-browser grava numa página própria: tudo acontece dentro dele.
    await record(video, async () => {
      await wait('[data-landing]');
      await wait(2500);
      // Passos instantâneos de 200 px: sem o scroll-smooth do <html>, cada passo assenta antes do próximo.
      await evalJs("document.documentElement.classList.remove('scroll-smooth')");
      for (let y = 0; y < (await maxScroll()); y += 200) await scrollTo(y);
      await scrollTo(await maxScroll());
      await wait(1000);
      gap = await evalJs<number>('Math.round(scrollY + innerHeight - document.documentElement.scrollHeight)');
    });
    expect(gap).toBeGreaterThanOrEqual(-2);
  });
});
