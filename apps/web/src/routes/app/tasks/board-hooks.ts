// Ações do quadro com gravação otimista (add-task-board design §8.2), no padrão de `useNoteActions.ts`:
// `setQueryData`, `cancelQueries` com `revert: false` e fila por id.
import type { BoardCard, BoardCardCreate, BoardCardDetail, BoardCardPatch, BoardColumn } from '@faculdoug/core';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { ApiError, createBoardCard, deleteBoardCard, patchBoardCard } from '@/lib/api';
import { createFailedText, moveCard } from '@/lib/board';
import { queryKeys } from '@/lib/queries';

/** Telas que mostram o estado de entrega ou a tarefa própria (Início, Calendário, Cadeiras). */
const OTHER_KEYS = [['dashboard'], ['calendar'], ['courses'], ['course']] as const;

const CARD_KEYS = [
  'id',
  'origin',
  'column',
  'position',
  'hidden',
  'title',
  'courseId',
  'courseName',
  'courseColor',
  'dueAt',
  'deliveredAt',
  'deliveredManually',
  'badges',
  'allowedMoves',
  'cmid',
  'kind',
  'readOnly',
  'term',
] as const satisfies readonly (keyof BoardCard)[];

/** Só os campos do cartão fechado (o detalhe traz o texto do professor, que a lista não guarda). */
export const toCard = (d: BoardCardDetail): BoardCard => Object.fromEntries(CARD_KEYS.map((k) => [k, d[k]])) as unknown as BoardCard;

export const MOVE_REFUSED = 'Esse movimento não é permitido.';
export const SAVE_FAILED = 'Não foi possível salvar. Tente de novo.';

export function useBoardActions() {
  const qc = useQueryClient();
  const chains = useRef(new Map<number, Promise<unknown>>());
  const latest = useRef(new Map<number, number>());
  // Chave estável: callbacks estáveis mantêm o debounce do detalhe e o memo dos cartões.
  const key = useMemo(() => queryKeys.board('current'), []);

  const setCards = useCallback(
    (fn: (cards: BoardCard[]) => BoardCard[]) => qc.setQueryData(key, (b: { cards: BoardCard[] } | undefined) => (b ? { ...b, cards: fn(b.cards) } : b)),
    [qc, key],
  );
  const refresh = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ['board'] });
    for (const k of OTHER_KEYS) void qc.invalidateQueries({ queryKey: k });
  }, [qc]);

  const patch = useCallback(
    (id: number, input: BoardCardPatch, optimistic?: (cards: BoardCard[]) => BoardCard[]): Promise<BoardCardDetail | null> => {
      if (optimistic) setCards(optimistic);
      void qc.cancelQueries({ queryKey: key }, { revert: false });
      const seq = (latest.current.get(id) ?? 0) + 1;
      latest.current.set(id, seq);
      const run = (chains.current.get(id) ?? Promise.resolve()).then(async () => {
        try {
          const saved = await patchBoardCard(id, input);
          qc.setQueryData(queryKeys.boardCard(id), saved);
          if (latest.current.get(id) === seq) {
            setCards((cards) => cards.map((c) => (c.id === id ? toCard(saved) : c)));
            // Posições de outros cartões podem ter mudado no servidor (renumeração, reconcile).
            refresh();
          }
          return saved;
        } catch (err) {
          toast(err instanceof ApiError && err.status === 409 ? MOVE_REFUSED : SAVE_FAILED);
          void qc.invalidateQueries({ queryKey: ['board'] });
          return null;
        }
      });
      chains.current.set(id, run);
      return run;
    },
    [qc, key, refresh, setCards],
  );

  /** Movimento ou reordenação: topo da coluna sem `afterId` (D14), senão logo depois do cartão. */
  const move = useCallback(
    (id: number, column: BoardColumn, afterId: number | null) =>
      patch(id, afterId === null ? { column } : { column, afterId }, (cards) => moveCard(cards, id, column, afterId)),
    [patch],
  );

  const create = useCallback(
    async (input: BoardCardCreate): Promise<BoardCardDetail | null> => {
      try {
        const saved = await createBoardCard(input);
        setCards((cards) => [...cards, toCard(saved)]);
        qc.setQueryData(queryKeys.boardCard(saved.id), saved);
        refresh();
        return saved;
      } catch (err) {
        // O pop-up continua aberto com o rascunho (onCreate devolve false).
        toast(createFailedText(err instanceof ApiError ? err.code : null, SAVE_FAILED));
        return null;
      }
    },
    [qc, refresh, setCards],
  );

  const remove = useCallback(
    async (id: number): Promise<boolean> => {
      try {
        await deleteBoardCard(id);
        setCards((cards) => cards.filter((c) => c.id !== id));
        qc.removeQueries({ queryKey: queryKeys.boardCard(id) });
        refresh();
        return true;
      } catch {
        toast(SAVE_FAILED);
        return false;
      }
    },
    [qc, refresh, setCards],
  );

  return useMemo(() => ({ patch, move, create, remove }), [patch, move, create, remove]);
}

const subscribeMedia = (query: string) => (cb: () => void) => {
  const mql = window.matchMedia(query);
  mql.addEventListener('change', cb);
  return () => mql.removeEventListener('change', cb);
};
const subs = new Map<string, (cb: () => void) => () => void>();
/** `matchMedia` reativo. */
export function useMedia(query: string, server = true): boolean {
  let sub = subs.get(query);
  if (!sub) {
    sub = subscribeMedia(query);
    subs.set(query, sub);
  }
  return useSyncExternalStore(sub, () => window.matchMedia(query).matches, () => server);
}

/** Quadro de uma coluna, sem arrasto e com o detalhe em bandeja abaixo de 900 px; acima, pop-up centrado (D12, D18). */
export const MOBILE_QUERY = '(max-width: 899.98px)';
