import type { MailCategory, MailRule } from '@faculdoug/core';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { putMailRules } from '@/lib/api';
import { CATEGORY_LABEL, moveRule, RULE_FIELD_LABEL, ruleIsValid, type RuleDraft } from '@/lib/mail';
import { useCourses, useMailRules } from '@/lib/queries';
import { INBOX_BTN, INBOX_BTN_PRIMARY } from './InboxPage';

// Regras de classificação (design §7.3 e §12.4): lista ordenada, a primeira que combinar decide a categoria.

const FIELDS = Object.keys(RULE_FIELD_LABEL) as MailRule['field'][];
const CATEGORIES = Object.keys(CATEGORY_LABEL) as MailCategory[];
const SELECT = 'focus-ring h-9 min-w-0 rounded-[10px] px-2 text-[13px]';
const FIELD_STYLE = { backgroundColor: 'var(--surface-2)', color: 'var(--text)' } as const;
const ICON_BTN = 'focus-ring inline-flex h-8 w-8 items-center justify-center rounded-[8px] disabled:opacity-40';

const toDraft = (r: MailRule): RuleDraft => ({ field: r.field, pattern: r.pattern, category: r.category, courseId: r.courseId });

export function RulesSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const queryClient = useQueryClient();
  const { data: saved } = useMailRules(open);
  const { data: courses } = useCourses('current');
  const [draft, setDraft] = useState<RuleDraft[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const options = (courses ?? []).filter((c) => c.moodleCourseId !== null);

  // Cada abertura começa da lista salva; "Cancelar" descarta o rascunho.
  useEffect(() => {
    if (!open) {
      setDraft(null);
      setError(null);
    } else if (saved && draft === null) setDraft(saved.map(toDraft));
  }, [open, saved, draft]);

  const rules = draft ?? [];
  const update = (i: number, patch: Partial<RuleDraft>) => setDraft(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const valid = rules.length <= 100 && rules.every(ruleIsValid);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await putMailRules(rules.map((r) => ({ ...r, courseId: r.category === 'professores' ? r.courseId : null })));
      await queryClient.invalidateQueries({ queryKey: ['mail'] });
      toast('Regras salvas. A caixa foi reclassificada.');
      onOpenChange(false);
    } catch {
      setError('Não consegui salvar as regras. Confira os campos e tente de novo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" data-mail-rules className="w-full overflow-y-auto border-0 p-0 sm:max-w-[640px]" style={{ backgroundColor: 'var(--surface)', color: 'var(--text)' }}>
        <SheetHeader className="space-y-1 px-5 pt-5">
          <SheetTitle className="text-[18px] font-semibold" style={{ color: 'var(--text)' }}>
            Regras do e-mail
          </SheetTitle>
          <SheetDescription className="text-[13px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            A primeira regra que combinar decide a categoria. As regras que vieram prontas são palpites; ajuste para a sua caixa.
          </SheetDescription>
        </SheetHeader>

        <ol className="space-y-2 px-5 py-4">
          {rules.map((r, i) => (
            <li key={i} data-mail-rule={i} className="space-y-2 rounded-[12px] p-3" style={{ backgroundColor: 'var(--surface-2)' }}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {i + 1}.
                </span>
                <div className="flex items-center gap-1">
                  <button type="button" data-mail-rule-up aria-label={`Subir a regra ${i + 1}`} disabled={i === 0} onClick={() => setDraft(moveRule(rules, i, -1))} className={ICON_BTN} style={{ color: 'var(--text)' }}>
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    data-mail-rule-down
                    aria-label={`Descer a regra ${i + 1}`}
                    disabled={i === rules.length - 1}
                    onClick={() => setDraft(moveRule(rules, i, 1))}
                    className={ICON_BTN}
                    style={{ color: 'var(--text)' }}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button type="button" data-mail-rule-delete aria-label={`Excluir a regra ${i + 1}`} onClick={() => setDraft(rules.filter((_, j) => j !== i))} className={ICON_BTN} style={{ color: 'var(--danger)' }}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <select
                  data-mail-rule-field
                  aria-label={`Campo da regra ${i + 1}`}
                  value={r.field}
                  onChange={(e) => update(i, { field: e.target.value as MailRule['field'] })}
                  className={SELECT}
                  style={{ ...FIELD_STYLE, backgroundColor: 'var(--surface)' }}
                >
                  {FIELDS.map((f) => (
                    <option key={f} value={f}>
                      {RULE_FIELD_LABEL[f]}
                    </option>
                  ))}
                </select>
                {r.field === 'subject_mentions_course' ? (
                  <span className="flex h-9 items-center px-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    Usa as cadeiras do semestre atual
                  </span>
                ) : (
                  <input
                    data-mail-rule-pattern
                    aria-label={`Padrão da regra ${i + 1}`}
                    aria-invalid={!ruleIsValid(r)}
                    value={r.pattern}
                    maxLength={200}
                    placeholder="texto ou e-mail"
                    onChange={(e) => update(i, { pattern: e.target.value })}
                    className={SELECT}
                    style={{ ...FIELD_STYLE, backgroundColor: 'var(--surface)' }}
                  />
                )}
                <select
                  data-mail-rule-category
                  aria-label={`Categoria da regra ${i + 1}`}
                  value={r.category}
                  onChange={(e) => update(i, { category: e.target.value as MailCategory })}
                  className={SELECT}
                  style={{ ...FIELD_STYLE, backgroundColor: 'var(--surface)' }}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {CATEGORY_LABEL[c]}
                    </option>
                  ))}
                </select>
                {r.category === 'professores' && r.field !== 'subject_mentions_course' ? (
                  <select
                    data-mail-rule-course
                    aria-label={`Cadeira da regra ${i + 1}`}
                    value={r.courseId ?? ''}
                    onChange={(e) => update(i, { courseId: e.target.value === '' ? null : Number(e.target.value) })}
                    className={SELECT}
                    style={{ ...FIELD_STYLE, backgroundColor: 'var(--surface)' }}
                  >
                    <option value="">Sem cadeira</option>
                    {options.map((c) => (
                      <option key={c.id} value={c.moodleCourseId!}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                ) : null}
              </div>
            </li>
          ))}
        </ol>

        <div className="space-y-3 px-5 pb-6">
          <button
            type="button"
            data-mail-rule-add
            disabled={rules.length >= 100}
            onClick={() => setDraft([...rules, { field: 'from_contains', pattern: '', category: 'outros', courseId: null }])}
            className={INBOX_BTN}
            style={FIELD_STYLE}
          >
            <Plus className="h-4 w-4" aria-hidden />
            Adicionar regra
          </button>
          {error ? (
            <p role="alert" className="text-[13px] font-medium" style={{ color: 'var(--text)' }}>
              {error}
            </p>
          ) : null}
          <div className="flex items-center justify-end gap-2.5">
            <button type="button" data-mail-rules-cancel onClick={() => onOpenChange(false)} className={INBOX_BTN} style={FIELD_STYLE}>
              Cancelar
            </button>
            <button
              type="button"
              data-mail-rules-save
              disabled={busy || !valid || draft === null}
              onClick={() => void save()}
              className={`${INBOX_BTN_PRIMARY} disabled:opacity-50`}
              style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
            >
              Salvar
            </button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
