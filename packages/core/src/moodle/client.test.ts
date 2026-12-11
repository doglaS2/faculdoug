import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../mock-unipampa/src/server';
import { AuthError, MoodleAjaxError, SessionExpired } from '../errors';
import { createFetchHttpClient } from '../http/fetch-client';
import type { HttpClient, HttpResponse } from '../http/types';
import { MoodleClient } from './client';

let mock: RunningMock;
const control = createFetchHttpClient({ userAgent: 'test' });

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await control.send({ method: 'POST', url: `${mock.url}/__reset` });
});

const scenario = (name: string) =>
  control.send({
    method: 'POST',
    url: `${mock.url}/__scenario`,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });

const client = () => new MoodleClient({ baseUrl: `${mock.url}/moodle`, http: createFetchHttpClient({ userAgent: 'test' }) });
const COURSES = 'core_course_get_enrolled_courses_by_timeline_classification';
const coursesArgs = { classification: 'all', limit: 0, offset: 0, sort: 'fullname' };

describe('MoodleClient (contra o mock)', () => {
  it('login válido expõe sesskey e userId', async () => {
    const m = client();
    const s = await m.login('0000000000', 'senha-teste');
    expect(s.sesskey).toMatch(/^[0-9a-f]{10}$/);
    expect(s.userId).toBe(2);
    expect(m.currentSession).toEqual(s);
    const data = await m.ajax<{ courses: unknown[] }>(COURSES, coursesArgs);
    expect(data.courses).toHaveLength(10);
  });

  it('senha errada lança invalid_credentials', async () => {
    const err = await client()
      .login('0000000000', 'errada')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AuthError);
    expect((err as AuthError).code).toBe('invalid_credentials');
  });

  it('cenário invalid-credentials lança invalid_credentials', async () => {
    await scenario('invalid-credentials');
    await expect(client().login('0000000000', 'senha-teste')).rejects.toMatchObject({ code: 'invalid_credentials' });
  });

  it('página pós-login inesperada gera login_unexpected, e não invalid_credentials', async () => {
    await scenario('login-unexpected');
    await expect(client().login('0000000000', 'senha-teste')).rejects.toMatchObject({ code: 'login_unexpected' });
  });

  it('expired-session: servicerequireslogin leva a um re-login e a repetição tem sucesso', async () => {
    const m = client();
    await m.login('0000000000', 'senha-teste');
    await scenario('expired-session');
    const before = mock.state.counters.moodleLoginPosts;
    const data = await m.withSession(() => m.ajax<{ courses: unknown[] }>(COURSES, coursesArgs));
    expect(data.courses).toHaveLength(10);
    expect(mock.state.counters.moodleLoginPosts - before).toBe(1);
  });

  it('erro AJAX que não é de sessão vira MoodleAjaxError', async () => {
    const m = client();
    await m.login('0000000000', 'senha-teste');
    const err = await m.ajax('core_course_get_contents', {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MoodleAjaxError);
    expect((err as MoodleAjaxError).errorcode).toBe('servicenotavailable');
  });

  it('page lê HTML autenticado e acusa sessão perdida', async () => {
    const m = client();
    await m.login('0000000000', 'senha-teste');
    expect((await m.page('/user/profile.php')).text()).toContain('ALUNO TESTE');
    await scenario('expired-session');
    await expect(m.page('/user/profile.php')).rejects.toBeInstanceOf(SessionExpired);
  });

  it('sem sessão, ajax e page lançam SessionExpired e withSession sem credencial repassa', async () => {
    const m = client();
    await expect(m.ajax(COURSES, {})).rejects.toBeInstanceOf(SessionExpired);
    await expect(m.page('/')).rejects.toBeInstanceOf(SessionExpired);
    await expect(m.withSession(() => m.ajax(COURSES, {}))).rejects.toBeInstanceOf(SessionExpired);
  });
});

function fakeHttp(responder: (n: number) => string, finalUrl = 'https://m.test/moodle/'): HttpClient {
  let n = 0;
  return {
    send: async (req) => {
      n++;
      const body = responder(n);
      const res: HttpResponse = {
        status: 200,
        url: req.method === 'POST' && req.url.endsWith('/login/index.php') ? finalUrl : req.url,
        headers: {},
        bytes: new TextEncoder().encode(body),
        text: () => body,
      };
      return res;
    },
    clearCookies: async () => {},
    exportCookies: async () => '{}',
    importCookies: async () => {},
  };
}

describe('MoodleClient (unidade)', () => {
  const loginPages = (n: number) =>
    n === 1 ? '<input type="hidden" name="logintoken" value="t">' : '<script>M.cfg = {"sesskey":"abc","userId":7};</script>';

  it('resposta AJAX que não é JSON vira SessionExpired', async () => {
    const m = new MoodleClient({
      baseUrl: 'https://m.test/moodle',
      http: fakeHttp((n) => (n <= 2 ? loginPages(n) : '<html>login</html>')),
    });
    await m.login('u', 'p');
    await expect(m.ajax('x', {})).rejects.toBeInstanceOf(SessionExpired);
  });

  it('withSession repete uma vez só: a segunda SessionExpired chega ao chamador', async () => {
    const m = new MoodleClient({
      baseUrl: 'https://m.test/moodle',
      http: fakeHttp((n) => (n % 3 === 0 ? '[{"error":true,"exception":{"errorcode":"invalidsesskey"}}]' : loginPages(((n - 1) % 3) + 1))),
    });
    await m.login('u', 'p');
    let calls = 0;
    await expect(
      m.withSession(() => {
        calls++;
        return m.ajax('x', {});
      }),
    ).rejects.toBeInstanceOf(SessionExpired);
    expect(calls).toBe(2);
  });

  it('usa data-userid quando M.cfg não tem userId', async () => {
    const m = new MoodleClient({
      baseUrl: 'https://m.test/moodle/',
      http: fakeHttp((n) => (n === 1 ? '<input type="hidden" name="logintoken" value="t">' : '"sesskey":"k" <span data-userid="42">')),
    });
    expect(await m.login('u', 'p')).toEqual({ sesskey: 'k', userId: 42 });
    expect(m.url('x')).toBe('https://m.test/moodle/x');
  });

  it('alert-danger na página de login vira invalid_credentials; sem logintoken vira login_unexpected', async () => {
    const bad = new MoodleClient({
      baseUrl: 'https://m.test/moodle',
      http: fakeHttp(
        (n) => (n === 1 ? '<input type="hidden" name="logintoken" value="t">' : '<div class="alert alert-danger">x</div>'),
        'https://m.test/moodle/login/index.php',
      ),
    });
    await expect(bad.login('u', 'p')).rejects.toMatchObject({ code: 'invalid_credentials' });
    const noToken = new MoodleClient({ baseUrl: 'https://m.test/moodle', http: fakeHttp(() => '<html></html>') });
    await expect(noToken.login('u', 'p')).rejects.toMatchObject({ code: 'login_unexpected' });
  });

  it('forget limpa sessão e credencial', async () => {
    const m = new MoodleClient({ baseUrl: 'https://m.test/moodle', http: fakeHttp(loginPages) });
    await m.login('u', 'p');
    m.forget();
    expect(m.currentSession).toBeNull();
    await expect(m.withSession(() => m.ajax('x', {}))).rejects.toBeInstanceOf(SessionExpired);
  });

  it('cria cliente HTTP próprio quando nenhum é passado', () => {
    const m = new MoodleClient();
    expect(m.baseUrl).toBe('https://moodle.unipampa.edu.br/moodle');
    expect(typeof m.http.send).toBe('function');
  });
});
