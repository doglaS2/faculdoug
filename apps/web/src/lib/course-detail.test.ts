import type { Deadline } from '@faculdoug/core';
import { describe, expect, it } from 'vitest';
import {
  attendanceMargin,
  ATTENDANCE_LABEL,
  dueToday,
  dueTodayLabel,
  isoToBr,
  recordStatus,
  resourceType,
  sourcesLabel,
  taskState,
} from './course-detail';

const deadline = (over: Partial<Deadline>): Deadline => ({
  eventId: 1,
  cmid: 10,
  courseId: 101,
  courseName: 'X',
  courseColor: 0,
  name: 'T',
  modname: 'assign',
  dueAt: '2026-11-27T20:00:00.000Z',
  overdue: false,
  submitted: false,
  url: 'http://x',
  ...over,
});

describe('mapeamento do Detalhe (design.md §13.4 item 11)', () => {
  it('estado da tarefa nos quatro casos', () => {
    const today = new Set([7]);
    expect(
      taskState({ cmid: 1, submitted: true, timeRemainingText: 'A tarefa está atrasada há: 2 dias' }, today),
    ).toBe('submitted');
    expect(
      taskState({ cmid: 1, submitted: false, timeRemainingText: 'A tarefa está atrasada há: 2 dias' }, today),
    ).toBe('overdue');
    expect(taskState({ cmid: 7, submitted: false, timeRemainingText: '6 horas restando' }, today)).toBe(
      'urgent',
    );
    expect(taskState({ cmid: 8, submitted: false, timeRemainingText: null }, today)).toBe('pending');
  });

  it('prazos de hoje só desta cadeira, no fuso de São Paulo', () => {
    const now = new Date('2026-11-27T15:00:00.000Z'); // 12:00 em São Paulo
    const list = [
      deadline({ cmid: 1 }),
      deadline({ cmid: 2, courseId: 102 }),
      deadline({ cmid: 3, dueAt: '2026-11-28T03:30:00.000Z' }), // 00:30 do dia 28 em São Paulo
    ];
    expect(dueToday(list, 101, now).map((d) => d.cmid)).toEqual([1]);
    expect(dueToday(list, null, now)).toEqual([]);
    expect(dueTodayLabel(1)).toBe('1 entrega vence hoje');
    expect(dueTodayLabel(2)).toBe('2 entregas vencem hoje');
  });

  it('tipo do recurso por modname', () => {
    expect(resourceType('forum')).toBe('forum');
    expect(resourceType('folder')).toBe('folder');
    for (const m of ['url', 'page', 'lti', 'quiz']) expect(resourceType(m)).toBe('link');
    for (const m of ['resource', 'assign', 'outro']) expect(resourceType(m)).toBe('file');
  });

  it('status e data dos registros', () => {
    expect(recordStatus('presente')).toEqual({ kind: 'presente', label: 'Presença' });
    expect(recordStatus('falta')).toEqual({ kind: 'falta', label: 'Falta' });
    expect(recordStatus('justificada')).toEqual({ kind: 'justificada', label: 'Justificada' });
    expect(isoToBr('2026-08-17')).toBe('17/08/2026');
  });

  it('status, margem e frequência nula', () => {
    expect(ATTENDANCE_LABEL).toEqual({ ok: 'Em dia', atencao: 'Atenção', risco: 'Em risco' });
    expect(attendanceMargin(91.2)).toBe(16.2);
    expect(attendanceMargin(68.5)).toBe(-6.5);
    expect(attendanceMargin(null)).toBeNull();
  });

  it('fontes da cadeira', () => {
    expect(sourcesLabel({ moodleCourseId: 1, guriPlanoId: 2 })).toBe('GURI · Moodle');
    expect(sourcesLabel({ moodleCourseId: 1, guriPlanoId: null })).toBe('Moodle');
    expect(sourcesLabel({ moodleCourseId: null, guriPlanoId: 2 })).toBe('GURI');
  });
});
