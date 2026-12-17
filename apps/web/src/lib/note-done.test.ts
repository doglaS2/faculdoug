import type { CalendarResponse, Note } from '@faculdoug/core';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { toggleNoteDone, type ToggleNoteDoneDeps } from './note-done';

const note = (id: number, done = false): Note => ({
  id,
  text: `nota ${id}`,
  color: 'amarelo',
  x: 0,
  y: 0,
  z: 1,
  pinned: false,
  dueDate: '2026-11-25',
  courseId: null,
  done,
  createdAt: '2026-11-20T00:00:00Z',
  updatedAt: '2026-11-20T00:00:00Z',
});

const KEY_NOV = ['calendar', '2026-11'] as const;
const KEY_DEZ = ['calendar', '2026-12'] as const;

function setup() {
  const qc = new QueryClient();
  qc.setQueryData<CalendarResponse>(KEY_NOV, { scheduleSynced: true, days: [{ date: '2026-11-25', deadlines: [], notes: [note(1), note(2)], events: [], meals: [], classes: [], tasks: [] }] });
  qc.setQueryData<CalendarResponse>(KEY_DEZ, { scheduleSynced: true, days: [{ date: '2026-12-01', deadlines: [], notes: [note(2)], events: [], meals: [], classes: [], tasks: [] }] });
  return qc;
}

function deferred() {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const doneOf = (qc: QueryClient, key: readonly unknown[], id: number) =>
  qc
    .getQueryData<CalendarResponse>(key)!
    .days.flatMap((d) => d.notes)
    .find((n) => n.id === id)?.done;

describe('toggleNoteDone (complemento 5, item 1)', () => {
  it('PATCH de A resolve e o de B falha em paralelo: A continua marcada, B volta ao estado anterior e o toast aparece', async () => {
    const qc = setup();
    const calls = { 1: deferred(), 2: deferred() } as Record<number, ReturnType<typeof deferred>>;
    const onError = vi.fn();
    const onSaved = vi.fn();
    const deps: ToggleNoteDoneDeps = {
      qc,
      keys: [KEY_NOV, KEY_DEZ],
      pending: new Set(),
      patch: (id) => calls[id]!.promise,
      onSaved,
      onError,
    };

    // B é clicada antes de A: o estado de B antes do clique tem A desmarcada
    const b = toggleNoteDone(deps, 2, true);
    const a = toggleNoteDone(deps, 1, true);
    expect(doneOf(qc, KEY_NOV, 1)).toBe(true);
    expect(doneOf(qc, KEY_NOV, 2)).toBe(true);
    expect(doneOf(qc, KEY_DEZ, 2)).toBe(true);

    calls[1]!.resolve();
    await a;
    calls[2]!.reject(new Error('500'));
    await b;

    expect(doneOf(qc, KEY_NOV, 1)).toBe(true);
    expect(doneOf(qc, KEY_NOV, 2)).toBe(false);
    expect(doneOf(qc, KEY_DEZ, 2)).toBe(false);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(deps.pending.size).toBe(0);
  });

  it('ordem inversa: B falha antes de A resolver, e A segue marcada', async () => {
    const qc = setup();
    const calls = { 1: deferred(), 2: deferred() } as Record<number, ReturnType<typeof deferred>>;
    const onError = vi.fn();
    const deps: ToggleNoteDoneDeps = {
      qc,
      keys: [KEY_NOV, KEY_DEZ],
      pending: new Set(),
      patch: (id) => calls[id]!.promise,
      onSaved: () => {},
      onError,
    };
    const a = toggleNoteDone(deps, 1, true);
    const b = toggleNoteDone(deps, 2, true);
    calls[2]!.reject(new Error('500'));
    await b;
    expect(doneOf(qc, KEY_NOV, 1)).toBe(true);
    expect(doneOf(qc, KEY_NOV, 2)).toBe(false);
    calls[1]!.resolve();
    await a;
    expect(doneOf(qc, KEY_NOV, 1)).toBe(true);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('desmarcar que falha volta a nota para marcada', async () => {
    const qc = new QueryClient();
    qc.setQueryData<CalendarResponse>(KEY_NOV, { scheduleSynced: true, days: [{ date: '2026-11-25', deadlines: [], notes: [note(3, true)], events: [], meals: [], classes: [], tasks: [] }] });
    const onError = vi.fn();
    await toggleNoteDone(
      { qc, keys: [KEY_NOV], pending: new Set(), patch: () => Promise.reject(new Error('500')), onSaved: () => {}, onError },
      3,
      false,
    );
    expect(doneOf(qc, KEY_NOV, 3)).toBe(true);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('clique repetido com o PATCH da mesma nota em voo é ignorado', async () => {
    const qc = setup();
    const d = deferred();
    const patch = vi.fn(() => d.promise);
    const deps: ToggleNoteDoneDeps = { qc, keys: [KEY_NOV], pending: new Set(), patch, onSaved: () => {}, onError: () => {} };
    const first = toggleNoteDone(deps, 1, true);
    await toggleNoteDone(deps, 1, false);
    expect(patch).toHaveBeenCalledTimes(1);
    expect(doneOf(qc, KEY_NOV, 1)).toBe(true);
    d.resolve();
    await first;
  });
});
