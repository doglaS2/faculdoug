// Textos dos avisos (design §7 da change add-push-notifications), com os títulos, corpos, ações, tags e
// destinos dos protótipos aprovados em docs/designs/inbox/push-*.html. Funções puras.
import { truncateText } from '../domain/notification-rules';
import { formatTz } from '../domain/time';
import type { PushAction, PushMessage } from './types';

const TITLE_MAX = 60;
const BODY_MAX = 180;
const COURSE_MAX = 28;
const TASK_MAX = 48;
const EXCERPT_MAX = 100;

const course = (name: string) => truncateText(name, COURSE_MAX);
const task = (name: string) => truncateText(name, TASK_MAX);

/** `8h`, `10h30`, `23h59` no fuso de São Paulo. `at` em segundos Unix. */
export function hourLabel(at: number): string {
  return clockLabel(formatTz(at * 1000, 'HH:mm'));
}

/** `HH:MM` (da grade do GURI) no formato de `hourLabel`. */
function clockLabel(hhmm: string): string {
  const [h, m] = hhmm.split(':') as [string, string];
  return m === '00' ? `${Number(h)}h` : `${Number(h)}h${m}`;
}

/** `17/12` no fuso de São Paulo. */
export function dayMonthLabel(at: number): string {
  return formatTz(at * 1000, 'dd/MM');
}

/** Data local `AAAA-MM-DD` em São Paulo. */
export function localDate(at: number): string {
  return formatTz(at * 1000, 'yyyy-MM-dd');
}

/** `AAAA-MM-DD` somado de `n` dias (calendário, sem fuso). */
export function addDaysIso(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** "A", "A e B", "A, B e C" e, acima de 3, "A, B, C e mais N". */
export function listPt(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  if (items.length > 3) return `${items.slice(0, 3).join(', ')} e mais ${items.length - 3}`;
  return `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]!}`;
}

/** `hoje`, `amanhã` ou `em 17/12`, pelo dia local do prazo. */
export function whenLabel(dueAt: number, now: number): string {
  const day = localDate(dueAt);
  const today = localDate(now);
  if (day === today) return 'hoje';
  if (day === addDaysIso(today, 1)) return 'amanhã';
  return `em ${dayMonthLabel(dueAt)}`;
}

function message(m: Omit<PushMessage, 'title' | 'body'> & { title: string; body: string }): PushMessage {
  return { ...m, title: truncateText(m.title, TITLE_MAX), body: truncateText(m.body, BODY_MAX) };
}

const open = (title: string, url: string): PushAction => ({ action: 'abrir', title, url });
const second = (title: string, url: string): PushAction => ({ action: 'secundaria', title, url });

// ---------- §7.2 Resumo da manhã ----------

export interface MorningInput {
  /** Dia local `AAAA-MM-DD`. */
  date: string;
  /** Aulas do dia, ordenadas por início (`HH:MM`). */
  classes: { name: string; start: string }[];
  /** Prazos não entregues dos próximos 7 dias; `null` sem o frescor do Moodle (sem a frase de prazos). */
  deadlines: number[] | null;
  now: number;
}

export function morningMessage({ date, classes, deadlines, now }: MorningInput): PushMessage {
  const title =
    classes.length === 0
      ? 'Bom dia · nenhuma aula hoje'
      : `Bom dia · ${classes.length} ${classes.length === 1 ? 'aula' : 'aulas'} hoje`;
  const parts: string[] = [];
  const first = classes[0];
  if (first)
    parts.push(
      `${classes.length === 1 ? '' : 'Primeira: '}${course(first.name)} às ${clockLabel(first.start)}.`,
    );
  if (deadlines !== null) {
    const sorted = [...deadlines].sort((a, b) => a - b);
    const next = sorted[0];
    if (next === undefined) parts.push('Nenhum prazo nesta semana.');
    else if (sorted.length === 1)
      parts.push(`1 prazo na semana, ${whenLabel(next, now)} às ${hourLabel(next)}.`);
    else
      parts.push(
        `${sorted.length} prazos na semana, o próximo ${whenLabel(next, now)} às ${hourLabel(next)}.`,
      );
  }
  const actions = [open('Ver o dia', '/app')];
  if (deadlines !== null && deadlines.length > 0) actions.push(second('Prazos', '/app/calendario'));
  return message({
    kind: 'morning',
    title,
    body: parts.join(' '),
    tag: `resumo-${date}`,
    url: '/app',
    actions,
    silent: true,
  });
}

// ---------- §7.3 Prazo ----------

export interface DeadlineItem {
  eventId: number;
  courseId: number;
  course: string;
  task: string;
  dueAt: number;
}

/** 24 h: um aviso por dia local `date`, com todos os prazos daquele dia. */
export function deadline24hMessage({
  date,
  items,
  now,
}: {
  date: string;
  items: DeadlineItem[];
  now: number;
}): PushMessage {
  const sorted = [...items].sort((a, b) => a.dueAt - b.dueAt || a.eventId - b.eventId);
  const calendar = `/app/calendario?dia=${date}`;
  const first = sorted[0]!;
  const when = whenLabel(first.dueAt, now);
  if (sorted.length === 1) {
    const url = `/app/cadeiras/${first.courseId}`;
    return message({
      kind: 'deadline_24h',
      title: `Prazo ${when} às ${hourLabel(first.dueAt)}`,
      body: `${course(first.course)} · ${task(first.task)}. Ainda não entregue.`,
      tag: `prazo-${date}`,
      url,
      actions: [open('Abrir tarefa', url), second('Calendário', calendar)],
    });
  }
  return message({
    kind: 'deadline_24h',
    title: `${sorted.length} prazos ${when}`,
    body: `${listPt(sorted.map((d) => `${course(d.course)} às ${hourLabel(d.dueAt)}`))}. Nenhum entregue.`,
    tag: `prazo-${date}`,
    url: calendar,
    actions: [open('Ver prazos', calendar)],
  });
}

/** `2 h` acima de 90 min, `1 h` de 31 a 90 min, `<m> min` (para cima) até 30 min. */
function remaining(seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  if (minutes > 90) return '2 h';
  if (minutes > 30) return '1 h';
  return `${Math.max(1, minutes)} min`;
}

export function deadline2hMessage(d: DeadlineItem & { now: number }): PushMessage {
  const url = `/app/cadeiras/${d.courseId}`;
  return message({
    kind: 'deadline_2h',
    title: `Faltam ${remaining(d.dueAt - d.now)} · ${task(d.task)}`,
    body: `${course(d.course)}. Vence ${whenLabel(d.dueAt, d.now)} às ${hourLabel(d.dueAt)} e ainda não foi entregue.`,
    tag: `prazo-${d.eventId}-2h`,
    url,
    actions: [open('Abrir tarefa', url)],
    renotify: true,
  });
}

// ---------- §7.4 Tarefa ou avaliação nova ----------

export interface NewActivityItem {
  cmid: number;
  courseId: number;
  course: string;
  name: string;
  modname: 'assign' | 'quiz';
  /** Prazo futuro do `cmid` em `deadlines`, se houver. */
  dueAt: number | null;
}

export function newActivityMessage(items: NewActivityItem[]): PushMessage {
  if (items.length === 1) {
    const a = items[0]!;
    const url = `/app/cadeiras/${a.courseId}`;
    return message({
      kind: 'new_activity',
      title: `${a.modname === 'quiz' ? 'Avaliação nova' : 'Tarefa nova'} · ${course(a.course)}`,
      body:
        a.dueAt === null
          ? `${task(a.name)}.`
          : `${task(a.name)}. Entrega em ${dayMonthLabel(a.dueAt)} às ${hourLabel(a.dueAt)}.`,
      tag: `nova-${a.cmid}`,
      url,
      actions: [open('Abrir tarefa', url)],
    });
  }
  const byCourse = new Map<number, { name: string; total: number; quizzes: number }>();
  for (const a of items) {
    const c = byCourse.get(a.courseId) ?? { name: course(a.course), total: 0, quizzes: 0 };
    c.total += 1;
    if (a.modname === 'quiz') c.quizzes += 1;
    byCourse.set(a.courseId, c);
  }
  const parts = [...byCourse.values()].map((c) =>
    c.quizzes === c.total
      ? `${c.name} (${c.total} ${c.total === 1 ? 'avaliação' : 'avaliações'})`
      : `${c.name} (${c.total})`,
  );
  const dues = items.map((a) => a.dueAt).filter((d): d is number => d !== null);
  const nearest = dues.length > 0 ? ` A mais próxima vence em ${dayMonthLabel(Math.min(...dues))}.` : '';
  return message({
    kind: 'new_activity',
    title: `${items.length} atividades novas`,
    body: `${listPt(parts)}.${nearest}`,
    tag: 'nova-lote',
    url: '/app/notificacoes',
    actions: [open('Ver todas', '/app/notificacoes')],
  });
}

// ---------- §7.5 Nota nova ----------

export type GradeItem =
  | { source: 'moodle'; cmid: number; courseId: number; course: string; name: string }
  | { source: 'guri'; code: string; name: string };

/** Nunca com o valor, o conceito nem a situação. */
export function gradeMessage(items: GradeItem[]): PushMessage {
  if (items.length === 1) {
    const g = items[0]!;
    if (g.source === 'moodle') {
      const url = `/app/cadeiras/${g.courseId}`;
      return message({
        kind: 'grade',
        title: `Nota nova em ${course(g.course)}`,
        body: `${task(g.name)} foi corrigida. Toque para ver.`,
        tag: `nota-${g.cmid}`,
        url,
        actions: [open('Ver nota', url)],
      });
    }
    return message({
      kind: 'grade',
      title: `Nota nova em ${course(g.name)}`,
      body: 'Nota lançada no GURI. Toque para ver.',
      tag: `nota-guri-${g.code}`,
      url: '/app/grade',
      actions: [open('Ver nota', '/app/grade')],
    });
  }
  const names = [...new Set(items.map((g) => course(g.source === 'moodle' ? g.course : g.name)))];
  const allGuri = items.every((g) => g.source === 'guri');
  return message({
    kind: 'grade',
    title: `${items.length} notas novas`,
    body: `${listPt(names)}${allGuri ? ', no GURI' : ''}. Toque para ver.`,
    tag: 'nota-lote',
    url: '/app/cadeiras',
    actions: [open('Ver notas', '/app/cadeiras')],
  });
}

// ---------- §7.6 Mensagem direta ----------

export interface ChatDmItem {
  /** Id da conversa, sem `spaces/`. */
  space: string;
  sender: string;
  count: number;
  /** Trecho já calculado (só com "Mostrar trecho" ligado e 1 mensagem); `null` mostra o corpo neutro. */
  excerpt: string | null;
}

export function chatDmMessage(items: ChatDmItem[]): PushMessage {
  if (items.length === 1) {
    const c = items[0]!;
    const space = encodeURIComponent(c.space);
    const url = `/app/caixa/chat?space=${space}`;
    const neutral = c.count === 1 ? 'Mensagem nova no Chat.' : `${c.count} mensagens novas no Chat.`;
    return message({
      kind: 'chat_dm',
      title: c.sender,
      body: c.excerpt !== null && c.count === 1 ? truncateText(c.excerpt, EXCERPT_MAX) : neutral,
      tag: `dm-${space}`,
      url,
      actions: [
        open('Abrir conversa', url),
        { action: 'secundaria', title: 'Marcar como lida', post: `/api/chat/spaces/${space}/seen` },
      ],
    });
  }
  const total = items.reduce((n, c) => n + c.count, 0);
  return message({
    kind: 'chat_dm',
    title: `${total} mensagens novas`,
    body: `De ${listPt(items.map((c) => `${c.sender} (${c.count})`))}.`,
    tag: 'dm-lote',
    url: '/app/caixa/chat',
    actions: [open('Abrir Chat', '/app/caixa/chat')],
  });
}

// ---------- §7.7 Conexão ----------

export type ConnectionSource = 'google' | 'moodle' | 'guri' | 'pergamum';

export interface ConnectionProblem {
  source: ConnectionSource;
  problem: 'auth' | 'failing';
  since: number;
}

const SOURCE_ORDER: Record<ConnectionSource, number> = { google: 0, moodle: 1, guri: 2, pergamum: 3 };
const SOURCE_NAME: Record<ConnectionSource, string> = {
  google: 'Google',
  moodle: 'Moodle',
  guri: 'GURI',
  pergamum: 'Biblioteca',
};

/** `<hora>` se for hoje, senão `<dd/MM> às <hora>`. */
function sinceLabel(since: number, now: number): string {
  return localDate(since) === localDate(now)
    ? hourLabel(since)
    : `${dayMonthLabel(since)} às ${hourLabel(since)}`;
}

function singleConnection(
  p: ConnectionProblem,
  now: number,
): { title: string; body: string; action: PushAction } {
  const since = sinceLabel(p.since, now);
  const resolve = open('Resolver', '/app/configuracoes');
  const signIn = open('Entrar', '/login?reauth=1');
  if (p.problem === 'failing') {
    return {
      title: p.source === 'pergamum' ? 'Biblioteca parada' : `${SOURCE_NAME[p.source]} parado`,
      body: `A sincronização falha desde ${since}.`,
      action: resolve,
    };
  }
  switch (p.source) {
    case 'google':
      return {
        title: 'Reconecte sua conta Google',
        body: `O login expirou. E-mail, Chat e Agenda estão parados desde ${since}.`,
        action: open('Reconectar', '/app/configuracoes#google'),
      };
    case 'moodle':
      return {
        title: 'Entre de novo no FaculDoug',
        body: `A sessão do Moodle expirou. Prazos, tarefas e notas estão parados desde ${since}.`,
        action: signIn,
      };
    case 'guri':
      return {
        title: 'Entre de novo no FaculDoug',
        body: `A sessão do GURI expirou. Notas e frequência estão parados desde ${since}.`,
        action: signIn,
      };
    case 'pergamum':
      return {
        title: 'Entre de novo no FaculDoug',
        body: `O login da biblioteca expirou. Os avisos de empréstimo estão parados desde ${since}.`,
        action: signIn,
      };
  }
}

function connectionPiece(p: ConnectionProblem, now: number): string {
  const name = SOURCE_NAME[p.source];
  if (p.problem === 'failing') return `${name}: sincronização falha desde ${sinceLabel(p.since, now)}.`;
  return p.source === 'google' || p.source === 'pergamum'
    ? `${name}: login expirou.`
    : `${name}: sessão expirou.`;
}

export function connectionMessage(problems: ConnectionProblem[], now: number): PushMessage {
  const sorted = [...problems].sort(
    (a, b) =>
      SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source] ||
      (a.problem === 'auth' ? -1 : 1) - (b.problem === 'auth' ? -1 : 1),
  );
  if (sorted.length === 1) {
    const { title, body, action } = singleConnection(sorted[0]!, now);
    return message({
      kind: 'connection',
      title,
      body,
      tag: 'conexao',
      url: action.url!,
      actions: [action],
      requireInteraction: true,
    });
  }
  return message({
    kind: 'connection',
    title: `${sorted.length} conexões paradas`,
    body: sorted.map((p) => connectionPiece(p, now)).join(' '),
    tag: 'conexao',
    url: '/app/configuracoes',
    actions: [open('Resolver', '/app/configuracoes')],
    requireInteraction: true,
  });
}

// ---------- §7.8 Teste ----------

export function testMessage(): PushMessage {
  return {
    kind: 'test',
    title: 'Teste do FaculDoug',
    body: 'Os avisos chegam neste aparelho.',
    tag: 'teste',
    url: '/app/push',
    actions: [],
  };
}

// ---------- §16.5 Livro vence amanhã ----------

/**
 * Empréstimos que vencem em `dueDate` (`AAAA-MM-DD`, o dia seguinte). Nunca o título do livro. `renewable`: quantos
 * deles a regra do catálogo deixa renovar.
 */
export function libraryMessage({
  dueDate,
  count,
  renewable,
}: {
  dueDate: string;
  count: number;
  renewable: number;
}): PushMessage {
  const [, mm, dd] = dueDate.split('-') as [string, string, string];
  const when = `${dd}/${mm}`;
  const list = '/app/biblioteca?emprestimos';
  const see: PushAction = {
    action: renewable > 0 ? 'secundaria' : 'abrir',
    title: 'Ver empréstimos',
    url: list,
  };
  const renew = (title: string) => open(title, '/app/biblioteca?emprestimos=renovar');
  const base = { kind: 'library' as const, tag: `biblio-${dueDate}`, url: list };
  if (count === 1) {
    return message({
      ...base,
      title: 'Livro vence amanhã',
      body: `1 empréstimo da biblioteca vence em ${when}. ${renewable > 0 ? 'Renove para não ficar bloqueado.' : 'Devolva na biblioteca.'}`,
      actions: renewable > 0 ? [renew('Renovar'), see] : [see],
    });
  }
  return message({
    ...base,
    title: `${count} livros vencem amanhã`,
    body: `Empréstimos da biblioteca vencem em ${when}. ${renewable > 0 ? 'Renove todos de uma vez.' : 'Devolva na biblioteca.'}`,
    actions: renewable > 0 ? [renew('Renovar todos'), see] : [see],
  });
}
