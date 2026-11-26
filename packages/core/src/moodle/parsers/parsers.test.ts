import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  actionEventsData,
  assignViewHtml,
  ASSIGN_VIEW_DATES_FIXTURE,
  ASSIGN_VIEW_EN_FIXTURE,
  courseStateData,
  coursesData,
  popupNotificationsData,
  updatesSinceData,
} from '../../../../mock-unipampa/src/moodle-data';
import { createState } from '../../../../mock-unipampa/src/scenarios';
import { ParseError } from '../../errors';
import { parseAssignView } from './assign-view';
import { parseActionEvents } from './action-events';
import { parseCourseState } from './course-state';
import { parseCourses } from './courses';
import { parseNotifications } from './notifications';
import { firstNameFrom, parseProfileName } from './profile';
import { parseUpdatesSince } from './updates-since';

const WWW = 'http://mock.test/moodle';
const profileHtml = readFileSync(new URL('../../../../mock-unipampa/fixtures/moodle/profile.html', import.meta.url), 'utf8');

describe('parseCourses', () => {
  it('mapeia as cadeiras do mock, com category vinda de coursecategory', () => {
    const courses = parseCourses(coursesData(WWW));
    expect(courses).toHaveLength(10);
    expect(courses[0]).toEqual({
      id: 101,
      shortname: '447001-ESTRUTURAS DE DADOS II',
      fullname: '447001-ESTRUTURAS DE DADOS II',
      category: '2. SEMESTRE - 2026',
      viewUrl: `${WWW}/course/view.php?id=101`,
      startdate: 1786244400,
      enddate: 0,
    });
  });
  it('estrutura inesperada lança ParseError(courses)', () => {
    expect(() => parseCourses({})).toThrow(ParseError);
    expect(() => parseCourses(null)).toThrowError(/courses/);
    expect(() => parseCourses({ courses: [{ id: 'x' }] })).toThrow(ParseError);
  });
  it('coursecategory ausente vira null', () => {
    expect(parseCourses({ courses: [{ id: 1, shortname: 's', fullname: 'f', viewurl: 'u' }] })[0]!.category).toBeNull();
  });
});

describe('parseActionEvents', () => {
  it('extrai os campos e o cmid da URL', () => {
    const state = createState();
    state.clockNow = Date.parse('2026-11-26T12:00:00Z');
    const events = parseActionEvents(actionEventsData(state, WWW, {}));
    expect(events).toHaveLength(3);
    expect(events[0]).toEqual({
      eventId: 9001,
      courseId: 101,
      instance: 701,
      name: 'Trabalho de Listas Encadeadas',
      modname: 'assign',
      eventType: 'due',
      dueAt: Date.parse('2026-11-26T12:00:00Z') / 1000 + 43200,
      overdue: false,
      actionName: 'Adicionar envio',
      actionable: true,
      url: `${WWW}/mod/assign/view.php?id=5011`,
      cmid: 5011,
    });
  });
  it('cmid é null fora de /mod/<x>/view.php', () => {
    const base = { id: 1, name: 'n', modulename: 'zoom', instance: 3, eventtype: 'x', timesort: 10, overdue: true, course: { id: 7 } };
    const [a, b, c] = parseActionEvents({
      events: [
        { ...base, url: `${WWW}/calendar/view.php?view=day&id=9` },
        { ...base, url: `${WWW}/mod/quiz/view.php?id=77` },
        { ...base, url: 'não é url' },
      ],
    });
    expect(a!.cmid).toBeNull();
    expect(b!.cmid).toBe(77);
    expect(c!.cmid).toBeNull();
    expect(a!.actionName).toBeNull();
    expect(a!.actionable).toBe(false);
    expect(a!.courseId).toBe(7);
  });
  it('name vem de activityname; sem ele, de name sem o sufixo do Moodle real (F1.11)', () => {
    const base = { id: 1, modulename: 'assign', instance: 3, eventtype: 'due', timesort: 10, overdue: false, course: { id: 7 }, url: 'x' };
    const [withActivity, emptyActivity, noActivitySuffix, noActivityPlain] = parseActionEvents({
      events: [
        { ...base, activityname: 'Trabalho Final', name: 'Trabalho Final está marcado(a) para esta data' },
        { ...base, activityname: '', name: 'Lista 2 está marcado(a) para esta data' },
        { ...base, name: 'Relatório está marcado(a) para esta data' },
        { ...base, name: 'Prova parcial' },
      ],
    });
    expect(withActivity!.name).toBe('Trabalho Final');
    expect(emptyActivity!.name).toBe('Lista 2');
    expect(noActivitySuffix!.name).toBe('Relatório');
    expect(noActivityPlain!.name).toBe('Prova parcial');
  });

  it('estrutura inesperada lança ParseError', () => {
    expect(() => parseActionEvents({ nada: 1 })).toThrow(ParseError);
  });
});

describe('parseCourseState', () => {
  it('lê seções e atividades da string JSON e filtra label', () => {
    const state = parseCourseState(courseStateData(createState(), WWW, 101)!);
    expect(state.sections).toEqual([
      { id: 1101, number: 0, title: 'Geral' },
      { id: 1102, number: 1, title: 'Unidade 1 — Listas' },
      { id: 1103, number: 2, title: 'Unidade 2 — Árvores' },
    ]);
    expect(state.activities.map((a) => a.cmid)).toEqual([5001, 5003, 5012, 5013, 5011, 5004]);
    expect(state.activities.some((a) => a.modname === 'label')).toBe(false);
    expect(state.activities[0]).toEqual({
      cmid: 5001,
      name: 'Avisos',
      modname: 'forum',
      url: `${WWW}/mod/forum/view.php?id=5001`,
      sectionId: 1101,
      visible: true,
    });
  });
  it('JSON inválido ou sem section/cm lança ParseError', () => {
    expect(() => parseCourseState('{')).toThrow(ParseError);
    expect(() => parseCourseState('{"section":[]}')).toThrow(ParseError);
    expect(() => parseCourseState(42 as unknown as string)).toThrow(ParseError);
  });
  it('url ausente e sectionid ausente viram null', () => {
    const s = parseCourseState(JSON.stringify({ section: [], cm: [{ id: '9', name: 'x', module: 'page', uservisible: false }] }));
    expect(s.activities[0]).toEqual({ cmid: 9, name: 'x', modname: 'page', url: null, sectionId: null, visible: false });
  });
});

describe('parseNotifications', () => {
  it('converte smallmessage para texto puro truncado em 200', () => {
    const notes = parseNotifications(popupNotificationsData(createState(), WWW));
    expect(notes).toHaveLength(2);
    const forum = notes[1]!;
    expect(forum.text.length).toBe(200);
    expect(forum.text).not.toMatch(/[<>]/);
    expect(forum.text.startsWith('Professora Fictícia publicou: Monitoria extra nesta semana.')).toBe(true);
    expect(forum).toMatchObject({
      id: 802,
      subject: 'Novo tópico no fórum de Cálculo Numérico',
      url: `${WWW}/mod/forum/discuss.php?d=31`,
      component: 'mod_forum',
      eventType: 'posts',
      read: false,
    });
    expect(notes[0]).toMatchObject({ component: 'mod_assign', eventType: 'assign_due_soon' });
    expect(typeof forum.timeCreated).toBe('number');
  });
  it('contexturl vazio vira null e estrutura inesperada lança', () => {
    const [n] = parseNotifications({
      notifications: [{ id: 1, subject: 's', smallmessage: 'a &amp; b', contexturl: '', component: 'c', eventtype: 'e', timecreated: 3, read: true }],
    });
    expect(n).toMatchObject({ text: 'a & b', url: null, read: true });
    expect(() => parseNotifications([])).toThrow(ParseError);
  });
});

describe('parseUpdatesSince', () => {
  it('Map<cmid, nomes> só para instâncias de módulo', () => {
    const state = createState();
    state.moodle.feedback = true;
    const map = parseUpdatesSince(updatesSinceData(state, 101));
    expect([...map.entries()]).toEqual([[5013, ['grades', 'feedbacks']]]);
    expect(parseUpdatesSince(updatesSinceData(createState(), 101)).size).toBe(0);
    const mixed = parseUpdatesSince({
      instances: [
        { contextlevel: 'course', id: 101, updates: [{ name: 'x' }] },
        { contextlevel: 'module', id: 7, updates: [] },
      ],
    });
    expect([...mixed.entries()]).toEqual([[7, []]]);
    expect(() => parseUpdatesSince({})).toThrow(ParseError);
  });
});

describe('perfil', () => {
  it('"ALUNO TESTE" vira firstName "Aluno"', () => {
    expect(parseProfileName(profileHtml)).toBe('ALUNO TESTE');
    expect(firstNameFrom('ALUNO TESTE')).toBe('Aluno');
  });
  it('alternativas de seletor e ausência', () => {
    expect(parseProfileName('<div class="page-header-headings"><h1> maria  silva </h1></div>')).toBe('maria silva');
    expect(parseProfileName('<span class="usertext">JOÃO</span>')).toBe('JOÃO');
    expect(parseProfileName('<p>nada</p>')).toBeNull();
    expect(firstNameFrom('élio de souza')).toBe('Élio');
    expect(firstNameFrom('   ')).toBeNull();
  });
});

describe('parseAssignView', () => {
  it('rascunho sem feedback', async () => {
    const state = createState();
    const v = await parseAssignView(assignViewHtml(state, 5021)!);
    expect(v.submissionStatus).toBe('Rascunho (não enviado)');
    expect(v.gradingStatus).toBe('Não há notas');
    expect(v.dueText).not.toBeNull();
    expect(v.timeRemainingText).toMatch(/dias/);
    expect(v.files).toEqual(['lista3-parcial.pdf']);
    expect(v.grade).toBeNull();
    expect(v.feedbackText).toBeNull();
    expect(v.submitted).toBe(false);
    expect(v.feedbackHash).toBeNull();
    expect(v.matchedLabels).toEqual(['submissionStatus', 'gradingStatus', 'dueText', 'timeRemainingText', 'files']);
  });

  it('enviado para avaliação, com nota e comentário', async () => {
    const html = assignViewHtml(createState(), 5012)!;
    const v = await parseAssignView(html);
    expect(v).toMatchObject({
      submissionStatus: 'Enviado para avaliação',
      gradingStatus: 'Avaliado',
      dueText: 'segunda-feira, 7 set. 2026, 23:59',
      files: ['lista1-resolucao.pdf'],
      grade: '8,50 / 10,00',
      feedbackText: 'Boa resolução. Revise a questão 4.',
      submitted: true,
    });
    expect(v.feedbackHash).toMatch(/^[0-9a-f]{64}$/);
    expect((await parseAssignView(html)).feedbackHash).toBe(v.feedbackHash);
    expect(v.matchedLabels).toEqual(['submissionStatus', 'gradingStatus', 'dueText', 'timeRemainingText', 'files', 'grade', 'feedbackText']);
  });

  it('rótulos em inglês', async () => {
    const v = await parseAssignView(readFileSync(ASSIGN_VIEW_EN_FIXTURE, 'utf8'));
    expect(v).toMatchObject({
      submissionStatus: 'Submitted for grading',
      gradingStatus: 'Graded',
      dueText: 'Monday, 7 December 2026, 11:59 PM',
      timeRemainingText: 'Assignment was submitted 2 days early',
      files: ['final-report.pdf', 'slides.pptx'],
      grade: '95.00 / 100.00',
      feedbackText: 'Excellent work.',
      submitted: true,
    });
    expect(v.feedbackHash).toMatch(/^[0-9a-f]{64}$/);
    expect(v.matchedLabels).toHaveLength(7);
  });

  it('feedbackHash muda quando o feedback muda', async () => {
    const before = await parseAssignView(assignViewHtml(createState(), 5013)!);
    const state = createState();
    state.moodle.feedback = true;
    const after = await parseAssignView(assignViewHtml(state, 5013)!);
    expect(before.feedbackHash).toBeNull();
    expect(after.grade).toBe('9,0 / 10,0');
    expect(after.feedbackHash).not.toBeNull();
  });

  it('nota e comentário fora da seção feedback são ignorados; td como rótulo também vale', async () => {
    const v = await parseAssignView(
      '<table class="submissionstatustable"><tr><td>Status do envio</td><td>Enviado para avaliação</td></tr><tr><th>Nota</th><td>10</td></tr><tr><th>Comentários do envio</th><td>x</td></tr></table>',
    );
    expect(v.submissionStatus).toBe('Enviado para avaliação');
    expect(v.submitted).toBe(true);
    expect(v.grade).toBeNull();
    expect(v.feedbackText).toBeNull();
    expect(v.matchedLabels).toEqual(['submissionStatus']);
  });

  it('sem data na tabela, dueText vem de activity-dates "Vencimento:" (F1.11)', async () => {
    const v = await parseAssignView(readFileSync(ASSIGN_VIEW_DATES_FIXTURE, 'utf8'));
    expect(v.dueText).toBe('sexta-feira, 4 dez. 2026, 23:59');
    expect(v.matchedLabels).toEqual(['submissionStatus', 'gradingStatus', 'dueText', 'timeRemainingText']);
    expect(v.matchedLabels.filter((l) => l === 'dueText')).toHaveLength(1);
  });

  it('activity-dates: "Due:" em inglês vale; "Aberto:" sozinho e texto vazio não', async () => {
    const page = (dates: string) =>
      `<div class="submissionstatustable"><table><tr><th>Submission status</th><td>Draft</td></tr></table></div><div data-region="activity-dates">${dates}</div>`;
    expect((await parseAssignView(page('<div><strong>Opened:</strong> Monday</div><div><strong>Due:</strong>  Friday,  4 Dec </div>'))).dueText).toBe('Friday, 4 Dec');
    const onlyOpen = await parseAssignView(page('<div><strong>Aberto:</strong> segunda</div>'));
    expect(onlyOpen.dueText).toBeNull();
    expect(onlyOpen.matchedLabels).not.toContain('dueText');
    expect((await parseAssignView(page('<div><strong>Vencimento:</strong>  </div>'))).dueText).toBeNull();
  });

  it('linha de data vazia na tabela também cai no activity-dates; strong dentro da data é preservado', async () => {
    const v = await parseAssignView(
      '<div class="submissionstatustable"><table><tr><th>Status de envio</th><td>Rascunho</td></tr><tr><th>Data de entrega</th><td> </td></tr></table></div>' +
        '<div data-region="activity-dates"><div><strong>Vencimento:</strong> <strong>sexta-feira</strong>, 4 dez. 2026</div></div>',
    );
    expect(v.dueText).toBe('sexta-feira, 4 dez. 2026');
    expect(v.matchedLabels.filter((l) => l === 'dueText')).toHaveLength(1);
  });

  it('a linha da tabela vence o activity-dates', async () => {
    const html = assignViewHtml(createState(), 5012)!.replace('</body>', '<div data-region="activity-dates"><div><strong>Vencimento:</strong> outra data</div></div></body>');
    expect((await parseAssignView(html)).dueText).toBe('segunda-feira, 7 set. 2026, 23:59');
  });

  it('página sem a tabela de status lança ParseError(assign_view)', async () => {
    await expect(parseAssignView('<h1>Sem estrutura</h1>')).rejects.toThrow(ParseError);
  });
});
