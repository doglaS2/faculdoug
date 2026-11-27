// Configurações da Fase 2: Vínculos GURI↔Moodle e Metas de horas (design.md §8.5).
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ApiError, putLink, putSettings } from '@/lib/api';
import { queryKeys, useCourses, useHours, useLinks } from '@/lib/queries';

const NONE = 'none';
const SOURCE_LABEL = { auto: 'Automático', manual: 'Manual', none: 'Sem vínculo' } as const;

/** Vínculos do termo atual: cada cadeira do Moodle escolhe a turma do GURI (ou "Sem vínculo"). */
export function LinksSettings() {
  const { data: links } = useLinks();
  const { data: courses } = useCourses('current');
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<number | null>(null);

  if (!links || !courses) return <p className="text-sm text-text-muted">Carregando vínculos…</p>;
  const moodleCourses = courses.filter((c) => c.moodleCourseId !== null);

  const change = async (moodleCourseId: number, value: string) => {
    setError(null);
    setSaving(moodleCourseId);
    try {
      const next = await putLink(moodleCourseId, value === NONE ? null : Number(value));
      queryClient.setQueryData(queryKeys.links, next);
      for (const key of [['courses'], ['course'], ['dashboard']]) void queryClient.invalidateQueries({ queryKey: key });
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'plano_already_linked'
          ? 'Essa turma já está ligada a outra cadeira.'
          : 'Não consegui salvar o vínculo. Tente de novo.',
      );
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {moodleCourses.length === 0 ? (
        <p className="text-sm text-text-muted">Nenhuma cadeira do Moodle neste semestre.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {moodleCourses.map((c) => {
            const id = c.moodleCourseId!;
            const link = links.links.find((l) => l.moodleCourseId === id);
            const value = link ? (link.guriPlanoId !== null ? String(link.guriPlanoId) : NONE) : undefined;
            const triggerId = `link-${id}`;
            return (
              <li key={id} data-link-row={id} className="flex flex-wrap items-center gap-3">
                <Label htmlFor={triggerId} className="min-w-0 flex-1 text-sm font-medium text-text">
                  {c.name}
                </Label>
                {link ? (
                  <Badge variant="secondary" data-link-source={link.source}>
                    {SOURCE_LABEL[link.source]}
                  </Badge>
                ) : null}
                <Select value={value} onValueChange={(v) => void change(id, v)} disabled={saving === id}>
                  <SelectTrigger id={triggerId} className="w-64" data-link-select={id}>
                    <SelectValue placeholder="Escolha a turma do GURI" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE} data-link-option={NONE}>
                      Sem vínculo
                    </SelectItem>
                    {link?.guriPlanoId != null ? (
                      <SelectItem value={String(link.guriPlanoId)} data-link-option={link.guriPlanoId}>
                        {link.guriName}
                      </SelectItem>
                    ) : null}
                    {links.guriUnlinked.map((g) => (
                      <SelectItem key={g.planoId} value={String(g.planoId)} data-link-option={g.planoId}>
                        {g.name} ({g.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </li>
            );
          })}
        </ul>
      )}
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div>
        <h3 className="mb-2 text-sm font-semibold text-text">Turmas do GURI sem cadeira no Moodle</h3>
        {links.guriUnlinked.length === 0 ? (
          <p className="text-sm text-text-muted">Todas as turmas deste semestre estão vinculadas.</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm text-text" data-guri-unlinked>
            {links.guriUnlinked.map((g) => (
              <li key={g.planoId} data-guri-unlinked-item={g.planoId}>
                {g.name} <span className="text-text-muted">({g.code})</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Metas de horas por grupo do GURI; campo vazio tira a meta. */
export function HourTargetsSettings() {
  const { data: hours } = useHours();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<'idle' | 'saved' | 'error'>('idle');
  const lastTargets = useRef<string | null>(null);

  // Só reescreve o rascunho quando as metas salvas mudam de fato: o refetch de cada sincronização
  // não apaga o que está sendo digitado.
  useEffect(() => {
    if (!hours) return;
    const key = JSON.stringify(hours.targets);
    if (key === lastTargets.current) return;
    lastTargets.current = key;
    setDraft(Object.fromEntries(Object.entries(hours.targets).map(([k, v]) => [k, String(v)])));
  }, [hours]);

  if (!hours) return <p className="text-sm text-text-muted">Carregando grupos de horas…</p>;
  const groups = [...new Set(hours.groups.map((g) => g.grupo))];
  if (groups.length === 0) return <p className="text-sm text-text-muted">Nenhum grupo de horas no GURI ainda.</p>;

  const save = async () => {
    const hourTargets: Record<string, number> = {};
    for (const [grupo, raw] of Object.entries(draft)) {
      const n = Number(raw.replace(',', '.'));
      if (raw.trim() !== '' && Number.isFinite(n) && n > 0) hourTargets[grupo] = n;
    }
    try {
      await putSettings({ hourTargets });
      setStatus('saved');
      for (const key of [queryKeys.hours, queryKeys.settings]) void queryClient.invalidateQueries({ queryKey: key });
    } catch {
      setStatus('error');
    }
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {groups.map((grupo, i) => (
        <div key={grupo} className="flex flex-wrap items-center gap-3">
          <Label htmlFor={`meta-${i}`} className="min-w-0 flex-1 text-sm font-medium text-text">
            {grupo}
          </Label>
          <div className="flex items-center gap-2">
            <Input
              id={`meta-${i}`}
              inputMode="numeric"
              className="w-28"
              data-hour-target={grupo}
              value={draft[grupo] ?? ''}
              onChange={(e) => {
                setStatus('idle');
                setDraft((d) => ({ ...d, [grupo]: e.target.value }));
              }}
            />
            <span className="text-sm text-text-muted">h</span>
          </div>
        </div>
      ))}
      <div className="flex items-center gap-3">
        <Button type="submit" data-save-hour-targets>
          Salvar metas
        </Button>
        {status === 'saved' ? (
          <p role="status" className="text-sm text-text-muted">
            Metas salvas.
          </p>
        ) : null}
        {status === 'error' ? (
          <p role="alert" className="text-sm text-danger">
            Não consegui salvar as metas.
          </p>
        ) : null}
      </div>
    </form>
  );
}
