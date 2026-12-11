import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createFetchHttpClient, type HttpClient } from '@faculdoug/core';
import { startMock, type RunningMock } from './server';

let mock: RunningMock;
let http: HttpClient;

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  http = createFetchHttpClient({ userAgent: 'test' });
  await http.send({ method: 'POST', url: `${mock.url}/__reset` });
});

const scenario = (name: string) =>
  http.send({
    method: 'POST',
    url: `${mock.url}/__scenario`,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });

async function moodleLogin(username: string, password: string) {
  const page = await http.send({ method: 'GET', url: `${mock.url}/moodle/login/index.php` });
  const logintoken = /name="logintoken" value="([^"]+)"/.exec(page.text())?.[1] ?? '';
  return http.send({
    method: 'POST',
    url: `${mock.url}/moodle/login/index.php`,
    body: new URLSearchParams({ username, password, logintoken, anchor: '' }),
  });
}

async function guriLogin(login: string, senha: string) {
  await http.send({ method: 'GET', url: `${mock.url}/guri/` });
  return http.send({
    method: 'POST',
    url: `${mock.url}/guri/ptl/sistema/login`,
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
    body: new URLSearchParams({ login, senha, captcha: '' }),
  });
}

describe('mock Moodle', () => {
  it('login válido leva ao painel com sesskey e userId', async () => {
    const res = await moodleLogin('0000000000', 'senha-teste');
    expect(res.url).toBe(`${mock.url}/moodle/`);
    expect(res.text()).toMatch(/"sesskey":"[^"]+"/);
    expect(res.text()).toContain('"userId":2');
    const profile = await http.send({ method: 'GET', url: `${mock.url}/moodle/user/profile.php` });
    expect(profile.text()).toMatch(/<div id="page-header"[\s\S]*<h1[^>]*>ALUNO TESTE<\/h1>/);
  });

  it('login inválido volta a /login/index.php com loginerrormessage', async () => {
    const res = await moodleLogin('0000000000', 'errada');
    expect(new URL(res.url).pathname).toBe('/moodle/login/index.php');
    expect(res.text()).toContain('id="loginerrormessage"');
    expect(res.text()).not.toContain('"sesskey"');
  });

  type AjaxData = { courses: unknown[]; events: unknown[]; notifications: unknown[]; instances: unknown[] } & string;
  it('AJAX responde as funções da Fase 1 e servicenotavailable para o resto', async () => {
    const dash = await moodleLogin('0000000000', 'senha-teste');
    const sesskey = /"sesskey":"([^"]+)"/.exec(dash.text())?.[1] ?? '';
    const call = async (methodname: string, args: Record<string, unknown> = {}) =>
      (JSON.parse(
        (
          await http.send({
            method: 'POST',
            url: `${mock.url}/moodle/lib/ajax/service.php?sesskey=${sesskey}&info=${methodname}`,
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify([{ index: 0, methodname, args }]),
          })
        ).text(),
      ) as { error: boolean; data: AjaxData; exception?: { errorcode: string } }[])[0]!;
    expect((await call('core_course_get_enrolled_courses_by_timeline_classification')).data.courses).toHaveLength(10);
    expect((await call('core_calendar_get_action_events_by_timesort', { limitnum: 2 })).data.events).toHaveLength(2);
    expect((await call('core_calendar_get_action_events_by_timesort', { timesortfrom: 4102444800 })).data.events).toHaveLength(0);
    expect((await call('message_popup_get_popup_notifications', { useridto: 2 })).data.notifications).toHaveLength(2);
    const st = await call('core_courseformat_get_state', { courseid: 102 });
    expect(typeof st.data).toBe('string');
    expect((JSON.parse(st.data) as { cm: unknown[] }).cm).toHaveLength(3);
    expect((await call('core_courseformat_get_state', { courseid: 999 })).exception?.errorcode).toBe('invalidrecord');
    expect((await call('core_course_get_updates_since', { courseid: 101, since: 0 })).data.instances).toEqual([]);
    expect((await call('core_x')).exception?.errorcode).toBe('servicenotavailable');

    await scenario('new-activity');
    const st2 = JSON.parse((await call('core_courseformat_get_state', { courseid: 102 })).data) as { cm: { id: string }[] };
    expect(st2.cm.map((c) => c.id)).toContain('5029');
    await scenario('feedback');
    expect((await call('core_course_get_updates_since', { courseid: 101, since: 0 })).data.instances).toHaveLength(1);
  });

  it('página de tarefa: 200 para assign conhecido, 404 para o resto, login sem sessão', async () => {
    const anon = await http.send({ method: 'GET', url: `${mock.url}/moodle/mod/assign/view.php?id=5012` });
    expect(new URL(anon.url).pathname).toBe('/moodle/login/index.php');
    await moodleLogin('0000000000', 'senha-teste');
    const ok = await http.send({ method: 'GET', url: `${mock.url}/moodle/mod/assign/view.php?id=5012` });
    expect(ok.status).toBe(200);
    expect(ok.text()).toContain('submissionstatustable');
    expect((await http.send({ method: 'GET', url: `${mock.url}/moodle/mod/assign/view.php?id=5001` })).status).toBe(404);
  });

  it('cenário slow atrasa as respostas, mas não as rotas de controle', async () => {
    await scenario('slow');
    let t = Date.now();
    await http.send({ method: 'GET', url: `${mock.url}/__state` });
    expect(Date.now() - t).toBeLessThan(1000);
    t = Date.now();
    await http.send({ method: 'GET', url: `${mock.url}/moodle/login/index.php` });
    expect(Date.now() - t).toBeGreaterThanOrEqual(1400);
  });

  it('invalid-credentials invalida a sessão aberta e recusa novos logins', async () => {
    await moodleLogin('0000000000', 'senha-teste');
    await scenario('invalid-credentials');
    const page = await http.send({ method: 'GET', url: `${mock.url}/moodle/` });
    expect(new URL(page.url).pathname).toBe('/moodle/login/index.php');
    const res = await moodleLogin('0000000000', 'senha-teste');
    expect(res.text()).toContain('id="loginerrormessage"');
  });

  it('counters.writes conta todo POST em /moodle/*, exceto o do login, mesmo em caminho desconhecido', async () => {
    const before = mock.state.counters.writes;
    await fetch(`${mock.url}/moodle/login/index.php`, { method: 'POST', body: new URLSearchParams({ username: 'x', password: 'y' }), redirect: 'manual' });
    expect(mock.state.counters.writes).toBe(before);
    await fetch(`${mock.url}/moodle/course/modedit.php`, { method: 'POST', body: 'a=1', redirect: 'manual' });
    expect(mock.state.counters.writes).toBe(before + 1);
  });

  it('login-unexpected responde 200 sem sesskey e sem loginerrormessage', async () => {
    await scenario('login-unexpected');
    const res = await moodleLogin('0000000000', 'senha-teste');
    expect(res.status).toBe(200);
    expect(res.text()).not.toContain('sesskey');
    expect(res.text()).not.toContain('loginerrormessage');
  });

  it('GET /moodle/my/ logado devolve o dashboard e deslogado redireciona para o login', async () => {
    const anon = await http.send({ method: 'GET', url: `${mock.url}/moodle/my/` });
    expect(new URL(anon.url).pathname).toBe('/moodle/login/index.php');
    await moodleLogin('0000000000', 'senha-teste');
    const logged = await http.send({ method: 'GET', url: `${mock.url}/moodle/my/` });
    expect(logged.url).toBe(`${mock.url}/moodle/my/`);
    expect(logged.text()).toMatch(/"sesskey":"[^"]+"/);
    expect(logged.text()).toContain('"userId":2');
  });

  it('logout.php com o sesskey certo apaga a sessão e conta 1', async () => {
    const dash = await moodleLogin('0000000000', 'senha-teste');
    const sesskey = /"sesskey":"([^"]+)"/.exec(dash.text())?.[1] ?? '';
    await http.send({ method: 'GET', url: `${mock.url}/moodle/login/logout.php?sesskey=${sesskey}` });
    expect(mock.state.counters.moodleLogouts).toBe(1);
    const after = await http.send({ method: 'GET', url: `${mock.url}/moodle/my/` });
    expect(new URL(after.url).pathname).toBe('/moodle/login/index.php');
  });

  it('moodle-down responde 503 no POST de login', async () => {
    await scenario('moodle-down');
    const res = await moodleLogin('0000000000', 'senha-teste');
    expect(res.status).toBe(503);
  });

  it('moodle-ajax-reject-once responde servicerequireslogin uma vez e a chamada seguinte funciona', async () => {
    const dash = await moodleLogin('0000000000', 'senha-teste');
    const sesskey = /"sesskey":"([^"]+)"/.exec(dash.text())?.[1] ?? '';
    await scenario('moodle-ajax-reject-once');
    const call = () =>
      http.send({
        method: 'POST',
        url: `${mock.url}/moodle/lib/ajax/service.php?sesskey=${sesskey}&info=core_course_get_enrolled_courses_by_timeline_classification`,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify([{ index: 0, methodname: 'core_course_get_enrolled_courses_by_timeline_classification', args: {} }]),
      });
    const first = JSON.parse((await call()).text()) as { error: boolean; exception?: { errorcode: string } }[];
    expect(first[0]?.exception?.errorcode).toBe('servicerequireslogin');
    const second = JSON.parse((await call()).text()) as { error: boolean; data?: { courses: unknown[] } }[];
    expect(second[0]?.error).toBe(false);
    expect(second[0]?.data?.courses).toHaveLength(10);
  });

  it('moodle-ajax-502-once responde 502 HTML uma vez', async () => {
    const dash = await moodleLogin('0000000000', 'senha-teste');
    const sesskey = /"sesskey":"([^"]+)"/.exec(dash.text())?.[1] ?? '';
    await scenario('moodle-ajax-502-once');
    const call = () =>
      http.send({
        method: 'POST',
        url: `${mock.url}/moodle/lib/ajax/service.php?sesskey=${sesskey}&info=core_course_get_enrolled_courses_by_timeline_classification`,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify([{ index: 0, methodname: 'core_course_get_enrolled_courses_by_timeline_classification', args: {} }]),
      });
    const first = await call();
    expect(first.status).toBe(502);
    expect(first.text()).toContain('Bad Gateway');
    const second = await call();
    expect(second.status).toBe(200);
  });
});

describe('mock GURI', () => {
  it('login válido responde Location: e o painel abre', async () => {
    const res = await guriLogin('0000000000', 'senha-teste');
    const body = res.text('iso-8859-1').trim();
    expect(body).toBe(`Location:${mock.url}/guri/pta/painel`);
    const painel = await http.send({ method: 'GET', url: body.slice('Location:'.length) });
    expect(painel.url).toBe(`${mock.url}/guri/pta/painel`);
    expect(painel.text('iso-8859-1')).toContain('<title>GURI - Login</title>');
    expect(painel.text('iso-8859-1')).not.toMatch(/name=['"]senha['"]/);
  });

  it('login inválido responde sem Location:', async () => {
    const res = await guriLogin('0000000000', 'errada');
    expect(res.text('iso-8859-1')).not.toMatch(/^\s*Location:/);
    expect(res.text('iso-8859-1').toLowerCase()).not.toContain('captcha');
  });

  it('página /pta/* sem sessão redireciona para mensagemNaoLogado', async () => {
    const res = await http.send({ method: 'GET', url: `${mock.url}/guri/pta/painel` });
    expect(res.url).toBe(`${mock.url}/guri/ptl/sistema/mensagemNaoLogado/normal`);
  });

  it('captcha responde corpo com "captcha" e o Moodle segue normal', async () => {
    await scenario('captcha');
    const res = await guriLogin('0000000000', 'senha-teste');
    expect(res.text('iso-8859-1').toLowerCase()).toContain('captcha');
    const moodle = await moodleLogin('0000000000', 'senha-teste');
    expect(moodle.text()).toContain('"sesskey"');
  });

  it('expired-session expira a primeira página /pta/* e o login seguinte funciona', async () => {
    await guriLogin('0000000000', 'senha-teste');
    await scenario('expired-session');
    const first = await http.send({ method: 'GET', url: `${mock.url}/guri/pta/painel` });
    expect(first.url).toContain('/guri/ptl/sistema/mensagemNaoLogado');
    await guriLogin('0000000000', 'senha-teste');
    const second = await http.send({ method: 'GET', url: `${mock.url}/guri/pta/painel` });
    expect(second.url).toBe(`${mock.url}/guri/pta/painel`);
  });

  it('ptl/sistema/logout desloga e conta 1', async () => {
    await guriLogin('0000000000', 'senha-teste');
    const res = await http.send({ method: 'GET', url: `${mock.url}/guri/ptl/sistema/logout` });
    expect(res.url).toBe(`${mock.url}/guri/ptl/sistema/showLoginAluno`);
    expect(mock.state.counters.guriLogouts).toBe(1);
    const after = await http.send({ method: 'GET', url: `${mock.url}/guri/pta/painel` });
    expect(after.url).toContain('/guri/ptl/sistema/mensagemNaoLogado');
  });

  it('guri-down responde 503 no POST de login', async () => {
    await scenario('guri-down');
    const res = await guriLogin('0000000000', 'senha-teste');
    expect(res.status).toBe(503);
  });
});

describe('mock GURI: páginas da Fase 2', () => {
  it('serve meusHorarios, diario, visualizar e aproveitamento em ISO-8859-1', async () => {
    await guriLogin('0000000000', 'senha-teste');
    const horarios = await http.send({ method: 'GET', url: `${mock.url}/guri/pta/painel/meusHorarios/` });
    expect(horarios.headers['content-type']).toContain('ISO-8859-1');
    expect(horarios.text('iso-8859-1')).toContain(`<option value="102" selected='selected'>2. Semestre</option>`);
    // "ç" de "Presença" sai como um byte só (0xE7), não como UTF-8.
    const diario = await http.send({ method: 'GET', url: `${mock.url}/guri/pta/diario/visualizar/100101` });
    expect([...diario.bytes].includes(0xe7)).toBe(true);
    expect(diario.text('iso-8859-1')).toContain('Aulas lançadas:59');
    expect(diario.text('iso-8859-1')).toContain('Presenças + Aulas recuperadas/Faltas Justificadas: 51');
    const lista = await http.send({ method: 'GET', url: `${mock.url}/guri/pta/diario/` });
    expect(lista.text('iso-8859-1').match(/<tr id="linha_/g)).toHaveLength(6);
    const horas = await http.send({ method: 'GET', url: `${mock.url}/guri/pta/aproveitamento` });
    expect(horas.text('iso-8859-1')).toContain('ACEE - Unipampa Cidadã');
    const missing = await http.send({ method: 'GET', url: `${mock.url}/guri/pta/diario/visualizar/1` });
    expect(missing.status).toBe(404);
  });

  it('new-absence soma 1 falta em AL9001 (60/51) e attendance-risk soma 2 em AL9003 (22/16)', async () => {
    await guriLogin('0000000000', 'senha-teste');
    const header = async (plano: number) => {
      const t = (await http.send({ method: 'GET', url: `${mock.url}/guri/pta/diario/visualizar/${plano}` })).text('iso-8859-1');
      return [/Aulas lançadas:(\d+)/.exec(t)?.[1], /Justificadas: (\d+)/.exec(t)?.[1]];
    };
    await scenario('new-absence');
    expect(await header(100101)).toEqual(['60', '51']);
    await scenario('attendance-risk');
    expect(await header(100103)).toEqual(['22', '16']);
  });
});

describe('mock GURI: relatórios (add-academic-record)', () => {
  const geraRelatorio = (n: number) => {
    const form = new FormData();
    form.append('hdnRelatorio', String(n));
    if (n === 5) for (const v of ['1', '2', '3']) form.append('chkIntegral[]', v);
    return http.send({
      method: 'POST',
      url: `${mock.url}/guri/pta/relatorios/geraRelatorio`,
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      body: form,
    });
  };

  it('POST geraRelatorio devolve o JSON com o redirect para 4 e 5, e o GET serve o relatório em ISO-8859-1', async () => {
    await guriLogin('0000000000', 'senha-teste');
    for (const [n, title] of [
      [4, 'Histórico Escolar'],
      [5, 'Integralização Curricular'],
    ] as const) {
      const res = await geraRelatorio(n);
      expect(res.headers['content-type']).toContain('ISO-8859-1');
      const body = JSON.parse(res.text('iso-8859-1')) as { ocorrencia: string; redirect: string };
      expect(body).toEqual({
        ocorrencia: 'Redirecionando',
        redirect: `${mock.url}/guri/pta/relatorios/visualizaRelatorio/${n}/0000000000/123`,
      });
      const page = await http.send({ method: 'GET', url: body.redirect });
      expect(page.headers['content-type']).toContain('ISO-8859-1');
      // "ç" de "Integralização"/"Histórico" sai em ISO-8859-1 (0xE7/0xF3), não em UTF-8.
      expect([...page.bytes].some((b) => b === 0xe7 || b === 0xf3)).toBe(true);
      expect(page.text('iso-8859-1')).toContain(title);
    }
    expect(mock.state.guri.reportPosts).toEqual([
      { multipart: true, hdnRelatorio: '4', chkIntegral: [] },
      { multipart: true, hdnRelatorio: '5', chkIntegral: ['1', '2', '3'] },
    ]);
  });

  it('as duas rotas exigem a sessão do GURI', async () => {
    const post = await geraRelatorio(5);
    expect(new URL(post.url).pathname).toBe('/guri/ptl/sistema/mensagemNaoLogado/normal');
    const get = await http.send({ method: 'GET', url: `${mock.url}/guri/pta/relatorios/visualizaRelatorio/5/0000000000/123` });
    expect(new URL(get.url).pathname).toBe('/guri/ptl/sistema/mensagemNaoLogado/normal');
  });

  it('guri-report-broken tira o #data_table2 e guri-report-bad-redirect manda para outro host; __reset zera os dois', async () => {
    await guriLogin('0000000000', 'senha-teste');
    const integ = async () => (await http.send({ method: 'GET', url: `${mock.url}/guri/pta/relatorios/visualizaRelatorio/5/0000000000/123` })).text('iso-8859-1');
    const redirect = async () => (JSON.parse((await geraRelatorio(4)).text('iso-8859-1')) as { redirect: string }).redirect;
    expect(await integ()).toContain('id="data_table2"');
    await scenario('guri-report-broken');
    expect(await integ()).not.toContain('id="data_table2"');
    await scenario('guri-report-bad-redirect');
    expect(new URL(await redirect()).host).toBe('outro-host.invalid');
    await http.send({ method: 'POST', url: `${mock.url}/__reset` });
    await guriLogin('0000000000', 'senha-teste');
    expect(await integ()).toContain('id="data_table2"');
    expect(new URL(await redirect()).origin).toBe(mock.url);
    expect(mock.state.guri.reportPosts).toHaveLength(1);
  });

  // add-multi-course-curricula (design §7.1, §7.3): a Integralização segue o curso do aluno logado.
  it('login de 0000000012 faz visualizaRelatorio/5 devolver a fixture de Civil', async () => {
    await guriLogin('0000000012', 'senha-teste-civil');
    const body = JSON.parse((await geraRelatorio(5)).text('iso-8859-1')) as { redirect: string };
    expect(body.redirect).toBe(`${mock.url}/guri/pta/relatorios/visualizaRelatorio/5/0000000012/123`);
    const html = (await http.send({ method: 'GET', url: body.redirect })).text('iso-8859-1');
    expect(html).toContain('ALEC - CURSO DE ENGENHARIA CIVIL');
    expect(html).toContain('<td>AL0381</td>');
  });
});

describe('controle', () => {
  it('serve o axe-core em /__axe.js', async () => {
    const res = await http.send({ method: 'GET', url: `${mock.url}/__axe.js` });
    expect(res.headers['content-type']).toContain('javascript');
    expect(res.text()).toContain('axe');
  });

  it('recusa cenário desconhecido e aceita /__clock', async () => {
    const bad = await scenario('nao-existe');
    expect(bad.status).toBe(400);
    const clock = await http.send({
      method: 'POST',
      url: `${mock.url}/__clock`,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ now: '2026-11-26T12:00:00Z' }),
    });
    expect(JSON.parse(clock.text())).toEqual({ now: '2026-11-26T12:00:00.000Z' });
    expect(mock.state.clockNow).toBe(Date.parse('2026-11-26T12:00:00Z'));
  });
});
