import { ArrowUpRight, Award, CheckCircle2, Hourglass, X, XCircle } from 'lucide-react';
import { useState } from 'react';
import { usePauseCloud } from '@/components/app/CloudBackdrop';
import { HtmlDialog, HtmlDialogClose, HtmlDialogDescription, HtmlDialogTitle } from '@/components/app/HtmlDialog';
import {
  categoryPct,
  mapHourCategories,
  mapHourRequests,
  statusKind,
  summarizeHours,
  type HourRequestItem,
  type HourTone,
} from '@/lib/hours';
import { useHours } from '@/lib/queries';

// Horas copiado de docs/designs/horas/horas.html (design.md §13.4, emenda F5.6), com as adaptações de §13.4
// item 1 ("Horas"): ícone sempre Award, cards sem seleção, sem os chips de filtro e sem categoria e semestre por
// solicitação. A moldura fica no AppShell.

export const GURI_HOURS_URL = 'https://guri.unipampa.edu.br/pta/aproveitamento';

function toneVar(tone: HourTone): string {
  if (tone === 'success') return 'var(--success)';
  if (tone === 'primary') return 'var(--primary)';
  if (tone === 'accent2') return 'var(--accent-2)';
  if (tone === 'warning') return 'var(--warning)';
  return 'var(--text-muted)';
}

function statusTone(status: string): string {
  const kind = statusKind(status);
  if (kind === 'Deferido') return 'var(--success)';
  if (kind === 'Em análise') return 'var(--warning)';
  return 'var(--danger)';
}

function statusIcon(status: string) {
  const kind = statusKind(status);
  if (kind === 'Deferido') return CheckCircle2;
  if (kind === 'Em análise') return Hourglass;
  return XCircle;
}

/** Horas ACG/ACEE (design.md §8.5 e §13.4). */
export default function HoursPage() {
  const { data } = useHours();
  const [selected, setSelected] = useState<HourRequestItem | null>(null);
  usePauseCloud(selected !== null);

  const categories = data ? mapHourCategories(data) : [];
  const requests = data ? mapHourRequests(data) : [];
  const { totalApproved, totalGoal, overallPct } = summarizeHours(categories);

  return (
    <main className="enter-fade mx-auto w-full max-w-[1200px] flex-1 space-y-6 px-4 py-4 lg:px-8">
      <section
        className="rounded-[18px] p-6 flex flex-col justify-between gap-6 md:flex-row md:items-center"
        style={{ background: 'var(--hero-tint)', boxShadow: 'var(--glass-card-shadow)' }}
      >
        <div className="space-y-3 flex-1">
          <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
            Horas complementares lidas do GURI. As metas ficam em Configurações.
          </p>
          {data ? (
            <>
              <div className="flex flex-wrap items-baseline gap-3" data-hours-total>
                <span
                  className="text-[40px] sm:text-[48px] font-bold leading-none tracking-tight tabular-nums"
                  style={{ color: 'var(--text)' }}
                >
                  {totalApproved} h
                </span>
                <span className="text-[15px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  {totalGoal === null ? 'aprovadas' : `aprovadas de ${totalGoal} h · ${overallPct}% concluído`}
                </span>
              </div>
              {totalGoal !== null ? (
                <div
                  id="stacked-bar"
                  className="flex h-2.5 w-full max-w-lg overflow-hidden rounded-[999px]"
                  style={{ backgroundColor: 'var(--surface-2)' }}
                >
                  {categories
                    .filter((cat) => cat.goalHours !== undefined && cat.approvedHours > 0)
                    .map((cat) => (
                      <div
                        key={cat.id}
                        style={{ width: `${(cat.approvedHours / totalGoal) * 100}%`, backgroundColor: toneVar(cat.tone) }}
                        title={`${cat.name}: ${cat.approvedHours} h`}
                      />
                    ))}
                </div>
              ) : null}
            </>
          ) : (
            <div aria-busy="true" className="h-12 w-48 animate-pulse rounded-[12px]" style={{ backgroundColor: 'var(--surface-2)' }} />
          )}
        </div>

        <a
          href={GURI_HOURS_URL}
          target="_blank"
          rel="noopener noreferrer"
          data-guri-hours-link
          className="primary-cta focus-ring inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-[12px] px-5 text-[14px] font-semibold"
        >
          <span>Lançar horas no GURI</span>
          <ArrowUpRight className="h-4 w-4" />
        </a>
      </section>

      <section aria-label="Categorias de horas">
        <div id="categories-grid" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {categories.map((cat) => {
            const tone = toneVar(cat.tone);
            const pct = categoryPct(cat);
            return (
              <div key={cat.id} data-hour-group={cat.id} className="cat-card glass-surface flex flex-col justify-between gap-4 rounded-[14px] p-5 text-left">
                <div className="flex w-full items-center justify-between gap-2">
                  <span
                    className="cat-icon flex h-10 w-10 items-center justify-center rounded-[10px]"
                    style={{ backgroundColor: 'var(--surface-2)', color: tone }}
                  >
                    <Award className="h-5 w-5" />
                  </span>
                  {pct !== null ? (
                    <span
                      className="rounded-[999px] px-2.5 py-0.5 text-[12px] font-semibold tabular-nums"
                      style={{ backgroundColor: 'var(--surface-2)', color: tone }}
                    >
                      {pct}%
                    </span>
                  ) : null}
                </div>
                <div className="space-y-1">
                  <p className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
                    {cat.name}
                  </p>
                  <p className="text-[24px] font-bold leading-none tabular-nums" style={{ color: 'var(--text)' }} data-hour-approved>
                    {cat.approvedHours} h
                  </p>
                  <p className="text-[12px]" style={{ color: 'var(--text-muted)' }} data-hour-requested>
                    {cat.requestedHours} h solicitadas{cat.goalHours !== undefined ? ` · meta ${cat.goalHours} h` : ''}
                  </p>
                </div>
                {pct !== null ? (
                  <div className="h-1.5 w-full overflow-hidden rounded-[999px]" style={{ backgroundColor: 'var(--surface-2)' }}>
                    <div className="h-full rounded-[999px]" data-hour-progress={pct} style={{ width: `${pct}%`, backgroundColor: tone }} />
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[18px] font-semibold" style={{ color: 'var(--text)' }}>
            Solicitações
          </h2>
        </div>
        <div id="requests-list" className="space-y-2.5">
          {data && requests.length === 0 ? (
            <div className="glass-surface rounded-[14px] p-8 text-center text-[14px]" style={{ color: 'var(--text-muted)' }}>
              Nenhuma solicitação registrada.
            </div>
          ) : (
            requests.map((r) => {
              const StatusIcon = statusIcon(r.status);
              return (
                <button
                  key={r.code}
                  type="button"
                  data-hour-request={r.code}
                  onClick={() => setSelected(r)}
                  className="cat-card glass-surface focus-ring flex w-full flex-col justify-between gap-3 rounded-[14px] p-4 text-left sm:flex-row sm:items-center"
                >
                  <div className="flex min-w-0 items-start gap-3.5">
                    <span
                      data-request-code
                      className="shrink-0 rounded-[10px] px-2.5 py-1.5 text-[12px] font-semibold tabular-nums"
                      style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }}
                    >
                      #{r.code}
                    </span>
                    <div className="min-w-0 space-y-0.5">
                      <p data-request-title className="truncate text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
                        {r.title}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    <span
                      data-request-hours
                      className="rounded-[999px] px-3 py-1 text-[12px] font-semibold tabular-nums"
                      style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
                    >
                      {r.approvedHours} h / {r.requestedHours} h
                    </span>
                    <span
                      data-request-status
                      className="inline-flex items-center gap-1 rounded-[999px] px-3 py-1 text-[12px] font-semibold"
                      style={{ backgroundColor: 'var(--surface-2)', color: statusTone(r.status) }}
                    >
                      <StatusIcon className="h-3.5 w-3.5" />
                      <span>{r.status}</span>
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      <HtmlDialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        backdropClassName="popup-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
        panelClassName="popup-card relative w-full max-w-md rounded-[20px] p-6 space-y-5"
        panelStyle={{ color: 'var(--text)' }}
        contentProps={{ 'data-request-dialog': selected?.code ?? '' }}
      >
        <HtmlDialogClose
          aria-label="Fechar detalhes"
          className="focus-ring cursor-pointer absolute right-5 top-5 z-30 flex h-9 w-9 items-center justify-center rounded-[999px]"
          style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
        >
          <X className="h-4 w-4" />
        </HtmlDialogClose>
        <div className="pr-10 space-y-1">
          <span
            className="inline-block rounded-[999px] px-2.5 py-0.5 text-[12px] font-semibold tabular-nums"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
          >
            #{selected?.code}
          </span>
          <HtmlDialogTitle className="text-[19px] font-semibold leading-snug">{selected?.title}</HtmlDialogTitle>
          <HtmlDialogDescription className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
            Código #{selected?.code}
          </HtmlDialogDescription>
        </div>
        <div className="grid grid-cols-3 gap-2.5">
          <div className="rounded-[12px] p-3" style={{ backgroundColor: 'var(--surface-2)' }}>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Carga
            </p>
            <p className="text-[16px] font-semibold tabular-nums">{selected?.requestedHours} h</p>
          </div>
          <div className="rounded-[12px] p-3" style={{ backgroundColor: 'var(--surface-2)' }}>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Aprovada
            </p>
            <p className="text-[16px] font-semibold tabular-nums">{selected?.approvedHours} h</p>
          </div>
          <div className="rounded-[12px] p-3" style={{ backgroundColor: 'var(--surface-2)' }}>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Status
            </p>
            <p className="text-[14px] font-semibold" style={{ color: selected ? statusTone(selected.status) : undefined }}>
              {selected?.status}
            </p>
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <a
            href={GURI_HOURS_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setSelected(null)}
            className="primary-cta focus-ring inline-flex h-10 items-center gap-1.5 rounded-[10px] px-4 text-[13px] font-semibold"
          >
            <span>Abrir no GURI</span>
            <ArrowUpRight className="h-4 w-4" />
          </a>
        </div>
      </HtmlDialog>
    </main>
  );
}
