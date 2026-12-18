// Formulário da tarefa própria (add-task-board design §8.6): o mesmo na criação e no detalhe.
import type { BoardDue, BoardLink, BoardStep } from '@faculdoug/core';
import { Link2, Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { DatePicker } from '@/components/app/DatePicker';
import { GlassSelect } from '@/components/app/GlassSelect';
import { safeHttpUrl } from '@/lib/url';

export interface OwnDraft {
  title: string;
  dueDate: string | null;
  dueTime: string;
  courseId: number | null;
  description: string;
  steps: BoardStep[];
  links: BoardLink[];
  observations: string;
}

export const EMPTY_DRAFT: OwnDraft = { title: '', dueDate: null, dueTime: '23:59', courseId: null, description: '', steps: [], links: [], observations: '' };

export const draftDue = (d: Pick<OwnDraft, 'dueDate' | 'dueTime'>): BoardDue | null => (d.dueDate ? { date: d.dueDate, time: d.dueTime || '23:59' } : null);

/** Algum campo preenchido (a nova tarefa pede "Descartar esta tarefa?" ao fechar). */
export const draftDirty = (d: OwnDraft): boolean =>
  d.title.trim() !== '' || d.dueDate !== null || d.courseId !== null || d.description !== '' || d.steps.length > 0 || d.links.length > 0 || d.observations !== '';

export const FIELD = 'board-field focus-ring w-full rounded-[12px] px-3 text-[13.5px]';
const LABEL = 'block space-y-1.5 text-[12.5px] font-semibold';

export function OwnFields({
  draft,
  onChange,
  courses,
  readOnly = false,
}: {
  draft: OwnDraft;
  onChange: (patch: Partial<OwnDraft>) => void;
  courses: { id: number; name: string }[];
  readOnly?: boolean;
}) {
  const id = useId();
  const [stepText, setStepText] = useState('');
  const [linkLabel, setLinkLabel] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const linkOk = safeHttpUrl(linkUrl.trim()) !== null && linkUrl.trim().length <= 2000;
  const addStep = () => {
    const text = stepText.trim();
    if (text === '' || draft.steps.length >= 50) return;
    onChange({ steps: [...draft.steps, { text: text.slice(0, 200), done: false }] });
    setStepText('');
  };
  const addLink = () => {
    if (!linkOk || draft.links.length >= 20) return;
    onChange({ links: [...draft.links, { label: linkLabel.trim().slice(0, 200), url: linkUrl.trim() }] });
    setLinkLabel('');
    setLinkUrl('');
  };
  const courseOptions = [{ value: 0, label: 'Sem disciplina' }, ...courses.map((c) => ({ value: c.id, label: c.name }))];
  return (
    <div className="space-y-4" data-own-fields>
      <label className={LABEL} style={{ color: 'var(--board-text)' }}>
        Título
        <input
          data-field="title"
          value={draft.title}
          maxLength={200}
          readOnly={readOnly}
          required
          onChange={(e) => onChange({ title: e.target.value })}
          className={`${FIELD} h-10`}
        />
      </label>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
        <div className={LABEL} style={{ color: 'var(--board-text)' }}>
          <span id={`${id}-due`}>Prazo</span>
          {readOnly ? (
            <p className="text-[13px] font-medium" style={{ color: 'var(--board-text-muted)' }}>
              {draft.dueDate ?? 'sem prazo'}
            </p>
          ) : (
            <div aria-labelledby={`${id}-due`} data-field="due-date">
              <DatePicker value={draft.dueDate} onChange={(v) => onChange({ dueDate: v })} />
            </div>
          )}
        </div>
        <label className={LABEL} style={{ color: 'var(--board-text)' }}>
          Hora
          <input
            data-field="due-time"
            type="time"
            value={draft.dueTime}
            disabled={readOnly || draft.dueDate === null}
            onChange={(e) => onChange({ dueTime: e.target.value })}
            className={`${FIELD} block h-11 w-[112px] sm:h-10 sm:w-[120px]`}
          />
        </label>
      </div>
      <div className={LABEL} style={{ color: 'var(--board-text)' }}>
        <span>Disciplina</span>
        {readOnly ? (
          <p className="text-[13px] font-medium" style={{ color: 'var(--board-text-muted)' }}>
            {courses.find((c) => c.id === draft.courseId)?.name ?? 'Sem disciplina'}
          </p>
        ) : (
          <GlassSelect
            value={draft.courseId ?? 0}
            options={courseOptions}
            label="Disciplina"
            onChange={(v) => onChange({ courseId: v === 0 ? null : v })}
            triggerProps={{ 'data-field': 'course' }}
          />
        )}
      </div>
      <label className={LABEL} style={{ color: 'var(--board-text)' }}>
        Descrição
        <textarea
          data-field="description"
          value={draft.description}
          maxLength={5000}
          readOnly={readOnly}
          rows={3}
          onChange={(e) => onChange({ description: e.target.value })}
          className={`${FIELD} py-2 leading-relaxed`}
        />
      </label>

      <fieldset className="space-y-2" data-field="steps">
        <legend className="text-[12.5px] font-semibold" style={{ color: 'var(--board-text)' }}>
          Passos
        </legend>
        {draft.steps.length > 0 ? (
          <ul className="space-y-1.5">
            {draft.steps.map((s, i) => (
              <li key={i} data-step={i} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={s.done}
                  disabled={readOnly}
                  aria-label={`Passo ${i + 1} feito`}
                  onChange={(e) => onChange({ steps: draft.steps.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)) })}
                  className="h-4 w-4 shrink-0 accent-[var(--board-brand)]"
                />
                <span className={`min-w-0 flex-1 break-words text-[13px] ${s.done ? 'line-through opacity-60' : ''}`} style={{ color: 'var(--board-text)' }}>
                  {s.text}
                </span>
                {readOnly ? null : (
                  <button
                    type="button"
                    aria-label={`Remover passo ${i + 1}`}
                    onClick={() => onChange({ steps: draft.steps.filter((_, j) => j !== i) })}
                    className="board-icon-btn focus-ring flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : null}
        {readOnly ? null : (
          <div className="flex gap-2">
            <input
              data-field="step-new"
              value={stepText}
              maxLength={200}
              placeholder="Novo passo"
              aria-label="Novo passo"
              onChange={(e) => setStepText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addStep();
                }
              }}
              className={`${FIELD} h-10`}
            />
            <button type="button" data-step-add onClick={addStep} disabled={stepText.trim() === '' || draft.steps.length >= 50} className="board-btn focus-ring inline-flex h-10 shrink-0 items-center gap-1 rounded-full px-3 text-[12.5px] font-semibold disabled:opacity-50">
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Acrescentar
            </button>
          </div>
        )}
      </fieldset>

      <fieldset className="space-y-2" data-field="links">
        <legend className="text-[12.5px] font-semibold" style={{ color: 'var(--board-text)' }}>
          Links
        </legend>
        {draft.links.length > 0 ? (
          <ul className="space-y-1.5">
            {draft.links.map((l, i) => {
              const href = safeHttpUrl(l.url);
              return (
                <li key={i} data-link={i} className="flex min-w-0 items-center gap-2">
                  <Link2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--board-text-muted)' }} aria-hidden="true" />
                  {href ? (
                    <a href={href} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-[13px] font-medium underline" style={{ color: 'var(--board-brand-text)' }}>
                      {l.label || l.url}
                    </a>
                  ) : (
                    <span className="min-w-0 flex-1 truncate text-[13px]">{l.label || l.url}</span>
                  )}
                  {readOnly ? null : (
                    <button
                      type="button"
                      aria-label={`Remover link ${i + 1}`}
                      onClick={() => onChange({ links: draft.links.filter((_, j) => j !== i) })}
                      className="board-icon-btn focus-ring flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : null}
        {readOnly ? null : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
            <input data-field="link-label" value={linkLabel} maxLength={200} placeholder="Rótulo" aria-label="Rótulo do link" onChange={(e) => setLinkLabel(e.target.value)} className={`${FIELD} h-10`} />
            <input data-field="link-url" value={linkUrl} maxLength={2000} placeholder="https://" aria-label="Endereço do link" inputMode="url" onChange={(e) => setLinkUrl(e.target.value)} className={`${FIELD} h-10`} />
            <button type="button" data-link-add onClick={addLink} disabled={!linkOk || draft.links.length >= 20} className="board-btn focus-ring inline-flex h-10 items-center justify-center gap-1 rounded-full px-3 text-[12.5px] font-semibold disabled:opacity-50">
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Link
            </button>
          </div>
        )}
      </fieldset>

      <label className={LABEL} style={{ color: 'var(--board-text)' }}>
        Observações
        <textarea
          data-field="observations"
          value={draft.observations}
          maxLength={5000}
          readOnly={readOnly}
          rows={3}
          onChange={(e) => onChange({ observations: e.target.value })}
          className={`${FIELD} py-2 leading-relaxed`}
        />
      </label>
    </div>
  );
}
