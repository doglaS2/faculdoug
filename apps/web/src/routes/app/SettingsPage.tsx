import type { LinksResponse } from '@faculdoug/core';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeftRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Link2,
  LogOut,
  RefreshCw,
  Target,
  Unlink,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import {
  HtmlAlertAction,
  HtmlAlertCancel,
  HtmlAlertDescription,
  HtmlAlertDialog,
  HtmlAlertTitle,
} from '@/components/app/HtmlDialog';
import { GoogleSection } from '@/components/app/settings/GoogleSection';
import { ServerSection } from '@/components/app/settings/ServerSection';
import { ApiError, logout, putLink, putSettings, startSync } from '@/lib/api';
import { shortDateTime } from '@/lib/format';
import { queryKeys, useCourses, useHours, useLinks, useSession, useSyncStatus } from '@/lib/queries';

// Configurações copiado de docs/designs/configuracoes/configuracoes.html (design.md §13.4 item 10, emenda F5.7),
// com os dados da API. O tema fica no alternador da topbar, como no .html. A moldura fica no AppShell.

const when = (iso: string | null | undefined) => (iso ? shortDateTime(new Date(iso)) : '—');

/** Cores das metas na ordem cíclica de Horas (§13.4 item 1). */
const GOAL_TONES = ['var(--success)', 'var(--primary)', 'var(--accent-2)', 'var(--warning)', 'var(--text-muted)'];

function AccountSection() {
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const username = session?.username ?? '—';

  const signOut = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await logout();
      queryClient.clear();
      await navigate('/login', { replace: true });
    } catch {
      setFailed(true);
      setBusy(false);
      setOpen(false);
    }
  };

  return (
    <section
      aria-labelledby="sec-conta"
      data-settings-section="conta"
      className="glass-surface flex flex-col justify-between gap-5 rounded-[14px] p-6 lg:col-span-5"
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 id="sec-conta" className="text-[18px] font-semibold tracking-[-0.015em]">
            Conta
          </h2>
          <span
            className="inline-flex items-center gap-1.5 rounded-[999px] px-2.5 py-1 text-[12px] font-medium"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
          >
            GURI · Moodle
          </span>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-[12px] p-3.5" style={{ backgroundColor: 'var(--surface-2)' }}>
          <div>
            <p className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Matrícula
            </p>
            <p data-username className="mt-0.5 text-[18px] font-semibold tabular-nums tracking-[0.01em]">
              {username}
            </p>
          </div>
          <button
            type="button"
            data-copy-username
            aria-label="Copiar matrícula"
            title="Copiar matrícula"
            onClick={() => {
              if (session?.username) void navigator.clipboard?.writeText(session.username).catch(() => {});
              toast('Matrícula copiada');
            }}
            className="focus-ring flex h-9 w-9 items-center justify-center rounded-[10px] transition-opacity hover:opacity-80"
            style={{ backgroundColor: 'var(--surface)', color: 'var(--text-muted)' }}
          >
            <Copy className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="space-y-3">
        <button
          type="button"
          data-sign-out
          onClick={() => setOpen(true)}
          className="focus-ring inline-flex h-10 w-full items-center justify-center gap-2 rounded-[10px] px-4 text-[14px] font-medium transition-opacity hover:opacity-85"
          style={{ backgroundColor: 'var(--surface-2)', color: 'var(--danger)' }}
        >
          <LogOut className="h-4 w-4" />
          <span>Sair e apagar dados</span>
        </button>
        {failed ? (
          <p role="alert" className="text-[13px]" style={{ color: 'var(--danger)' }}>
            Não consegui apagar os dados. Tente de novo.
          </p>
        ) : null}
      </div>

      <HtmlAlertDialog
        open={open}
        onOpenChange={setOpen}
        backdropClassName="modal-backdrop open fixed inset-0 z-50 flex items-center justify-center p-4"
        backdropStyle={{ background: 'rgba(8, 8, 16, 0.62)', backdropFilter: 'blur(8px)' }}
        panelClassName="modal-panel glass-surface relative w-full max-w-[420px] space-y-5 rounded-[14px] p-6"
      >
        <div className="flex items-start gap-3">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px]"
            style={{ backgroundColor: 'var(--surface-2)', color: 'var(--danger)' }}
          >
            <LogOut className="h-5 w-5" />
          </span>
          <div className="space-y-1">
            <HtmlAlertTitle className="text-[16px] font-semibold">Sair e apagar dados?</HtmlAlertTitle>
            <HtmlAlertDescription className="text-[13px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              Sua sessão será encerrada e os dados salvos localmente neste navegador serão removidos. Você pode entrar novamente com
              sua matrícula quando quiser.
            </HtmlAlertDescription>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <HtmlAlertCancel
            className="focus-ring h-10 rounded-[10px] px-4 text-[14px] font-medium transition-opacity hover:opacity-85"
            style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
          >
            Cancelar
          </HtmlAlertCancel>
          <HtmlAlertAction
            data-confirm-sign-out
            disabled={busy}
            onClick={(e) => {
              e.preventDefault();
              void signOut();
            }}
            className="focus-ring h-10 rounded-[10px] px-4 text-[14px] font-semibold transition-opacity hover:opacity-90"
            style={{ backgroundColor: 'var(--danger)', color: 'var(--primary-fg)' }}
          >
            Sair e apagar dados
          </HtmlAlertAction>
        </div>
      </HtmlAlertDialog>
    </section>
  );
}

function SyncSection() {
  const { data: sync } = useSyncStatus();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const last = sync?.lastRun.moodle;
  const spinning = busy || sync?.running === true;
  const syncNow = async () => {
    setBusy(true);
    try {
      await startSync();
      toast('Sincronizando com GURI e Moodle...');
    } catch {
      toast('Não foi possível sincronizar agora.');
    } finally {
      setBusy(false);
      await queryClient.invalidateQueries({ queryKey: queryKeys.syncStatus });
    }
  };
  return (
    <section
      aria-labelledby="sec-sync"
      data-settings-section="sincronizacao"
      className="glass-surface flex flex-col justify-between gap-5 rounded-[14px] p-6 lg:col-span-7"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h2 id="sec-sync" className="text-[18px] font-semibold tracking-[-0.015em]">
            Sincronização
          </h2>
          <span
            className="inline-flex items-center gap-1.5 rounded-[999px] px-2.5 py-1 text-[12px] font-medium"
            style={{ backgroundColor: 'var(--surface-2)', color: 'var(--success)' }}
          >
            <span className="sync-pulse h-2 w-2 rounded-[999px]" style={{ backgroundColor: 'var(--success)' }} />
            Automática
          </span>
        </div>
        <button
          type="button"
          data-sync-now
          disabled={busy}
          onClick={() => void syncNow()}
          className="focus-ring inline-flex h-9 items-center gap-2 rounded-[10px] px-3 text-[13px] font-medium transition-opacity hover:opacity-85"
          style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
        >
          <RefreshCw className={`h-3.5 w-3.5${spinning ? ' animate-spin' : ''}`} />
          <span>Sincronizar agora</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-[12px] p-4" style={{ backgroundColor: 'var(--surface-2)' }}>
          <div className="flex items-center gap-2 text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
            <CheckCircle2 className="h-3.5 w-3.5" style={{ color: 'var(--success)' }} />
            <span>Última execução</span>
          </div>
          <p data-last-sync className="mt-1.5 text-[18px] font-semibold tabular-nums">
            {last ? `${when(last.finishedAt ?? last.startedAt)}${last.ok === false ? ' · com erro' : ''}` : 'Ainda não sincronizado'}
          </p>
        </div>
        <div className="rounded-[12px] p-4" style={{ backgroundColor: 'var(--surface-2)' }}>
          <div className="flex items-center gap-2 text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
            <Clock className="h-3.5 w-3.5" style={{ color: 'var(--primary)' }} />
            <span>Próxima execução</span>
          </div>
          <p data-next-sync className="mt-1.5 text-[18px] font-semibold tabular-nums">
            {sync?.running ? 'Sincronizando agora…' : when(sync?.nextRunAt)}
          </p>
        </div>
      </div>
    </section>
  );
}

interface GuriRow {
  planoId: number;
  guriName: string;
  moodleId: number | null;
  source: 'auto' | 'manual' | null;
}

/** Uma linha por turma do GURI do semestre (as vinculadas e as sem cadeira), como no .html. */
export function guriRows(links: LinksResponse): GuriRow[] {
  const linked = links.links
    .filter((l) => l.guriPlanoId !== null)
    .map((l) => ({
      planoId: l.guriPlanoId!,
      guriName: l.guriName ?? '',
      moodleId: l.moodleCourseId,
      source: l.source === 'manual' ? ('manual' as const) : ('auto' as const),
    }));
  const unlinked = links.guriUnlinked.map((g) => ({ planoId: g.planoId, guriName: g.name, moodleId: null, source: null }));
  return [...linked, ...unlinked];
}

function LinkSelect({
  row,
  options,
  disabled,
  onPick,
}: {
  row: GuriRow;
  options: { id: number; name: string }[];
  disabled: boolean;
  onPick: (moodleId: number | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const unlinked = row.moodleId === null;
  const selected = options.find((o) => o.id === row.moodleId);
  const pick = (id: number | null) => {
    setOpen(false);
    if (id !== row.moodleId) onPick(id);
  };
  return (
    <div ref={wrap} className="glass-select-wrap relative w-full shrink-0 sm:w-[290px]">
      <button
        type="button"
        data-link-select={row.planoId}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        // nome acessível começa pelo texto visível (axe label-content-name-mismatch); no .html, só "Cadeira no Moodle para …"
        aria-label={`${selected?.name ?? 'Não vincular'}, cadeira no Moodle para ${row.guriName}`}
        onClick={() => setOpen((o) => !o)}
        className="glass-select-trigger focus-ring flex h-10 w-full items-center justify-between gap-2.5 rounded-[10px] px-3 text-[13px] font-medium"
      >
        <span className="flex min-w-0 items-center gap-2">
          {unlinked ? (
            <Unlink className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--warning)' }} />
          ) : (
            <BookOpen className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--primary)' }} />
          )}
          <span className="truncate" style={{ color: unlinked ? 'var(--text-muted)' : 'var(--text)' }}>
            {selected?.name ?? 'Não vincular'}
          </span>
        </span>
        <ChevronDown className="select-chevron h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
      </button>
      <div role="listbox" aria-label={`Opções do Moodle para ${row.guriName}`} className={`glass-select-menu${open ? ' open' : ''}`} inert={!open}>
        <p className="px-2.5 pb-1.5 pt-1 text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
          Cadeiras no Moodle
        </p>
        {options.map((opt) => {
          const active = opt.id === row.moodleId;
          return (
            <button
              key={opt.id}
              type="button"
              role="option"
              aria-selected={active}
              data-link-option={opt.id}
              onClick={() => pick(opt.id)}
              className={`glass-select-opt${active ? ' is-selected' : ''}`}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <BookOpen className="h-3.5 w-3.5 shrink-0" style={{ color: active ? 'var(--primary)' : 'var(--text-muted)' }} />
                <span className="truncate">{opt.name}</span>
              </span>
              {active ? <Check className="h-4 w-4 shrink-0" style={{ color: 'var(--primary)' }} /> : null}
            </button>
          );
        })}
        <div className="glass-select-sep" role="separator" />
        <button
          type="button"
          role="option"
          aria-selected={unlinked}
          data-link-option="none"
          onClick={() => pick(null)}
          className={`glass-select-opt is-unlink${unlinked ? ' is-selected' : ''}`}
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <Unlink className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--warning)' }} />
            <span className="truncate">Não vincular</span>
          </span>
          {unlinked ? <Check className="h-4 w-4 shrink-0" style={{ color: 'var(--warning)' }} /> : null}
        </button>
      </div>
    </div>
  );
}

function LinksSection() {
  const { data: links } = useLinks();
  const { data: courses } = useCourses('current');
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<number | null>(null);
  const options = (courses ?? []).filter((c) => c.moodleCourseId !== null).map((c) => ({ id: c.moodleCourseId!, name: c.name }));
  const rows = links ? guriRows(links) : [];
  const unlinkedRows = rows.filter((r) => r.moodleId === null);

  /** Liga a turma `row` à cadeira `moodleId` (ou desliga): PUT /api/links é por cadeira do Moodle. */
  const pick = async (row: GuriRow, moodleId: number | null) => {
    setError(null);
    setSaving(row.planoId);
    try {
      let next: LinksResponse | null = null;
      if (row.moodleId !== null) next = await putLink(row.moodleId, null);
      if (moodleId !== null) next = await putLink(moodleId, row.planoId);
      if (next) queryClient.setQueryData(queryKeys.links, next);
      for (const key of [['courses'], ['course'], ['dashboard']]) void queryClient.invalidateQueries({ queryKey: key });
      toast('Vínculo atualizado');
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'plano_already_linked'
          ? 'Essa turma já está ligada a outra cadeira.'
          : 'Não consegui salvar o vínculo. Tente de novo.',
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.links });
    } finally {
      setSaving(null);
    }
  };

  return (
    <section aria-labelledby="sec-vinculos" data-settings-section="vinculos" className="glass-surface space-y-5 rounded-[14px] p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-[10px]" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}>
            <ArrowLeftRight className="h-4 w-4" />
          </span>
          <h2 id="sec-vinculos" className="text-[18px] font-semibold tracking-[-0.015em]">
            Vínculos GURI↔Moodle
          </h2>
        </div>
        {links ? (
          <span
            data-links-count
            className="rounded-[999px] px-3 py-1 text-[12px] font-medium"
            style={{ backgroundColor: 'var(--surface-2)', color: unlinkedRows.length === 0 ? 'var(--success)' : 'var(--warning)' }}
          >
            {rows.length - unlinkedRows.length} de {rows.length} vinculadas
          </span>
        ) : null}
      </div>

      <div className="space-y-2.5">
        {!links || !courses ? (
          <div aria-busy="true" className="h-16 animate-pulse rounded-[12px]" style={{ backgroundColor: 'var(--surface-2)' }} />
        ) : (
          rows.map((row) => {
            const dotColor = row.moodleId === null ? 'var(--warning)' : row.source === 'auto' ? 'var(--primary)' : 'var(--accent-2)';
            return (
              <div
                key={row.planoId}
                data-link-row={row.planoId}
                className="relative flex flex-col gap-3 rounded-[12px] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                style={{ backgroundColor: 'var(--surface-2)' }}
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-[999px]" style={{ backgroundColor: dotColor }} />
                  <span className="truncate text-[14px] font-semibold">{row.guriName}</span>
                  {row.source ? (
                    <span
                      data-link-source={row.source}
                      className="inline-flex shrink-0 items-center rounded-[999px] px-2.5 py-0.5 text-[11px] font-medium"
                      style={
                        row.source === 'auto'
                          ? { backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }
                          : { backgroundColor: 'var(--surface)', color: 'var(--text-muted)' }
                      }
                    >
                      {row.source === 'auto' ? 'Automático' : 'Manual'}
                    </span>
                  ) : null}
                </div>
                <LinkSelect row={row} options={options} disabled={saving === row.planoId} onPick={(id) => void pick(row, id)} />
              </div>
            );
          })
        )}
      </div>

      {error ? (
        <p role="alert" className="text-[13px]" style={{ color: 'var(--danger)' }}>
          {error}
        </p>
      ) : null}

      {links ? (
        <div className="flex items-start gap-3 rounded-[12px] p-4" style={{ backgroundColor: 'var(--surface-2)' }}>
          {unlinkedRows.length === 0 ? (
            <Link2 className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--success)' }} />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--warning)' }} />
          )}
          <div className="space-y-0.5">
            <p className="text-[14px] font-semibold">Turmas do GURI sem cadeira no Moodle</p>
            <p className="text-[13px]" style={{ color: 'var(--text-muted)' }} data-guri-unlinked>
              {unlinkedRows.length === 0
                ? 'Todas as turmas deste semestre estão vinculadas.'
                : unlinkedRows.map((r, i) => (
                    <span key={r.planoId}>
                      {i > 0 ? ' · ' : ''}
                      <span data-guri-unlinked-item={r.planoId}>{r.guriName}</span>
                    </span>
                  ))}
            </p>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function GoalsSection() {
  const { data: hours } = useHours();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [failed, setFailed] = useState(false);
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

  const groups = hours ? [...new Set(hours.groups.map((g) => g.grupo))] : [];
  const parsed = (raw: string | undefined) => {
    const n = Number((raw ?? '').replace(',', '.'));
    return raw !== undefined && raw.trim() !== '' && Number.isFinite(n) && n > 0 ? n : 0;
  };
  const total = groups.reduce((acc, g) => acc + parsed(draft[g]), 0);

  const save = async () => {
    const hourTargets: Record<string, number> = {};
    for (const [grupo, raw] of Object.entries(draft)) {
      const n = parsed(raw);
      if (n > 0) hourTargets[grupo] = n;
    }
    try {
      await putSettings({ hourTargets });
      setDirty(false);
      setFailed(false);
      toast('Metas de horas salvas');
      for (const key of [queryKeys.hours, queryKeys.settings]) void queryClient.invalidateQueries({ queryKey: key });
    } catch {
      setFailed(true);
    }
  };

  return (
    <form
      aria-labelledby="sec-metas"
      data-settings-section="metas"
      className="glass-surface space-y-5 rounded-[14px] p-6"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-[10px]" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}>
            <Target className="h-4 w-4" />
          </span>
          <div>
            <h2 id="sec-metas" className="text-[18px] font-semibold tracking-[-0.015em]">
              Metas de horas
            </h2>
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              Usadas para calcular seu progresso na tela de Horas.
            </p>
          </div>
        </div>
        <span
          data-goals-total
          className="rounded-[999px] px-3 py-1 text-[12px] font-semibold tabular-nums"
          style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
        >
          Total: {total} h
        </span>
      </div>

      {!hours ? (
        <div aria-busy="true" className="h-16 animate-pulse rounded-[12px]" style={{ backgroundColor: 'var(--surface-2)' }} />
      ) : groups.length === 0 ? (
        <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
          Nenhum grupo de horas no GURI ainda.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {groups.map((grupo, i) => (
            <label
              key={grupo}
              htmlFor={`meta-${i}`}
              className="flex items-center justify-between gap-3 rounded-[12px] p-3.5"
              style={{ backgroundColor: 'var(--surface-2)' }}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <span className="h-2.5 w-2.5 shrink-0 rounded-[999px]" style={{ backgroundColor: GOAL_TONES[i % GOAL_TONES.length] }} />
                <span className="truncate text-[14px] font-medium">{grupo}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                <input
                  id={`meta-${i}`}
                  type="number"
                  min="0"
                  max="999"
                  placeholder="0"
                  data-hour-target={grupo}
                  value={draft[grupo] ?? ''}
                  onChange={(e) => {
                    setDirty(true);
                    setFailed(false);
                    setDraft((d) => ({ ...d, [grupo]: e.target.value }));
                  }}
                  className="goal-input focus-ring h-10 w-[84px] rounded-[10px] px-3 text-right text-[16px] font-semibold tabular-nums sm:h-9 sm:text-[14px]"
                  style={{ backgroundColor: 'var(--surface)', color: 'var(--text)' }}
                />
                <span className="w-4 text-[13px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  h
                </span>
              </span>
            </label>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <p
          role={failed ? 'alert' : 'status'}
          data-goals-status
          className="text-[12px]"
          style={{ color: failed ? 'var(--danger)' : 'var(--text-muted)' }}
        >
          {failed ? 'Não consegui salvar as metas.' : dirty ? 'Você tem alterações não salvas.' : 'Todas as metas estão salvas.'}
        </p>
        <button
          type="submit"
          data-save-hour-targets
          className="focus-ring inline-flex h-10 items-center justify-center gap-2 rounded-[10px] px-5 text-[14px] font-semibold transition-opacity hover:opacity-90"
          style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
        >
          <span>Salvar metas</span>
        </button>
      </div>
    </form>
  );
}

/**
 * Configurações: conta, sincronização, conta Google (change add-google-workspace-integration §12.2), vínculos
 * GURI↔Moodle e metas de horas (design.md §8.5 e §13.4 item 10).
 */
export default function SettingsPage() {
  return (
    <main className="enter-fade mx-auto w-full max-w-[980px] flex-1 space-y-6 px-4 py-4 lg:px-8">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <AccountSection />
        <SyncSection />
      </div>
      <GoogleSection />
      <ServerSection />
      <LinksSection />
      <GoalsSection />
    </main>
  );
}
