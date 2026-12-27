import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../mock-unipampa/src/server';
import { AuthError, MoodleAjaxError, MoodleCourseDenied, SessionExpired } from '../errors';
import { createFetchHttpClient } from '../http/fetch-client';
import { startTestServer } from '../http/test-server';
import { HttpTransportError, type HttpClient, type HttpResponse } from '../http/types';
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
  it('requestCount soma cada requisição lógica: login, restore, ajax, page (com redirect) e logout (add-task-board §4.3)', async () => {
    const m = client();
    expect(m.requestCount).toBe(0);
    await m.login('0000000000', 'senha-teste');
    expect(m.requestCount).toBe(2);
    await m.restore();
    expect(m.requestCount).toBe(3);
    await m.ajax(COURSES, coursesArgs);
    expect(m.requestCount).toBe(4);
    const before = (JSON.parse((await control.send({ method: 'GET', url: `${mock.url}/__state` })).text()) as { counters: { moodleRequests: number } }).counters.moodleRequests;
    await m.page('/mod/assign/index.php?id=104');
    expect(m.requestCount).toBe(5);
    const after = (JSON.parse((await control.send({ method: 'GET', url: `${mock.url}/__state` })).text()) as { counters: { moodleRequests: number } }).counters.moodleRequests;
    expect(after - before).toBe(2);
    await m.logout();
    expect(m.requestCount).toBe(6);
  });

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

  it('recentRequests guarda caminho, método AJAX, status e destino do redirect, sem query nem sesskey', async () => {
    const m = client();
    const s = await m.login('0000000000', 'senha-teste');
    await m.ajax(COURSES, coursesArgs);
    await scenario('expired-session');
    await expect(m.page('/user/profile.php?id=2')).rejects.toBeInstanceOf(SessionExpired);
    const trail = m.recentRequests;
    expect(trail.map((t) => [t.target, t.status, t.landed])).toEqual([
      ['/moodle/login/index.php', 200, null],
      ['/moodle/login/index.php', 200, '/moodle/'],
      [`/moodle/lib/ajax/service.php#${COURSES}`, 200, null],
      ['/moodle/user/profile.php', 200, '/moodle/login/index.php'],
    ]);
    expect(JSON.stringify(trail)).not.toContain(s.sesskey);
    expect(JSON.stringify(trail)).not.toContain('id=2');
    for (let i = 0; i < 6; i++) await m.restore().catch(() => undefined);
    expect(m.recentRequests).toHaveLength(6);
  });

  it('requireloginerror com courseid lança MoodleCourseDenied, guarda o errorcode no trail e não restaura', async () => {
    const m = client();
    await m.login('0000000000', 'senha-teste');
    mock.state.moodleDeniedCourses.add(101);
    const err = await m.withSession(() => m.ajax('core_courseformat_get_state', { courseid: 101 })).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MoodleCourseDenied);
    expect(err).toMatchObject({ courseId: 101, errorcode: 'requireloginerror' });
    expect(m.recentRequests.at(-1)).toMatchObject({ target: '/moodle/lib/ajax/service.php#core_courseformat_get_state', moodleError: 'requireloginerror' });
    expect(m.recentRequests.some((t) => t.target === '/moodle/my/')).toBe(false);
  });

  it('restore com cookie válido devolve sesskey e userId do login', async () => {
    const m = client();
    const s = await m.login('0000000000', 'senha-teste');
    m.forget();
    expect(m.currentSession).toBeNull();
    const restored = await m.restore();
    expect(restored).toEqual(s);
    expect(m.currentSession).toEqual(s);
  });

  it('restore sem sessão no mock lança SessionExpired', async () => {
    const m = client();
    await m.login('0000000000', 'senha-teste');
    await scenario('expired-session');
    await expect(m.restore()).rejects.toBeInstanceOf(SessionExpired);
  });

  it('withSession restaura uma vez e nunca faz POST de login', async () => {
    const m = client();
    await m.login('0000000000', 'senha-teste');
    const postsAfterLogin = mock.state.counters.moodleLoginPosts;
    await scenario('moodle-ajax-reject-once');
    const data = await m.withSession(() => m.ajax<{ courses: unknown[] }>(COURSES, coursesArgs));
    expect(data.courses).toHaveLength(10);
    expect(mock.state.counters.moodleLoginPosts).toBe(postsAfterLogin);
  });

  it('ajax com resposta 502 HTML lança HttpTransportError', async () => {
    const m = client();
    await m.login('0000000000', 'senha-teste');
    await scenario('moodle-ajax-502-once');
    const err = await m.ajax(COURSES, coursesArgs).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpTransportError);
    expect((err as HttpTransportError).kind).toBe('network');
  });

  it('logout sem sessão em memória restaura e chama logout.php', async () => {
    const m = client();
    await m.login('0000000000', 'senha-teste');
    m.forget();
    await m.logout();
    expect(mock.state.counters.moodleLogouts).toBe(1);
    await expect(m.restore()).rejects.toBeInstanceOf(SessionExpired);
  });

  it('forget não limpa cookies', async () => {
    const m = client();
    await m.login('0000000000', 'senha-teste');
    m.forget();
    await expect(m.restore()).resolves.toMatchObject({ userId: 2 });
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

  it('resposta AJAX que não é JSON vira HttpTransportError network', async () => {
    const m = new MoodleClient({
      baseUrl: 'https://m.test/moodle',
      http: fakeHttp((n) => (n <= 2 ? loginPages(n) : '<html>login</html>')),
    });
    await m.login('u', 'p');
    await expect(m.ajax('x', {})).rejects.toMatchObject({ name: 'HttpTransportError', kind: 'network' });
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

  it('cria cliente HTTP próprio quando nenhum é passado', () => {
    const m = new MoodleClient();
    expect(m.baseUrl).toBe('https://moodle.unipampa.edu.br/moodle');
    expect(typeof m.http.send).toBe('function');
  });
});

describe('redirect para outra origem (design §8.1 da change harden-pentest-findings)', () => {
  it('o cliente padrão recusa um 302 de um servidor de teste local para outra porta', async () => {
    const other = await startTestServer((req, res) => res.end('outra origem'));
    const srv = await startTestServer((req, res) => {
      res.writeHead(302, { location: `${other.base}/destino` });
      res.end();
    });
    try {
      const client = new MoodleClient({ baseUrl: srv.base });
      const err = await client.http.send({ method: 'GET', url: `${srv.base}/x` }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpTransportError);
      expect((err as HttpTransportError).kind).toBe('unexpected_redirect');
      expect(other.hits).toHaveLength(0);
    } finally {
      await srv.close();
      await other.close();
    }
  });
});
