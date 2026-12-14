// Change harden-public-surface, design §8.4: cabeçalhos, CSP da página, robots.txt e prévia de link contra o app do
// E2E (dist real, FACULDOUG_PUBLIC_ORIGIN=https://faculdoug.exemplo.ts.net, acesso por 127.0.0.1).
import { describe, expect, it } from 'vitest';
import { appPageCsp, DEFAULT_CSP, inlineScriptHashes } from '../../server/src/public-headers';
import { APP_URL, click, cspViolations, evalJs, open, reload, viewport, wait, watchCsp } from './support/ab';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('superfície pública', () => {
  it('cabeçalhos da página, robots.txt, og-image e API', async () => {
    // 1. Página do app.
    const page = await fetch(`${APP_URL}/`);
    expect(page.status).toBe(200);
    const body = await page.text();
    expect(inlineScriptHashes(body)).toHaveLength(2);
    expect(page.headers.get('content-security-policy')).toBe(appPageCsp(body));
    expect(page.headers.get('x-frame-options')).toBe('DENY');
    expect(page.headers.get('permissions-policy')).toBe('camera=(), microphone=(self), geolocation=()');
    expect(page.headers.has('strict-transport-security')).toBe(false);
    expect(body).toContain('<meta property="og:image" content="https://faculdoug.exemplo.ts.net/og-image.png" />');

    // 2. robots.txt.
    const robots = await fetch(`${APP_URL}/robots.txt`);
    expect(robots.status).toBe(200);
    expect(robots.headers.get('content-type')).toMatch(/^text\/plain/);
    expect((await robots.text()).replace(/\r\n/g, '\n')).toBe(
      'User-agent: *\nAllow: /apple-touch-icon.png\nDisallow: /app\nDisallow: /api\nDisallow: /admin\nDisallow: /login\n',
    );
    expect(robots.headers.get('content-security-policy')).toBe(DEFAULT_CSP);

    // 3. Imagem de prévia.
    const image = await fetch(`${APP_URL}/og-image.png`);
    expect(image.status).toBe(200);
    expect(image.headers.get('content-type')).toBe('image/png');

    // 4. API.
    const health = await fetch(`${APP_URL}/api/health`, { headers: { 'X-Faculdoug': '1' } });
    expect(health.headers.get('content-security-policy')).toBe(DEFAULT_CSP);
    expect(health.headers.get('cache-control')).toBe('no-store');
    expect(await health.json()).not.toHaveProperty('version');

    // 5. Manifest do Vite e arquivo ausente em /assets/ (change harden-pentest-findings, design §6).
    expect((await fetch(`${APP_URL}/.vite/manifest.json`)).status).toBe(404);
    expect((await fetch(`${APP_URL}/assets/nao-existe.js`)).status).toBe(404);
  });

  it('o app roda sob a CSP: script do tema, desktop, celular e diálogo', async () => {
    // 5. A ausência de violação é conferida pelo afterEach global (fixture.ts).
    await viewport(1440, 900);
    await open('/app');
    await wait('[data-shell-sidebar]');
    expect(await evalJs('typeof window.__themeAtFirstPaint')).toBe('string');
    await viewport(390, 844);
    await reload();
    await wait('[data-shell-bottom-nav]');
    await click('[data-shell-bottom-nav] button[data-bottom-item]');
    await wait('[role="dialog"] [data-more-item="horas"]');
    await sleep(500);
  });

  it('a landing roda sob a CSP, com fontes, WebGL e animações', async () => {
    // 6. /sobre, porque com a sessão da fixture o RootGate manda / para /app; a página e a CSP são as mesmas.
    await viewport(1440, 900);
    await open('/sobre');
    await wait('[data-landing]');
    await evalJs('document.fonts.ready.then(() => true)');
    await sleep(1000);
  });

  it('o detector acusa uma violação provocada', async () => {
    // 7. Imagem de origem que img-src não libera.
    await viewport(1440, 900);
    await open('/app');
    await wait('[data-shell-sidebar]');
    await evalJs("(() => { const i = new Image(); i.src = 'http://exemplo.invalid/pixel.png'; document.body.append(i); return true; })()");
    await sleep(500);
    const violations = await cspViolations();
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('img-src');
    await watchCsp();
  });
});
