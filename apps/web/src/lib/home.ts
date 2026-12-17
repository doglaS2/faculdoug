// Mapeamento dos dados da API para o novo Início (design.md §13.4 item 12, emenda F5.9).
import type { AcademicTotal, AttendanceSummary, CalendarResponse, CourseCard, Deadline, GoogleEvent, HoursResponse } from '@faculdoug/core';
import { formatTz, nowInTz } from '@faculdoug/core';
import { absencesLine, aggregateHourGroups, percentLabel, timeLabel } from './format';

const WEEKDAY = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'] as const;

/** Soma `n` dias a uma data `YYYY-MM-DD` (dia do calendário, sem fuso). */
function addDaysKey(key: string, n: number): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export interface WeekDay {
  key: string;
  weekday: string;
  num: string;
}

/**
 * Segunda a sexta da semana atual no fuso de §6; no sábado e no domingo, a semana seguinte. Selecionado ao abrir:
 * hoje, ou a segunda-feira no fim de semana.
 */
export function homeWeek(now: Date = new Date()): { days: WeekDay[]; selected: string } {
  const today = formatTz(now, 'yyyy-MM-dd');
  const dow = nowInTz(now).getDay();
  const monday = dow === 0 ? addDaysKey(today, 1) : dow === 6 ? addDaysKey(today, 2) : addDaysKey(today, 1 - dow);
  const days = [0, 1, 2, 3, 4].map((i) => {
    const key = addDaysKey(monday, i);
    return { key, weekday: WEEKDAY[i + 1]!, num: String(Number(key.slice(8))) };
  });
  return { days, selected: dow === 0 || dow === 6 ? monday : today };
}

/** Meses (`YYYY-MM`) que a semana toca, para os `GET /api/calendar?month=`. */
export const weekMonths = (days: WeekDay[]): string[] => [...new Set(days.map((d) => d.key.slice(0, 7)))];

/** Prazo de tarefa ou questionário com `cmid` leva ao cartão no quadro (add-task-board §7); os outros, `null`. */
export function boardLink(d: Pick<Deadline, 'cmid' | 'modname'>): string | null {
  return d.cmid !== null && (d.modname === 'assign' || d.modname === 'quiz') ? `/app/tarefas?cmid=${d.cmid}` : null;
}

export interface DayItem {
  id: string;
  tag: 'Agenda' | 'Moodle' | 'Anotação';
  title: string;
  sub: string;
  done: boolean;
  /** Prazo ou evento do Google: abre em nova aba. */
  url?: string;
  /** Prazo com cartão no quadro: abre `/app/tarefas` no app, no lugar do link do Moodle. */
  boardTo?: string;
  /** Post-it: o clique alterna `done`. */
  noteId?: number;
}

/** Horário do evento do Google: `HH:mm–HH:mm` no fuso de São Paulo, ou "Dia inteiro" (design §12.3). */
export function eventTimeLabel(e: Pick<GoogleEvent, 'allDay' | 'startAt' | 'endAt'>): string {
  if (e.allDay || !e.startAt) return 'Dia inteiro';
  const start = timeLabel(new Date(e.startAt));
  return e.endAt ? `${start}–${timeLabel(new Date(e.endAt))}` : start;
}

const compareEvents = (a: GoogleEvent, b: GoogleEvent): number =>
  Number(b.allDay) - Number(a.allDay) || (a.startAt ?? '').localeCompare(b.startAt ?? '') || a.title.localeCompare(b.title);

/** Ordem do dia no Calendário: dia inteiro primeiro, depois por início. */
export const sortEvents = (events: GoogleEvent[]): GoogleEvent[] => [...events].sort(compareEvents);

/** O primeiro evento na ordem do dia, sem ordenar a lista inteira (`events` não vazio). */
export const firstEvent = (events: GoogleEvent[]): GoogleEvent => events.reduce((min, e) => (compareEvents(e, min) < 0 ? e : min));

/**
 * Itens do dia (design §12.3): os eventos do Google por início, depois os prazos por `dueAt` crescente, depois
 * os post-its por `id` crescente.
 */
export function dayItems(date: string, days: CalendarResponse['days'], courseNames: Map<number, string>): DayItem[] {
  const day = days.find((d) => d.date === date);
  if (!day) return [];
  const events = sortEvents(day.events).map<DayItem>((e) => ({
    id: `e${e.id}`,
    tag: 'Agenda',
    title: e.title,
    sub: `${eventTimeLabel(e)} · ${e.calendarName}`,
    done: false,
    url: e.meetUrl ?? e.htmlLink ?? undefined,
  }));
  const deadlines = [...day.deadlines]
    .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime())
    .map<DayItem>((d) => ({
      id: `d${d.eventId}`,
      tag: 'Moodle',
      title: d.name,
      sub: d.submitted === true ? `${d.courseName} · enviada` : `${d.courseName} · ${timeLabel(new Date(d.dueAt))}`,
      done: d.submitted === true,
      url: d.url,
      boardTo: boardLink(d) ?? undefined,
    }));
  const notes = [...day.notes]
    .sort((a, b) => a.id - b.id)
    .map<DayItem>((n) => {
      const course = n.courseId !== null ? courseNames.get(n.courseId) : undefined;
      return {
        id: `n${n.id}`,
        tag: 'Anotação',
        title: (n.text.split(/\r?\n/)[0] ?? '').slice(0, 80),
        sub: course ? `${course} · anotação` : 'anotação',
        done: n.done,
        noteId: n.id,
      };
    });
  return [...events, ...deadlines, ...notes];
}

/** Blocos cheios do medidor de 10: `max(1, min(10, round(frequencia / 10)))`; sem frequência, nenhum. */
export const meterBlocks = (frequencia: number | null): number =>
  frequencia === null ? 0 : Math.max(1, Math.min(10, Math.round(frequencia / 10)));

export interface HomeCourseRow {
  id: string;
  name: string;
  line: string;
  blocks: number;
  pct: string;
  status: AttendanceSummary['status'] | null;
}

export function homeCourseRow(c: CourseCard): HomeCourseRow {
  const a = c.attendance;
  if (!a) return { id: c.id, name: c.name, line: 'Sem frequência do GURI', blocks: 0, pct: '—', status: null };
  return {
    id: c.id,
    name: c.name,
    line: absencesLine(a.faltas, a.aulasLancadas),
    blocks: meterBlocks(a.frequencia),
    pct: a.frequencia === null ? '—' : percentLabel(a.frequencia),
    status: a.status,
  };
}

/** Cores do `.html` por status: cor dos blocos, fundo e texto da pílula. */
export const STATUS_COLORS = {
  ok: { block: 'var(--success)', pillBg: 'var(--success-soft)', pillText: 'var(--success)' },
  atencao: { block: 'var(--warning-ring)', pillBg: 'var(--warning-soft)', pillText: 'var(--warning)' },
  risco: { block: 'var(--danger)', pillBg: 'var(--danger-soft)', pillText: 'var(--danger)' },
} as const;

const HOUR_COLORS = ['var(--primary)', 'var(--success)', 'var(--info)', 'var(--warning)', 'var(--accent-2)'] as const;

export interface HomeHours {
  approved: number;
  requested: number;
  /** 0 a 100. */
  pct: number;
  legend: { name: string; approved: number; color: string }[];
}

/**
 * Arco das horas: aprovadas sobre a soma das horas exigidas de ACG e ACEE na Integralização do GURI;
 * sem esses totais (ou soma 0), o arco fica vazio; limitado a 100%.
 */
export function homeHours(hours: Pick<HoursResponse, 'groups'>, totals: readonly AcademicTotal[] | undefined): HomeHours {
  const groups = aggregateHourGroups(hours.groups);
  const approved = groups.reduce((acc, g) => acc + g.chAprovada, 0);
  const requested = groups.reduce((acc, g) => acc + g.chSolicitada, 0);
  const goal = (totals ?? [])
    .filter((t) => (t.key === 'acg' || t.key === 'acee') && t.required > 0)
    .reduce((acc, t) => acc + t.required, 0);
  return {
    approved,
    requested,
    pct: goal === 0 ? 0 : Math.min(100, (approved / goal) * 100),
    legend: groups.map((g, i) => ({ name: g.grupo, approved: g.chAprovada, color: HOUR_COLORS[i % HOUR_COLORS.length]! })),
  };
}
