// Termos de uso (design §12.2 e §17.2 da change add-multi-user-sessions), sempre com TEST_USER.
import { TERMS_TEXT, TERMS_VERSION } from '@faculdoug/core';
import { describe, expect, it } from 'vitest';
import { ab, axe, click, count, evalJs, fill, open, text, viewport, wait } from './support/ab';
import { apiFetch, logoutViaApi, TEST_USER } from './support/fixture';
import { setTermsVersion } from './support/registry';

const pathname = () => evalJs<string>('location.pathname');

describe('termos de uso', () => {
  it('matrícula nova pela tela: o diálogo, "Aceitar e entrar" só com a caixa marcada, e depois /app', async () => {
    await viewport(1440, 900);
    expect((await logoutViaApi()).status).toBe(204);
    await open('/login');
    await wait('#login-matricula');
    await fill('#login-matricula', TEST_USER.username);
    await fill('#login-password', TEST_USER.password);
    await click('#login-form button[type="submit"]');
    await wait('[data-terms-dialog]');
    expect(await text('[data-terms-text]')).toContain(TERMS_TEXT[0]!.body);
    expect(await evalJs<boolean>("document.querySelector('[data-terms-submit]').disabled")).toBe(true);
    await axe({ include: '[data-terms-dialog]' });
    await click('[data-terms-accept]');
    expect(await evalJs<boolean>("document.querySelector('[data-terms-submit]').disabled")).toBe(false);
    await click('[data-terms-submit]');
    await wait('[data-sync-pill]');
    expect(await pathname()).toBe('/app');
  });

  it('/termos sem sessão mostra o texto', async () => {
    await viewport(1440, 900);
    await ab(['cookies', 'clear']);
    await open('/termos');
    await wait('[data-terms-page]');
    expect(await text('[data-terms-page]')).toContain(TERMS_TEXT[0]!.body);
    expect(await count('[data-terms-page-accept]')).toBe(0);
  });

  it('termos desatualizados levam a /termos, e "Recusar e apagar meus dados" apaga a conta e leva a /login', async () => {
    await viewport(1440, 900);
    await setTermsVersion(TEST_USER.username, '0');
    expect(TERMS_VERSION).not.toBe('0');
    await open('/app');
    await wait('[data-terms-decline]');
    expect(await pathname()).toBe('/termos');
    expect(await evalJs<boolean>("document.querySelector('[data-terms-page-accept]').disabled")).toBe(true);
    await click('[data-terms-decline]');
    await wait('[data-confirm-sign-out]');
    await click('[data-confirm-sign-out]');
    await wait('#login-matricula');
    expect(await pathname()).toBe('/login');
    const session = (await (await apiFetch('/api/session')).json()) as { authenticated: boolean };
    expect(session.authenticated).toBe(false);
  });
});
