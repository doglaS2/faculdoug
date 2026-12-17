// Planejamento dos avisos (design §6.5 a §6.7 e §12.1 da change add-push-notifications), sobre banco em memória.
import { beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../apps/server/src/db-node';
import { runMigrations } from '../db/migrations';
import { setMeta } from '../db/repositories/meta';
import {
  DEFAULT_PUSH_PREFS,
  insertPushEvent,
  insertPushMark,
  pendingPushEvents,
} from '../db/repositories/push';
import {
  inQuietHours,
  localTimeToUnix,
  morningTime,
  planChatDm,
  planConnection,
  planDeadlines24h,
  planDeadlines2h,
  planGrades,
  planLibrary,
  planMorning,
  planNewActivity,
  planRound,
  pushTypeOf,
  recordPlan,
  type PlanInput,
} from './planner';
import type { PushPrefs } from './types';

const at = (iso: string) => Date.parse(iso) / 1000;
const sp = (local: string) => at(`${local}-03:00`);
const NO_AUTH = { moodle: null, guri: null } as const;
const QUIET_ON: PushPrefs = { ...DEFAULT_PUSH_PREFS, quiet: { enabled: true, start: '22:00', end: '07:00' } };

let db: NodeDb;
beforeEach(async () => {
  db = openNodeDb(':memory:');
  await runMigrations(db);
  await db.run(
    "INSERT INTO courses (id, shortname, fullname, view_url, updated_at) VALUES (101, 'CF1', 'Álgebra Fictícia', 'u', 0), (102, 'CF2', 'Cálculo Fictício', 'u', 0), (103, 'CF3', 'Física Fictícia', 'u', 0)",
  );
});

const input = (now: number, over: Partial<PlanInput> = {}): PlanInput => ({
  now,
  prefs: DEFAULT_PUSH_PREFS,
  hasSession: true,
  authProblem: { ...NO_AUTH },
  ...over,
});

let nextEvent = 9000;
async function deadline(
  courseId: number,
  dueAt: number,
  opts: { name?: string; cmid?: number | null; modname?: string } = {},
): Promise<number> {
  const eventId = ++nextEvent;
  await db.run(
    "INSERT INTO deadlines (event_id, course_id, cmid, name, modname, event_type, due_at, overdue, actionable, url, synced_at) VALUES (?, ?, ?, ?, ?, 'due', ?, 0, 1, 'u', 0)",
    [
      eventId,
      courseId,
      opts.cmid === undefined ? eventId : opts.cmid,
      opts.name ?? `Tarefa ${eventId}`,
      opts.modname ?? 'assign',
      dueAt,
    ],
  );
  return eventId;
}

async function syncRun(
  source: 'moodle' | 'guri' | 'google',
  startedAt: number,
  ok: boolean,
  errorCode: string | null = ok ? null : 'network',
) {
  await db.run(
    'INSERT INTO sync_runs (source, started_at, finished_at, ok, error_code) VALUES (?, ?, ?, ?, ?)',
    [source, startedAt, startedAt + 60, ok ? 1 : 0, errorCode],
  );
}

const freshMoodle = (now: number) => syncRun('moodle', now - 3600, true);
const marks = async () =>
  (await db.all<{ key: string }>('SELECT key FROM push_marks ORDER BY key')).map((r) => r.key);

describe('horário local', () => {
  it('localTimeToUnix e janela que passa da meia-noite', () => {
    expect(localTimeToUnix('2026-12-17', 7 * 60)).toBe(sp('2026-12-17T07:00:00'));
    const q = QUIET_ON.quiet;
    expect(inQuietHours(q, sp('2026-12-16T23:00:00'))).toBe(true);
    expect(inQuietHours(q, sp('2026-12-17T06:59:00'))).toBe(true);
    expect(inQuietHours(q, sp('2026-12-17T07:00:00'))).toBe(false);
    expect(inQuietHours(q, sp('2026-12-17T21:59:00'))).toBe(false);
    expect(inQuietHours({ enabled: true, start: '01:00', end: '05:00' }, sp('2026-12-17T03:00:00'))).toBe(
      true,
    );
    expect(inQuietHours(DEFAULT_PUSH_PREFS.quiet, sp('2026-12-16T23:00:00'))).toBe(false);
  });

  it('hora do resumo: 07:00, ou o fim do silêncio quando ele contém 07:00', () => {
    expect(morningTime(DEFAULT_PUSH_PREFS.quiet, '2026-12-17')).toBe(sp('2026-12-17T07:00:00'));
    expect(morningTime({ enabled: true, start: '22:00', end: '08:30' }, '2026-12-17')).toBe(
      sp('2026-12-17T08:30:00'),
    );
    expect(morningTime({ enabled: true, start: '01:00', end: '05:00' }, '2026-12-17')).toBe(
      sp('2026-12-17T07:00:00'),
    );
  });

  it('pushTypeOf', () => {
    expect(pushTypeOf('deadline_2h')).toBe('deadline');
    expect(pushTypeOf('morning')).toBe('morning');
    expect(pushTypeOf('test')).toBeNull();
  });
});

describe('prazos (§6.5)', () => {
  it('2 h: aviso com renotify, TTL até o prazo, marca p2 e p24; não repete', async () => {
    const now = sp('2026-12-16T18:00:00');
    await freshMoodle(now);
    const id = await deadline(101, now + 7200);
    const plans = await planDeadlines2h(db, input(now));
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({
      ttl: 7200,
      marks: [`p2:${id}:${now + 7200}`, `p24:${id}:${now + 7200}`],
    });
    expect(plans[0]!.message).toMatchObject({
      kind: 'deadline_2h',
      title: `Faltam 2 h · Tarefa ${id}`,
      renotify: true,
    });
    await recordPlan(db, plans[0]!, now);
    expect(await planDeadlines2h(db, input(now + 300))).toEqual([]);
    expect(await planDeadlines24h(db, input(now + 300))).toEqual([]);
  });

  it('24 h: um prazo amanhã às 18h, enviado hoje às 18h', async () => {
    const now = sp('2026-12-16T18:00:00');
    await freshMoodle(now);
    await deadline(101, sp('2026-12-17T18:00:00'));
    expect(await planDeadlines24h(db, input(now - 60))).toEqual([]);
    const plans = await planDeadlines24h(db, input(now));
    expect(plans).toHaveLength(1);
    expect(plans[0]!.message).toMatchObject({ title: 'Prazo amanhã às 18h', tag: 'prazo-2026-12-17' });
  });

  it('24 h agrupa os prazos do mesmo dia, inclusive os já marcados', async () => {
    const now = sp('2026-12-16T18:00:00');
    await freshMoodle(now);
    const a = await deadline(101, sp('2026-12-17T08:00:00'));
    await deadline(102, sp('2026-12-17T12:00:00'));
    await deadline(103, sp('2026-12-17T18:00:00'));
    await insertPushMark(db, `p24:${a}:${sp('2026-12-17T08:00:00')}`, now - 100);
    const plans = await planDeadlines24h(db, input(now));
    expect(plans).toHaveLength(1);
    expect(plans[0]!.message).toMatchObject({
      title: '3 prazos amanhã',
      body: 'Álgebra Fictícia às 8h, Cálculo Fictício às 12h e Física Fictícia às 18h. Nenhum entregue.',
    });
    expect(plans[0]!.marks).toHaveLength(3);
  });

  it('entregue, outro modname, sem frescor: nada', async () => {
    const now = sp('2026-12-16T18:00:00');
    const id = await deadline(101, now + 3600);
    await deadline(102, now + 3600, { modname: 'quiz' });
    expect(await planDeadlines2h(db, input(now))).toEqual([]); // sem sync nenhum
    await syncRun('moodle', now - 30 * 3600, true); // 30 h atrás
    expect(await planDeadlines24h(db, input(now))).toEqual([]);
    await freshMoodle(now);
    await db.run(
      'INSERT INTO assignment_status (cmid, course_id, submitted, checked_at) VALUES (?, 101, 1, 0)',
      [id],
    );
    expect(await planDeadlines2h(db, input(now))).toEqual([]);
  });

  it('tarefa sem envio online em Entregue manual: sem 24 h, 2 h nem resumo da manhã (add-task-board §7)', async () => {
    const now = sp('2026-12-17T07:00:00');
    await freshMoodle(now);
    await deadline(101, now + 3600, { cmid: 7001, name: 'Apresentação Fictícia' });
    expect(await planDeadlines2h(db, input(now))).not.toEqual([]);
    expect(JSON.stringify(await planMorning(db, input(now)))).toContain('1 prazo na semana');
    await db.run(
      "INSERT INTO board_moodle_items (cmid, course_id, modname, name, url, submission_kind, first_seen_at) VALUES (7001, 101, 'assign', 'Apresentação Fictícia', 'u', 'offline', 0)",
    );
    await db.run(
      "INSERT INTO board_cards (origin, cmid, col, position, delivered_manually, delivered_at, created_at, updated_at) VALUES ('moodle', 7001, 'delivered', 0, 1, ?, 0, 0)",
      [now - 60],
    );
    expect(await planDeadlines2h(db, input(now))).toEqual([]);
    expect(await planDeadlines24h(db, input(now))).toEqual([]);
    // O resumo da manhã não conta o prazo entregue (sem aula e sem prazo no dia, nem há resumo).
    expect((await planMorning(db, input(now)))?.message ?? null).toBeNull();
  });

  it('data mudada gera aviso novo', async () => {
    const now = sp('2026-12-16T18:00:00');
    await freshMoodle(now);
    const id = await deadline(101, now + 3600);
    await recordPlan(db, (await planDeadlines2h(db, input(now)))[0]!, now);
    await db.run('UPDATE deadlines SET due_at = ? WHERE event_id = ?', [now + 5400, id]);
    expect(await planDeadlines2h(db, input(now + 60))).toHaveLength(1);
  });

  it('madrugada com o silêncio desligado: sai no momento, mesmo às 23h', async () => {
    const now = sp('2026-12-16T23:00:00');
    await freshMoodle(now);
    await deadline(101, sp('2026-12-17T23:00:00'));
    expect((await planDeadlines24h(db, input(now)))[0]!.message).toMatchObject({
      title: 'Prazo amanhã às 23h',
    });
  });

  it('madrugada com o silêncio ligado: espera e o resumo da manhã absorve', async () => {
    const night = sp('2026-12-16T23:00:00');
    await freshMoodle(night);
    const id = await deadline(101, sp('2026-12-17T23:00:00'));
    expect(await planDeadlines24h(db, input(night, { prefs: QUIET_ON }))).toEqual([]);
    const morning = sp('2026-12-17T07:00:00');
    await freshMoodle(morning);
    const { plans } = await planRound(db, input(morning, { prefs: QUIET_ON }), null);
    expect(plans.map((p) => p.message!.kind)).toEqual(['morning']);
    expect(plans[0]!.message!.body).toBe('1 prazo na semana, hoje às 23h.');
    expect(await marks()).toContain(`p24:${id}:${sp('2026-12-17T23:00:00')}`);
  });

  it('madrugada com o silêncio ligado e o resumo desligado: sai como 24 h a partir de S', async () => {
    const prefs: PushPrefs = { ...QUIET_ON, types: { ...QUIET_ON.types, morning: false } };
    const night = sp('2026-12-16T23:00:00');
    await freshMoodle(night);
    await deadline(101, sp('2026-12-17T23:00:00'));
    expect((await planRound(db, input(sp('2026-12-17T06:30:00'), { prefs }), null)).plans).toEqual([]);
    const { plans } = await planRound(db, input(sp('2026-12-17T07:00:00'), { prefs }), null);
    expect(plans.map((p) => p.message!.title)).toEqual(['Prazo hoje às 23h']);
    expect(await marks()).not.toContain('resumo:2026-12-17');
  });
});

describe('resumo da manhã (§6.6)', () => {
  async function slot(start: string, name = 'Aula Fictícia') {
    const position = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM guri_schedule_slots'))!.n;
    await db.run(
      "INSERT INTO guri_schedule_slots (position, weekday, start_time, end_time, code, name, room, kind, starts_on, ends_on) VALUES (?, 4, ?, '23:00', 'AL0001', ?, NULL, 'teorica', '2026-08-01', '2026-12-31')",
      [position, start, name],
    );
  }
  const morning = sp('2026-12-17T07:00:00'); // quinta-feira

  it('dia leve: uma aula às 10h30 e nenhum prazo', async () => {
    await freshMoodle(morning);
    await slot('10:30');
    const plan = await planMorning(db, input(morning));
    expect(plan!.message).toMatchObject({
      title: 'Bom dia · 1 aula hoje',
      body: 'Aula Fictícia às 10h30. Nenhum prazo nesta semana.',
    });
    expect(plan!.marks).toEqual(['resumo:2026-12-17']);
  });

  it('antes das 07:00 nada; sem aula e sem prazo grava a marca e não envia, nem mais tarde', async () => {
    await freshMoodle(morning);
    expect(await planMorning(db, input(morning - 60))).toBeNull();
    const plan = await planMorning(db, input(morning));
    expect(plan).toEqual({ message: null, marks: ['resumo:2026-12-17'], eventIds: [] });
    await recordPlan(db, plan!, morning);
    await deadline(101, morning + 3 * 86400);
    expect(await planMorning(db, input(morning + 3600))).toBeNull();
  });

  it('sem frescor: só as aulas', async () => {
    await slot('08:00');
    await deadline(101, morning + 86400);
    const plan = await planMorning(db, input(morning));
    expect(plan!.message!.body).toBe('Aula Fictícia às 8h.');
  });

  it('silêncio cobrindo 07:00 até 08:30: o resumo sai às 08:30', async () => {
    await slot('10:00');
    const prefs: PushPrefs = {
      ...DEFAULT_PUSH_PREFS,
      quiet: { enabled: true, start: '22:00', end: '08:30' },
    };
    expect(await planMorning(db, input(sp('2026-12-17T08:29:00'), { prefs }))).toBeNull();
    expect((await planMorning(db, input(sp('2026-12-17T08:30:00'), { prefs })))!.message).not.toBeNull();
  });

  it('hora-limite: depois das 12:00 grava a marca sem enviar', async () => {
    await slot('14:00');
    expect(await planMorning(db, input(sp('2026-12-17T15:01:00')))).toEqual({
      message: null,
      marks: ['resumo:2026-12-17'],
      eventIds: [],
    });
  });
});

describe('conexão (§6.7)', () => {
  const now = sp('2026-12-16T15:00:00');

  it('Google reconnect_required avisa já, com o horário da linha', async () => {
    await setMeta(db, 'google_auth_problem', 'reconnect_required');
    await syncRun('google', sp('2026-12-16T14:19:00'), false, 'reconnect_required');
    const plan = await planConnection(db, input(now));
    expect(plan!.message).toMatchObject({
      title: 'Reconecte sua conta Google',
      body: 'O login expirou. E-mail, Chat e Agenda estão parados desde 14h20.',
    });
    expect(plan!.marks).toEqual(['cx:google:auth:2026-12-16']);
    expect(await marks()).toEqual(['cxs:google:auth']);
  });

  it('duas falhas seguidas não avisam; a terceira avisa com o início do trecho', async () => {
    await syncRun('moodle', sp('2026-12-16T12:00:00'), true);
    await syncRun('moodle', sp('2026-12-16T13:05:00'), false);
    await syncRun('moodle', sp('2026-12-16T13:35:00'), false);
    expect(await planConnection(db, input(now))).toBeNull();
    await syncRun('moodle', sp('2026-12-16T14:05:00'), false);
    expect((await planConnection(db, input(now)))!.message).toMatchObject({
      title: 'Moodle parado',
      body: 'A sincronização falha desde 13h05.',
    });
  });

  it('reconnect_required não entra na sequência failing do Google', async () => {
    for (const h of ['12', '13', '14'])
      await syncRun('google', sp(`2026-12-16T${h}:00:00`), false, 'reconnect_required');
    expect(await planConnection(db, input(now))).toBeNull();
  });

  it('dois problemas num aviso só', async () => {
    await setMeta(db, 'google_auth_problem', 'reconnect_required');
    await syncRun('google', sp('2026-12-16T14:19:00'), false, 'reconnect_required');
    for (const t of ['13:05', '13:35', '14:05']) await syncRun('moodle', sp(`2026-12-16T${t}:00`), false);
    const plan = await planConnection(db, input(now));
    expect(plan!.message).toMatchObject({
      title: '2 conexões paradas',
      body: 'Google: login expirou. Moodle: sincronização falha desde 13h05.',
    });
  });

  it('Moodle pausado por credencial avisa já; depois de "Sair" (sem sessões) não', async () => {
    await syncRun('moodle', sp('2026-12-16T09:00:00'), false, 'session_expired');
    const auth = { moodle: 'session_expired', guri: null } as const;
    expect((await planConnection(db, input(now, { authProblem: auth })))!.message).toMatchObject({
      title: 'Entre de novo no FaculDoug',
      body: 'A sessão do Moodle expirou. Prazos, tarefas e notas estão parados desde 9h01.',
    });
    expect(await planConnection(db, input(now, { authProblem: auth, hasSession: false }))).toBeNull();
  });

  it('um aviso por dia e no máximo 3 por problema contínuo; resolvido limpa as marcas', async () => {
    const auth = { moodle: null, guri: 'session_expired' } as const;
    const days = ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16'];
    const sent: string[] = [];
    for (const d of days) {
      const t = sp(`${d}T10:00:00`);
      const plan = await planConnection(db, input(t, { authProblem: auth }));
      if (plan) {
        sent.push(d);
        await recordPlan(db, plan, t);
      }
      expect(await planConnection(db, input(t + 600, { authProblem: auth }))).toBeNull();
    }
    expect(sent).toEqual(days.slice(0, 3));
    // `desde` estável: a marca cxs: do primeiro dia
    expect(await marks()).toEqual([
      'cx:guri:auth:2026-12-13',
      'cx:guri:auth:2026-12-14',
      'cx:guri:auth:2026-12-15',
      'cxs:guri:auth',
    ]);
    await planConnection(db, input(sp('2026-12-16T11:00:00')));
    expect(await marks()).toEqual([]);
  });

  it('desde estável pela marca cxs: quando não há linha de credencial', async () => {
    const auth = { moodle: null, guri: 'session_expired' } as const;
    const first = sp('2026-12-15T10:00:00');
    await recordPlan(db, (await planConnection(db, input(first, { authProblem: auth })))!, first);
    const plan = await planConnection(db, input(sp('2026-12-16T10:00:00'), { authProblem: auth }));
    expect(plan!.message!.body).toBe(
      'A sessão do GURI expirou. Notas e frequência estão parados desde 15/12 às 10h.',
    );
  });

  it('tipo desligado: não avisa nem grava marca, mas limpa o resolvido', async () => {
    const prefs: PushPrefs = {
      ...DEFAULT_PUSH_PREFS,
      types: { ...DEFAULT_PUSH_PREFS.types, connection: false },
    };
    await insertPushMark(db, 'cxs:moodle:failing', now - 100);
    await insertPushMark(db, 'cx:moodle:failing:2026-12-15', now - 100);
    await setMeta(db, 'google_auth_problem', 'reconnect_required');
    expect(await planConnection(db, input(now, { prefs }))).toBeNull();
    expect(await marks()).toEqual([]);
  });
});

describe('eventos (§6.2 a §6.4, §8.4, §8.5)', () => {
  const now = sp('2026-12-16T15:00:00');
  const ev = (kind: 'new_activity' | 'grade' | 'chat_dm', key: string, data: unknown, createdAt = now - 60) =>
    insertPushEvent(db, { kind, dedupe_key: key, data_json: JSON.stringify(data), created_at: createdAt });

  it('atividades novas viram um aviso só, com o prazo futuro do cmid', async () => {
    await db.run(
      "INSERT INTO activities (cmid, course_id, name, modname, visible, first_seen_at) VALUES (1, 101, 'Trabalho Renomeado', 'assign', 1, 0)",
    );
    await deadline(101, sp('2026-12-23T23:59:00'), { cmid: 1 });
    await ev('new_activity', 'new:1', { cmid: 1, courseId: 101, name: 'Trabalho', modname: 'assign' });
    const one = await planNewActivity(db, input(now));
    expect(one!.message).toMatchObject({
      title: 'Tarefa nova · Álgebra Fictícia',
      body: 'Trabalho Renomeado. Entrega em 23/12 às 23h59.',
    });
    for (let i = 2; i <= 5; i++)
      await ev('new_activity', `new:${i}`, { cmid: i, courseId: 102, name: `T${i}`, modname: 'assign' });
    expect((await planNewActivity(db, input(now)))!.message!.title).toBe('5 atividades novas');
  });

  it('tipo desligado: eventos tratados sem envio', async () => {
    await ev('grade', 'g1', { source: 'guri', code: 'X', name: 'Disciplina X' });
    const prefs: PushPrefs = { ...DEFAULT_PUSH_PREFS, types: { ...DEFAULT_PUSH_PREFS.types, grade: false } };
    const plan = await planGrades(db, input(now, { prefs }));
    expect(plan!.message).toBeNull();
    await recordPlan(db, plan!, now);
    expect(await pendingPushEvents(db, 'grade')).toEqual([]);
  });

  it('notas: Moodle com o nome da cadeira, GURI agrupado', async () => {
    await ev('grade', 'g1', { source: 'moodle', cmid: 5, courseId: 101, name: 'Relatório' });
    expect((await planGrades(db, input(now)))!.message).toMatchObject({
      title: 'Nota nova em Álgebra Fictícia',
    });
  });

  describe('mensagem direta', () => {
    beforeEach(async () => {
      await db.run(
        "INSERT INTO chat_spaces (name, space_type, display_name, first_synced_at) VALUES ('spaces/dm-a', 'DIRECT_MESSAGE', 'Pessoa A', 0), ('spaces/dm-b', 'DIRECT_MESSAGE', 'Pessoa B', 0)",
      );
      await db.run(
        "INSERT INTO chat_messages (name, space_name, sender_id, sender_name, text, create_time) VALUES ('spaces/dm-a/messages/1', 'spaces/dm-a', 'users/a', 'Pessoa A', 'Texto fictício da mensagem', ?)",
        [now - 60],
      );
    });
    const dm = (space: string, n: number, sender: string, count = 1, createdAt = now - 60) =>
      ev(
        'chat_dm',
        `dm:${space}:${n}`,
        { space, sender, count, lastCreateTime: createdAt, lastMessage: `spaces/${space}/messages/${n}` },
        createdAt,
      );

    it('corpo neutro por padrão e trecho só com a opção ligada', async () => {
      await dm('dm-a', 1, 'Pessoa A');
      expect((await planChatDm(db, input(now), null))!.message).toMatchObject({
        title: 'Pessoa A',
        body: 'Mensagem nova no Chat.',
      });
      const prefs: PushPrefs = { ...DEFAULT_PUSH_PREFS, chatExcerpt: true };
      expect((await planChatDm(db, input(now, { prefs }), null))!.message!.body).toBe(
        'Texto fictício da mensagem',
      );
    });

    it('presença recente, conversa vista e evento velho: tratados sem envio', async () => {
      await dm('dm-a', 1, 'Pessoa A');
      const presence = await planChatDm(db, input(now), now - 20);
      expect(presence).toEqual({ message: null, marks: [], eventIds: [expect.any(Number) as unknown] });
      expect((await planChatDm(db, input(now), now - 200))!.message).not.toBeNull();
      await db.run("UPDATE chat_spaces SET seen_at = ? WHERE name = 'spaces/dm-a'", [now]);
      expect((await planChatDm(db, input(now), null))!.message).toBeNull();
      await db.run("UPDATE chat_spaces SET seen_at = NULL WHERE name = 'spaces/dm-a'");
      expect((await planChatDm(db, input(now + 13 * 3600), null))!.message).toBeNull();
    });

    it('agrupa por conversa: soma e remetente do evento mais novo; várias conversas', async () => {
      await dm('dm-a', 1, 'Pessoa A');
      await dm('dm-a', 2, 'Pessoa A', 2);
      expect((await planChatDm(db, input(now), null))!.message).toMatchObject({
        title: 'Pessoa A',
        body: '3 mensagens novas no Chat.',
      });
      await dm('dm-b', 3, 'Pessoa B');
      expect((await planChatDm(db, input(now), null))!.message).toMatchObject({
        title: '4 mensagens novas',
        body: 'De Pessoa A (3) e Pessoa B (1).',
      });
    });
  });

  it('planRound isola o erro de um tipo: os outros saem e o erro volta', async () => {
    await ev('grade', 'g1', { source: 'guri', code: 'X', name: 'Disciplina X' });
    await ev('chat_dm', 'd1', {
      space: 'dm-a',
      sender: 'Pessoa A',
      count: 1,
      lastCreateTime: now - 60,
      lastMessage: 'm',
    });
    const broken = new Error('falha simulada');
    const faulty = {
      ...db,
      all: <T>(sql: string, params?: unknown[]) =>
        sql.includes('FROM chat_spaces') ? Promise.reject(broken) : db.all<T>(sql, params),
      transaction: db.transaction.bind(db),
      get: db.get.bind(db),
      run: db.run.bind(db),
    };
    const { plans, errors } = await planRound(faulty, input(now), null);
    expect(plans.map((p) => p.message!.kind)).toEqual(['grade']);
    expect(errors).toEqual([broken]);
    expect(await pendingPushEvents(db, 'grade')).toEqual([]);
  });

  it('planRound segue a ordem e grava antes de devolver', async () => {
    await setMeta(db, 'google_auth_problem', 'reconnect_required');
    await ev('grade', 'g1', { source: 'guri', code: 'X', name: 'Disciplina X' });
    await ev('new_activity', 'n1', { cmid: 1, courseId: 101, name: 'T', modname: 'quiz' });
    const { plans } = await planRound(db, input(now), null);
    expect(plans.map((p) => p.message!.kind)).toEqual(['connection', 'new_activity', 'grade']);
    expect(await pendingPushEvents(db, 'grade')).toEqual([]);
    expect((await planRound(db, input(now + 60), null)).plans).toEqual([]);
  });
});

describe('biblioteca (§16.5) e a fonte pergamum na conexão (§6.7)', () => {
  const morning = sp('2026-12-16T07:00:00');
  async function loan(cod: string, due: string, over: { reserved?: number; renewals?: number } = {}) {
    await db.run(
      "INSERT INTO library_loans (cod_exemplar, cod_biblioteca_exemplar, title, kind, library, due_date, renewals, renewals_allowed, reserved) VALUES (?, '7', 'Livro Fictício', 'Livros', 'Biblioteca Fictícia', ?, ?, 10, ?)",
      [cod, due, over.renewals ?? 0, over.reserved ?? 0],
    );
  }

  it('um renovável amanhã: aviso às 07:00, sem o título, uma vez por dia', async () => {
    await setMeta(db, 'pergamum_loans_synced_at', String(morning - 1800));
    await loan('1', '2026-12-17');
    await loan('2', '2026-12-26');
    expect(await planLibrary(db, input(morning - 60))).toBeNull();
    const plan = await planLibrary(db, input(morning));
    expect(plan!.marks).toEqual(['biblio:2026-12-16']);
    expect(plan!.message).toMatchObject({ title: 'Livro vence amanhã', tag: 'biblio-2026-12-17' });
    expect(plan!.message!.actions.map((a) => a.title)).toEqual(['Renovar', 'Ver empréstimos']);
    expect(JSON.stringify(plan!.message)).not.toContain('Livro Fictício');
    await recordPlan(db, plan!, morning);
    expect(await planLibrary(db, input(morning + 300))).toBeNull();
  });

  it('reservado: corpo de devolução e só Ver empréstimos; vários', async () => {
    await setMeta(db, 'pergamum_loans_synced_at', String(morning - 1800));
    await loan('1', '2026-12-17', { reserved: 1 });
    expect((await planLibrary(db, input(morning)))!.message).toMatchObject({
      body: '1 empréstimo da biblioteca vence em 17/12. Devolva na biblioteca.',
    });
    await loan('2', '2026-12-17', { renewals: 10 });
    expect((await planLibrary(db, input(morning)))!.message).toMatchObject({
      title: '2 livros vencem amanhã',
      body: 'Empréstimos da biblioteca vencem em 17/12. Devolva na biblioteca.',
    });
  });

  it('retrato velho: nada antes das 12:00, só a marca depois; sem empréstimo amanhã: só a marca', async () => {
    await setMeta(db, 'pergamum_loans_synced_at', String(morning - 2 * 86400));
    await loan('1', '2026-12-17');
    expect(await planLibrary(db, input(morning))).toBeNull();
    expect(await planLibrary(db, input(sp('2026-12-16T12:00:00')))).toEqual({
      message: null,
      marks: ['biblio:2026-12-16'],
      eventIds: [],
    });
    await setMeta(db, 'pergamum_loans_synced_at', String(morning));
    await db.run('DELETE FROM library_loans');
    expect(await planLibrary(db, input(morning))).toEqual({
      message: null,
      marks: ['biblio:2026-12-16'],
      eventIds: [],
    });
  });

  it('refresh recusado lista "Biblioteca: login expirou."; falha só na 3ª; "Sair" não avisa', async () => {
    const now = sp('2026-12-16T15:00:00');
    await setMeta(db, 'pergamum_auth_problem', 'reconnect_required');
    await setMeta(db, 'pergamum_auth_since', String(sp('2026-12-16T10:00:00')));
    await setMeta(db, 'google_auth_problem', 'reconnect_required');
    expect((await planConnection(db, input(now)))!.message!.body).toBe(
      'Google: login expirou. Biblioteca: login expirou.',
    );
    expect((await planConnection(db, input(now, { hasSession: false })))!.message!.title).toBe(
      'Reconecte sua conta Google',
    );
    await setMeta(db, 'google_auth_problem', '');
    await setMeta(db, 'pergamum_auth_problem', '');
    await setMeta(db, 'pergamum_fail_streak', '2');
    await setMeta(db, 'pergamum_fail_since', String(sp('2026-12-16T09:00:00')));
    expect(await planConnection(db, input(now))).toBeNull();
    await setMeta(db, 'pergamum_fail_streak', '3');
    expect((await planConnection(db, input(now)))!.message).toMatchObject({
      title: 'Biblioteca parada',
      body: 'A sincronização falha desde 9h.',
    });
    expect(await planConnection(db, input(now, { hasSession: false }))).toBeNull();
  });

  it('planRound põe a biblioteca depois do resumo e respeita o tipo desligado', async () => {
    await setMeta(db, 'pergamum_loans_synced_at', String(morning));
    await loan('1', '2026-12-17');
    expect((await planRound(db, input(morning), null)).plans.map((p) => p.message!.kind)).toEqual([
      'library',
    ]);
    await db.run('DELETE FROM push_marks');
    const prefs: PushPrefs = {
      ...DEFAULT_PUSH_PREFS,
      types: { ...DEFAULT_PUSH_PREFS.types, library: false },
    };
    expect((await planRound(db, input(morning, { prefs }), null)).plans).toEqual([]);
    expect(await marks()).not.toContain('biblio:2026-12-16');
  });
});
