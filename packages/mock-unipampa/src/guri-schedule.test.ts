// Grade sintética de Meus Horários (design §9.1 de add-class-schedule).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createFetchHttpClient, type HttpClient } from '@faculdoug/core';
import { currentTermHtml, renderSchedule } from './guri-data';
import { startMock, type RunningMock } from './server';

const NOW = Date.UTC(2026, 10, 27, 15); // 2026-11-27 12:00 em São Paulo
const DAY = 86_400_000;
const br = (ms: number) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }).format(ms);
const count = (html: string, cls: string) => html.split(`class="${cls}"`).length - 1;

describe('renderSchedule e currentTermHtml', () => {
  it('monta 6 colunas e 8 entradas com De/Até em now ± 60 dias', () => {
    const html = currentTermHtml(NOW);
    expect(count(html, 'mh_coluna_dia')).toBe(6);
    expect(count(html, 'mh_cada_materia_horario')).toBe(8);
    expect(html).toContain(`De: ${br(NOW - 60 * DAY)}`);
    expect(html).toContain(`Até: ${br(NOW + 60 * DAY)}`);
    expect(br(NOW - 60 * DAY)).toBe('28/09/2026');
    expect(br(NOW + 60 * DAY)).toBe('26/01/2027');
    expect(html).toContain('id="cmbAno"');
  });

  it('a primeira linha de código traz turma, código e curso; a sala mantém o sufixo', () => {
    const html = renderSchedule(NOW);
    expect(html).toContain('10/70 - AL9999 | CURSO DE ENGENHARIA DE SOFTWARE | CH: 60.00 h | Hora/Aula: 4 | Créditos: 4');
    expect(html).toContain('A1 - Prédio Fictício 210 - Laboratório Fictício 2 Sala Nº:210');
    expect(html).toContain('<p class="mh_label mh_label_extensao">Extensao sem Horario</p>');
  });
});

describe('rota de Meus Horários', () => {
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

  it('usa state.clockNow para as datas e o cenário guri-schedule-broken troca o primeiro cabeçalho', async () => {
    await http.send({ method: 'GET', url: `${mock.url}/guri/` });
    await http.send({
      method: 'POST',
      url: `${mock.url}/guri/ptl/sistema/login`,
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      body: new URLSearchParams({ login: '0000000000', senha: 'senha-teste', captcha: '' }),
    });
    const page = async () => (await http.send({ method: 'GET', url: `${mock.url}/guri/pta/painel/meusHorarios/` })).text('iso-8859-1');
    mock.state.clockNow = NOW;
    const good = await page();
    expect(good).toContain(`De: ${br(NOW - 60 * DAY)}`);
    expect(good).toContain('<header class="mh_cabecalho_dia">Segunda-feira</header>');
    await http.send({
      method: 'POST',
      url: `${mock.url}/__scenario`,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'guri-schedule-broken' }),
    });
    const broken = await page();
    expect(broken).toContain('<header class="mh_cabecalho_dia">Segunda</header>');
    expect(broken).not.toContain('<header class="mh_cabecalho_dia">Segunda-feira</header>');
    expect(broken).toContain('<header class="mh_cabecalho_dia">Terça-feira</header>');
    expect(broken).toContain("selected='selected'");
  });
});
