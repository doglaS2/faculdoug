import { describe, expect, it } from 'vitest';
import { revertFields } from './detail-save';
import type { OwnDraft } from './OwnFields';

const EMPTY_DRAFT: OwnDraft = { title: '', dueDate: null, dueTime: '23:59', courseId: null, description: '', steps: [], links: [], observations: '' };

describe('revertFields', () => {
  it('duas gravações falhas seguidas: cada uma devolve só os próprios campos, nada fica marcado como salvo', () => {
    const s0 = { draft: { ...EMPTY_DRAFT, title: 'A', description: '' }, notes: null };
    // Flush A leva o título; flush B, enviado antes da resposta de A, leva a descrição.
    const s1 = { draft: { ...s0.draft, title: 'A2' }, notes: null };
    const s2 = { draft: { ...s1.draft, description: 'nova' }, notes: null };
    let saved: Parameters<typeof revertFields>[0] = s2;
    saved = revertFields(saved, s0, { title: 'A2' });
    expect(saved.draft).toMatchObject({ title: 'A', description: 'nova' });
    saved = revertFields(saved, s1, { description: 'nova' });
    expect(saved.draft).toMatchObject({ title: 'A', description: '' });
  });

  it('prazo volta data e hora juntas; anotações voltam sem tocar no rascunho', () => {
    const before = { draft: { ...EMPTY_DRAFT, title: 'T', dueDate: '2026-12-20', dueTime: '10:00' }, notes: 'velha' };
    const saved = { draft: { ...before.draft, dueDate: null, dueTime: '23:59' }, notes: 'nova' };
    expect(revertFields(saved, before, { due: null }).draft).toMatchObject({ dueDate: '2026-12-20', dueTime: '10:00' });
    expect(revertFields(saved, before, { notes: 'nova' })).toMatchObject({ notes: 'velha', draft: saved.draft });
  });
});
