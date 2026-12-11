// Dois alunos no mesmo servidor (design §17.2 da change add-multi-user-sessions): o aluno B não vê a anotação do A.
import { describe, expect, it } from 'vitest';
import { ab, click, evalJs, fill, open, text, viewport, wait } from './support/ab';
import { apiFetch, captureBrowserCookie, TEST_STUDENT_2 } from './support/fixture';

const NOTE = 'Nota do aluno A';

describe('multiusuário', () => {
  it('o aluno B entra pela tela, aceita os termos e não vê a anotação do aluno A', async () => {
    await viewport(1440, 900);
    const created = await apiFetch('/api/notes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: NOTE, color: 'amarelo', x: 120, y: 120 }),
    });
    expect(created.status).toBe(200);
    await open('/app/anotacoes');
    await wait('[data-notes-page]');
    expect(await evalJs<string>('document.body.innerText')).toContain(NOTE);

    // O navegador fica sem cookie: o aluno B entra pela tela.
    await ab(['cookies', 'clear']);
    await open('/login');
    await wait('#login-matricula');
    await fill('#login-matricula', TEST_STUDENT_2.username);
    await fill('#login-password', TEST_STUDENT_2.password);
    await click('#login-form button[type="submit"]');
    await wait('[data-terms-dialog]');
    await click('[data-terms-accept]');
    await click('[data-terms-submit]');
    await wait('[data-sync-pill]');
    expect(await evalJs<string>('location.pathname')).toBe('/app');
    await captureBrowserCookie();

    await open('/app/anotacoes');
    await wait('[data-notes-page]');
    expect(await evalJs<string>('document.body.innerText')).not.toContain(NOTE);
    expect(((await (await apiFetch('/api/notes')).json()) as { text: string }[]).some((n) => n.text === NOTE)).toBe(false);

    await open('/app/configuracoes');
    await wait('[data-username]');
    expect(await text('[data-username]')).toBe(TEST_STUDENT_2.username);
  });
});
