// F1.6: rotas de leitura validadas contra um espelho zod dos tipos de core/src/api-types.ts.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFetchHttpClient, GuriClient, formatTz, MoodleClient, setMeta } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { startMock, type RunningMock } from '../../../../packages/mock-unipampa/src/server';
import { createApp } from '../app';
import { loadConfig, REPO_ROOT } from '../config';
import { createContext, type AppContext } from '../context';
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
const CalendarResponse = z
  .object({
    days: z.array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), deadlines: z.array(Deadline), notes: z.array(Note) }).strict()),
  })
  .strict();
const Settings = z.object({ hourTargets: z.record(z.string(), z.number()) }).strict();

// ---------- ambiente ----------
const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}` };
const MUT = { ...API, Origin: ORIGIN, 'content-type': 'application/json' };

let mock: RunningMock;
let dataDir: string;
let ctx: AppContext;
let app: ReturnType<typeof createApp>;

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
    credentials: 'memory' as const,
    webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'),
  };
  ctx = await createContext({
    config,
    logger: createLogger({ write: () => undefined }),
    createMoodleClient: () => new MoodleClient({ baseUrl: config.moodleBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
    createGuriClient: () => new GuriClient({ baseUrl: config.guriBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
  });
  app = createApp(ctx);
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
  ctx.db.close();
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
    expect(d.attendance).toEqual([]);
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
    expect(cards.map((c) => c.id).sort()).toEqual(['m101', 'm102', 'm103', 'm104']);
    expect(cards.every((c) => c.term?.year === 2026 && c.term.period === 2)).toBe(true);
    expect(cards.find((c) => c.id === 'm104')).toMatchObject({ moodleCourseId: 104, color: 0, badges: [], attendance: null });
  });

  it('past em ordem de termo decrescente, com termo nulo por último', async () => {
    const cards = await getJson('/api/courses?scope=past', z.array(CourseCard));
    expect(cards).toHaveLength(6);
    expect(cards.map((c) => c.term?.label ?? null)).toEqual([
      '1º semestre de 2026',
      '2º semestre de 2025',
      '1º semestre de 2025',
      '1º semestre de 2025',
      '1º semestre de 2024',
      null,
    ]);
    expect(cards.at(-1)?.id).toBe('m206');
  });

  it('pendingCount conta prazos cuja tarefa não está enviada', async () => {
    const pending = async () =>
      Object.fromEntries((await getJson('/api/courses?scope=current', z.array(CourseCard))).map((c) => [c.id, c.pendingCount]));
    expect(await pending()).toEqual({ m101: 1, m102: 1, m103: 1, m104: 0 });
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

describe('GET /api/courses/:id', () => {
  it('detalhe com seções em ordem, atividades e tarefa com feedback', async () => {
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
    expect(d.attendance).toBeNull();
    expect(d.notes).toEqual([]);
  });

  it('404 para cadeira inexistente, id g na Fase 1 e id malformado', async () => {
    for (const id of ['m999', 'g100001', 'abc']) expect((await req(`/api/courses/${id}`, { headers: API })).status).toBe(404);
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

describe('GET /api/settings', () => {
  it('na Fase 1, sem metas de horas', async () => {
    expect(await getJson('/api/settings', Settings)).toEqual({ hourTargets: {} });
  });
});
