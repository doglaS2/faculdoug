import type { CalendarResponse } from '@faculdoug/core';
import type { QueryClient, QueryKey } from '@tanstack/react-query';

/** Grava `done` numa nota em todos os meses do calendário que estão no cache. */
function setDone(qc: QueryClient, keys: QueryKey[], noteId: number, done: boolean) {
  for (const k of keys) {
    qc.setQueryData<CalendarResponse>(k, (cal) =>
      cal ? { ...cal, days: cal.days.map((d) => ({ ...d, notes: d.notes.map((n) => (n.id === noteId ? { ...n, done } : n)) })) } : cal,
    );
  }
}

export interface ToggleNoteDoneDeps {
  qc: QueryClient;
  /** Chaves dos meses do calendário da semana. */
  keys: QueryKey[];
  /** Notas com PATCH em voo: o clique repetido numa delas é ignorado. */
  pending: Set<number>;
  patch: (noteId: number, done: boolean) => Promise<unknown>;
  onSaved: () => void;
  onError: () => void;
}

/**
 * Marca ou desmarca a nota com atualização otimista (§13.4 item 12). Se o PATCH falha, volta só essa nota
 * ao estado anterior: o PATCH de outra nota em voo ao mesmo tempo continua na tela.
 */
export async function toggleNoteDone(deps: ToggleNoteDoneDeps, noteId: number, done: boolean): Promise<void> {
  const { qc, keys, pending } = deps;
  if (pending.has(noteId)) return;
  pending.add(noteId);
  for (const k of keys) void qc.cancelQueries({ queryKey: k }, { revert: false });
  setDone(qc, keys, noteId, done);
  try {
    await deps.patch(noteId, done);
    deps.onSaved();
  } catch {
    setDone(qc, keys, noteId, !done);
    deps.onError();
  } finally {
    pending.delete(noteId);
  }
}
