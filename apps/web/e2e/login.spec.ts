import { describe, expect, it } from 'vitest';
import { axe, click, count, evalJs, fill, open, reducedMotion, reload, snap, text, theme, viewport, wait } from './support/ab';
import { logoutViaApi, TEST_USER } from './support/fixture';

const pathname = () => evalJs<string>('location.pathname');

async function openLoggedOut() {
  expect((await logoutViaApi()).status).toBe(204);
  await open('/login');
  await wait('#matricula');
}

describe('tela de login', () => {
  it('login válido leva a /app', async () => {
    await viewport(1440, 900);
    await theme('light');
    await openLoggedOut();
    await fill('#matricula', TEST_USER.username);
    await fill('#senha', TEST_USER.password);
    await click('button[type="submit"]');
    await wait('[data-sync-pill]');
    expect(await pathname()).toBe('/app');
  });

  it('login inválido mostra "Matrícula ou senha incorretas." e preserva a matrícula', async () => {
    await viewport(1440, 900);
    await openLoggedOut();
    await fill('#matricula', TEST_USER.username);
    await fill('#senha', 'senha-errada');
    await click('button[type="submit"]');
    await wait('[data-login-error]');
    expect(await text('[data-login-error]')).toBe('Matrícula ou senha incorretas.');
    expect(await evalJs<string>("document.querySelector('#matricula').value")).toBe(TEST_USER.username);
    expect(await pathname()).toBe('/login');
  });

  it('sem movimento reduzido, o título é dividido em caracteres', async () => {
    await viewport(1440, 900);
    await theme('light');
    await openLoggedOut();
    expect(await count('[data-split-char]')).toBeGreaterThan(0);
  });

  it('com reducedMotion(), nenhum elemento com data-split-char é criado e o shader fica parado', async () => {
    await viewport(1440, 900);
    await reducedMotion();
    await openLoggedOut();
    await wait(500);
    expect(await count('[data-split-char]')).toBe(0);
    expect(await evalJs<string[]>("[...document.querySelectorAll('[data-shader-speed]')].map(e => e.getAttribute('data-shader-speed'))")).toEqual(
      expect.arrayContaining(['0']),
    );
    await theme('light');
  });

  it('usuário autenticado em /login é redirecionado para /app', async () => {
    await viewport(1440, 900);
    await open('/login');
    await wait('[data-sync-pill]');
    expect(await pathname()).toBe('/app');
  });

  it('com ?reauth=1 a rota não redireciona e vem com a matrícula preenchida', async () => {
    await viewport(1440, 900);
    await open('/login?reauth=1');
    await wait('#matricula');
    await wait(300);
    expect(await pathname()).toBe('/login');
    expect(await evalJs<string>("document.querySelector('#matricula').value")).toBe(TEST_USER.username);
  });

  it('o botão de mostrar senha alterna o tipo do campo', async () => {
    await viewport(1440, 900);
    await openLoggedOut();
    await fill('#senha', 'x');
    await click('button[aria-label="Mostrar senha"]');
    expect(await evalJs<string>("document.querySelector('#senha').type")).toBe('text');
  });

  it('screenshots do login nos dois temas e axe sem violações serious ou critical', async () => {
    await viewport(1440, 900);
    await openLoggedOut();
    await snap('login', { settleMs: 2000 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait('#matricula');
      await axe();
    }
    await viewport(390, 844);
    await open('/login');
    await wait('#matricula');
    await snap('login-390', { settleMs: 2000 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait('#matricula');
      await axe();
    }
  });
});
