// G1.9: eventos da Agenda no Calendário (design §12.3 e Verify da G1.6 da change add-google-workspace-integration).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../apps/server/src/db-node';
import { runMigrations } from '../db/migrations';
import { replaceGoogleEvents, type GoogleEventInput } from '../db/repositories/google-events';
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
