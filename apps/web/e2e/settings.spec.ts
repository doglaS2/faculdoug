import { describe, expect, it } from 'vitest';
import { APP_URL, axe, click, count, evalJs, open, reload, snap, text, theme, viewport, wait } from './support/ab';
import { loginViaApi, apiFetch, TEST_USER } from './support/fixture';

describe('Configurações', () => {
  it('mostra tema, matrícula e a última sincronização', async () => {
    await viewport(1440, 900);
    await theme('light');
    await open('/app/configuracoes');
    await wait('[data-settings-section="conta"]');
    expect(await text('[data-username]')).toBe('0000000000');
    expect(await text('[data-last-sync]')).toMatch(/^\d{2}\/\d{2} às \d{2}:\d{2}$/);
  });

  it('"Sair" leva a /login e mantém os dados', async () => {
    await viewport(1440, 900);
    await open('/app/configuracoes');
    await wait('[data-sign-out-keep]');
    await click('[data-sign-out-keep]');
    await wait('#login-matricula');
    const res = await apiFetch('/api/session', { headers: { 'X-Faculdoug': '1' } });
    expect(((await res.json()) as { authenticated: boolean }).authenticated).toBe(false);
    expect((await loginViaApi()).status).toBe(200);
    await open('/app/cadeiras');
    await wait('[data-course-card="m101"]');
  });

  it('"Sair de todos os aparelhos" encerra as outras sessões', async () => {
    await viewport(1440, 900);
    // Segundo aparelho: login direto, sem mexer no cookie da fixture e do navegador.
    const other = await fetch(`${APP_URL}/api/session`, {
      method: 'POST',
      headers: { 'X-Faculdoug': '1', Origin: APP_URL, 'content-type': 'application/json' },
      body: JSON.stringify({ ...TEST_USER, acceptTerms: '1' }),
    });
    expect(other.status).toBe(200);
    const otherToken = other.headers
      .getSetCookie()
      .find((c) => c.startsWith('faculdoug_session='))!
      .split(';')[0]!
      .slice('faculdoug_session='.length);
    await open('/app/configuracoes');
    await wait('[data-sign-out-all]');
    await click('[data-sign-out-all]');
    await wait('#login-matricula');
    const courses = await fetch(`${APP_URL}/api/courses`, { headers: { 'X-Faculdoug': '1', cookie: `faculdoug_session=${otherToken}` } });
    expect(courses.status).toBe(401);
    const res = await apiFetch('/api/session', { headers: { 'X-Faculdoug': '1' } });
    expect(((await res.json()) as { authenticated: boolean }).authenticated).toBe(false);
    expect((await loginViaApi()).status).toBe(200);
    await open('/app/cadeiras');
    await wait('[data-course-card="m101"]');
  });

  it('"Sair e apagar dados" com confirmação leva a /login e a sessão deixa de existir', async () => {
    await viewport(1440, 900);
    await open('/app/configuracoes');
    await wait('[data-sign-out]');
    await click('[data-sign-out]');
    await wait('[data-confirm-sign-out]');
    expect(await text('[role="alertdialog"]')).toContain(
      'Isso apaga sua conta no faculdoug e tudo o que ele guardou: os dados copiados do GURI e do Moodle, suas anotações, links e a conexão com o Google. Nada muda no GURI, no Moodle ou no Google.',
    );
    await click('[data-confirm-sign-out]');
    await wait('#login-matricula');
    expect(await evalJs<string>('location.pathname')).toBe('/login');
    const res = await apiFetch('/api/session', { headers: { 'X-Faculdoug': '1' } });
    expect(((await res.json()) as { authenticated: boolean }).authenticated).toBe(false);
  });

  it('sem a seção Servidor (ela foi para a área do admin)', async () => {
    await open('/app/configuracoes');
    await wait('[data-settings-section="conta"]');
    expect(await count('[data-settings-section="server"], [data-server-row]')).toBe(0);
  });

  it('screenshots nos dois temas e axe', async () => {
    await viewport(1440, 900);
    await open('/app/configuracoes');
    await wait('[data-settings-section="conta"]');
    await snap('configuracoes', { settleMs: 800 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait('[data-settings-section="conta"]');
      await axe({ skipContrast: true });
    }
  });
});
