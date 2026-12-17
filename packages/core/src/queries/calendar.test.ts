// G1.9: eventos da Agenda no Calendário (design §12.3 e Verify da G1.6 da change add-google-workspace-integration).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../apps/server/src/db-node';
import { runMigrations } from '../db/migrations';
import { replaceGoogleEvents, type GoogleEventInput } from '../db/repositories/google-events';
import { replaceAcademicAttempts } from '../db/repositories/academic';
import { upsertDirectoryEmail } from '../db/repositories/directory';
import { replaceRuWeek } from '../db/repositories/ru-meals';
import { replaceScheduleSlots } from '../db/repositories/schedule';
import type { GuriAcademicAttempt, GuriScheduleSlot } from '../guri/types';
import { calendarQuery } from './calendar';

const NOW = Date.parse('2026-12-01T12:00:00Z') / 1000;

let db: NodeDb;
beforeEach(async () => {
  db = openNodeDb(':memory:');
  await runMigrations(db);
});
afterEach(() => {
  db.close();
});

const base: Omit<GoogleEventInput, 'id' | 'title' | 'all_day' | 'start_at' | 'end_at' | 'start_date' | 'end_date'> = {
  calendar_id: 'primary',
  calendar_name: 'Agenda fictícia',
  calendar_color: '#3366cc',
  location: null,
  html_link: null,
  meet_url: null,
  organizer_self: 1,
  organizer_name: null,
  series_key: 'serie',
  response_status: null,
};

const allDay = (id: string, start: string, end: string): GoogleEventInput => ({
  ...base,
  id: `primary|${id}`,
  series_key: id,
  title: `Dia inteiro ${id}`,
  all_day: 1,
  start_at: null,
  end_at: null,
  start_date: start,
  end_date: end,
});

const timed = (id: string, startIso: string, endIso: string): GoogleEventInput => ({
  ...base,
  id: `primary|${id}`,
  series_key: id,
  title: `Com hora ${id}`,
  all_day: 0,
  start_at: Date.parse(startIso) / 1000,
  end_at: Date.parse(endIso) / 1000,
  start_date: null,
  end_date: null,
});

async function eventIdsByDay(month: string): Promise<Map<string, string[]>> {
  const res = await calendarQuery(db, month);
  return new Map(res!.days.map((d) => [d.date, d.events.map((e) => e.id)]));
}

describe('calendarQuery: tarefas próprias do quadro (add-task-board §7)', () => {
  it('tarefa própria com prazo aparece no dia dela, em qualquer coluna; sem prazo não aparece', async () => {
    await db.run("INSERT INTO courses (id, shortname, fullname, view_url, updated_at) VALUES (101, 'CF1', 'Álgebra Fictícia', 'u', 0)");
    const due = Date.parse('2026-12-18T13:00:00Z') / 1000; // 10:00 em São Paulo
    const late = Date.parse('2026-12-19T02:30:00Z') / 1000; // 18/12 às 23:30 em São Paulo
    await db.run(
      "INSERT INTO board_cards (origin, title, col, position, due_at, course_id, created_at, updated_at) VALUES ('own', 'Imprimir relatório', 'todo', 0, ?, 101, 0, 0), ('own', 'Entregar ficha', 'delivered', 0, ?, NULL, 0, 0), ('own', 'Sem prazo', 'todo', 1, NULL, NULL, 0, 0)",
      [due, late],
    );
    const res = (await calendarQuery(db, '2026-12'))!;
    const day = res.days.find((d) => d.date === '2026-12-18')!;
    expect(day.tasks).toEqual([
      { id: 1, title: 'Imprimir relatório', dueAt: '2026-12-18T13:00:00.000Z', courseName: expect.stringMatching(/lgebra/) as unknown, column: 'todo' },
      { id: 2, title: 'Entregar ficha', dueAt: '2026-12-19T02:30:00.000Z', courseName: null, column: 'delivered' },
    ]);
    expect(res.days.filter((d) => d.date !== '2026-12-18').every((d) => d.tasks.length === 0)).toBe(true);
  });
});

describe('calendarQuery: eventos da Agenda', () => {
  it('dia inteiro com start.date = D e end.date = D+2 aparece em D e D+1, e não em D+2', async () => {
    await replaceGoogleEvents(db, [allDay('ferias', '2026-12-14', '2026-12-16')], NOW);
    const days = await eventIdsByDay('2026-12');
    expect(days.get('2026-12-13')).toEqual([]);
    expect(days.get('2026-12-14')).toEqual(['primary|ferias']);
    expect(days.get('2026-12-15')).toEqual(['primary|ferias']);
    expect(days.get('2026-12-16')).toEqual([]);
  });

  it('dia inteiro que passa da virada do mês aparece nos dois meses, sem o dia de end.date', async () => {
    await replaceGoogleEvents(db, [allDay('virada', '2026-12-31', '2027-01-02')], NOW);
    expect((await eventIdsByDay('2026-12')).get('2026-12-31')).toEqual(['primary|virada']);
    const jan = await eventIdsByDay('2027-01');
    expect(jan.get('2027-01-01')).toEqual(['primary|virada']);
    expect(jan.get('2027-01-02')).toEqual([]);
  });

  it('evento com hora que atravessa a meia-noite em America/Sao_Paulo aparece nos dois dias locais', async () => {
    // 23:00 de 10/12 até 01:00 de 11/12 em São Paulo (UTC−3): em UTC, as duas pontas caem em 11/12.
    await replaceGoogleEvents(db, [timed('plantao', '2026-12-11T02:00:00Z', '2026-12-11T04:00:00Z')], NOW);
    const days = await eventIdsByDay('2026-12');
    expect(days.get('2026-12-09')).toEqual([]);
    expect(days.get('2026-12-10')).toEqual(['primary|plantao']);
    expect(days.get('2026-12-11')).toEqual(['primary|plantao']);
    expect(days.get('2026-12-12')).toEqual([]);
  });

  it('evento com hora que termina exatamente à meia-noite local não aparece no dia seguinte', async () => {
    await replaceGoogleEvents(db, [timed('aula', '2026-12-10T23:00:00Z', '2026-12-11T03:00:00Z')], NOW);
    const days = await eventIdsByDay('2026-12');
    expect(days.get('2026-12-10')).toEqual(['primary|aula']);
    expect(days.get('2026-12-11')).toEqual([]);
  });

  it('sem conta Google, events é [] em todos os dias', async () => {
    const res = await calendarQuery(db, '2026-12');
    expect(res!.days).toHaveLength(31);
    expect(res!.days.every((d) => Array.isArray(d.events) && d.events.length === 0)).toBe(true);
  });
});

describe('calendarQuery: cardápio do RU', () => {
  it('inclui meals no dia certo (almoço antes de janta, com os sete itens), vazio nos outros dias e ignora linhas fora do mês', async () => {
    await replaceRuWeek(
      db,
      {
        from: '2026-11-30',
        to: '2026-12-05',
        meals: [
          {
            date: '2026-11-30',
            meal: 'lunch',
            main: 'Fora novembro',
            sides: 'Arroz',
            garnish: null,
            vegetarian: 'Soja',
            salad: 'Alface',
            dessert: 'Fruta',
            juice: 'Uva',
          },
          {
            date: '2026-12-02',
            meal: 'dinner',
            main: 'Janta quarta',
            sides: 'Arroz e feijão',
            garnish: 'Polenta',
            vegetarian: 'Omelete',
            salad: 'Tomate',
            dessert: 'Doce',
            juice: 'Laranja',
          },
          {
            date: '2026-12-02',
            meal: 'lunch',
            main: 'Almoço quarta',
            sides: 'Arroz e feijão',
            garnish: null,
            vegetarian: 'PTS',
            salad: 'Rúcula',
            dessert: 'Melancia',
            juice: 'Limão',
          },
        ],
      },
      NOW,
    );
    await replaceRuWeek(
      db,
      {
        from: '2026-12-28',
        to: '2027-01-02',
        meals: [
          {
            date: '2027-01-01',
            meal: 'lunch',
            main: 'Fora janeiro',
            sides: null,
            garnish: null,
            vegetarian: null,
            salad: null,
            dessert: null,
            juice: null,
          },
        ],
      },
      NOW,
    );

    const res = await calendarQuery(db, '2026-12');
    const dec2 = res!.days.find((d) => d.date === '2026-12-02')!;
    expect(dec2.meals).toEqual([
      {
        meal: 'lunch',
        main: 'Almoço quarta',
        sides: 'Arroz e feijão',
        garnish: null,
        vegetarian: 'PTS',
        salad: 'Rúcula',
        dessert: 'Melancia',
        juice: 'Limão',
      },
      {
        meal: 'dinner',
        main: 'Janta quarta',
        sides: 'Arroz e feijão',
        garnish: 'Polenta',
        vegetarian: 'Omelete',
        salad: 'Tomate',
        dessert: 'Doce',
        juice: 'Laranja',
      },
    ]);
    const otherDays = res!.days.filter((d) => d.date !== '2026-12-02');
    expect(otherDays).toHaveLength(30);
    expect(otherDays.every((d) => Array.isArray(d.meals) && d.meals.length === 0)).toBe(true);
    expect(JSON.stringify(res)).not.toContain('Fora novembro');
    expect(JSON.stringify(res)).not.toContain('Fora janeiro');
  });
});

describe('calendarQuery: aulas da grade (add-class-schedule §7)', () => {
  const slot = (o: Partial<GuriScheduleSlot>): GuriScheduleSlot => ({
    weekday: 1,
    start: '19:30',
    end: '22:15',
    code: 'AL9001',
    name: 'ESTRUTURAS DE DADOS II',
    room: 'A1 - Prédio Fictício 304 - Sala de Aula Fictícia',
    kind: 'teorica',
    startsOn: '2026-12-07',
    endsOn: '2026-12-21',
    ...o,
  });
  const att = (code: string, situation: string, teachers: string[]): GuriAcademicAttempt => ({
    code,
    name: `CADEIRA ${code}`,
    situation,
    termYear: 2026,
    termPeriod: 2,
    credits: 4,
    ch: 60,
    grade: null,
    teachers,
  });
  const classesOf = async (month: string) => new Map((await calendarQuery(db, month))!.days.map((d) => [d.date, d.classes]));

  it('slot de segunda aparece em toda segunda entre De e Até, inclusive nos limites, e não fora', async () => {
    await replaceScheduleSlots(db, [slot({})], NOW);
    const days = await classesOf('2026-12');
    const withClass = [...days].filter(([, c]) => c.length > 0).map(([d]) => d);
    expect(withClass).toEqual(['2026-12-07', '2026-12-14', '2026-12-21']);
    expect(days.get('2026-12-28')).toEqual([]);
    expect(days.get('2026-12-01')).toEqual([]);
  });

  it('domingo fica vazio e outro mês fora do período não recebe a aula', async () => {
    await replaceScheduleSlots(db, [slot({ startsOn: '2026-09-28', endsOn: '2026-12-19' })], NOW);
    expect((await classesOf('2026-12')).get('2026-12-06')).toEqual([]);
    expect([...(await classesOf('2027-01')).values()].every((c) => c.length === 0)).toBe(true);
  });

  it('ordena por início, depois fim, depois nome', async () => {
    await replaceScheduleSlots(
      db,
      [
        slot({ code: 'B', name: 'BETA FICTÍCIA', start: '19:30', end: '22:15' }),
        slot({ code: 'A', name: 'ALFA FICTÍCIA', start: '19:30', end: '22:15' }),
        slot({ code: 'C', name: 'GAMA FICTÍCIA', start: '18:30', end: '19:25' }),
        slot({ code: 'D', name: 'DELTA FICTÍCIA', start: '19:30', end: '21:10' }),
      ],
      NOW,
    );
    expect((await classesOf('2026-12')).get('2026-12-07')!.map((c) => c.code)).toEqual(['C', 'D', 'A', 'B']);
  });

  it('docentes da Matrícula pelo código, nomes pelo displayCourseName e e-mail só com found', async () => {
    await replaceScheduleSlots(db, [slot({}), slot({ code: 'AL9002', name: 'CÁLCULO NUMÉRICO', start: '18:30', end: '19:25' })], NOW);
    await replaceAcademicAttempts(
      db,
      [
        att('AL9001', 'Reprovado com nota', ['DOCENTE FICTÍCIO ANTIGO']),
        att('AL9001', 'Matrícula', ['DOCENTE FICTÍCIA DOIS', 'DOCENTE FICTÍCIO TRÊS']),
        att('AL9001', 'Matrícula', ['DOCENTE FICTÍCIA DOIS', 'DOCENTE FICTÍCIO UM']),
      ],
      NOW,
    );
    await upsertDirectoryEmail(db, { nameKey: 'DOCENTE FICTICIA DOIS', status: 'found', email: 'docente.ficticia.dois@unipampa.edu.br', fetchedAt: NOW });
    await upsertDirectoryEmail(db, { nameKey: 'DOCENTE FICTICIO TRES', status: 'ambiguous', email: null, fetchedAt: NOW });
    await upsertDirectoryEmail(db, { nameKey: 'DOCENTE FICTICIO UM', status: 'not_found', email: null, fetchedAt: NOW });
    const day = (await classesOf('2026-12')).get('2026-12-07')!;
    expect(day).toEqual([
      { code: 'AL9002', name: 'Cálculo Numérico', start: '18:30', end: '19:25', room: 'A1 - Prédio Fictício 304 - Sala de Aula Fictícia', kind: 'teorica', teachers: [] },
      {
        code: 'AL9001',
        name: 'Estruturas de Dados II',
        start: '19:30',
        end: '22:15',
        room: 'A1 - Prédio Fictício 304 - Sala de Aula Fictícia',
        kind: 'teorica',
        teachers: [
          { name: 'Docente Fictícia Dois', email: 'docente.ficticia.dois@unipampa.edu.br' },
          { name: 'Docente Fictício Três', email: null },
          { name: 'Docente Fictício Um', email: null },
        ],
      },
    ]);
  });

  it('scheduleSynced é false sem a meta (classes vazias) e true com ela', async () => {
    const before = (await calendarQuery(db, '2026-12'))!;
    expect(before.scheduleSynced).toBe(false);
    expect(before.days.every((d) => d.classes.length === 0)).toBe(true);
    await replaceScheduleSlots(db, [], NOW);
    expect((await calendarQuery(db, '2026-12'))!.scheduleSynced).toBe(true);
  });
});
