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
    expect(profile.text()).toMatch(/<header id="page-header"[\s\S]*<h1[^>]*>ALUNO TESTE<\/h1>/);
  });

  it('login inválido volta a /login/index.php com loginerrormessage', async () => {
    const res = await moodleLogin('0000000000', 'errada');
    expect(new URL(res.url).pathname).toBe('/moodle/login/index.php');
    expect(res.text()).toContain('id="loginerrormessage"');
    expect(res.text()).not.toContain('"sesskey"');
  });

  it('AJAX responde cursos (lista vazia) e servicenotavailable para o resto', async () => {
    const dash = await moodleLogin('0000000000', 'senha-teste');
    const sesskey = /"sesskey":"([^"]+)"/.exec(dash.text())?.[1] ?? '';
    const call = (methodname: string) =>
      http.send({
        method: 'POST',
        url: `${mock.url}/moodle/lib/ajax/service.php?sesskey=${sesskey}&info=${methodname}`,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify([{ index: 0, methodname, args: {} }]),
      });
    const courses = JSON.parse((await call('core_course_get_enrolled_courses_by_timeline_classification')).text()) as unknown;
    expect(courses).toEqual([{ error: false, data: { courses: [], nextoffset: 0 } }]);
    const other = JSON.parse((await call('core_x')).text()) as { exception: { errorcode: string } }[];
    expect(other[0]?.exception.errorcode).toBe('servicenotavailable');
  });

  it('invalid-credentials invalida a sessão aberta e recusa novos logins', async () => {
    await moodleLogin('0000000000', 'senha-teste');
    await scenario('invalid-credentials');
    const page = await http.send({ method: 'GET', url: `${mock.url}/moodle/` });
    expect(new URL(page.url).pathname).toBe('/moodle/login/index.php');
    const res = await moodleLogin('0000000000', 'senha-teste');
    expect(res.text()).toContain('id="loginerrormessage"');
  });

  it('login-unexpected responde 200 sem sesskey e sem loginerrormessage', async () => {
    await scenario('login-unexpected');
    const res = await moodleLogin('0000000000', 'senha-teste');
    expect(res.status).toBe(200);
    expect(res.text()).not.toContain('sesskey');
    expect(res.text()).not.toContain('loginerrormessage');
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
