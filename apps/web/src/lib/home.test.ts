import type { AcademicTotal, CalendarResponse, CourseCard, Deadline, GoogleEvent, Note } from '@faculdoug/core';
import { describe, expect, it } from 'vitest';
import { boardLink, dayItems, eventTimeLabel, firstEvent, homeCourseRow, homeHours, homeWeek, meterBlocks, weekMonths } from './home';

// Horários em America/Sao_Paulo (UTC-3, sem horário de verão).
const at = (iso: string) => new Date(iso);

describe('homeWeek (design.md §13.4 item 12)', () => {
  it('dia útil: segunda a sexta da semana atual, com hoje selecionado', () => {
    // quarta-feira, 25/11/2026, 10:00 em São Paulo
    const w = homeWeek(at('2026-11-25T13:00:00Z'));
    expect(w.days.map((d) => d.key)).toEqual(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27']);
    expect(w.days.map((d) => d.weekday)).toEqual(['SEG', 'TER', 'QUA', 'QUI', 'SEX']);
    expect(w.days.map((d) => d.num)).toEqual(['23', '24', '25', '26', '27']);
    expect(w.selected).toBe('2026-11-25');
  });

  it('usa o dia de São Paulo, não o de UTC', () => {
    // 01:30 UTC de sábado ainda é sexta-feira 22:30 em São Paulo
    const w = homeWeek(at('2026-11-28T01:30:00Z'));
    expect(w.selected).toBe('2026-11-27');
    expect(w.days[0]!.key).toBe('2026-11-23');
  });

  it('sábado e domingo: a semana seguinte, com a segunda selecionada', () => {
    for (const iso of ['2026-11-28T15:00:00Z', '2026-11-29T15:00:00Z']) {
      const w = homeWeek(at(iso));
      expect(w.days.map((d) => d.key)).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
      expect(w.selected).toBe('2026-11-30');
    }
  });

  it('meses que a semana toca', () => {
    expect(weekMonths(homeWeek(at('2026-11-28T15:00:00Z')).days)).toEqual(['2026-11', '2026-12']);
    expect(weekMonths(homeWeek(at('2026-11-25T15:00:00Z')).days)).toEqual(['2026-11']);
  });
});

const deadline = (over: Partial<Deadline>): Deadline => ({
  eventId: 1,
  cmid: 10,
  courseId: 101,
  courseName: 'Cadeira A',
  courseColor: 0,
  name: 'Tarefa',
  modname: 'assign',
  dueAt: '2026-11-25T23:59:00-03:00',
  overdue: false,
  submitted: false,
  url: 'https://moodle.example/mod/assign/view.php?id=10',
  ...over,
});

const note = (over: Partial<Note>): Note => ({
  id: 1,
  text: 'Nota',
  color: 'amarelo',
  x: 0,
  y: 0,
  z: 1,
  courseId: null,
  dueDate: '2026-11-25',
  pinned: false,
  done: false,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
  ...over,
});

const gEvent = (over: Partial<GoogleEvent>): GoogleEvent => ({
  id: 'c|e',
  calendarName: 'Aluno Teste',
  calendarColor: '#7986cb',
  title: 'Evento',
  allDay: false,
  startAt: '2026-11-25T17:00:00.000Z',
  endAt: '2026-11-25T18:00:00.000Z',
  startDate: null,
  endDate: null,
  location: null,
  htmlLink: null,
  meetUrl: null,
  invite: null,
  organizerName: null,
  ...over,
});

describe('dayItems', () => {
  const names = new Map([[101, 'Cadeira A']]);
  const days: CalendarResponse['days'] = [
    {
      date: '2026-11-25',
      deadlines: [
        deadline({ eventId: 2, name: 'Depois', dueAt: '2026-11-25T23:59:00-03:00' }),
        deadline({ eventId: 1, name: 'Antes', dueAt: '2026-11-25T08:00:00-03:00', submitted: true }),
      ],
      notes: [
        note({ id: 7, text: 'Segunda nota', courseId: 999 }),
        note({ id: 3, text: `Linha um ${'x'.repeat(100)}\nlinha dois`, courseId: 101, done: true }),
      ],
      events: [],
      meals: [],
      classes: [],
      tasks: [],
    },
  ];

  it('prazos por dueAt e depois post-its por id, com selo, subtítulo e marcação', () => {
    const items = dayItems('2026-11-25', days, names);
    expect(items.map((i) => [i.tag, i.title, i.sub, i.done])).toEqual([
      ['Moodle', 'Antes', 'Cadeira A · enviada', true],
      ['Moodle', 'Depois', 'Cadeira A · 23:59', false],
      ['Anotação', `Linha um ${'x'.repeat(100)}`.slice(0, 80), 'Cadeira A · anotação', true],
      ['Anotação', 'Segunda nota', 'anotação', false],
    ]);
    expect(items[0]!.url).toBe('https://moodle.example/mod/assign/view.php?id=10');
    expect(items[2]!.noteId).toBe(3);
  });

  it('eventos do Google primeiro (dia inteiro, depois por início), depois prazos e notas; sem "feito"', () => {
    const withEvents: CalendarResponse['days'] = [
      {
        ...days[0]!,
        events: [
          gEvent({ id: 'c|tarde', title: 'Reunião do PET', startAt: '2026-11-25T17:00:00.000Z', endAt: '2026-11-25T18:00:00.000Z', meetUrl: 'https://meet.google.com/x', htmlLink: 'https://www.google.com/calendar/event?eid=a' }),
          gEvent({ id: 'c|manha', title: 'Café', startAt: '2026-11-25T11:30:00.000Z', endAt: '2026-11-25T12:00:00.000Z', htmlLink: 'https://www.google.com/calendar/event?eid=b' }),
          gEvent({ id: 'c|dia', title: 'Prova', allDay: true, startAt: null, endAt: null, startDate: '2026-11-25', endDate: '2026-11-26' }),
        ],
      },
    ];
    const items = dayItems('2026-11-25', withEvents, names);
    expect(items.map((i) => [i.tag, i.title, i.sub])).toEqual([
      ['Agenda', 'Prova', 'Dia inteiro · Aluno Teste'],
      ['Agenda', 'Café', '08:30–09:00 · Aluno Teste'],
      ['Agenda', 'Reunião do PET', '14:00–15:00 · Aluno Teste'],
      ['Moodle', 'Antes', 'Cadeira A · enviada'],
      ['Moodle', 'Depois', 'Cadeira A · 23:59'],
      ['Anotação', `Linha um ${'x'.repeat(100)}`.slice(0, 80), 'Cadeira A · anotação'],
      ['Anotação', 'Segunda nota', 'anotação'],
    ]);
    expect([items[0]!.id, items[0]!.done, items[0]!.url, items[0]!.noteId]).toEqual(['ec|dia', false, undefined, undefined]);
    expect(items[1]!.url).toBe('https://www.google.com/calendar/event?eid=b');
    expect(items[2]!.url).toBe('https://meet.google.com/x');
  });

  it('eventTimeLabel: HH:mm–HH:mm em São Paulo, "Dia inteiro", ou só o início sem fim', () => {
    expect(eventTimeLabel({ allDay: false, startAt: '2026-11-26T02:30:00.000Z', endAt: '2026-11-26T04:00:00.000Z' })).toBe('23:30–01:00');
    expect(eventTimeLabel({ allDay: true, startAt: null, endAt: null })).toBe('Dia inteiro');
    expect(eventTimeLabel({ allDay: false, startAt: '2026-11-26T02:30:00.000Z', endAt: null })).toBe('23:30');
  });

  it('post-it sem cadeira mostra só "anotação"; dia sem itens ou fora da resposta dá lista vazia', () => {
    const solo: CalendarResponse['days'] = [{ date: '2026-11-26', deadlines: [], notes: [note({ id: 9, courseId: null })], events: [], meals: [], classes: [], tasks: [] }];
    expect(dayItems('2026-11-26', solo, names)[0]!.sub).toBe('anotação');
    expect(dayItems('2026-11-27', solo, names)).toEqual([]);
  });
});

const course = (over: Partial<CourseCard>): CourseCard => ({
  id: 'm101',
  moodleCourseId: 101,
  guriPlanoId: 5,
  name: 'Cadeira A',
  color: 0,
  term: null,
  moodleUrl: null,
  pendingCount: 0,
  attendance: {
    guriPlanoId: 5,
    courseName: 'Cadeira A',
    aulasLancadas: 46,
    presencas: 42,
    justificadas: 0,
    faltas: 4,
    frequencia: 91.3,
    status: 'atencao',
  },
  badges: [],
  ...over,
});

describe('medidor de blocos e linha da cadeira', () => {
  it('max(1, min(10, round(frequencia / 10))); nulo fica vazio', () => {
    expect(meterBlocks(91.3)).toBe(9);
    expect(meterBlocks(95.5)).toBe(10);
    expect(meterBlocks(50)).toBe(5);
    expect(meterBlocks(2)).toBe(1);
    expect(meterBlocks(0)).toBe(1);
    expect(meterBlocks(100)).toBe(10);
    expect(meterBlocks(null)).toBe(0);
  });

  it('linha com frequência, percentual com vírgula e status', () => {
    expect(homeCourseRow(course({}))).toEqual({
      id: 'm101',
      name: 'Cadeira A',
      line: '4 faltas · 46 aulas lançadas',
      blocks: 9,
      pct: '91,3%',
      status: 'atencao',
    });
  });

  it('frequencia nula: blocos vazios e "—", com a pílula do status', () => {
    const c = course({});
    const row = homeCourseRow({ ...c, attendance: { ...c.attendance!, aulasLancadas: 0, faltas: 0, frequencia: null, status: 'ok' } });
    expect(row).toMatchObject({ blocks: 0, pct: '—', status: 'ok' });
  });

  it('cadeira sem attendance: "Sem frequência do GURI", sem blocos, "—" e sem pílula', () => {
    expect(homeCourseRow(course({ attendance: null }))).toMatchObject({
      line: 'Sem frequência do GURI',
      blocks: 0,
      pct: '—',
      status: null,
    });
  });
});

describe('homeHours (arco das horas)', () => {
  const total = (key: AcademicTotal['key'], required: number, completed = 0): AcademicTotal => ({
    key,
    label: String(key ?? 'Outro'),
    required,
    completed,
  });

  const groups = [
    { grupo: 'ACEE', periodo: '2025/1', chSolicitada: 30, chAprovada: 20 },
    { grupo: 'ACEE', periodo: '2025/2', chSolicitada: 10, chAprovada: 20 },
    { grupo: 'ACG', periodo: '2025/2', chSolicitada: 40, chAprovada: 10 },
  ];

  // add-multi-course-curricula (design §8.1): "Unipampa na Comunidade" é um segundo total acee e entra na meta.
  it('com acg 180 e dois totais acee (60 e 20): a meta soma os três', () => {
    const h = homeHours(
      { groups: [{ grupo: 'ACG - Grupo I', periodo: '2026/1', chSolicitada: 30, chAprovada: 26 }] },
      [total('acg', 180), total('acee', 60), total('acee', 20)],
    );
    expect(h.approved).toBe(26);
    expect(h.pct).toBeCloseTo((26 / 260) * 100, 10);
  });

  it('com acg 360 e acee 60 e grupos aprovados somando 80: pct é 80 / 420 * 100, com somas e legenda', () => {
    const fixtureGroups = [
      { grupo: 'ACEE - Unipampa Cidadã', periodo: '2026/1', chSolicitada: 60, chAprovada: 60 },
      { grupo: 'ACG - Grupo I', periodo: '2026/1', chSolicitada: 30, chAprovada: 20 },
      { grupo: 'ACG - Grupo II', periodo: '2026/2', chSolicitada: 0, chAprovada: 0 },
    ];
    const totals: AcademicTotal[] = [
      total('acg', 360, 20),
      total('acee', 60, 60),
      total('cccg', 180, 60),
      total('obrigatorias', 2400, 1200),
    ];
    const h = homeHours({ groups: fixtureGroups }, totals);
    expect(h.approved).toBe(80);
    expect(h.requested).toBe(90);
    expect(h.pct).toBeCloseTo((80 / 420) * 100, 10);
    expect(h.legend).toEqual([
      { name: 'ACEE - Unipampa Cidadã', approved: 60, color: 'var(--primary)' },
      { name: 'ACG - Grupo I', approved: 20, color: 'var(--success)' },
      { name: 'ACG - Grupo II', approved: 0, color: 'var(--info)' },
    ]);
  });

  it('sem totais (undefined, lista vazia ou só outras categorias como cccg): pct é 0 mesmo com chSolicitada > 0', () => {
    expect(homeHours({ groups }, undefined).pct).toBe(0);
    expect(homeHours({ groups }, []).pct).toBe(0);
    expect(homeHours({ groups }, [total('cccg', 180, 60), total('obrigatorias', 2400, 1200)]).pct).toBe(0);
  });

  it('um total acg com required 0 não entra no denominador', () => {
    expect(homeHours({ groups }, [total('acg', 0, 0)]).pct).toBe(0);
    expect(homeHours({ groups }, [total('acg', 0, 0), total('acee', 100, 0)]).pct).toBe(50);
  });

  it('aprovadas acima da soma exigida limitam pct a 100', () => {
    expect(homeHours({ groups }, [total('acg', 20, 20), total('acee', 10, 10)]).pct).toBe(100);
  });

  it('as cores seguem a ordem --primary, --success, --info, --warning, --accent-2', () => {
    const many = ['a', 'b', 'c', 'd', 'e', 'f'].map((g) => ({ grupo: g, periodo: 'x', chSolicitada: 1, chAprovada: 1 }));
    expect(homeHours({ groups: many }, undefined).legend.map((l) => l.color)).toEqual([
      'var(--primary)',
      'var(--success)',
      'var(--info)',
      'var(--warning)',
      'var(--accent-2)',
      'var(--primary)',
    ]);
  });
});

describe('firstEvent', () => {
  it('é o primeiro da ordem do dia (dia inteiro, depois início), igual a sortEvents()[0]', () => {
    const evs = [
      gEvent({ id: 'b', startAt: '2026-11-25T17:00:00.000Z' }),
      gEvent({ id: 'a', startAt: '2026-11-25T11:00:00.000Z' }),
      gEvent({ id: 'dia', allDay: true, startAt: null, endAt: null }),
    ];
    expect(firstEvent(evs).id).toBe('dia');
    expect(firstEvent(evs.slice(0, 2)).id).toBe('a');
  });
});

describe('boardLink (add-task-board §7)', () => {
  it('tarefa e questionário com cmid levam ao quadro; outro módulo ou sem cmid não', () => {
    expect(boardLink(deadline({ cmid: 5011, modname: 'assign' }))).toBe('/app/tarefas?cmid=5011');
    expect(boardLink(deadline({ cmid: 5032, modname: 'quiz' }))).toBe('/app/tarefas?cmid=5032');
    expect(boardLink(deadline({ cmid: 7, modname: 'forum' }))).toBeNull();
    expect(boardLink(deadline({ cmid: null, modname: 'assign' }))).toBeNull();
  });

  it('dayItems põe o link do quadro no prazo e mantém a URL do Moodle', () => {
    const days: CalendarResponse['days'] = [
      { date: '2026-11-25', deadlines: [deadline({ eventId: 1, cmid: 5011, modname: 'assign' })], notes: [], events: [], meals: [], classes: [], tasks: [] },
    ];
    const [item] = dayItems('2026-11-25', days, new Map());
    expect(item).toMatchObject({ boardTo: '/app/tarefas?cmid=5011', url: expect.any(String) as unknown });
  });
});
