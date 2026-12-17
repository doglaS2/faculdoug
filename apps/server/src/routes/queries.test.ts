// F1.6: rotas de leitura validadas contra um espelho zod dos tipos de core/src/api-types.ts.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFetchHttpClient, getMeta, GuriClient, formatTz, MoodleClient, replaceRuWeek, setMeta } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { startMock, type RunningMock } from '../../../../packages/mock-unipampa/src/server';
import { loadConfig, REPO_ROOT } from '../config';
import { type AppContext } from '../context';
import { createTestApp, type TestApp } from '../test-support/context';
import { createLogger } from '../security';

// ---------- espelho zod de api-types.ts ----------
const ISO = z.iso.datetime();
const Term = z.object({ year: z.number().int(), period: z.union([z.literal(1), z.literal(2), z.literal(3)]), label: z.string() }).strict();
const Deadline = z
  .object({
    eventId: z.number().int(),
    cmid: z.number().int().nullable(),
    courseId: z.number().int(),
    courseName: z.string(),
    courseColor: z.number().int().min(0).max(7),
    name: z.string(),
    modname: z.string(),
    dueAt: ISO,
    overdue: z.boolean(),
    submitted: z.boolean().nullable(),
    url: z.string(),
  })
  .strict();
const Notification = z
  .object({
    id: z.number().int(),
    kind: z.string(),
    title: z.string(),
    body: z.string(),
    url: z.string().nullable(),
    courseId: z.number().int().nullable(),
    createdAt: ISO,
    readAt: ISO.nullable(),
  })
  .strict();
const AttendanceSummary = z
  .object({
    guriPlanoId: z.number().int(),
    courseName: z.string(),
    aulasLancadas: z.number().int(),
    presencas: z.number().int().nullable(),
    justificadas: z.number().int().nullable(),
    faltas: z.number().int(),
    frequencia: z.number().nullable(),
    status: z.enum(['ok', 'atencao', 'risco']),
  })
  .strict();
const Note = z
  .object({
    id: z.number().int(),
    text: z.string(),
    color: z.enum(['amarelo', 'rosa', 'lilas', 'verde', 'azul', 'pessego']),
    x: z.number(),
    y: z.number(),
    z: z.number().int(),
    courseId: z.number().int().nullable(),
    dueDate: z.string().nullable(),
    pinned: z.boolean(),
    done: z.boolean(),
    createdAt: ISO,
    updatedAt: ISO,
  })
  .strict();
const CourseCard = z
  .object({
    id: z.string().regex(/^[mg]\d+$/),
    moodleCourseId: z.number().int().nullable(),
    guriPlanoId: z.number().int().nullable(),
    name: z.string(),
    color: z.number().int().min(0).max(7),
    term: Term.nullable(),
    moodleUrl: z.string().nullable(),
    pendingCount: z.number().int().min(0),
    attendance: AttendanceSummary.nullable(),
    badges: z.array(z.literal('sem-moodle')),
  })
  .strict();
const Activity = z
  .object({ cmid: z.number().int(), name: z.string(), modname: z.string(), url: z.string().nullable(), isNew: z.boolean() })
  .strict();
const AssignmentStatus = z
  .object({
    cmid: z.number().int(),
    name: z.string(),
    submissionStatus: z.string().nullable(),
    gradingStatus: z.string().nullable(),
    dueText: z.string().nullable(),
    timeRemainingText: z.string().nullable(),
    files: z.array(z.string()),
    grade: z.string().nullable(),
    feedbackText: z.string().nullable(),
    submitted: z.boolean(),
    checkedAt: ISO,
  })
  .strict();
const DashboardResponse = z
  .object({
    firstName: z.string().nullable(),
    term: Term,
    nextDeadline: Deadline.nullable(),
    upcoming: z.array(Deadline),
    attendance: z.array(AttendanceSummary),
    recent: z.array(Notification),
    pinnedNotes: z.array(Note),
  })
  .strict();
const CourseDetail = z
  .object({
    course: CourseCard,
    sections: z.array(z.object({ id: z.number().int(), title: z.string(), activities: z.array(Activity) }).strict()),
    assignments: z.array(AssignmentStatus),
    attendance: z
      .object({
        summary: AttendanceSummary,
        records: z.array(
          z.object({ date: z.string(), modalidade: z.string().nullable(), tipo: z.string().nullable(), conteudo: z.string().nullable(), status: z.string() }),
        ),
      })
      .nullable(),
    notes: z.array(Note),
  })
  .strict();
const GoogleEvent = z
  .object({
    id: z.string(),
    calendarName: z.string(),
    calendarColor: z.string().nullable(),
    title: z.string(),
    allDay: z.boolean(),
    startAt: z.string().datetime().nullable(),
    endAt: z.string().datetime().nullable(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    location: z.string().nullable(),
    htmlLink: z.string().nullable(),
    meetUrl: z.string().nullable(),
    invite: z.enum(['pending', 'tentative', 'accepted']).nullable(),
    organizerName: z.string().nullable(),
  })
  .strict();
const RuMeal = z
  .object({
    meal: z.enum(['lunch', 'dinner']),
    main: z.string().nullable(),
    sides: z.string().nullable(),
    garnish: z.string().nullable(),
    vegetarian: z.string().nullable(),
    salad: z.string().nullable(),
    dessert: z.string().nullable(),
    juice: z.string().nullable(),
  })
  .strict();
const ClassSession = z
  .object({
    code: z.string(),
    name: z.string(),
    start: z.string().regex(/^\d{2}:\d{2}$/),
    end: z.string().regex(/^\d{2}:\d{2}$/),
    room: z.string().nullable(),
    kind: z.enum(['teorica', 'pratica', 'extensao']),
    teachers: z.array(z.object({ name: z.string(), email: z.string().nullable() }).strict()),
  })
  .strict();
const CalendarResponse = z
  .object({
    scheduleSynced: z.boolean(),
    days: z.array(
      z
        .object({
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          deadlines: z.array(Deadline),
          notes: z.array(Note),
          events: z.array(GoogleEvent),
          meals: z.array(RuMeal),
          classes: z.array(ClassSession),
          tasks: z.array(
            z
              .object({
                id: z.number().int(),
                title: z.string(),
                dueAt: ISO,
                courseName: z.string().nullable(),
                column: z.enum(['todo', 'doing', 'blocked', 'ready', 'delivered', 'expired']),
              })
              .strict(),
          ),
        })
        .strict(),
    ),
  })
  .strict();
const GuriClassRef = z.object({ planoId: z.number().int(), code: z.string(), name: z.string(), term: Term.nullable() }).strict();
const MoodleCourseRef = z.object({ id: z.number().int(), name: z.string(), term: Term.nullable() }).strict();
const LinksResponse = z
  .object({
    links: z.array(
      z
        .object({
          moodleCourseId: z.number().int(),
          moodleName: z.string(),
          guriPlanoId: z.number().int().nullable(),
          guriName: z.string().nullable(),
          source: z.enum(['auto', 'manual', 'none']),
        })
        .strict(),
    ),
    guriUnlinked: z.array(GuriClassRef),
    moodleUnlinked: z.array(MoodleCourseRef),
  })
  .strict();
const HoursResponse = z
  .object({
    groups: z.array(z.object({ grupo: z.string(), periodo: z.string(), chSolicitada: z.number(), chAprovada: z.number() }).strict()),
    requests: z.array(
      z
        .object({ codigo: z.string(), titulo: z.string(), cargaSolicitada: z.number(), status: z.string(), cargaAprovada: z.number().nullable() })
        .strict(),
    ),
  })
  .strict();

// ---------- ambiente ----------
const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}` };
const MUT = { ...API, Origin: ORIGIN, 'content-type': 'application/json' };

let mock: RunningMock;
let dataDir: string;
let ctx: AppContext;
let app: TestApp['app'];
let t: TestApp;

const req = (path: string, init: RequestInit = {}) => app.request(`${ORIGIN}${path}`, init);
const getJson = async <T>(path: string, schema: z.ZodType<T>): Promise<T> => {
  const res = await req(path, { headers: API });
  expect(res.status).toBe(200);
  return schema.parse(await res.json());
};

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-q-'));
  const config = {
    ...loadConfig({}),
    port: PORT,
    dataDir,
    moodleBaseUrl: `${mock.url}/moodle`,
    guriBaseUrl: `${mock.url}/guri/`,
    webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'),
  };
  t = await createTestApp({
    config,
    logger: createLogger({ write: () => undefined }),
    createMoodleClient: () => new MoodleClient({ baseUrl: config.moodleBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
    createGuriClient: () => new GuriClient({ baseUrl: config.guriBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
  });
  ctx = t.ctx;
  app = t.app;
  // Fixa o termo atual em 2026/2 (o das fixtures), independente da data em que o teste roda.
  await setMeta(ctx.db, 'current_term', '2026-2');
  await setMeta(ctx.db, 'current_term_source', 'guri');
  const login = await req('/api/session', {
    method: 'POST',
    headers: MUT,
    body: JSON.stringify({ username: '0000000000', password: 'senha-teste' }),
  });
  expect(login.status).toBe(200);
  await ctx.scheduler.idle();
});
afterEach(async () => {
  await ctx.scheduler.stop();
  await t.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('GET /api/dashboard', () => {
  it('saudação, termo, próximos 14 dias e vence primeiro', async () => {
    const d = await getJson('/api/dashboard', DashboardResponse);
    expect(d.firstName).toBe('Aluno');
    expect(d.term).toEqual({ year: 2026, period: 2, label: '2º semestre de 2026' });
    expect(d.upcoming.map((u) => u.eventId)).toEqual([9001, 9002, 9003]);
    expect(d.nextDeadline?.eventId).toBe(9001);
    expect(d.nextDeadline).toMatchObject({ courseName: 'Estruturas de Dados II', courseColor: 101 % 8, submitted: false, cmid: 5011 });
    expect(d.recent.length).toBeGreaterThan(0);
    expect(d.recent.length).toBeLessThanOrEqual(10);
    expect(d.attendance.map((a) => [a.guriPlanoId, a.courseName, a.frequencia, a.status])).toEqual([
      [100102, 'Calculo Numerico', 100, 'ok'],
      [100103, 'Engenharia de Software I', 80, 'atencao'],
      [100101, 'Estruturas de Dados II', 86.4, 'ok'],
      [100001, 'Resolução de Problemas VI', 96.7, 'ok'],
    ]);
    expect(d.attendance.find((a) => a.guriPlanoId === 100101)).toMatchObject({ aulasLancadas: 59, presencas: 51, justificadas: 0, faltas: 8 });
    expect(d.pinnedNotes).toEqual([]);
  });

  it('nextDeadline ignora prazo de tarefa já enviada', async () => {
    await ctx.db.run('UPDATE assignment_status SET submitted = 1 WHERE cmid = 5011');
    const d = await getJson('/api/dashboard', DashboardResponse);
    expect(d.upcoming[0]).toMatchObject({ eventId: 9001, submitted: true });
    expect(d.nextDeadline?.eventId).toBe(9002);
  });

  it('prazo fora da janela de 14 dias e já vencido não entram em upcoming', async () => {
    const now = Math.floor(Date.now() / 1000);
    await ctx.db.run('UPDATE deadlines SET due_at = ? WHERE event_id = 9003', [now + 15 * 86400]);
    await ctx.db.run('UPDATE deadlines SET due_at = ? WHERE event_id = 9002', [now - 60]);
    const d = await getJson('/api/dashboard', DashboardResponse);
    expect(d.upcoming.map((u) => u.eventId)).toEqual([9001]);
  });
});

describe('GET /api/courses', () => {
  it('scope=current retorna só o termo atual, inclusive o shortname livre', async () => {
    const cards = await getJson('/api/courses?scope=current', z.array(CourseCard));
    expect(cards.map((c) => c.id).sort()).toEqual(['g100001', 'm101', 'm102', 'm103', 'm104']);
    expect(cards.every((c) => c.term?.year === 2026 && c.term.period === 2)).toBe(true);
    expect(cards.find((c) => c.id === 'm104')).toMatchObject({ moodleCourseId: 104, guriPlanoId: null, color: 0, badges: [], attendance: null });
    expect(cards.find((c) => c.id === 'm101')).toMatchObject({ guriPlanoId: 100101, attendance: { frequencia: 86.4, faltas: 8, status: 'ok' } });
    // Turma do GURI sem cadeira no Moodle: selo "sem-moodle", frequência, sem pendências.
    expect(cards.find((c) => c.id === 'g100001')).toEqual({
      id: 'g100001',
      moodleCourseId: null,
      guriPlanoId: 100001,
      name: 'Resolução de Problemas VI',
      color: 100001 % 8,
      term: { year: 2026, period: 2, label: '2º semestre de 2026' },
      moodleUrl: null,
      pendingCount: 0,
      attendance: expect.objectContaining({ guriPlanoId: 100001, aulasLancadas: 30, faltas: 1, frequencia: 96.7 }) as unknown,
      badges: ['sem-moodle'],
    });
  });

  it('past em ordem de termo decrescente, com termo nulo por último', async () => {
    const cards = await getJson('/api/courses?scope=past', z.array(CourseCard));
    expect(cards).toHaveLength(7);
    expect(cards.map((c) => c.term?.label ?? null)).toEqual([
      '1º semestre de 2026',
      '2º semestre de 2025',
      '1º semestre de 2025',
      '1º semestre de 2025',
      '1º semestre de 2025',
      '1º semestre de 2024',
      null,
    ]);
    expect(cards.at(-1)?.id).toBe('m206');
  });

  it('past lista a turma antiga só do GURI sem selo e sem frequência, sem duplicar a homônima do Moodle', async () => {
    const cards = await getJson('/api/courses?scope=past', z.array(CourseCard));
    // AL8002 (sem homônima) aparece; AL8001 tem "445001-ALGORITMOS E PROGRAMACAO" no mesmo termo e não.
    expect(cards.find((c) => c.id === 'g90002')).toMatchObject({ name: 'Introdução À Extensão', badges: [], attendance: null, moodleCourseId: null });
    expect(cards.some((c) => c.id === 'g90001')).toBe(false);
    expect(cards.find((c) => c.id === 'm201')).toMatchObject({ attendance: null });
  });

  it('turma antiga com vínculo manual de nome divergente não duplica em past', async () => {
    const res = await req('/api/links', { method: 'PUT', headers: MUT, body: JSON.stringify({ moodleCourseId: 203, guriPlanoId: 90002 }) });
    expect(res.status).toBe(200);
    const cards = await getJson('/api/courses?scope=past', z.array(CourseCard));
    expect(cards.some((c) => c.id === 'g90002')).toBe(false);
    expect(cards.find((c) => c.id === 'm203')).toMatchObject({ guriPlanoId: 90002, attendance: null });
  });

  it('pendingCount conta prazos cuja tarefa não está enviada', async () => {
    await readAllPages();
    const pending = async () =>
      Object.fromEntries((await getJson('/api/courses?scope=current', z.array(CourseCard))).map((c) => [c.id, c.pendingCount]));
    expect(await pending()).toEqual({ m101: 1, m102: 1, m103: 1, m104: 0, g100001: 0 });
    // 2 prazos na cadeira 101, um deles com a tarefa (5012) já enviada para avaliação: 1 pendência
    await ctx.db.run(
      "INSERT INTO deadlines (event_id, course_id, cmid, instance, name, modname, event_type, due_at, overdue, action_name, actionable, url, synced_at) VALUES (9100, 101, 5012, 1, 'Lista 1', 'assign', 'due', 1, 0, NULL, 1, 'u', 1)",
    );
    expect((await pending()).m101).toBe(1);
    await ctx.db.run('UPDATE assignment_status SET submitted = 1 WHERE cmid = 5011');
    expect((await pending()).m101).toBe(0);
  });

  it('scope inválido responde 400', async () => {
    expect((await req('/api/courses?scope=x', { headers: API })).status).toBe(400);
  });
});

/** Mais sincronizações até as páginas de todas as atividades serem lidas (10 por execução, add-task-board §4.2). */
async function readAllPages() {
  for (let i = 0; i < 3; i++) {
    await new Promise((r) => setTimeout(r, 1100)); // outro segundo, outra execução
    ctx.scheduler.trigger('manual');
    await ctx.scheduler.idle();
  }
}

describe('GET /api/courses/:id', () => {
  it('detalhe com seções em ordem, atividades e tarefa com feedback', async () => {
    await readAllPages();
    const d = await getJson('/api/courses/m101', CourseDetail);
    expect(d.course.id).toBe('m101');
    expect(d.sections.map((s) => s.title)).toEqual(['Geral', 'Unidade 1 — Listas', 'Unidade 2 — Árvores']);
    expect(d.sections[1]!.activities.map((a) => a.name)).toEqual(['Slides da aula 1', 'Lista 1', 'Relatório de Laboratório']);
    expect(d.sections.flatMap((s) => s.activities).every((a) => !a.isNew)).toBe(true);
    const lista1 = d.assignments.find((a) => a.cmid === 5012);
    expect(lista1).toMatchObject({
      name: 'Lista 1',
      submitted: true,
      grade: '8,50 / 10,00',
      feedbackText: 'Boa resolução. Revise a questão 4.',
      files: ['lista1-resolucao.pdf'],
    });
    expect(d.attendance?.summary).toMatchObject({ guriPlanoId: 100101, frequencia: 86.4, faltas: 8 });
    expect(d.attendance?.records).toHaveLength(59);
    expect(d.attendance?.records[0]).toEqual({
      date: '2026-08-17',
      modalidade: 'Presencial',
      tipo: 'Aula Teórica',
      conteudo: '[Ambos] Apresentação do plano de ensino.',
      status: 'presente',
    });
    expect(d.notes).toEqual([]);
  });

  it('cadeira atual sem turma no GURI aparece sem frequência', async () => {
    expect((await getJson('/api/courses/m104', CourseDetail)).attendance).toBeNull();
  });

  it('courses/g<id> retorna sections, assignments e notes vazios, com a frequência da turma', async () => {
    const d = await getJson('/api/courses/g100001', CourseDetail);
    expect(d.course).toMatchObject({ id: 'g100001', badges: ['sem-moodle'], moodleUrl: null });
    expect(d.sections).toEqual([]);
    expect(d.assignments).toEqual([]);
    expect(d.notes).toEqual([]);
    expect(d.attendance?.summary).toMatchObject({ aulasLancadas: 30, faltas: 1 });
    expect(d.attendance?.records).toHaveLength(30);
    // Turma antiga: sem frequência.
    expect((await getJson('/api/courses/g90002', CourseDetail)).attendance).toBeNull();
    // Turma já vinculada (AL9001↔101): g<id> devolve o detalhe da cadeira do Moodle.
    const linked = await getJson('/api/courses/g100101', CourseDetail);
    expect(linked.course).toMatchObject({ id: 'm101', badges: [] });
    expect(linked.sections.length).toBeGreaterThan(0);
  });

  it('404 para cadeira inexistente, turma inexistente e id malformado', async () => {
    for (const id of ['m999', 'g999', 'abc', 'g']) expect((await req(`/api/courses/${id}`, { headers: API })).status).toBe(404);
  });
});

describe('GET /api/calendar', () => {
  it('um item por dia do mês, com o prazo no dia certo (fuso de São Paulo)', async () => {
    const d = await getJson('/api/dashboard', DashboardResponse);
    const first = d.upcoming[0]!;
    const month = formatTz(new Date(first.dueAt), 'yyyy-MM');
    const date = formatTz(new Date(first.dueAt), 'yyyy-MM-dd');
    const cal = await getJson(`/api/calendar?month=${month}`, CalendarResponse);
    const [y, m] = month.split('-').map(Number) as [number, number];
    expect(cal.days).toHaveLength(new Date(Date.UTC(y, m, 0)).getUTCDate());
    expect(cal.days[0]!.date).toBe(`${month}-01`);
    expect(cal.days.find((x) => x.date === date)!.deadlines.map((x) => x.eventId)).toContain(first.eventId);
    expect(cal.days.filter((x) => x.date !== date).flatMap((x) => x.deadlines).some((x) => x.eventId === first.eventId)).toBe(false);
  });

  it('fevereiro de 2028 tem 29 dias; mês inválido responde 400', async () => {
    expect((await getJson('/api/calendar?month=2028-02', CalendarResponse)).days).toHaveLength(29);
    for (const bad of ['2026-13', '2026-1', '', 'x']) expect((await req(`/api/calendar?month=${bad}`, { headers: API })).status).toBe(400);
  });

  it('inclui meals com almoço antes de janta no dia guardado e [] nos demais dias', async () => {
    await replaceRuWeek(
      ctx.db,
      {
        from: '2026-12-07',
        to: '2026-12-12',
        meals: [
          {
            date: '2026-12-09',
            meal: 'dinner',
            main: 'Janta teste',
            sides: 'Arroz',
            garnish: 'Farofa',
            vegetarian: 'Omelete',
            salad: 'Alface',
            dessert: 'Fruta',
            juice: 'Uva',
          },
          {
            date: '2026-12-09',
            meal: 'lunch',
            main: 'Almoço teste',
            sides: 'Arroz',
            garnish: null,
            vegetarian: 'PTS',
            salad: 'Tomate',
            dessert: 'Melancia',
            juice: 'Limão',
          },
        ],
      },
      1000,
    );
    const cal = await getJson('/api/calendar?month=2026-12', CalendarResponse);
    expect(cal.days.find((d) => d.date === '2026-12-09')!.meals.map((m) => m.meal)).toEqual(['lunch', 'dinner']);
    expect(cal.days.filter((d) => d.date !== '2026-12-09').every((d) => d.meals.length === 0)).toBe(true);
  });
});

describe('notificações', () => {
  it('lista, filtro de não lidas e marcar como lida', async () => {
    const all = await getJson('/api/notifications?unread=0', z.array(Notification));
    expect(all.length).toBeGreaterThanOrEqual(3);
    expect(all.length).toBeLessThanOrEqual(200);
    const unread = await getJson('/api/notifications?unread=1', z.array(Notification));
    expect(unread).toHaveLength(all.length);
    const read = await req('/api/notifications/read', { method: 'POST', headers: MUT, body: JSON.stringify({ ids: [all[0]!.id] }) });
    expect(read.status).toBe(204);
    expect(await getJson('/api/notifications?unread=1', z.array(Notification))).toHaveLength(all.length - 1);
    const marked = (await getJson('/api/notifications', z.array(Notification))).find((n) => n.id === all[0]!.id);
    expect(marked?.readAt).not.toBeNull();
    expect((await req('/api/notifications/read', { method: 'POST', headers: MUT, body: '{"all":true}' })).status).toBe(204);
    expect(await getJson('/api/notifications?unread=1', z.array(Notification))).toHaveLength(0);
  });

  it('mais novas primeiro e no máximo 200', async () => {
    for (let i = 0; i < 205; i++) {
      await ctx.db.run(
        "INSERT INTO notifications (kind, title, body, dedupe_key, created_at) VALUES ('moodle_notification', 't', 'b', ?, ?)",
        [`x:${i}`, 4_000_000_000 + i],
      );
    }
    const list = await getJson('/api/notifications', z.array(Notification));
    expect(list).toHaveLength(200);
    expect(list[0]!.createdAt > list[1]!.createdAt).toBe(true);
  });

  it('corpo e query inválidos respondem 400', async () => {
    for (const body of ['{}', '{"ids":"1"}', '{"all":false}', '{"ids":[1],"all":true}']) {
      expect((await req('/api/notifications/read', { method: 'POST', headers: MUT, body })).status).toBe(400);
    }
    expect((await req('/api/notifications?unread=2', { headers: API })).status).toBe(400);
  });
});

describe('/api/settings removida', () => {
  it('GET e PUT respondem 404 not_found e meta.hour_targets continua ausente', async () => {
    const get = await req('/api/settings', { headers: API });
    expect(get.status).toBe(404);
    expect(await get.json()).toEqual({ error: 'not_found' });

    const put = await req('/api/settings', { method: 'PUT', headers: MUT, body: JSON.stringify({ hourTargets: { x: 1 } }) });
    expect(put.status).toBe(404);
    expect(await put.json()).toEqual({ error: 'not_found' });
    expect(await getMeta(ctx.db, 'hour_targets')).toBeNull();
  });

  it('PUT sem Origin local continua bloqueado pelo middleware de segurança (403)', async () => {
    expect((await req('/api/settings', { method: 'PUT', headers: API, body: '{}' })).status).toBe(403);
  });
});

describe('GET /api/hours', () => {
  it('grupos e solicitações do GURI, sem targets', async () => {
    expect(await getJson('/api/hours', HoursResponse)).toEqual({
      groups: [
        { grupo: 'ACEE - Unipampa Cidadã', periodo: '2026/1', chSolicitada: 60, chAprovada: 60 },
        { grupo: 'ACG - Grupo I - Atividades de Ensino', periodo: '2026/1', chSolicitada: 30, chAprovada: 20 },
        { grupo: 'ACG - Grupo II - Atividades de Pesquisa', periodo: '2026/2', chSolicitada: 0, chAprovada: 0 },
      ],
      requests: [
        { codigo: '90001', titulo: 'Unipampa Cidadã', cargaSolicitada: 60, status: 'Deferido', cargaAprovada: 60 },
        { codigo: '90002', titulo: 'Curso online de Git', cargaSolicitada: 20, status: 'Deferido', cargaAprovada: 20 },
        { codigo: '90003', titulo: 'Oficina de testes', cargaSolicitada: 10, status: 'Em análise', cargaAprovada: null },
        { codigo: '90004', titulo: 'Grupo de estudos fictício', cargaSolicitada: 8, status: 'Indeferido', cargaAprovada: 0 },
      ],
    });
  });
});

describe('links', () => {
  it('GET: vínculos automáticos e pendentes só do termo atual', async () => {
    const l = await getJson('/api/links', LinksResponse);
    expect(l.links).toEqual([
      { moodleCourseId: 101, moodleName: 'Estruturas de Dados II', guriPlanoId: 100101, guriName: 'Estruturas de Dados II', source: 'auto' },
      { moodleCourseId: 102, moodleName: 'Calculo Numerico', guriPlanoId: 100102, guriName: 'Cálculo Numérico', source: 'auto' },
      { moodleCourseId: 103, moodleName: 'Engenharia de Software I', guriPlanoId: 100103, guriName: 'Engenharia de Software I', source: 'auto' },
    ]);
    expect(l.guriUnlinked).toEqual([
      { planoId: 100001, code: 'AL9999', name: 'Resolução de Problemas VI', term: { year: 2026, period: 2, label: '2º semestre de 2026' } },
    ]);
    expect(l.moodleUnlinked.map((c) => c.id)).toEqual([104]);
  });

  it('PUT manual faz a frequência aparecer no card e sobrevive a uma nova sincronização', async () => {
    const res = await req('/api/links', { method: 'PUT', headers: MUT, body: JSON.stringify({ moodleCourseId: 104, guriPlanoId: 100001 }) });
    expect(res.status).toBe(200);
    const l = LinksResponse.parse(await res.json());
    expect(l.links.find((x) => x.moodleCourseId === 104)).toMatchObject({ guriPlanoId: 100001, source: 'manual' });
    expect(l.guriUnlinked).toEqual([]);
    expect(l.moodleUnlinked).toEqual([]);
    const cards = await getJson('/api/courses?scope=current', z.array(CourseCard));
    expect(cards.find((c) => c.id === 'm104')?.attendance).toMatchObject({ guriPlanoId: 100001, faltas: 1 });
    expect(cards.some((c) => c.id === 'g100001')).toBe(false);
    await new Promise((r) => setTimeout(r, 1100)); // outro segundo, outra execução
    ctx.scheduler.trigger('manual');
    await ctx.scheduler.idle();
    expect((await getJson('/api/links', LinksResponse)).links.find((x) => x.moodleCourseId === 104)).toMatchObject({ source: 'manual' });
  });

  it('PUT com guriPlanoId null grava none', async () => {
    const res = await req('/api/links', { method: 'PUT', headers: MUT, body: JSON.stringify({ moodleCourseId: 101, guriPlanoId: null }) });
    expect(res.status).toBe(200);
    const l = LinksResponse.parse(await res.json());
    expect(l.links.find((x) => x.moodleCourseId === 101)).toEqual({
      moodleCourseId: 101,
      moodleName: 'Estruturas de Dados II',
      guriPlanoId: null,
      guriName: null,
      source: 'none',
    });
    expect(l.guriUnlinked.map((g) => g.planoId).sort()).toEqual([100001, 100101]);
  });

  it('PUT com plano já ligado a outra cadeira responde 409 plano_already_linked e nada muda', async () => {
    const before = await getJson('/api/links', LinksResponse);
    const res = await req('/api/links', { method: 'PUT', headers: MUT, body: JSON.stringify({ moodleCourseId: 104, guriPlanoId: 100101 }) });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'plano_already_linked' });
    expect(await getJson('/api/links', LinksResponse)).toEqual(before);
  });

  it('PUT: 404 para cadeira ou turma inexistente, 400 para corpo inválido', async () => {
    const put = (body: unknown) => req('/api/links', { method: 'PUT', headers: MUT, body: JSON.stringify(body) });
    expect((await put({ moodleCourseId: 999, guriPlanoId: null })).status).toBe(404);
    expect((await put({ moodleCourseId: 104, guriPlanoId: 999 })).status).toBe(404);
    for (const body of [{}, { moodleCourseId: 104 }, { moodleCourseId: '104', guriPlanoId: null }, { moodleCourseId: 104, guriPlanoId: 1.5 }]) {
      expect((await put(body)).status).toBe(400);
    }
  });
});

describe('notas (F3.1)', () => {
  const post = (body: unknown) => req('/api/notes', { method: 'POST', headers: MUT, body: JSON.stringify(body) });
  const patch = (id: number, body: unknown) => req(`/api/notes/${id}`, { method: 'PATCH', headers: MUT, body: JSON.stringify(body) });
  const del = (id: number) => req(`/api/notes/${id}`, { method: 'DELETE', headers: MUT });
  const create = async (body: Record<string, unknown> = {}) => {
    const res = await post({ text: 'Revisar lista de exercícios', color: 'amarelo', x: 100, y: 100, ...body });
    expect(res.status).toBe(200);
    return Note.parse(await res.json());
  };

  it('cria, edita, recolore, fixa, move e exclui', async () => {
    expect(await getJson('/api/notes', z.array(Note))).toEqual([]);
    const a = await create();
    expect(a).toMatchObject({ text: 'Revisar lista de exercícios', color: 'amarelo', x: 100, y: 100, courseId: null, dueDate: null, pinned: false });
    const b = await create({ text: 'Estudar árvores AVL', color: 'rosa', x: 500, y: 300 });
    // Nota nova fica acima das existentes.
    expect(b.z).toBeGreaterThan(a.z);

    const edited = Note.parse(await (await patch(a.id, { text: 'Revisar lista 3' })).json());
    expect(edited).toMatchObject({ id: a.id, text: 'Revisar lista 3', x: 100, y: 100, z: a.z });
    expect(Note.parse(await (await patch(a.id, { color: 'lilas' })).json()).color).toBe('lilas');
    expect(Note.parse(await (await patch(a.id, { pinned: true })).json()).pinned).toBe(true);
    expect(Note.parse(await (await patch(a.id, { courseId: 104, dueDate: '2026-12-05' })).json())).toMatchObject({ courseId: 104, dueDate: '2026-12-05' });
    expect(Note.parse(await (await patch(a.id, { courseId: null, dueDate: null })).json())).toMatchObject({ courseId: null, dueDate: null });

    // Mover grava x e y e faz z = max(z) + 1.
    const moved = Note.parse(await (await patch(a.id, { x: 400, y: 300 })).json());
    expect(moved).toMatchObject({ x: 400, y: 300, z: b.z + 1 });
    const list = await getJson('/api/notes', z.array(Note));
    expect(list.map((n) => n.id).sort()).toEqual([a.id, b.id].sort());
    expect(list.find((n) => n.id === a.id)).toEqual(moved);

    expect((await del(a.id)).status).toBe(204);
    expect((await getJson('/api/notes', z.array(Note))).map((n) => n.id)).toEqual([b.id]);
    expect((await del(a.id)).status).toBe(404);
    expect((await patch(a.id, { text: 'x' })).status).toBe(404);
  });

  it('2000 caracteres passa; 2001 retorna 400', async () => {
    expect((await create({ text: 'x'.repeat(2000) })).text).toHaveLength(2000);
    expect((await post({ text: 'x'.repeat(2001), color: 'amarelo', x: 0, y: 0 })).status).toBe(400);
    const n = await create();
    expect((await patch(n.id, { text: 'x'.repeat(2001) })).status).toBe(400);
  });

  it('cor inválida retorna 400', async () => {
    expect((await post({ text: 'a', color: 'vermelho', x: 0, y: 0 })).status).toBe(400);
    const n = await create();
    expect((await patch(n.id, { color: 'vermelho' })).status).toBe(400);
  });

  it('x/y fora de 0–2400 × 0–1600, dueDate fora de YYYY-MM-DD e corpo incompleto retornam 400', async () => {
    for (const body of [
      { text: 'a', color: 'amarelo', x: -1, y: 0 },
      { text: 'a', color: 'amarelo', x: 2401, y: 0 },
      { text: 'a', color: 'amarelo', x: 0, y: 1601 },
      { text: 'a', color: 'amarelo', x: 0, y: -0.5 },
      { text: 'a', color: 'amarelo', x: 0 },
      { color: 'amarelo', x: 0, y: 0 },
      { text: 'a', color: 'amarelo', x: '0', y: 0 },
      { text: 'a', color: 'amarelo', x: 0, y: 0, dueDate: '05/12/2026' },
      { text: 'a', color: 'amarelo', x: 0, y: 0, dueDate: '2026-02-30' },
      { text: 'a', color: 'amarelo', x: 0, y: 0, z: 5 },
      { text: 'a', color: 'amarelo', x: 0, y: 0, courseId: 999 },
    ]) {
      expect((await post(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await create({ x: 2400, y: 1600 })).x).toBe(2400);
    const n = await create();
    for (const body of [{ x: 2401 }, { y: -1 }, { dueDate: '2026-12-5' }, { pinned: 'sim' }, { courseId: 999 }, null]) {
      expect((await patch(n.id, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await req('/api/notes/abc', { method: 'PATCH', headers: MUT, body: '{}' })).status).toBe(404);
  });

  it('done (M5, F5.9): nota nova vem com done false; PATCH {done:true} grava e GET devolve; não booleano dá 400', async () => {
    const n = await create({ dueDate: '2026-12-02' });
    expect(n.done).toBe(false);
    const marked = Note.parse(await (await patch(n.id, { done: true })).json());
    expect(marked).toMatchObject({ id: n.id, done: true, z: n.z, dueDate: '2026-12-02' });
    expect((await getJson('/api/notes', z.array(Note))).find((x) => x.id === n.id)!.done).toBe(true);
    expect(Note.parse(await (await patch(n.id, { done: false })).json()).done).toBe(false);
    for (const done of ['true', 1, null]) {
      expect((await patch(n.id, { done })).status, JSON.stringify(done)).toBe(400);
    }
    expect((await post({ text: 'a', color: 'amarelo', x: 0, y: 0, done: 'sim' })).status).toBe(400);
  });

  it('excluir a cadeira no banco zera o course_id da nota', async () => {
    const n = await create({ courseId: 104 });
    expect(n.courseId).toBe(104);
    await ctx.db.run('DELETE FROM courses WHERE id = 104');
    expect((await getJson('/api/notes', z.array(Note))).find((x) => x.id === n.id)!.courseId).toBeNull();
  });

  it('mutações exigem Origin local', async () => {
    expect((await req('/api/notes', { method: 'POST', headers: API, body: '{}' })).status).toBe(403);
  });
});

describe('notas em calendar, dashboard e courses/:id (F3.3)', () => {
  const create = async (body: Record<string, unknown>) => {
    const res = await req('/api/notes', { method: 'POST', headers: MUT, body: JSON.stringify({ color: 'verde', x: 10, y: 10, ...body }) });
    expect(res.status).toBe(200);
    return Note.parse(await res.json());
  };

  it('calendar: a nota com data aparece só no seu dia; sem data, em nenhum', async () => {
    const dated = await create({ text: 'Entregar maquete', dueDate: '2026-12-05' });
    await create({ text: 'Sem data' });
    await create({ text: 'Outro mês', dueDate: '2027-01-05' });
    const cal = await getJson('/api/calendar?month=2026-12', CalendarResponse);
    expect(cal.days.find((d) => d.date === '2026-12-05')!.notes).toEqual([dated]);
    expect(cal.days.filter((d) => d.date !== '2026-12-05').flatMap((d) => d.notes)).toEqual([]);
  });

  it('dashboard: pinnedNotes traz até 3 notas fixadas, as editadas mais recentemente primeiro', async () => {
    const ids: number[] = [];
    for (let i = 0; i < 4; i++) ids.push((await create({ text: `Fixada ${i}`, pinned: true })).id);
    await create({ text: 'Solta' });
    // Edita a primeira por último: ela passa a ser a mais recente.
    await ctx.db.run('UPDATE notes SET updated_at = updated_at + 100 WHERE id = ?', [ids[0]]);
    await ctx.db.run('UPDATE notes SET updated_at = updated_at + 50 WHERE id = ?', [ids[2]]);
    const d = await getJson('/api/dashboard', DashboardResponse);
    expect(d.pinnedNotes.map((n) => n.id)).toEqual([ids[0], ids[2], ids[3]]);
    expect(d.pinnedNotes.every((n) => n.pinned)).toBe(true);
  });

  it('courses/m<id>: notas ligadas à cadeira, fixadas primeiro; outra cadeira sem notas', async () => {
    const a = await create({ text: 'Ligada', courseId: 104 });
    const b = await create({ text: 'Ligada e fixada', courseId: 104, pinned: true });
    await create({ text: 'Solta' });
    const detail = await getJson('/api/courses/m104', CourseDetail);
    expect(detail.notes.map((n) => n.id)).toEqual([b.id, a.id]);
    const other = (await getJson('/api/courses?scope=current', z.array(CourseCard))).find((c) => c.moodleCourseId !== null && c.moodleCourseId !== 104)!;
    expect((await getJson(`/api/courses/${other.id}`, CourseDetail)).notes).toEqual([]);
  });
});
