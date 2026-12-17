// Gravação do detalhe do cartão (add-task-board design §8.6): função pura, testável sem DOM.
import type { BoardCardPatch } from '@faculdoug/core';
import type { OwnDraft } from './OwnFields';

export type Saved = { draft: OwnDraft | null; notes: string | null };

/** Devolve a `saved` os valores de `before` só nos campos que o PATCH falho levava. */
export function revertFields(saved: Saved, before: Saved, body: BoardCardPatch): Saved {
  let draft = saved.draft;
  if (draft && before.draft) {
    const b = before.draft;
    draft = { ...draft };
    if ('title' in body) draft.title = b.title;
    if ('due' in body) {
      draft.dueDate = b.dueDate;
      draft.dueTime = b.dueTime;
    }
    if ('courseId' in body) draft.courseId = b.courseId;
    if ('description' in body) draft.description = b.description;
    if ('steps' in body) draft.steps = b.steps;
    if ('links' in body) draft.links = b.links;
    if ('observations' in body) draft.observations = b.observations;
  }
  return { draft, notes: 'notes' in body ? before.notes : saved.notes };
}
