import type { Note, NoteInput } from '@faculdoug/core';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useRef } from 'react';
import { toast } from 'sonner';
import { createNote, deleteNote, patchNote } from '@/lib/api';
import { queryKeys, useCourses } from '@/lib/queries';

/** Nome de cada cadeira do Moodle (atuais e anteriores), para o selo do post-it. */
export function useCourseNames(): Map<number, string> {
  const { data: current } = useCourses('current');
  const { data: past } = useCourses('past');
  return useMemo(() => {
    const map = new Map<number, string>();
    for (const c of [...(past ?? []), ...(current ?? [])]) if (c.moodleCourseId !== null) map.set(c.moodleCourseId, c.name);
    return map;
  }, [current, past]);
}

/** Telas que mostram notas fora do mural (design.md §11, integração). */
const OTHER_KEYS = [['dashboard'], ['course'], ['calendar']] as const;

/**
 * Mutações do mural com atualização otimista. Os PATCHes de uma mesma nota saem em fila, e só a
 * resposta do último substitui o estado local, para teclas seguidas não voltarem a posição.
 */
export function useNoteActions() {
  const qc = useQueryClient();
  const chains = useRef(new Map<number, Promise<unknown>>());
  const latest = useRef(new Map<number, number>());

  const setNotes = useCallback(
    (fn: (list: Note[]) => Note[]) => qc.setQueryData<Note[]>(queryKeys.notes, (list) => (list ? fn(list) : list)),
    [qc],
  );
  const refreshOthers = useCallback(() => {
    for (const key of OTHER_KEYS) void qc.invalidateQueries({ queryKey: key });
  }, [qc]);

  const update = useCallback(
    async (id: number, input: NoteInput, optimistic: Partial<Note> = {}): Promise<boolean> => {
      // Estado otimista gravado já no cache. O useQuery só é avisado num setTimeout(0) do notifyManager, depois do
      // commit em curso: quem precisa da posição nova no mesmo frame (o fim do arraste) guarda um estado próprio.
      setNotes((list) => list.map((n) => (n.id === id ? { ...n, ...input, ...optimistic } : n)));
      // Cancela um refetch em curso sem reverter: o revert padrão apagaria o estado otimista.
      void qc.cancelQueries({ queryKey: queryKeys.notes }, { revert: false });
      const seq = (latest.current.get(id) ?? 0) + 1;
      latest.current.set(id, seq);
      const run = (chains.current.get(id) ?? Promise.resolve()).then(async () => {
        try {
          const saved = await patchNote(id, input);
          if (latest.current.get(id) === seq) setNotes((list) => list.map((n) => (n.id === id ? saved : n)));
          refreshOthers();
          return true;
        } catch {
          toast('Não foi possível salvar a anotação.');
          void qc.invalidateQueries({ queryKey: queryKeys.notes });
          return false;
        }
      });
      chains.current.set(id, run);
      return run;
    },
    [qc, refreshOthers, setNotes],
  );

  const create = useCallback(
    async (x: number, y: number, color: Note['color'] = 'amarelo'): Promise<Note | null> => {
      try {
        const note = await createNote({ text: '', color, x, y });
        setNotes((list) => [...list, note]);
        return note;
      } catch {
        toast('Não foi possível criar a anotação.');
        return null;
      }
    },
    [setNotes],
  );

  const remove = useCallback(
    async (id: number) => {
      try {
        await deleteNote(id);
        setNotes((list) => list.filter((n) => n.id !== id));
        refreshOthers();
      } catch {
        toast('Não foi possível excluir a anotação.');
      }
    },
    [refreshOthers, setNotes],
  );

  return { update, create, remove };
}
