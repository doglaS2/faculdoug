// Integração: core + mock + SQLite em memória (design.md §6.11, tasks F1.4). TZ=UTC no processo.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../apps/server/src/db-node';
import { startMock, type RunningMock } from '../../../mock-unipampa/src/server';
import { runMigrations } from '../db/migrations';
import { getMeta, setMeta } from '../db/repositories/meta';
import type { NotificationRow } from '../db/repositories/notifications';
import { createFetchHttpClient } from '../http/fetch-client';
import type { HttpClient } from '../http/types';
import { MoodleClient } from '../moodle/client';
import { activitiesWithIsNew } from '../queries/activities';
import { runSync, type RunSyncOptions } from './engine';
import { MAX_PAGE_READS } from './board-sync';

const NOW = Date.parse('2026-11-26T15:00:00Z') / 1000; // 12:00 em São Paulo, termo 2026/2
const NO_PAUSE = { moodle: null, guri: null } as const;

let mock: RunningMock;
let db: NodeDb;
let moodle: MoodleClient;
let requests: string[];

function countingHttp(): HttpClient {
  const inner = createFetchHttpClient({ userAgent: 'test' });
  return {
    send: (req) => {
      requests.push(`${req.method} ${new URL(req.url).pathname}${new URL(req.url).search}`);
      return inner.send(req);
    },
    clearCookies: () => inner.clearCookies(),
    exportCookies: () => inner.exportCookies(),
    importCookies: (s) => inner.importCookies(s),
  };
}

const scenario = (name: string) =>
  fetch(`${mock.url}/__scenario`, { method: 'POST', body: JSON.stringify({ name }), headers: { 'content-type': 'application/json' } });

const loggedIn = new WeakSet<MoodleClient>();
const sync = async (over: Partial<RunSyncOptions> = {}, opts: { login: boolean } = { login: true }) => {
  if (opts.login && !loggedIn.has(moodle)) {
    await moodle.login('0000000000', 'senha-teste');
    loggedIn.add(moodle);
  }
  return runSync({ db, moodle, now: NOW, authProblem: { ...NO_PAUSE }, ...over });
};

/** Sincroniza até não sobrar página pendente do quadro (teto de 10 por execução, add-task-board §4.2). */
const settle = async () => {
  await sync();
  for (let i = 1; i < 6 && (await db.all('SELECT cmid FROM board_moodle_items WHERE page_needed = 1')).length > 0; i++) await sync({ now: NOW + 60 * i });
};

const notifications = () => db.all<NotificationRow>('SELECT * FROM notifications ORDER BY id');
const kinds = async () => (await notifications()).map((n) => n.kind);
const assignReads = () => requests.filter((r) => r.startsWith('GET /moodle/mod/assign/view.php')).length;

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
  moodle = new MoodleClient({ baseUrl: `${mock.url}/moodle`, http: countingHttp() });
});
afterEach(() => {
  db.close();
});

describe('syncMoodle: primeira sincronização', () => {
  it('roda com TZ=UTC no processo', () => {
    expect(process.env.TZ).toBe('UTC');
  });

  it('grava cursos com termo, nome, prazos, conteúdo e status, sem enxurrada de new_activity', async () => {
    const r = await sync();
    expect(r.moodle).toEqual({ ran: true, errorCode: null, authCode: null });

    const courses = await db.all<{ id: number; term_year: number | null; term_period: number | null }>(
      'SELECT id, term_year, term_period FROM courses ORDER BY id',
    );
    expect(courses).toHaveLength(10);
    expect(courses.find((c) => c.id === 104)).toEqual({ id: 104, term_year: 2026, term_period: 2 });
    expect(courses.find((c) => c.id === 206)).toEqual({ id: 206, term_year: null, term_period: null });
    expect(await getMeta(db, 'first_name')).toBe('Aluno');
    expect(await getMeta(db, 'last_moodle_sync_at')).toBe(String(NOW));

    expect((await db.all('SELECT event_id FROM deadlines')).length).toBe(3);
    expect(await db.all('SELECT number, title FROM sections WHERE course_id = 101 ORDER BY number')).toHaveLength(3);
    const acts = await db.all<{ modname: string }>('SELECT modname FROM activities WHERE course_id = 101');
    expect(acts).toHaveLength(6);
    expect(acts.some((a) => a.modname === 'label')).toBe(false);
    // conteúdo só das 4 cadeiras atuais
    const withContents = await db.all<{ id: number }>('SELECT id FROM courses WHERE contents_synced_at IS NOT NULL ORDER BY id');
    expect(withContents.map((c) => c.id)).toEqual([101, 102, 103, 104]);

    // Páginas por gatilho (add-task-board §4.2): prazos futuros primeiro, depois as sem prazo, no máximo 10.
    const status = await db.all<{ cmid: number; submitted: number; feedback_hash: string | null }>(
      'SELECT cmid, submitted, feedback_hash FROM assignment_status ORDER BY cmid',
    );
    expect(status.map((s) => s.cmid)).toEqual([5011, 5021, 5031, 5101, 5106, 5108]);
    // A segunda execução lê o resto, inclusive a tarefa entregue e avaliada (prazo passado vem por último).
    await sync({ now: NOW + 60 });
    const again = await db.all<{ cmid: number; submitted: number; feedback_hash: string | null }>('SELECT cmid, submitted, feedback_hash FROM assignment_status');
    expect(again.find((s) => s.cmid === 5012)).toMatchObject({ submitted: 1, feedback_hash: expect.stringMatching(/^[0-9a-f]{64}$/) as unknown });

    const ks = await kinds();
    expect(ks).not.toContain('new_activity');
    expect(ks).not.toContain('new_assignment');
    expect(ks).not.toContain('feedback');
  });

  it('deadline_24h para o prazo de 12 h, deadline_72h para o de 48 h e nada para o de 10 dias, com os textos exatos', async () => {
    await sync();
    const list = await notifications();
    const d24 = list.filter((n) => n.kind === 'deadline_24h');
    const d72 = list.filter((n) => n.kind === 'deadline_72h');
    expect(d24).toHaveLength(1);
    expect(d72).toHaveLength(1);
    // NOW + 12 h = 2026-11-27 03:00 UTC = 27/11 00:00 em São Paulo
    expect(d24[0]).toMatchObject({
      title: 'Vence em menos de 24 h: Trabalho de Listas Encadeadas',
      body: 'Estruturas de Dados II · 27/11 às 00:00',
      dedupe_key: 'd24:9001',
      course_id: 101,
    });
    expect(d72[0]).toMatchObject({
      title: 'Vence em até 3 dias: Lista de Exercícios 3',
      body: 'Calculo Numerico · 28/11 às 12:00',
      dedupe_key: 'd72:9002',
    });
    expect(list.some((n) => n.dedupe_key.endsWith(':9003'))).toBe(false);
  });

  it('questionário em Entregue não ganha lembrete de 24 h; o que não foi entregue ganha (add-task-board §7)', async () => {
    const quiz = (id: number, cmid: number, name: string) => ({ id, courseid: 104, cmid, instance: id, name, modulename: 'quiz', offsetSeconds: 20 * 3600 });
    mock.state.moodle.extraEvents.push(quiz(9101, 5112, 'Quiz de UML'), quiz(9102, 5111, 'Quiz de Requisitos'));
    await settle();
    const d24 = (await notifications()).filter((n) => n.kind === 'deadline_24h').map((n) => n.dedupe_key);
    expect(d24).toContain('d24:9102');
    expect(d24).not.toContain('d24:9101');
  });

  it('importa a notificação do fórum e descarta assign_due_soon', async () => {
    await sync();
    await sync({ now: NOW + 60 });
    const mn = (await notifications()).filter((n) => n.kind === 'moodle_notification');
    expect(mn).toHaveLength(1);
    expect(mn[0]).toMatchObject({ dedupe_key: 'mn:802', title: 'Novo tópico no fórum de Cálculo Numérico' });
    expect(mn[0]!.body.length).toBeLessThanOrEqual(200);
  });

  it('prazo de tarefa já enviada para avaliação não gera lembrete', async () => {
    mock.state.moodle.submittedCms.add(5011);
    await sync();
    const keys = (await notifications()).map((n) => n.dedupe_key);
    expect(keys).not.toContain('d24:9001');
    expect(keys).toContain('d72:9002');
  });
});

describe('syncMoodle: idempotência e mudanças', () => {
  it('segunda sincronização sem mudanças: zero notificações novas', async () => {
    await sync();
    const first = (await notifications()).length;
    expect(first).toBeGreaterThan(0);
    await sync({ now: NOW + 1800 });
    expect((await notifications()).length).toBe(first);
  });

  it('cenário new-activity gera new_assignment com o texto exato', async () => {
    await sync();
    await scenario('new-activity');
    await sync({ now: NOW + 1800 });
    const na = (await notifications()).filter((n) => n.kind === 'new_assignment');
    expect(na).toHaveLength(1);
    expect(na[0]).toMatchObject({
      title: 'Nova tarefa em Calculo Numerico: Trabalho Final',
      body: 'Abra para ver o prazo.',
      dedupe_key: 'cm:5029',
      course_id: 102,
    });
    await sync({ now: NOW + 3600 });
    expect((await notifications()).filter((n) => n.kind === 'new_assignment')).toHaveLength(1);
  });

  it('atividade nova que não é tarefa gera new_activity com o modname traduzido', async () => {
    await sync();
    await db.run('DELETE FROM activities WHERE cmid = 5022');
    await sync({ now: NOW + 1800 });
    const na = (await notifications()).filter((n) => n.kind === 'new_activity');
    expect(na).toHaveLength(1);
    expect(na[0]).toMatchObject({ title: 'Novo em Calculo Numerico: Calculadora online', body: 'Link', dedupe_key: 'cm:5022' });
  });

  it('cenário feedback gera feedback com nota', async () => {
    await settle();
    await scenario('feedback');
    await sync({ now: NOW + 1800 });
    const fb = (await notifications()).filter((n) => n.kind === 'feedback');
    expect(fb).toHaveLength(1);
    expect(fb[0]).toMatchObject({
      title: 'Feedback do professor: Relatório de Laboratório',
      body: 'Estruturas de Dados II · Nota: 9,0 / 10,0',
      course_id: 101,
    });
    expect(fb[0]!.dedupe_key).toMatch(/^fb:5013:[0-9a-f]{64}$/);
    await sync({ now: NOW + 3600 });
    expect((await notifications()).filter((n) => n.kind === 'feedback')).toHaveLength(1);
  });

  it('prazo removido some de deadlines', async () => {
    await sync();
    mock.state.moodle.hiddenEvents.add(9002);
    await sync({ now: NOW + 1800 });
    const ids = (await db.all<{ event_id: number }>('SELECT event_id FROM deadlines ORDER BY event_id')).map((d) => d.event_id);
    expect(ids).toEqual([9001, 9003]);
  });

  it('atividade removida do retrato é apagada, perde o status e não é lida', async () => {
    await settle();
    expect(await db.get('SELECT cmid FROM assignment_status WHERE cmid = 5013')).toBeDefined();
    mock.state.moodle.removedCms.add(5013);
    requests = [];
    await sync({ now: NOW + 2 * 86400 }); // tudo vencido: todas as tarefas restantes seriam relidas
    expect(await db.get('SELECT cmid FROM activities WHERE cmid = 5013')).toBeUndefined();
    expect(await db.get('SELECT cmid FROM assignment_status WHERE cmid = 5013')).toBeUndefined();
    expect(requests.some((r) => r.includes('view.php?id=5013'))).toBe(false);
  });

  it('isNew é falso para a primeira sincronização e verdadeiro para a atividade nova', async () => {
    await sync();
    expect((await activitiesWithIsNew(db, 102, NOW)).every((a) => !a.isNew)).toBe(true);
    await scenario('new-activity');
    await sync({ now: NOW + 3600 });
    const acts = await activitiesWithIsNew(db, 102, NOW + 3600);
    expect(acts.filter((a) => a.isNew).map((a) => a.cmid)).toEqual([5029]);
    // passados 7 dias, deixa de ser nova
    expect((await activitiesWithIsNew(db, 102, NOW + 3600 + 8 * 86400)).some((a) => a.isNew)).toBe(false);
  });
});

describe('syncMoodle: eventos de push (add-push-notifications §6.2, §6.3)', () => {
  const pushEvents = () => db.all<{ kind: string; dedupe_key: string; data_json: string }>('SELECT kind, dedupe_key, data_json FROM push_events ORDER BY id');
  const activate = () => setMeta(db, 'push_active', '1');

  it('primeiro sync não grava evento, mesmo com o push ativo', async () => {
    await activate();
    await sync();
    expect(await pushEvents()).toEqual([]);
  });

  it('assign e quiz novos geram new_activity; outro modname não', async () => {
    await activate();
    await sync();
    await db.run('DELETE FROM activities WHERE cmid IN (5022, 5032)'); // url e quiz voltam como novos
    await scenario('new-activity'); // assign 5029
    await sync({ now: NOW + 1800 });
    const events = await pushEvents();
    expect(events.map((e) => [e.kind, e.dedupe_key]).sort()).toEqual([
      ['new_activity', 'new:5029'],
      ['new_activity', 'new:5032'],
    ]);
    const quiz = events.find((e) => e.dedupe_key === 'new:5032')!;
    expect(JSON.parse(quiz.data_json)).toEqual({ cmid: 5032, courseId: expect.any(Number) as unknown, name: 'Questionário de revisão', modname: 'quiz' });
    await sync({ now: NOW + 3600 });
    expect(await pushEvents()).toHaveLength(2);
  });

  it('nota nova gera grade sem o valor; a mesma nota lida de novo não gera', async () => {
    await activate();
    await settle();
    await scenario('feedback');
    await sync({ now: NOW + 1800 });
    const events = await pushEvents();
    expect(events).toHaveLength(1);
    expect(events[0]!.kind).toBe('grade');
    expect(events[0]!.dedupe_key).toBe(`grade:m:5013:${NOW + 1800}`);
    expect(JSON.parse(events[0]!.data_json)).toEqual({ source: 'moodle', cmid: 5013, courseId: 101, name: 'Relatório de Laboratório' });
    expect(events[0]!.data_json).not.toMatch(/9,0/);
    expect(events[0]!.dedupe_key).not.toMatch(/9,0/);
    await sync({ now: NOW + 2 * 86400 }); // tudo vencido: relê todas as tarefas
    expect(await pushEvents()).toHaveLength(1);
  });

  it('sem meta.push_active = 1, nenhum evento é gravado', async () => {
    await sync();
    await db.run('DELETE FROM activities WHERE cmid = 5032');
    await scenario('feedback');
    await sync({ now: NOW + 1800 });
    await setMeta(db, 'push_active', '0');
    await db.run('DELETE FROM activities WHERE cmid = 5022');
    await sync({ now: NOW + 3600 });
    expect(await pushEvents()).toEqual([]);
  });
});

describe('syncMoodle: limite de leituras de página', () => {
  it(`lê no máximo ${MAX_PAGE_READS} páginas por execução (fixture com 40 tarefas novas), prazos futuros primeiro`, async () => {
    mock.state.moodle.bulkAssigns = 40;
    await sync();
    expect(assignReads()).toBeLessThanOrEqual(MAX_PAGE_READS);
    expect(requests.filter((r) => /^GET \/moodle\/mod\/(assign|quiz)\/view\.php/.test(r))).toHaveLength(MAX_PAGE_READS);
    const read = (await db.all<{ cmid: number }>('SELECT cmid FROM assignment_status')).map((r) => r.cmid);
    expect(read).toEqual(expect.arrayContaining([5011, 5021, 5031]));
    // As execuções seguintes leem o resto, 10 de cada vez, até não sobrar página pendente.
    let pending = (await db.all('SELECT cmid FROM board_moodle_items WHERE page_needed = 1')).length;
    for (let i = 1; pending > 0 && i < 10; i++) {
      requests = [];
      await sync({ now: NOW + 1800 * i });
      expect(requests.filter((r) => /^GET \/moodle\/mod\/(assign|quiz)\/view\.php/.test(r)).length).toBeLessThanOrEqual(MAX_PAGE_READS);
      pending = (await db.all('SELECT cmid FROM board_moodle_items WHERE page_needed = 1')).length;
    }
    expect(pending).toBe(0);
    expect(await db.all('SELECT cmid FROM assignment_status')).toHaveLength(53);
  });
});

describe('runSync: erros e pausas', () => {
  it('sem rede: error_code network', async () => {
    moodle = new MoodleClient({ baseUrl: 'http://127.0.0.1:1/moodle', http: createFetchHttpClient({ userAgent: 't', timeoutMs: 2000 }) });
    const r = await sync({}, { login: false });
    expect(r.moodle.errorCode).toBe('network');
  });

  it('servicerequireslogin no meio com o cookie ainda válido: restaura e termina', async () => {
    await sync();
    await scenario('moodle-ajax-reject-once');
    const posts = mock.state.counters.moodleLoginPosts;
    const r = await sync({ now: NOW + 1800 });
    expect(r.moodle.errorCode).toBeNull();
    expect(r.moodle.authCode).toBeNull();
    expect(mock.state.counters.moodleLoginPosts).toBe(posts);
  });

  it('requireloginerror numa cadeira com a sessão viva: pula só ela, sem restore e sem session_expired', async () => {
    await sync();
    const before = await db.all('SELECT cmid FROM activities WHERE course_id = 101 ORDER BY cmid');
    mock.state.moodleDeniedCourses.add(101);
    requests = [];
    const r = await sync({ now: NOW + 1800 });
    expect(r.moodle).toEqual({ ran: true, errorCode: null, authCode: null });
    expect(await getMeta(db, 'auth_problem_moodle')).toBeNull();
    expect(requests.filter((q) => q.startsWith('GET /moodle/my/'))).toHaveLength(0);
    expect(requests.filter((q) => q.includes('info=core_course_get_updates_since'))).toHaveLength(3);
    expect(requests.some((q) => q.includes('index.php?id=101'))).toBe(false);
    // O conteúdo já gravado da cadeira recusada fica como estava; as outras seguem atualizadas.
    expect(await db.all('SELECT cmid FROM activities WHERE course_id = 101 ORDER BY cmid')).toEqual(before);
    expect(await db.get<{ contents_synced_at: number }>('SELECT contents_synced_at FROM courses WHERE id = 101')).toEqual({ contents_synced_at: NOW });
    expect(await db.get<{ contents_synced_at: number }>('SELECT contents_synced_at FROM courses WHERE id = 102')).toEqual({ contents_synced_at: NOW + 1800 });
  });

  it('sessão morta no servidor', async () => {
    await sync();
    await scenario('expired-session');
    const r = await sync({ now: NOW + 1800 });
    expect(r.moodle.authCode).toBe('session_expired');
    expect(await getMeta(db, 'auth_problem_moodle')).toBe('session_expired');
    const err = (await notifications()).filter((n) => n.kind === 'sync_error');
    expect(err).toHaveLength(1);
    expect(err[0]).toMatchObject({ title: 'Sessão do Moodle expirou' });
    expect(mock.state.counters.moodleLoginPosts).toBe(1);
  });

  it('502 HTML no meio do sync', async () => {
    await sync();
    await scenario('moodle-ajax-502-once');
    const r = await sync({ now: NOW + 1800 });
    expect(r.moodle.errorCode).toBe('network');
    expect(r.moodle.authCode).toBeNull();
    expect(await kinds()).not.toContain('sync_error');
  });

  it('abortada: para sem gravar e não fecha o sync_run', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const r = await sync({ signal: ctrl.signal });
    expect(r.aborted).toBe(true);
    expect(await db.all('SELECT * FROM courses')).toHaveLength(0);
    const run = await db.get<{ finished_at: number | null }>('SELECT finished_at FROM sync_runs');
    expect(run?.finished_at).toBeNull();
  });

  it('sources limita as fontes', async () => {
    const r = await sync({ sources: ['guri'] });
    expect(r.moodle.ran).toBe(false);
    expect(await db.all('SELECT * FROM sync_runs')).toHaveLength(0);
  });
});
