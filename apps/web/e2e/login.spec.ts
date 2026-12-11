// F5.5: login no modal da landing e em /login (design.md §13.4 item 8; mensagens de §8.5).
import { describe, expect, it } from 'vitest';
import { axe, click, count, evalJs, fill, open, press, reducedMotion, reload, shot, text, theme, viewport, wait } from './support/ab';
import { apiFetch, signOutViaApi, mockScenario, TEST_USER } from './support/fixture';

const pathname = () => evalJs<string>('location.pathname');

async function openModalLoggedOut() {
  // 401: a sessão já tinha saído (segunda chamada no mesmo teste).
  expect([204, 401]).toContain((await signOutViaApi()).status);
  await open('/');
  await wait('[data-open-login]');
  await click('[data-open-login]');
  await wait('#login-matricula');
}

describe('login no modal da landing', () => {
  it('"Entrar no sistema" abre o modal, e o login válido leva a /app', async () => {
    await viewport(1440, 900);
    await theme('light');
    await openModalLoggedOut();
    expect(await count('[role="dialog"] [data-login-panel]')).toBe(1);
    expect(await evalJs<string>("document.querySelector('#login-matricula').getAttribute('inputmode')")).toBe('numeric');
    expect(await evalJs<string>("document.querySelector('#login-matricula').getAttribute('autocomplete')")).toBe('username');
    expect(await text('label[for="login-matricula"]')).toBe('Matrícula');
    await fill('#login-matricula', TEST_USER.username);
    await fill('#login-password', TEST_USER.password);
    await click('#login-form button[type="submit"]');
    await wait('[data-sync-pill]');
    expect(await pathname()).toBe('/app');
  });

  it('401 mostra "Matrícula ou senha incorretas." e mantém a matrícula', async () => {
    await viewport(1440, 900);
    await openModalLoggedOut();
    await fill('#login-matricula', TEST_USER.username);
    await fill('#login-password', 'senha-errada');
    await click('#login-form button[type="submit"]');
    await wait('[data-login-error]');
    expect(await text('[data-login-error]')).toBe('Matrícula ou senha incorretas.');
    expect(await evalJs<string>("document.querySelector('#login-matricula').value")).toBe(TEST_USER.username);
    expect(await pathname()).toBe('/');
  });

  it('a nota da senha fica abaixo do botão e o botão de senha alterna o tipo do campo', async () => {
    await viewport(1440, 900);
    await openModalLoggedOut();
    expect(await text('[data-login-panel]')).toContain('Sua senha não é guardada: ela só é usada agora, para entrar no Moodle e no GURI.');
    await fill('#login-password', 'x');
    await click('#toggle-password-btn');
    expect(await evalJs<string>("document.querySelector('#login-password').type")).toBe('text');
  });

  it('Escape e o botão de fechar fecham o modal', async () => {
    await viewport(1440, 900);
    await openModalLoggedOut();
    await press('Escape');
    await wait(300);
    expect(await count('[data-login-panel]')).toBe(0);
    await click('[data-open-login]');
    await wait('#login-matricula');
    await click('#close-login-modal');
    await wait(300);
    expect(await count('[data-login-panel]')).toBe(0);
  });

  it('o CSS da landing não muda /app depois do login pelo modal (navegação sem reload)', async () => {
    await viewport(1440, 900);
    await openModalLoggedOut();
    await fill('#login-matricula', TEST_USER.username);
    await fill('#login-password', TEST_USER.password);
    await click('#login-form button[type="submit"]');
    await wait('[data-sync-pill]');
    // A navegação até o detalhe é pelo cliente: a folha da landing continua no documento.
    await evalJs("document.querySelector('a[href=\"/app/cadeiras\"]').click()");
    await wait('[data-course-card="m101"]');
    await click('[data-course-card="m101"]');
    // O Detalhe da F5.8 (cadeira_detalhe.html) tem o título "Tarefas" em text-[16px] font-semibold.
    await wait('[data-section="tarefas"] h2');
    expect(await evalJs<string>("getComputedStyle(document.querySelector('[data-section=\"tarefas\"] h2')).fontSize")).toBe('16px');
    expect(await evalJs<boolean>("[...document.styleSheets].some(s => { try { return [...s.cssRules].some(r => r.selectorText === '.landing-root') && !s.disabled; } catch { return false; } })")).toBe(false);
  });

  it('screenshots do modal nos dois temas, em 1440 e 390 px, e axe', async () => {
    for (const [w, h, suffix] of [
      [1440, 900, ''],
      [390, 844, '-390'],
    ] as const) {
      await viewport(w, h);
      await theme('light');
      await openModalLoggedOut();
      await wait(1200);
      for (const t of ['light', 'dark'] as const) {
        // Sem reload: o snap() recarregaria e fecharia o modal.
        await theme(t);
        await wait(600);
        await shot(`login-modal${suffix}-${t}.png`);
        await axe({ skipContrast: true });
      }
    }
    await theme('light');
  });
});

describe('limite de tentativas (design §17.2 da change add-multi-user-sessions)', () => {
  it('depois de 5 senhas erradas para uma matrícula, o painel mostra a mensagem do 429', async () => {
    await viewport(1440, 900);
    // 0000000002 não é TEST_USER nem TEST_STUDENT_2 e não tem conta no mock.
    const WRONG = { username: '0000000002', password: 'errada' };
    for (let i = 0; i < 5; i++) {
      const res = await apiFetch('/api/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...WRONG, acceptTerms: '1' }),
      });
      expect(res.status).toBe(401);
    }
    await openModalLoggedOut();
    await fill('#login-matricula', WRONG.username);
    await fill('#login-password', WRONG.password);
    await click('#login-form button[type="submit"]');
    // Matrícula nova: o diálogo dos termos pode vir antes do 429.
    await expect
      .poll(() => evalJs<number>("document.querySelectorAll('[data-terms-dialog], [data-login-error]').length"), { timeout: 15000 })
      .toBeGreaterThan(0);
    if ((await count('[data-terms-dialog]')) > 0) {
      await click('[data-terms-accept]');
      await click('[data-terms-submit]');
    }
    await wait('[data-login-error]');
    expect(await text('[data-login-error]')).toBe('Muitas tentativas. Espere 15 minutos e tente de novo.');
  });
});

describe('/login em página cheia', () => {
  it('visitante vê o mesmo painel; login válido leva a /app', async () => {
    await viewport(1440, 900);
    expect((await signOutViaApi()).status).toBe(204);
    await open('/login');
    await wait('#login-matricula');
    expect(await count('[data-login-page] [data-login-panel]')).toBe(1);
    await fill('#login-matricula', TEST_USER.username);
    await fill('#login-password', TEST_USER.password);
    await click('#login-form button[type="submit"]');
    await wait('[data-sync-pill]');
    expect(await pathname()).toBe('/app');
  });

  it('usuário autenticado em /login é redirecionado para /app', async () => {
    await viewport(1440, 900);
    await open('/login');
    await wait('[data-sync-pill]');
    expect(await pathname()).toBe('/app');
  });

  it('/login?reauth=1 mostra o formulário com a matrícula preenchida', async () => {
    await viewport(1440, 900);
    await open('/login?reauth=1');
    await wait('#login-matricula');
    await wait(300);
    expect(await pathname()).toBe('/login');
    expect(await evalJs<string>("document.querySelector('#login-matricula').value")).toBe(TEST_USER.username);
  });

  it('com reducedMotion(), as palavras do painel aparecem sem animação', async () => {
    await viewport(1440, 900);
    await reducedMotion();
    expect((await signOutViaApi()).status).toBe(204);
    await open('/login');
    await wait('#login-matricula');
    const anim = await evalJs<string[]>(
      "[...document.querySelectorAll('.login-ribbon-word, .silk-ribbon')].map(e => getComputedStyle(e).animationName)",
    );
    expect(anim.length).toBeGreaterThan(0);
    expect(new Set(anim)).toEqual(new Set(['none']));
    await theme('light');
  });

  it('login com o GURI fora mostra o aviso e Continuar leva a /app', async () => {
    await viewport(1440, 900);
    expect((await signOutViaApi()).status).toBe(204);
    await mockScenario('guri-down');
    await open('/login');
    await wait('#login-matricula');
    await fill('#login-matricula', TEST_USER.username);
    await fill('#login-password', TEST_USER.password);
    await click('#login-form button[type="submit"]');
    await wait('[data-login-partial]');
    expect(await text('[data-login-partial-text]')).toContain('Entrei no Moodle, mas o GURI não respondeu.');
    await click('[data-login-continue]');
    await wait('[data-sync-pill]');
    expect(await pathname()).toBe('/app');
    await wait('[data-shell-banner="expired-guri"]');
  });

  it('login com o Moodle fora mostra o aviso', async () => {
    await viewport(1440, 900);
    expect((await signOutViaApi()).status).toBe(204);
    await mockScenario('moodle-down');
    await open('/login');
    await wait('#login-matricula');
    await fill('#login-matricula', TEST_USER.username);
    await fill('#login-password', TEST_USER.password);
    await click('#login-form button[type="submit"]');
    await wait('[data-login-partial]');
    expect(await text('[data-login-partial-text]')).toContain('Entrei no GURI, mas o Moodle não respondeu.');
    await click('[data-login-continue]');
    await wait('[data-sync-pill]');
    expect(await pathname()).toBe('/app');
    await wait('[data-shell-banner="expired-moodle"]');
  });

  it('screenshots de /login nos dois temas, em 1440 e 390 px, e axe', async () => {
    expect((await signOutViaApi()).status).toBe(204);
    for (const [w, h, suffix] of [
      [1440, 900, ''],
      [390, 844, '-390'],
    ] as const) {
      await viewport(w, h);
      for (const t of ['light', 'dark'] as const) {
        await theme(t);
        await open('/login');
        await reload();
        await wait('#login-matricula');
        await wait(1200);
        await shot(`login${suffix}-${t}.png`);
        await axe({ skipContrast: true });
      }
    }
    await theme('light');
  });
});
