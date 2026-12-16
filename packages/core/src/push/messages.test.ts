import { describe, expect, it } from 'vitest';
import { truncateText } from '../domain/notification-rules';
import {
  chatDmMessage,
  connectionMessage,
  deadline24hMessage,
  deadline2hMessage,
  gradeMessage,
  hourLabel,
  libraryMessage,
  listPt,
  morningMessage,
  newActivityMessage,
  testMessage,
  whenLabel,
} from './messages';

// 2026-12-16 18:00 em São Paulo (UTC-3) = 21:00 UTC.
const at = (iso: string) => Date.parse(iso) / 1000;
const NOW = at('2026-12-16T18:00:00-03:00');
const TOMORROW = '2026-12-17';

describe('formatação (design §7.1)', () => {
  it('hora sem zero à esquerda e sem minutos 00', () => {
    expect(hourLabel(at('2026-12-17T08:00:00-03:00'))).toBe('8h');
    expect(hourLabel(at('2026-12-17T10:30:00-03:00'))).toBe('10h30');
    expect(hourLabel(at('2026-12-17T23:59:00-03:00'))).toBe('23h59');
  });

  it('lista em português', () => {
    expect(listPt(['A'])).toBe('A');
    expect(listPt(['A', 'B'])).toBe('A e B');
    expect(listPt(['A', 'B', 'C'])).toBe('A, B e C');
    expect(listPt(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C e mais 2');
  });

  it('quando: hoje, amanhã ou em dd/MM', () => {
    expect(whenLabel(at('2026-12-16T23:00:00-03:00'), NOW)).toBe('hoje');
    expect(whenLabel(at('2026-12-17T00:30:00-03:00'), NOW)).toBe('amanhã');
    expect(whenLabel(at('2026-12-19T09:00:00-03:00'), NOW)).toBe('em 19/12');
  });

  it('corte com reticências', () => {
    expect(truncateText('abcdef', 4)).toBe('abc…');
    expect(truncateText('abc', 4)).toBe('abc');
  });
});

describe('resumo da manhã (§7.2)', () => {
  const morning = at('2026-12-17T07:00:00-03:00');

  it('dia leve: uma aula, nenhum prazo, só "Ver o dia"', () => {
    const m = morningMessage({
      date: TOMORROW,
      classes: [{ name: 'Disciplina Fictícia', start: '10:30' }],
      deadlines: [],
      now: morning,
    });
    expect(m).toMatchObject({
      kind: 'morning',
      title: 'Bom dia · 1 aula hoje',
      body: 'Disciplina Fictícia às 10h30. Nenhum prazo nesta semana.',
      tag: `resumo-${TOMORROW}`,
      url: '/app',
      silent: true,
    });
    expect(m.actions).toEqual([{ action: 'abrir', title: 'Ver o dia', url: '/app' }]);
  });

  it('dia cheio: três aulas e quatro prazos, o próximo amanhã às 18h', () => {
    const m = morningMessage({
      date: TOMORROW,
      classes: [
        { name: 'Aula Fictícia A', start: '08:00' },
        { name: 'Aula Fictícia B', start: '10:00' },
        { name: 'Aula Fictícia C', start: '14:00' },
      ],
      deadlines: [
        at('2026-12-18T18:00:00-03:00'),
        at('2026-12-19T18:00:00-03:00'),
        at('2026-12-20T18:00:00-03:00'),
        at('2026-12-21T18:00:00-03:00'),
      ],
      now: morning,
    });
    expect(m.title).toBe('Bom dia · 3 aulas hoje');
    expect(m.body).toBe('Primeira: Aula Fictícia A às 8h. 4 prazos na semana, o próximo amanhã às 18h.');
    expect(m.actions.map((a) => a.title)).toEqual(['Ver o dia', 'Prazos']);
    expect(m.actions[1]).toEqual({ action: 'secundaria', title: 'Prazos', url: '/app/calendario' });
  });

  it('sem aula, um prazo; e sem frescor não tem a frase de prazos', () => {
    expect(
      morningMessage({
        date: TOMORROW,
        classes: [],
        deadlines: [at('2026-12-17T23:59:00-03:00')],
        now: morning,
      }),
    ).toMatchObject({
      title: 'Bom dia · nenhuma aula hoje',
      body: '1 prazo na semana, hoje às 23h59.',
    });
    const stale = morningMessage({
      date: TOMORROW,
      classes: [{ name: 'Aula Fictícia', start: '08:00' }],
      deadlines: null,
      now: morning,
    });
    expect(stale.body).toBe('Aula Fictícia às 8h.');
    expect(stale.actions).toHaveLength(1);
  });
});

describe('prazo (§7.3)', () => {
  const item = (courseId: number, course: string, task: string, dueAt: number, eventId = courseId) => ({
    eventId,
    courseId,
    course,
    task,
    dueAt,
  });

  it('24 h, um prazo amanhã às 18h', () => {
    const m = deadline24hMessage({
      date: TOMORROW,
      items: [item(101, 'Cadeira Fictícia', 'Trabalho Fictício', at('2026-12-17T18:00:00-03:00'))],
      now: NOW,
    });
    expect(m).toEqual({
      kind: 'deadline_24h',
      title: 'Prazo amanhã às 18h',
      body: 'Cadeira Fictícia · Trabalho Fictício. Ainda não entregue.',
      tag: `prazo-${TOMORROW}`,
      url: '/app/cadeiras/101',
      actions: [
        { action: 'abrir', title: 'Abrir tarefa', url: '/app/cadeiras/101' },
        { action: 'secundaria', title: 'Calendário', url: `/app/calendario?dia=${TOMORROW}` },
      ],
    });
  });

  it('24 h, três prazos no mesmo dia em ordem de horário', () => {
    const m = deadline24hMessage({
      date: TOMORROW,
      items: [
        item(103, 'Cadeira C', 'T3', at('2026-12-17T18:00:00-03:00')),
        item(101, 'Cadeira A', 'T1', at('2026-12-17T08:00:00-03:00')),
        item(102, 'Cadeira B', 'T2', at('2026-12-17T12:00:00-03:00')),
      ],
      now: NOW - 30,
    });
    expect(m).toMatchObject({
      title: '3 prazos amanhã',
      body: 'Cadeira A às 8h, Cadeira B às 12h e Cadeira C às 18h. Nenhum entregue.',
      tag: `prazo-${TOMORROW}`,
      url: `/app/calendario?dia=${TOMORROW}`,
    });
    expect(m.actions).toEqual([
      { action: 'abrir', title: 'Ver prazos', url: `/app/calendario?dia=${TOMORROW}` },
    ]);
  });

  it('2 h: resto, corpo, renotify e tag por evento', () => {
    const due = at('2026-12-16T20:00:00-03:00');
    const m = deadline2hMessage({
      ...item(101, 'Cadeira Fictícia', 'Trabalho Fictício', due, 9001),
      now: due - 7200,
    });
    expect(m).toMatchObject({
      kind: 'deadline_2h',
      title: 'Faltam 2 h · Trabalho Fictício',
      body: 'Cadeira Fictícia. Vence hoje às 20h e ainda não foi entregue.',
      tag: 'prazo-9001-2h',
      url: '/app/cadeiras/101',
      renotify: true,
    });
    expect(m.actions).toEqual([{ action: 'abrir', title: 'Abrir tarefa', url: '/app/cadeiras/101' }]);
    expect(deadline2hMessage({ ...item(1, 'C', 'T', due), now: due - 91 * 60 }).title).toBe('Faltam 2 h · T');
    expect(deadline2hMessage({ ...item(1, 'C', 'T', due), now: due - 90 * 60 }).title).toBe('Faltam 1 h · T');
    expect(deadline2hMessage({ ...item(1, 'C', 'T', due), now: due - 31 * 60 }).title).toBe('Faltam 1 h · T');
    expect(deadline2hMessage({ ...item(1, 'C', 'T', due), now: due - 30 * 60 }).title).toBe(
      'Faltam 30 min · T',
    );
    expect(deadline2hMessage({ ...item(1, 'C', 'T', due), now: due - 61 }).title).toBe('Faltam 2 min · T');
  });

  it('corta cadeira em 28 e tarefa em 48 antes de montar', () => {
    const m = deadline24hMessage({
      date: TOMORROW,
      items: [item(1, 'C'.repeat(40), 'T'.repeat(60), at('2026-12-17T18:00:00-03:00'))],
      now: NOW,
    });
    expect(m.body).toBe(`${'C'.repeat(27)}… · ${'T'.repeat(47)}…. Ainda não entregue.`);
  });
});

describe('tarefa ou avaliação nova (§7.4)', () => {
  it('uma tarefa com prazo futuro', () => {
    const m = newActivityMessage([
      {
        cmid: 5029,
        courseId: 102,
        course: 'Cadeira Fictícia',
        name: 'Trabalho Final',
        modname: 'assign',
        dueAt: at('2026-12-23T23:59:00-03:00'),
      },
    ]);
    expect(m).toEqual({
      kind: 'new_activity',
      title: 'Tarefa nova · Cadeira Fictícia',
      body: 'Trabalho Final. Entrega em 23/12 às 23h59.',
      tag: 'nova-5029',
      url: '/app/cadeiras/102',
      actions: [{ action: 'abrir', title: 'Abrir tarefa', url: '/app/cadeiras/102' }],
    });
  });

  it('uma avaliação sem prazo', () => {
    const m = newActivityMessage([
      {
        cmid: 5032,
        courseId: 103,
        course: 'Cadeira Fictícia',
        name: 'Questionário',
        modname: 'quiz',
        dueAt: null,
      },
    ]);
    expect(m).toMatchObject({ title: 'Avaliação nova · Cadeira Fictícia', body: 'Questionário.' });
  });

  it('várias: lista por cadeira, avaliação no singular e a mais próxima', () => {
    const m = newActivityMessage([
      {
        cmid: 1,
        courseId: 1,
        course: 'Cadeira A',
        name: 'T1',
        modname: 'assign',
        dueAt: at('2026-12-22T23:59:00-03:00'),
      },
      { cmid: 2, courseId: 2, course: 'Cadeira B', name: 'Q1', modname: 'quiz', dueAt: null },
      {
        cmid: 3,
        courseId: 1,
        course: 'Cadeira A',
        name: 'T2',
        modname: 'assign',
        dueAt: at('2026-12-20T23:59:00-03:00'),
      },
    ]);
    expect(m).toMatchObject({
      title: '3 atividades novas',
      body: 'Cadeira A (2) e Cadeira B (1 avaliação). A mais próxima vence em 20/12.',
      tag: 'nova-lote',
      url: '/app/notificacoes',
      actions: [{ action: 'abrir', title: 'Ver todas', url: '/app/notificacoes' }],
    });
    const quizzes = newActivityMessage([
      { cmid: 1, courseId: 1, course: 'Cadeira A', name: 'Q1', modname: 'quiz', dueAt: null },
      { cmid: 2, courseId: 1, course: 'Cadeira A', name: 'Q2', modname: 'quiz', dueAt: null },
    ]);
    expect(quizzes.body).toBe('Cadeira A (2 avaliações).');
  });
});

describe('nota nova (§7.5)', () => {
  it('uma do Moodle, sem o valor', () => {
    const m = gradeMessage([
      { source: 'moodle', cmid: 5013, courseId: 101, course: 'Cadeira Fictícia', name: 'Relatório Fictício' },
    ]);
    expect(m).toEqual({
      kind: 'grade',
      title: 'Nota nova em Cadeira Fictícia',
      body: 'Relatório Fictício foi corrigida. Toque para ver.',
      tag: 'nota-5013',
      url: '/app/cadeiras/101',
      actions: [{ action: 'abrir', title: 'Ver nota', url: '/app/cadeiras/101' }],
    });
    expect(JSON.stringify(m)).not.toContain('8,5');
  });

  it('uma do GURI', () => {
    expect(gradeMessage([{ source: 'guri', code: 'AL0001', name: 'Disciplina Fictícia' }])).toEqual({
      kind: 'grade',
      title: 'Nota nova em Disciplina Fictícia',
      body: 'Nota lançada no GURI. Toque para ver.',
      tag: 'nota-guri-AL0001',
      url: '/app/grade',
      actions: [{ action: 'abrir', title: 'Ver nota', url: '/app/grade' }],
    });
  });

  it('três do GURI e uma mistura sem repetir', () => {
    const three = gradeMessage(
      ['A', 'B', 'C'].map((n) => ({ source: 'guri' as const, code: n, name: `Disciplina ${n}` })),
    );
    expect(three).toMatchObject({
      title: '3 notas novas',
      body: 'Disciplina A, Disciplina B e Disciplina C, no GURI. Toque para ver.',
      tag: 'nota-lote',
      url: '/app/cadeiras',
    });
    expect(three.actions).toEqual([{ action: 'abrir', title: 'Ver notas', url: '/app/cadeiras' }]);
    const mixed = gradeMessage([
      { source: 'moodle', cmid: 1, courseId: 1, course: 'Cadeira A', name: 'T1' },
      { source: 'moodle', cmid: 2, courseId: 1, course: 'Cadeira A', name: 'T2' },
      { source: 'guri', code: 'X', name: 'Disciplina X' },
    ]);
    expect(mixed).toMatchObject({
      title: '3 notas novas',
      body: 'Cadeira A e Disciplina X. Toque para ver.',
    });
  });
});

describe('mensagem direta (§7.6)', () => {
  it('corpo neutro por padrão, com as duas ações', () => {
    const m = chatDmMessage([{ space: 'dm-ficticia', sender: 'Pessoa Fictícia', count: 1, excerpt: null }]);
    expect(m).toEqual({
      kind: 'chat_dm',
      title: 'Pessoa Fictícia',
      body: 'Mensagem nova no Chat.',
      tag: 'dm-dm-ficticia',
      url: '/app/caixa/chat?space=dm-ficticia',
      actions: [
        { action: 'abrir', title: 'Abrir conversa', url: '/app/caixa/chat?space=dm-ficticia' },
        { action: 'secundaria', title: 'Marcar como lida', post: '/api/chat/spaces/dm-ficticia/seen' },
      ],
    });
    expect(chatDmMessage([{ space: 'x', sender: 'Pessoa Fictícia', count: 3, excerpt: null }]).body).toBe(
      '3 mensagens novas no Chat.',
    );
  });

  it('trecho ligado: corta em 100 caracteres', () => {
    const m = chatDmMessage([{ space: 'x', sender: 'Pessoa Fictícia', count: 1, excerpt: 'a'.repeat(150) }]);
    expect(m.body).toBe(`${'a'.repeat(99)}…`);
  });

  it('várias conversas', () => {
    const m = chatDmMessage([
      { space: 'a', sender: 'Pessoa A', count: 2, excerpt: null },
      { space: 'b', sender: 'Pessoa B', count: 1, excerpt: null },
    ]);
    expect(m).toMatchObject({
      title: '3 mensagens novas',
      body: 'De Pessoa A (2) e Pessoa B (1).',
      tag: 'dm-lote',
      url: '/app/caixa/chat',
    });
    expect(m.actions).toEqual([{ action: 'abrir', title: 'Abrir Chat', url: '/app/caixa/chat' }]);
  });
});

describe('conexão (§7.7)', () => {
  const today = (hhmm: string) => at(`2026-12-16T${hhmm}:00-03:00`);

  it('Google expirado', () => {
    const m = connectionMessage([{ source: 'google', problem: 'auth', since: today('14:20') }], NOW);
    expect(m).toEqual({
      kind: 'connection',
      title: 'Reconecte sua conta Google',
      body: 'O login expirou. E-mail, Chat e Agenda estão parados desde 14h20.',
      tag: 'conexao',
      url: '/app/configuracoes#google',
      actions: [{ action: 'abrir', title: 'Reconectar', url: '/app/configuracoes#google' }],
      requireInteraction: true,
    });
  });

  it('Moodle e GURI expirados, e a biblioteca', () => {
    expect(
      connectionMessage([{ source: 'moodle', problem: 'auth', since: at('2026-12-15T09:05:00-03:00') }], NOW),
    ).toMatchObject({
      title: 'Entre de novo no FaculDoug',
      body: 'A sessão do Moodle expirou. Prazos, tarefas e notas estão parados desde 15/12 às 9h05.',
      actions: [{ action: 'abrir', title: 'Entrar', url: '/login?reauth=1' }],
    });
    expect(connectionMessage([{ source: 'guri', problem: 'auth', since: today('10:00') }], NOW).body).toBe(
      'A sessão do GURI expirou. Notas e frequência estão parados desde 10h.',
    );
    expect(
      connectionMessage([{ source: 'pergamum', problem: 'auth', since: today('10:00') }], NOW),
    ).toMatchObject({
      title: 'Entre de novo no FaculDoug',
      body: 'O login da biblioteca expirou. Os avisos de empréstimo estão parados desde 10h.',
      url: '/login?reauth=1',
    });
    expect(
      connectionMessage([{ source: 'pergamum', problem: 'failing', since: today('10:00') }], NOW),
    ).toMatchObject({
      title: 'Biblioteca parada',
      body: 'A sincronização falha desde 10h.',
      actions: [{ action: 'abrir', title: 'Resolver', url: '/app/configuracoes' }],
    });
  });

  it('terceira falha do Moodle', () => {
    expect(
      connectionMessage([{ source: 'moodle', problem: 'failing', since: today('13:05') }], NOW),
    ).toMatchObject({
      title: 'Moodle parado',
      body: 'A sincronização falha desde 13h05.',
      url: '/app/configuracoes',
    });
  });

  it('dois problemas, na ordem Google, Moodle, GURI, Biblioteca', () => {
    const m = connectionMessage(
      [
        { source: 'moodle', problem: 'failing', since: today('13:05') },
        { source: 'google', problem: 'auth', since: today('14:20') },
      ],
      NOW,
    );
    expect(m).toMatchObject({
      title: '2 conexões paradas',
      body: 'Google: login expirou. Moodle: sincronização falha desde 13h05.',
      requireInteraction: true,
    });
    const four = connectionMessage(
      [
        { source: 'pergamum', problem: 'auth', since: today('10:00') },
        { source: 'guri', problem: 'auth', since: today('10:00') },
        { source: 'google', problem: 'failing', since: today('11:00') },
        { source: 'pergamum', problem: 'failing', since: today('10:00') },
      ],
      NOW,
    );
    expect(four.body).toBe(
      'Google: sincronização falha desde 11h. GURI: sessão expirou. Biblioteca: login expirou. Biblioteca: sincronização falha desde 10h.',
    );
  });
});

describe('teste (§7.8)', () => {
  it('título, corpo e destino', () => {
    expect(testMessage()).toEqual({
      kind: 'test',
      title: 'Teste do FaculDoug',
      body: 'Os avisos chegam neste aparelho.',
      tag: 'teste',
      url: '/app/push',
      actions: [],
    });
  });
});

describe('livro vence amanhã (§16.5)', () => {
  it('um renovável: Renovar e Ver empréstimos, sem título de livro', () => {
    expect(libraryMessage({ dueDate: '2026-12-18', count: 1, renewable: 1 })).toEqual({
      kind: 'library',
      title: 'Livro vence amanhã',
      body: '1 empréstimo da biblioteca vence em 18/12. Renove para não ficar bloqueado.',
      tag: 'biblio-2026-12-18',
      url: '/app/biblioteca?emprestimos',
      actions: [
        { action: 'abrir', title: 'Renovar', url: '/app/biblioteca?emprestimos=renovar' },
        { action: 'secundaria', title: 'Ver empréstimos', url: '/app/biblioteca?emprestimos' },
      ],
    });
  });

  it('um reservado: devolva, só Ver empréstimos', () => {
    expect(libraryMessage({ dueDate: '2026-12-18', count: 1, renewable: 0 })).toMatchObject({
      body: '1 empréstimo da biblioteca vence em 18/12. Devolva na biblioteca.',
      actions: [{ action: 'abrir', title: 'Ver empréstimos', url: '/app/biblioteca?emprestimos' }],
    });
  });

  it('vários, com e sem renovável', () => {
    expect(libraryMessage({ dueDate: '2026-12-18', count: 2, renewable: 1 })).toMatchObject({
      title: '2 livros vencem amanhã',
      body: 'Empréstimos da biblioteca vencem em 18/12. Renove todos de uma vez.',
    });
    expect(
      libraryMessage({ dueDate: '2026-12-18', count: 2, renewable: 1 }).actions.map((a) => a.title),
    ).toEqual(['Renovar todos', 'Ver empréstimos']);
    expect(libraryMessage({ dueDate: '2026-12-18', count: 3, renewable: 0 })).toMatchObject({
      body: 'Empréstimos da biblioteca vencem em 18/12. Devolva na biblioteca.',
      actions: [{ title: 'Ver empréstimos' }],
    });
  });
});
