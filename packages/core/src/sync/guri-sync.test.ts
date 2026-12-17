// Integração da F2.3: core + mock + SQLite em memória (design.md §6.11, GURI). TZ=UTC no processo.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../apps/server/src/db-node';
import { startMock, type RunningMock } from '../../../mock-unipampa/src/server';
import { renderCurrentTerm } from '../../../mock-unipampa/src/guri-data';
import { runMigrations } from '../db/migrations';
import { listAcademicAttempts, listAcademicComponents, listAcademicTotals } from '../db/repositories/academic';
import { listScheduleSlots } from '../db/repositories/schedule';
import { listAttendance, listCourseLinks, upsertCourseLink, type GuriClassRow } from '../db/repositories/guri';
import { getMeta, setMeta } from '../db/repositories/meta';
import type { NotificationRow } from '../db/repositories/notifications';
import { GuriClient } from '../guri/client';
import { createFetchHttpClient } from '../http/fetch-client';
import { HttpTransportError, type HttpClient } from '../http/types';
import { MoodleClient } from '../moodle/client';
import { coursesQuery } from '../queries/courses';
import { runSync, type RunSyncOptions } from './engine';

const NOW = Date.parse('2026-11-26T15:00:00Z') / 1000;
const NO_PAUSE = { moodle: null, guri: null } as const;

let mock: RunningMock;
let db: NodeDb;
let moodle: MoodleClient;
let guri: GuriClient;
let requests: string[];

function countingHttp(): HttpClient {
  const inner = createFetchHttpClient({ userAgent: 'test' });
  return {
    send: (req) => {
      requests.push(`${req.method} ${new URL(req.url).pathname}`);
      return inner.send(req);
    },
    clearCookies: () => inner.clearCookies(),
    exportCookies: () => inner.exportCookies(),
    importCookies: (s) => inner.importCookies(s),
  };
}

const scenario = (name: string) =>
  fetch(`${mock.url}/__scenario`, { method: 'POST', body: JSON.stringify({ name }), headers: { 'content-type': 'application/json' } });

const loggedIn = new WeakSet<object>();
const sync = async (over: Partial<RunSyncOptions> = {}, opts: { login: Array<'moodle' | 'guri'> } = { login: ['moodle', 'guri'] }) => {
  if (opts.login.includes('moodle') && !loggedIn.has(moodle)) {
    await moodle.login('0000000000', 'senha-teste');
    loggedIn.add(moodle);
  }
  if (opts.login.includes('guri') && !loggedIn.has(guri)) {
    await guri.login('0000000000', 'senha-teste');
    loggedIn.add(guri);
  }
  return runSync({ db, moodle, guri, now: NOW, authProblem: { ...NO_PAUSE }, ...over });
};

const notifications = () => db.all<NotificationRow>('SELECT * FROM notifications ORDER BY id');
const byKind = async (kind: string) => (await notifications()).filter((n) => n.kind === kind);
const guriClass = (plano: number) => db.get<GuriClassRow>('SELECT * FROM guri_classes WHERE plano_id = ?', [plano]);
const guriLogins = () => requests.filter((r) => r === 'POST /guri/ptl/sistema/login').length;

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  mock.state.clockNow = NOW * 1000;
  requests = [];
  db = openNodeDb(':memory:');
  await runMigrations(db);
  moodle = new MoodleClient({ baseUrl: `${mock.url}/moodle`, http: createFetchHttpClient({ userAgent: 'test' }) });
  guri = new GuriClient({ baseUrl: `${mock.url}/guri`, http: countingHttp() });
});
afterEach(() => {
  db.close();
});

describe('syncGuri: primeira sincronização', () => {
  it('grava termo atual do GURI, histórico de turmas, frequência, horas e vínculos automáticos', async () => {
    const r = await sync();
    expect(r.moodle).toEqual({ ran: true, errorCode: null, authCode: null });
    expect(r.guri).toEqual({
      ran: true,
      errorCode: null,
      authCode: null,
      countMismatches: 0,
      course: { name: 'ALES - CURSO DE ENGENHARIA DE SOFTWARE', curriculumVersion: '2018T', emec: '1103689' },
      curriculum: { slug: 'engenharia-de-software', matchedBy: 'emec' },
      unknownLabels: { categories: [], totals: [], hourGroups: [], missingHeader: false },
    });

    expect(await getMeta(db, 'current_term')).toBe('2026-2');
    expect(await getMeta(db, 'current_term_source')).toBe('guri');
    expect(await getMeta(db, 'last_guri_sync_at')).toBe(String(NOW));

    const classes = await db.all<GuriClassRow>('SELECT * FROM guri_classes ORDER BY plano_id');
    expect(classes.map((c) => [c.plano_id, c.code, c.term_year, c.term_period])).toEqual([
      [90001, 'AL8001', 2025, 1],
      [90002, 'AL8002', 2025, 1],
      [100001, 'AL9999', 2026, 2],
      [100101, 'AL9001', 2026, 2],
      [100102, 'AL9002', 2026, 2],
      [100103, 'AL9003', 2026, 2],
    ]);
    expect(await guriClass(100101)).toMatchObject({ aulas_lancadas: 59, presencas_mais_justificadas: 51, presencas: 51, justificadas: 0, faltas: 8, attendance_synced_at: NOW });
    expect(await guriClass(100103)).toMatchObject({ aulas_lancadas: 20, presencas_mais_justificadas: 16, presencas: 15, justificadas: 1, faltas: 4 });
    // Turmas de termos anteriores entram no histórico, mas sem frequência.
    expect(await guriClass(90001)).toMatchObject({ aulas_lancadas: null, faltas: null });
    expect(requests.filter((r) => r.startsWith('GET /guri/pta/diario/visualizar/'))).toHaveLength(4);

    const records = await listAttendance(db, 100101);
    expect(records).toHaveLength(59);
    expect(records[0]).toMatchObject({ seq: 0, date: '2026-08-17', status: 'presente', conteudo: '[Ambos] Apresentação do plano de ensino.' });

    // Layout real do aproveitamento: a content-row de cada grupo não vira grupo (add-academic-record §9).
    expect(await db.all('SELECT * FROM hour_groups')).toEqual([
      { grupo: 'ACEE - Unipampa Cidadã', periodo: '2026/1', ch_solicitada: 60, ch_aprovada: 60 },
      { grupo: 'ACG - Grupo I - Atividades de Ensino', periodo: '2026/1', ch_solicitada: 30, ch_aprovada: 20 },
      { grupo: 'ACG - Grupo II - Atividades de Pesquisa', periodo: '2026/2', ch_solicitada: 0, ch_aprovada: 0 },
    ]);
    expect(await db.all('SELECT * FROM hour_requests')).toEqual([
      { codigo: '90001', titulo: 'Unipampa Cidadã', carga_solicitada: 60, status: 'Deferido', carga_aprovada: 60 },
      { codigo: '90002', titulo: 'Curso online de Git', carga_solicitada: 20, status: 'Deferido', carga_aprovada: 20 },
      { codigo: '90003', titulo: 'Oficina de testes', carga_solicitada: 10, status: 'Em análise', carga_aprovada: null },
      { codigo: '90004', titulo: 'Grupo de estudos fictício', carga_solicitada: 8, status: 'Indeferido', carga_aprovada: 0 },
    ]);

    // AL9001↔101, AL9002↔102 (pelo nome normalizado), AL9003↔103; AL9999 e "RP VI 2026.2" ficam sem vínculo.
    expect(await listCourseLinks(db)).toEqual([
      { moodle_course_id: 101, guri_plano_id: 100101, source: 'auto' },
      { moodle_course_id: 102, guri_plano_id: 100102, source: 'auto' },
      { moodle_course_id: 103, guri_plano_id: 100103, source: 'auto' },
    ]);

    // Primeira leitura: AL9003 já está em atenção, mas nada de new_absence nem attendance_risk.
    expect(await byKind('new_absence')).toEqual([]);
    expect(await byKind('attendance_risk')).toEqual([]);
  });

  it('primeira leitura já em risco (cenário attendance-risk antes da 1ª sincronização): nenhuma notificação de frequência', async () => {
    await scenario('attendance-risk');
    await sync();
    // AL9003 já entra com 22 aulas e 16 presenças: 72,7%, em risco.
    expect(await guriClass(100103)).toMatchObject({ aulas_lancadas: 22, presencas_mais_justificadas: 16 });
    expect(await byKind('attendance_risk')).toEqual([]);
    expect(await byKind('new_absence')).toEqual([]);
  });

  it('segunda sincronização sem mudanças: nenhuma notificação nova e a sessão do GURI é reaproveitada', async () => {
    await sync();
    const before = (await notifications()).length;
    await sync();
    expect((await notifications()).length).toBe(before);
    expect(guriLogins()).toBe(1);
  });

  it('termo atual mantém o valor anterior quando meusHorarios não traz seleção reconhecida', async () => {
    await setMeta(db, 'current_term', '2026-2');
    await setMeta(db, 'current_term_source', 'guri');
    mock.state.guri.currentTermOverride = '<html><head><title>GURI - Login</title></head><body>sem selects</body></html>';
    const r = await sync({ sources: ['guri'] });
    expect(await getMeta(db, 'current_term')).toBe('2026-2');
    expect(r.guri.errorCode).toBe('parse_meus_horarios');
    expect(await guriClass(100101)).toMatchObject({ faltas: 8 });
  });
});

describe('termo atual do GURI e a data do relógio', () => {
  it('com o relógio em março de 2027, o termo atual continua 2026/2 (o do GURI do mock)', async () => {
    const later = Date.parse('2027-03-10T15:00:00Z') / 1000;
    mock.state.clockNow = later * 1000;
    await sync({ now: later });
    expect(await getMeta(db, 'current_term')).toBe('2026-2');
    const current = await coursesQuery(db, 'current', later);
    expect(current.map((c) => c.id).sort()).toEqual(['g100001', 'm101', 'm102', 'm103', 'm104']);
    expect(current.find((c) => c.id === 'm101')?.attendance).toMatchObject({ frequencia: 86.4 });
    // F2.7 (§6.11, passo 8 do GURI): o Moodle rodou antes com o termo da data (2027/1); o GURI trouxe
    // 2026/2 e o conteúdo dessas cadeiras é lido já nesta primeira execução, sem new_activity.
    const withSections = await db.all<{ course_id: number }>('SELECT DISTINCT course_id FROM sections ORDER BY course_id');
    expect(withSections.map((r) => r.course_id)).toEqual([101, 102, 103, 104]);
    const assigns = await db.all<{ cmid: number }>("SELECT a.cmid FROM activities a WHERE a.modname = 'assign'");
    expect(assigns.length).toBeGreaterThan(0);
    // Páginas por gatilho, no máximo 10 por execução (add-task-board §4.2).
    const status = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM assignment_status'))!.n;
    expect(status).toBeGreaterThan(0);
    expect(status).toBeLessThanOrEqual(Math.min(assigns.length, 10));
    expect(await byKind('new_activity')).toEqual([]);
    expect(await byKind('new_assignment')).toEqual([]);
    // A releitura grava uma segunda linha do Moodle, depois da do GURI.
    expect(await db.all("SELECT source, ok FROM sync_runs ORDER BY id")).toEqual([
      { source: 'moodle', ok: 1 },
      { source: 'guri', ok: 1 },
      { source: 'moodle', ok: 1 },
    ]);
    // A segunda execução não relê nada que gere notificação.
    const before = (await notifications()).length;
    await sync({ now: later + 60 });
    expect((await notifications()).length).toBe(before);
  });

  it('sem mudança de termo, o conteúdo do Moodle não é lido duas vezes na mesma execução', async () => {
    await setMeta(db, 'current_term', '2026-2');
    await setMeta(db, 'current_term_source', 'guri');
    await sync();
    expect(await db.all("SELECT source FROM sync_runs ORDER BY id")).toEqual([{ source: 'moodle' }, { source: 'guri' }]);
  });

  it('com o Moodle terminando com erro parcial, a mudança de termo não dispara a releitura (§6.11: "sem erro")', async () => {
    // O Moodle roda com o termo da data (2026/2) e lê as páginas do quadro; o GURI traz 2027/1.
    mock.state.guri.currentTermOverride = renderCurrentTerm(2027, '101');
    const real = createFetchHttpClient({ userAgent: 'test' });
    const broken: HttpClient = {
      send: async (req) => {
        const res = await real.send(req);
        if (!req.url.includes('/mod/assign/view.php')) return res;
        return { ...res, text: () => '<html><body>outra página</body></html>' };
      },
      clearCookies: () => real.clearCookies(),
      exportCookies: () => real.exportCookies(),
      importCookies: (s) => real.importCookies(s),
    };
    moodle = new MoodleClient({ baseUrl: `${mock.url}/moodle`, http: broken });
    const r = await sync();
    expect(r.moodle.errorCode).toMatch(/^parse_/);
    expect(await getMeta(db, 'current_term')).toBe('2027-1');
    expect(await db.all('SELECT source FROM sync_runs ORDER BY id')).toEqual([{ source: 'moodle' }, { source: 'guri' }]);
  });

  it('erro de rede na releitura aparece em result.moodle e na terceira linha de sync_runs', async () => {
    const later = Date.parse('2027-03-10T15:00:00Z') / 1000;
    mock.state.clockNow = later * 1000;
    const real = createFetchHttpClient({ userAgent: 'test' });
    const failing: HttpClient = {
      // Em 2027 a primeira passada não tem cadeira atual: todo get_state é da releitura.
      send: (req) =>
        typeof req.body === 'string' && req.body.includes('core_courseformat_get_state')
          ? Promise.reject(new HttpTransportError('timeout', 'lento'))
          : real.send(req),
      clearCookies: () => real.clearCookies(),
      exportCookies: () => real.exportCookies(),
      importCookies: (s) => real.importCookies(s),
    };
    moodle = new MoodleClient({ baseUrl: `${mock.url}/moodle`, http: failing });
    const r = await sync({ now: later });
    expect(r.moodle).toMatchObject({ ran: true, errorCode: 'network' });
    expect(await db.all('SELECT source, error_code FROM sync_runs ORDER BY id')).toEqual([
      { source: 'moodle', error_code: null },
      { source: 'guri', error_code: null },
      { source: 'moodle', error_code: 'network' },
    ]);
  });

  it('com o Moodle pausado, a mudança de termo não dispara a releitura do conteúdo', async () => {
    const later = Date.parse('2027-03-10T15:00:00Z') / 1000;
    mock.state.clockNow = later * 1000;
    await sync({ now: later, authProblem: { moodle: 'invalid_credentials', guri: null } });
    expect(await getMeta(db, 'current_term')).toBe('2026-2');
    expect(await db.get('SELECT COUNT(*) AS n FROM sections')).toEqual({ n: 0 });
  });
});

describe('syncGuri: falha só em meusHorarios', () => {
  it('timeout em meusHorarios (GURI fora do ar) mantém o termo anterior e o resto da sincronização segue', async () => {
    await setMeta(db, 'current_term', '2026-2');
    await setMeta(db, 'current_term_source', 'guri');
    const http = countingHttp();
    guri = new GuriClient({
      baseUrl: `${mock.url}/guri`,
      http: {
        send: (req) => (req.url.includes('meusHorarios') ? Promise.reject(new HttpTransportError('timeout', 'lento')) : http.send(req)),
        clearCookies: () => http.clearCookies(),
        exportCookies: () => http.exportCookies(),
        importCookies: (s) => http.importCookies(s),
      },
    });
    const r = await sync({ sources: ['guri'] });
    expect(r.guri).toMatchObject({ ran: true, errorCode: 'guri_unavailable' });
    expect(await getMeta(db, 'current_term')).toBe('2026-2');
    expect(await guriClass(100101)).toMatchObject({ faltas: 8 });
    expect(await getMeta(db, 'last_guri_sync_at')).toBe(String(NOW));
  });
});

describe('syncGuri: GURI fora do ar (fix-sync-status-guri-offline)', () => {
  it('guri-maintenance depois de uma sincronização boa: guri_unavailable, ok = 0 e os dados anteriores ficam', async () => {
    await sync({ sources: ['guri'] });
    const term = await getMeta(db, 'current_term');
    await scenario('guri-maintenance');
    const r = await sync({ sources: ['guri'], now: NOW + 3600 });
    expect(r.guri).toMatchObject({ ran: true, errorCode: 'guri_unavailable', authCode: null });
    expect(r.authProblem.guri).toBeNull();
    expect(await getMeta(db, 'current_term')).toBe(term);
    expect(await getMeta(db, 'last_guri_sync_at')).toBe(String(NOW));
    expect(await listScheduleSlots(db)).toHaveLength(7);
    expect(await guriClass(100101)).toMatchObject({ faltas: 8 });
    const last = await db.get<{ ok: number; error_code: string }>("SELECT ok, error_code FROM sync_runs WHERE source = 'guri' ORDER BY id DESC LIMIT 1");
    expect(last).toEqual({ ok: 0, error_code: 'guri_unavailable' });
  });

  it('página do GURI com estrutura nova continua parse_<página>, não guri_unavailable', async () => {
    await scenario('guri-schedule-broken');
    const r = await sync({ sources: ['guri'] });
    expect(r.guri.errorCode).toBe('parse_meus_horarios_grade');
  });
});

describe('syncGuri: grade de horários e docentes (add-class-schedule §10)', () => {
  it('a primeira sincronização grava 7 slots e guri_schedule_synced_at', async () => {
    const r = await sync({ sources: ['guri'] });
    expect(r.guri).toMatchObject({ ran: true, errorCode: null });
    const slots = await listScheduleSlots(db);
    expect(slots).toHaveLength(7);
    expect(slots[0]).toEqual({
      position: 0,
      weekday: 1,
      start_time: '19:30',
      end_time: '22:15',
      code: 'AL9001',
      name: 'ESTRUTURAS DE DADOS II',
      room: 'A1 - Prédio Fictício 304 - Sala de Aula Fictícia',
      kind: 'teorica',
      starts_on: '2026-09-27',
      ends_on: '2027-01-25',
    });
    expect(await getMeta(db, 'guri_schedule_synced_at')).toBe(String(NOW));
  });

  it('guri-schedule-broken depois de uma sincronização boa mantém os 7 slots e o termo e devolve parse_meus_horarios_grade', async () => {
    await sync({ sources: ['guri'] });
    await scenario('guri-schedule-broken');
    const later = NOW + 3600;
    const r = await sync({ sources: ['guri'], now: later });
    expect(r.guri.errorCode).toBe('parse_meus_horarios_grade');
    expect(await listScheduleSlots(db)).toHaveLength(7);
    expect(await getMeta(db, 'guri_schedule_synced_at')).toBe(String(NOW));
    expect(await getMeta(db, 'current_term')).toBe('2026-2');
  });

  it('grava teachers_json de AL9001 2026/2', async () => {
    await sync({ sources: ['guri'] });
    const al9001 = (await listAcademicAttempts(db)).find((a) => a.code === 'AL9001' && a.term_year === 2026 && a.term_period === 2);
    expect(JSON.parse(al9001!.teachers_json)).toEqual(['DOCENTE FICTÍCIA DOIS', 'DOCENTE FICTÍCIO TRÊS']);
  });

  it('falha de rede em meusHorarios mantém os slots, guri_schedule_synced_at e current_term', async () => {
    await sync({ sources: ['guri'] });
    const term = await getMeta(db, 'current_term');
    const http = countingHttp();
    guri = new GuriClient({
      baseUrl: `${mock.url}/guri`,
      http: {
        send: (req) =>
          new URL(req.url).pathname === '/guri/pta/painel/meusHorarios/' ? Promise.reject(new HttpTransportError('network', 'teste')) : http.send(req),
        clearCookies: () => http.clearCookies(),
        exportCookies: () => http.exportCookies(),
        importCookies: (s) => http.importCookies(s),
      },
    });
    const r = await sync({ sources: ['guri'], now: NOW + 3600 });
    expect(r.guri.errorCode).toBe('guri_unavailable');
    expect(await listScheduleSlots(db)).toHaveLength(7);
    expect(await getMeta(db, 'guri_schedule_synced_at')).toBe(String(NOW));
    expect(await getMeta(db, 'current_term')).toBe(term);
  });
});

describe('syncGuri: histórico acadêmico (add-academic-record §10)', () => {
  const reportRequests = () => requests.filter((r) => r.includes('/pta/relatorios/'));

  it('grava o retrato da Integralização e do Histórico do mock, com os carimbos em meta', async () => {
    const r = await sync({ sources: ['guri'] });
    expect(r.guri).toMatchObject({ ran: true, errorCode: null });
    const components = await listAcademicComponents(db);
    expect(components).toHaveLength(36);
    expect(components[0]).toEqual({
      code: 'AL9001',
      name: 'TÓPICOS FICTÍCIOS DE COMPUTAÇÃO',
      kind: 'cccg',
      ch: 60,
      situation: 'Matrícula',
      term_label: '2. Semestre/2026',
      ideal_sem: null,
      position: 0,
    });
    expect((await listAcademicTotals(db)).map((t) => [t.key, t.required, t.completed])).toEqual([
      ['acg', 360, 20],
      ['acee', 60, 60],
      ['cccg', 480, 60],
      ['obrigatorias', 1920, 360],
      ['tcc', 240, 0],
      ['estagio', 240, 0],
      ['acev', 300, 75],
    ]);
    // add-multi-course-curricula (design §5.4, §8.1): curso do cabeçalho em meta.
    expect(await getMeta(db, 'guri_course_name')).toBe('ALES - CURSO DE ENGENHARIA DE SOFTWARE');
    expect(await getMeta(db, 'guri_curriculum_version')).toBe('2018T');
    expect(await getMeta(db, 'guri_course_emec')).toBe('1103689');
    const attempts = await listAcademicAttempts(db);
    expect(attempts).toHaveLength(11);
    expect(attempts.find((a) => a.code === 'AL0325')).toMatchObject({ situation: 'Reprovado por Frequência', term_year: 2024, term_period: 1, grade: 0 });
    expect(await getMeta(db, 'academic_components_synced_at')).toBe(String(NOW));
    expect(await getMeta(db, 'academic_attempts_synced_at')).toBe(String(NOW));
    // Integralização antes do Histórico; POST e GET de cada um.
    expect(reportRequests()).toEqual([
      'POST /guri/pta/relatorios/geraRelatorio',
      'GET /guri/pta/relatorios/visualizaRelatorio/5/0000000000/123',
      'POST /guri/pta/relatorios/geraRelatorio',
      'GET /guri/pta/relatorios/visualizaRelatorio/4/0000000000/123',
    ]);
  });

  it('guri-report-broken: termina com parse_integralizacao, mantém componentes e totais anteriores e regrava as tentativas', async () => {
    await sync({ sources: ['guri'] });
    const components = await listAcademicComponents(db);
    const totals = await listAcademicTotals(db);
    await db.run('DELETE FROM academic_attempts');
    await scenario('guri-report-broken');
    const r = await sync({ sources: ['guri'], now: NOW + 60 });
    expect(r.guri).toMatchObject({ ran: true, errorCode: 'parse_integralizacao' });
    // add-multi-course-curricula (design §5.6): relatório não parseado, sem curso nem currículo.
    expect(r.guri).toMatchObject({ course: null, curriculum: null, unknownLabels: { missingHeader: false } });
    expect(await getMeta(db, 'guri_course_name')).toBe('ALES - CURSO DE ENGENHARIA DE SOFTWARE');
    expect(await listAcademicComponents(db)).toEqual(components);
    expect(await listAcademicTotals(db)).toEqual(totals);
    expect(await listAcademicAttempts(db)).toHaveLength(11);
    expect(await getMeta(db, 'academic_components_synced_at')).toBe(String(NOW));
    expect(await getMeta(db, 'academic_attempts_synced_at')).toBe(String(NOW + 60));
    // O resto da sincronização seguiu.
    expect(await getMeta(db, 'last_guri_sync_at')).toBe(String(NOW + 60));
  });

  // add-multi-course-curricula (design §5.6, §7.1, §8.1): rótulos que o parser não reconhece.
  it('guri-unknown-labels: sem curso, ES casada por códigos e os rótulos não reconhecidos; o curso sai de meta', async () => {
    await sync({ sources: ['guri'] });
    await scenario('guri-unknown-labels');
    const r = await sync({ sources: ['guri'], now: NOW + 60 });
    expect(r.guri).toMatchObject({
      ran: true,
      errorCode: null,
      course: null,
      curriculum: { slug: 'engenharia-de-software', matchedBy: 'codes' },
    });
    expect(r.guri.unknownLabels).toEqual({
      categories: ['Práticas Fictícias'],
      totals: ['Total Fictício'],
      hourGroups: ['Grupo Fictício'],
      missingHeader: true,
    });
    expect(await getMeta(db, 'guri_course_name')).toBeNull();
    expect(await getMeta(db, 'guri_curriculum_version')).toBeNull();
    expect(await getMeta(db, 'guri_course_emec')).toBeNull();
  });

  it('guri-report-bad-redirect: erro de parse do relatório sem nenhum GET no redirect, e nenhum log ou erro com a URL do relatório', async () => {
    const lines: string[] = [];
    const spies = (['log', 'info', 'warn', 'error'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation((...args: unknown[]) => {
        lines.push(args.map(String).join(' '));
      }),
    );
    try {
      await scenario('guri-report-bad-redirect');
      const r = await sync({ sources: ['guri'] });
      expect(r.guri).toMatchObject({ ran: true, errorCode: 'parse_integralizacao' });
      expect(reportRequests()).toEqual(['POST /guri/pta/relatorios/geraRelatorio', 'POST /guri/pta/relatorios/geraRelatorio']);
      expect(await listAcademicComponents(db)).toEqual([]);
      expect(await listAcademicAttempts(db)).toEqual([]);
      const stored = JSON.stringify([await db.all('SELECT * FROM sync_runs'), await notifications(), await db.all('SELECT * FROM meta')]);
      expect(stored).not.toContain('visualizaRelatorio');
      expect(JSON.stringify(r)).not.toContain('visualizaRelatorio');
      expect(lines.join('\n')).not.toContain('visualizaRelatorio');
    } finally {
      for (const s of spies) s.mockRestore();
    }
  });
});

describe('syncGuri: eventos de nota do push (add-push-notifications §6.3)', () => {
  const pushEvents = () => db.all<{ kind: string; dedupe_key: string; data_json: string }>('SELECT kind, dedupe_key, data_json FROM push_events ORDER BY id');
  const graded = async () => (await listAcademicAttempts(db)).filter((a) => a.grade !== null);

  it('a primeira leitura do Histórico não grava evento', async () => {
    await setMeta(db, 'push_active', '1');
    await sync({ sources: ['guri'] });
    expect((await graded()).length).toBeGreaterThan(0);
    expect(await pushEvents()).toEqual([]);
  });

  it('nota que aparece grava um evento source guri, sem o valor nem na chave; a mesma nota não gera outro', async () => {
    await setMeta(db, 'push_active', '1');
    await sync({ sources: ['guri'] });
    const target = (await graded()).find((a) => a.grade !== 0)!;
    await db.run('UPDATE academic_attempts SET grade = NULL WHERE code = ? AND term_year = ? AND term_period = ?', [target.code, target.term_year, target.term_period]);
    await sync({ sources: ['guri'], now: NOW + 1800 });
    const events = await pushEvents();
    expect(events).toHaveLength(1);
    expect(events[0]!.kind).toBe('grade');
    expect(events[0]!.dedupe_key).toBe(`grade:g:${target.code}:${target.term_year}:${target.term_period}:${NOW + 1800}`);
    expect(JSON.parse(events[0]!.data_json)).toEqual({ source: 'guri', code: target.code, name: target.name });
    expect(events[0]!.data_json).not.toContain(String(target.grade));
    await sync({ sources: ['guri'], now: NOW + 3600 });
    expect(await pushEvents()).toHaveLength(1);
  });

  it('nota trocada também gera evento', async () => {
    await setMeta(db, 'push_active', '1');
    await sync({ sources: ['guri'] });
    const target = (await graded())[0]!;
    await db.run('UPDATE academic_attempts SET grade = ? WHERE code = ? AND term_year = ? AND term_period = ?', [
      (target.grade ?? 0) + 1,
      target.code,
      target.term_year,
      target.term_period,
    ]);
    await sync({ sources: ['guri'], now: NOW + 1800 });
    expect((await pushEvents()).map((e) => e.dedupe_key)).toEqual([`grade:g:${target.code}:${target.term_year}:${target.term_period}:${NOW + 1800}`]);
  });

  it('Histórico vazio já lido gera evento na primeira nota (aluno do primeiro semestre)', async () => {
    await setMeta(db, 'push_active', '1');
    await sync({ sources: ['guri'] });
    const count = (await graded()).length;
    await db.run('DELETE FROM academic_attempts'); // lido antes e vazio; o carimbo continua
    await sync({ sources: ['guri'], now: NOW + 1800 });
    expect(await pushEvents()).toHaveLength(count);
  });

  it("sem meta.push_active = '1', nenhum evento", async () => {
    await sync({ sources: ['guri'] });
    await db.run('DELETE FROM academic_attempts');
    await sync({ sources: ['guri'], now: NOW + 1800 });
    expect(await pushEvents()).toEqual([]);
  });
});

describe('syncGuri: notificações de frequência', () => {
  it('cenário new-absence gera new_absence com o texto exato, uma vez só', async () => {
    await sync();
    await scenario('new-absence');
    await sync();
    await sync();
    const abs = await byKind('new_absence');
    expect(abs).toHaveLength(1);
    expect(abs[0]).toMatchObject({
      title: 'Falta registrada em Estruturas de Dados II',
      body: 'Frequência até agora: 85,0%',
      dedupe_key: 'abs:100101:9',
      course_id: 101,
      url: '/app/cadeiras/m101',
    });
    expect(await guriClass(100101)).toMatchObject({ aulas_lancadas: 60, faltas: 9 });
  });

  it('cenário attendance-risk leva AL9003 de atenção a risco e gera attendance_risk uma vez', async () => {
    await sync();
    await scenario('attendance-risk');
    await sync();
    await sync();
    const risk = await byKind('attendance_risk');
    expect(risk).toHaveLength(1);
    expect(risk[0]).toMatchObject({
      title: 'Frequência em risco em Engenharia de Software I',
      body: '72,7% · o mínimo é 75%',
      dedupe_key: 'risk:100103:risco',
    });
    // As 2 faltas novas também são falta registrada.
    expect((await byKind('new_absence')).map((n) => n.dedupe_key)).toEqual(['abs:100103:6']);
  });

  it('queda de ok para atenção gera attendance_risk "em atenção"; voltar a ok não notifica', async () => {
    await sync();
    // AL9001 59/51 (86,4) → 60/51 (85,0, ok) → 61/51 (83,6, atenção).
    mock.state.guri.extraFaltas.set(100101, 2);
    await sync();
    const risk = await byKind('attendance_risk');
    expect(risk.map((n) => [n.title, n.body, n.dedupe_key])).toEqual([
      ['Frequência em atenção em Estruturas de Dados II', '83,6% · o mínimo é 75%', 'risk:100101:atencao'],
    ]);
    mock.state.guri.extraFaltas.delete(100101);
    await sync();
    expect(await byKind('attendance_risk')).toHaveLength(1);
  });
});

describe('syncGuri: vínculos', () => {
  it('vínculo manual (e none) é preservado pela sincronização', async () => {
    await sync();
    await db.transaction(async (tx) => {
      await upsertCourseLink(tx, { moodle_course_id: 104, guri_plano_id: 100001, source: 'manual' });
      await upsertCourseLink(tx, { moodle_course_id: 101, guri_plano_id: null, source: 'none' });
    });
    await sync();
    expect(await listCourseLinks(db)).toEqual([
      { moodle_course_id: 101, guri_plano_id: null, source: 'none' },
      { moodle_course_id: 102, guri_plano_id: 100102, source: 'auto' },
      { moodle_course_id: 103, guri_plano_id: 100103, source: 'auto' },
      { moodle_course_id: 104, guri_plano_id: 100001, source: 'manual' },
    ]);
  });
});

describe('runSync: fontes independentes e pausas', () => {
  it('falha do GURI (sem rede) não impede o Moodle', async () => {
    guri = new GuriClient({ baseUrl: 'http://127.0.0.1:9/guri', http: createFetchHttpClient({ userAgent: 'test', timeoutMs: 2000 }) });
    guri.hasSession = true;
    const r = await sync({}, { login: ['moodle'] });
    expect(r.moodle).toEqual({ ran: true, errorCode: null, authCode: null });
    expect(r.guri).toMatchObject({ ran: true, errorCode: 'guri_unavailable', authCode: null });
    expect(await db.get('SELECT COUNT(*) AS n FROM courses')).toEqual({ n: 10 });
    const runs = await db.all<{ source: string; ok: number }>('SELECT source, ok FROM sync_runs ORDER BY id');
    expect(runs).toEqual([
      { source: 'moodle', ok: 1 },
      { source: 'guri', ok: 0 },
    ]);
  });

  it('falha do Moodle não impede o GURI', async () => {
    await scenario('moodle-ajax-502-once');
    const r = await sync();
    expect(r.moodle).toMatchObject({ errorCode: 'network' });
    expect(r.guri).toMatchObject({ ran: true, errorCode: null });
    expect(await getMeta(db, 'current_term')).toBe('2026-2');
  });

  it('sessão expirada no meio: pausa session_expired sem login', async () => {
    await sync();
    await scenario('expired-session');
    const r = await sync({ sources: ['guri'] });
    expect(r.guri.authCode).toBe('session_expired');
    expect(guriLogins()).toBe(1);
    const err = await byKind('sync_error');
    expect(err).toHaveLength(1);
    expect(err[0]).toMatchObject({ title: 'Sessão do GURI expirou' });
  });

  it('GURI sem sessão pausa session_expired sem login', async () => {
    const r = await sync({ sources: ['guri'] }, { login: [] });
    expect(r.guri.authCode).toBe('session_expired');
    expect(guriLogins()).toBe(0);
  });

  it('sem cliente do GURI a fonte é pulada', async () => {
    const r = await runSync({ db, moodle, now: NOW, authProblem: { ...NO_PAUSE }, sources: ['guri'] });
    expect(r.guri.ran).toBe(false);
  });

  it('abortada durante o GURI: para sem gravar a frequência', async () => {
    const controller = new AbortController();
    const http = countingHttp();
    guri = new GuriClient({
      baseUrl: `${mock.url}/guri`,
      http: {
        send: async (req) => {
          const res = await http.send(req);
          if (req.url.includes('/pta/diario/')) controller.abort();
          return res;
        },
        clearCookies: () => http.clearCookies(),
        exportCookies: () => http.exportCookies(),
        importCookies: (s) => http.importCookies(s),
      },
    });
    const r = await sync({ sources: ['guri'], signal: controller.signal });
    expect(r.aborted).toBe(true);
    expect(await db.get('SELECT COUNT(*) AS n FROM guri_classes')).toEqual({ n: 0 });
    expect(await getMeta(db, 'last_guri_sync_at')).toBeNull();
  });
});
