// Área do admin (design §12.4 e §17.2 da change add-multi-user-sessions). O estado do servidor vem do antigo
// server-status.spec.ts (change add-server-status, design §10), sem a linha de backup: o global-setup cria um
// state.json `ok`, e o E2E não roda sob systemd (sem a linha de reinícios).
import { totpCode } from '../../server/src/admin/totp';
import { describe, expect, it } from 'vitest';
import { ab, APP_URL, axe, click, count, evalJs, fill, open, shot, text, theme, viewport, wait } from './support/ab';
import { adminCookie, adminFetch, E2E_ADMIN } from './support/admin';
import { MOCK_CLIENT_JSON, TEST_USER } from './support/fixture';

const SERVER = '[data-admin-section="server"]';
const row = (key: string) => `${SERVER} [data-server-row="${key}"]`;

/** O navegador entra com o cookie de admin do global-setup. */
async function openAdmin(): Promise<void> {
  await ab(['cookies', 'set', 'faculdoug_admin', adminCookie(), '--url', APP_URL, '--httpOnly']);
  await open('/admin');
  await wait('[data-admin-students]');
}

describe('área do admin', () => {
  it('login com usuário, senha e código; "Sair" volta ao formulário', async () => {
    await viewport(1440, 900);
    await theme('light');
    await ab(['cookies', 'clear']);
    await open('/admin');
    await wait('[data-admin-login]');
    expect(await evalJs<string>("document.querySelector('[data-admin-code]').getAttribute('inputmode')")).toBe('numeric');
    await axe({ include: '[data-admin-login]' });

    await fill('[data-admin-username]', E2E_ADMIN.username);
    await fill('[data-admin-password]', 'senha-errada');
    await fill('[data-admin-code]', '000000');
    await click('[data-admin-submit]');
    await wait('[data-admin-error]');
    expect(await text('[data-admin-error]')).toBe('Usuário, senha ou código incorretos.');

    // O passo atual pode já ter sido usado pelo global-setup: espera o próximo.
    await new Promise((r) => setTimeout(r, 30_000 - (Date.now() % 30_000) + 200));
    await fill('[data-admin-password]', E2E_ADMIN.password);
    await fill('[data-admin-code]', totpCode(E2E_ADMIN.totpSecret, Date.now()));
    await click('[data-admin-submit]');
    await wait('[data-admin-students]');
    await click('[data-admin-logout]');
    await wait('[data-admin-login]');
    expect(await count('[data-admin-students]')).toBe(0);
  }, 90_000);

  it('tabela com o aluno de teste, sem nenhum dado dele além da matrícula e das datas', async () => {
    await viewport(1440, 900);
    await openAdmin();
    expect(await count('[data-admin-student]')).toBe(1);
    const cells = await evalJs<string[]>("[...document.querySelectorAll('[data-admin-student] td')].map((td) => td.textContent.trim())");
    expect(cells[0]).toBe(TEST_USER.username);
    expect(cells[1]).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    expect(cells[2]).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
  });

  it('estado do servidor: a API responde enabled: true sem backup e sem reinícios', async () => {
    const res = await adminFetch('/api/admin/server/status');
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ enabled: true, deploy: { state: 'ok' }, app: null });
    expect('backup' in body).toBe(false);
  });

  it('seção Servidor: atualização, carga, RAM e disco, sem reinícios, e a lista de avisos', async () => {
    await viewport(1440, 900);
    await theme('light');
    await openAdmin();
    await wait(row('deploy'));
    expect(await text(`${SERVER} h2`)).toBe('Servidor');
    expect(await text(`${row('deploy')} dd`)).toBe('Em dia');
    expect(await text(`${row('cpu')} dd`)).toMatch(/^\d{1,3}% de \d+ núcleos?$/);
    expect(await text(`${row('ram')} dd`)).toMatch(/^[\d,]+ (?:bytes|KB|MB|GB) de [\d,]+ (?:KB|MB|GB)$/);
    expect(await text(`${row('disk')} dd`)).toMatch(/^[\d,]+ (?:bytes|KB|MB|GB) de [\d,]+ (?:KB|MB|GB)$/);
    expect(await count(row('restarts'))).toBe(0);
    expect(await count(`${SERVER} [data-server-row]`)).toBe(4);
    expect(await count(`${SERVER} [data-admin-alerts]`)).toBe(1);
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await openAdmin();
      await wait(row('deploy'));
      await axe({ include: SERVER });
      await shot(`admin-servidor-${t}.png`);
    }
    await theme('light');
  });

  it('envio do JSON do cliente Web: inválido mostra o erro; válido muda o estado para present', async () => {
    await viewport(1440, 900);
    await openAdmin();
    await wait('[data-admin-google-state]');
    await expect.poll(() => text('[data-admin-google-state]')).toBe('missing');
    await fill('[data-admin-google-json]', JSON.stringify({ installed: { client_id: 'x.apps.googleusercontent.com', client_secret: 'y' } }));
    await click('[data-admin-google-save]');
    await expect.poll(() => text('[data-admin-google-state]')).toBe('missing');
    await wait('section[aria-labelledby="sec-admin-google"] [role="alert"]');
    expect(await text('section[aria-labelledby="sec-admin-google"] [role="alert"]')).toBe('JSON do cliente Web inválido.');
    await fill('[data-admin-google-json]', MOCK_CLIENT_JSON);
    await click('[data-admin-google-save]');
    await expect.poll(() => text('[data-admin-google-state]')).toBe('present');
    await click('[data-admin-google-remove]');
    await expect.poll(() => text('[data-admin-google-state]')).toBe('missing');
  });

  it('exclusão pede a matrícula digitada e apaga a conta', async () => {
    await viewport(1440, 900);
    await openAdmin();
    await click('[data-admin-delete]');
    await wait('[data-admin-delete-confirm-input]');
    expect(await evalJs<boolean>("document.querySelector('[data-admin-delete-confirm]').disabled")).toBe(true);
    await fill('[data-admin-delete-confirm-input]', '0000000009');
    expect(await evalJs<boolean>("document.querySelector('[data-admin-delete-confirm]').disabled")).toBe(true);
    await fill('[data-admin-delete-confirm-input]', TEST_USER.username);
    expect(await evalJs<boolean>("document.querySelector('[data-admin-delete-confirm]').disabled")).toBe(false);
    await click('[data-admin-delete-confirm]');
    await expect.poll(() => count('[data-admin-student]')).toBe(0);
    const students = (await (await adminFetch('/api/admin/students')).json()) as unknown[];
    expect(students).toHaveLength(0);
  });
});
