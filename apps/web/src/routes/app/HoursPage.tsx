import { ArrowUpRight, Award, CheckCircle2, Hourglass, XCircle } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/app/design-card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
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

// Horas portado de docs/designs/horas/HorasScreen.tsx com as adaptações de design.md §13.4 item 1 ("Horas").
// A moldura fica no AppShell.

export const GURI_HOURS_URL = 'https://guri.unipampa.edu.br/pta/aproveitamento';

function getToneVar(tone: HourTone): string {
  if (tone === 'success') return 'var(--success)';
  if (tone === 'primary') return 'var(--primary)';
  if (tone === 'accent2') return 'var(--accent-2)';
  if (tone === 'warning') return 'var(--warning)';
  return 'var(--text-muted)';
}

/**
 * Cor do texto de percentual sobre `--surface-2` (correções de contraste de §13.4 item 2): status vira `--text`;
 * `--primary` vira `--accent-2` no escuro.
 */
function chipTextClass(tone: HourTone): string {
  if (tone === 'success' || tone === 'warning') return 'text-[var(--text)]';
  if (tone === 'primary') return 'text-[var(--primary)] dark:text-[var(--accent-2)]';
  if (tone === 'accent2') return 'text-[var(--accent-2)]';
  return 'text-[var(--text-muted)]';
}

function getStatusTone(status: string): string {
  const kind = statusKind(status);
  if (kind === 'Deferido') return 'var(--success)';
  if (kind === 'Em análise') return 'var(--warning)';
  return 'var(--danger)';
}

function getStatusIcon(status: string) {
  const kind = statusKind(status);
  if (kind === 'Deferido') return CheckCircle2;
  if (kind === 'Em análise') return Hourglass;
  return XCircle;
}

/** Horas ACG/ACEE (design.md §8.5 e §13.4). */
export default function HoursPage() {
  const prefersReducedMotion = useReducedMotion();
  const { data } = useHours();
  const [selectedRequest, setSelectedRequest] = useState<HourRequestItem | null>(null);

  const categories = data ? mapHourCategories(data) : [];
  const requests = data ? mapHourRequests(data) : [];
  const { totalApproved, totalGoal, overallPct } = summarizeHours(categories);

  return (
    <motion.main
      initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: prefersReducedMotion ? 0 : 0.28 }}
      className="mx-auto w-full max-w-[1200px] flex-1 space-y-6 px-4 py-4 lg:px-8"
    >
      {/* Hero Summary Bento Banner */}
      <Card
        className="border-0 rounded-[14px] shadow-xs"
        style={{ background: 'linear-gradient(135deg, var(--accent) 0%, var(--surface) 74%)' }}
      >
        <CardContent className="flex flex-col justify-between gap-6 p-6 md:flex-row md:items-center">
          <div className="space-y-3">
            <p className="text-[13px] text-[var(--text-muted)]">
              Horas complementares lidas do GURI. As metas ficam em Configurações.
            </p>
            {data ? (
              <>
                <div className="flex flex-wrap items-baseline gap-3" data-hours-total>
                  <span className="text-[44px] font-semibold leading-none tracking-tight tabular-nums text-[var(--text)]">
                    {totalApproved} h
                  </span>
                  <span className="text-[16px] font-medium text-[var(--text-muted)]">
                    {totalGoal === null ? 'aprovadas' : `aprovadas de ${totalGoal} h (${overallPct}%)`}
                  </span>
                </div>

                {totalGoal !== null ? (
                  /* Multi-category stacked progress bar */
                  <div
                    className="flex h-2.5 w-full max-w-md overflow-hidden rounded-[999px] bg-[var(--surface-2)]"
                    role="progressbar"
                    aria-label="Horas aprovadas em relação às metas"
                    aria-valuenow={overallPct ?? 0}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    {categories
                      .filter((cat) => cat.goalHours !== undefined)
                      .map((cat) => {
                        const widthPct = (cat.approvedHours / totalGoal) * 100;
                        if (widthPct <= 0) return null;
                        return (
                          <div
                            key={cat.id}
                            style={{ width: `${widthPct}%`, backgroundColor: getToneVar(cat.tone) }}
                            title={`${cat.shortLabel}: ${cat.approvedHours} h`}
                          />
                        );
                      })}
                  </div>
                ) : null}
              </>
            ) : (
              <Skeleton className="h-11 w-48 rounded-[10px] bg-[var(--surface-2)]" />
            )}
          </div>

          <Button
            asChild
            className="h-11 shrink-0 rounded-[10px] bg-[var(--primary)] px-5 text-[14px] font-semibold text-[var(--primary-fg)] hover:opacity-90 focus-visible:ring-[var(--ring)]"
          >
            <a href={GURI_HOURS_URL} target="_blank" rel="noopener noreferrer" data-guri-hours-link>
              <span>Lançar horas no GURI</span>
              <ArrowUpRight className="ml-1.5 h-4 w-4" />
            </a>
          </Button>
        </CardContent>
      </Card>

      {/* Separated Category Cards */}
      <section aria-label="Categorias de horas" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {categories.map((cat, idx) => {
          const toneVar = getToneVar(cat.tone);
          const pct = categoryPct(cat);
          return (
            <motion.div
              key={cat.id}
              data-hour-group={cat.id}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.24, delay: prefersReducedMotion ? 0 : idx * 0.04 }}
              className="group flex flex-col justify-between gap-4 rounded-[14px] bg-[var(--surface)] p-5 text-left shadow-xs transition-all hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  aria-hidden="true"
                  className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-[var(--surface-2)] transition-transform group-hover:scale-105"
                  style={{ color: toneVar }}
                >
                  <Award className="h-5 w-5" />
                </span>
                {pct !== null ? (
                  <span
                    className={`rounded-[999px] bg-[var(--surface-2)] px-2.5 py-0.5 text-[12px] font-semibold tabular-nums ${chipTextClass(cat.tone)}`}
                  >
                    {pct}%
                  </span>
                ) : null}
              </div>

              <div className="space-y-1">
                <p className="text-[14px] font-semibold text-[var(--text)]">{cat.shortLabel}</p>
                <p className="text-[24px] font-semibold leading-none tabular-nums text-[var(--text)]" data-hour-approved>
                  {cat.approvedHours} h
                </p>
                <p className="text-[12px] text-[var(--text-muted)]" data-hour-requested>
                  {cat.requestedHours} h solicitadas{cat.goalHours !== undefined ? ` · meta ${cat.goalHours} h` : ''}
                </p>
              </div>

              {pct !== null ? (
                <div className="h-1.5 w-full overflow-hidden rounded-[999px] bg-[var(--surface-2)]">
                  <div
                    className="h-full rounded-[999px]"
                    data-hour-progress={pct}
                    style={{ width: `${pct}%`, backgroundColor: toneVar }}
                  />
                </div>
              ) : null}
            </motion.div>
          );
        })}
      </section>

      {/* Solicitações */}
      <section aria-labelledby="solicitacoes-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="solicitacoes-heading" className="text-[18px] font-semibold text-[var(--text)]">
            Solicitações
          </h2>
        </div>

        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.2 }}
          className="space-y-2.5"
        >
          {requests.length === 0 ? (
            <div className="rounded-[14px] bg-[var(--surface)] p-8 text-center text-[14px] text-[var(--text-muted)]">
              Nenhuma solicitação registrada.
            </div>
          ) : (
            requests.map((req) => {
              const StatusIcon = getStatusIcon(req.status);
              const statusTone = getStatusTone(req.status);
              return (
                <button
                  key={req.code}
                  type="button"
                  data-hour-request={req.code}
                  onClick={() => setSelectedRequest(req)}
                  className="flex w-full flex-col justify-between gap-3 rounded-[14px] bg-[var(--surface)] p-4 text-left shadow-xs transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] sm:flex-row sm:items-center"
                >
                  <div className="flex min-w-0 items-start gap-3.5">
                    <span
                      data-request-code
                      className="shrink-0 rounded-[10px] bg-[var(--surface-2)] px-2.5 py-1.5 text-[12px] font-semibold tabular-nums text-[var(--text-muted)]"
                    >
                      #{req.code}
                    </span>
                    <div className="min-w-0 space-y-0.5">
                      <p data-request-title className="truncate text-[14px] font-semibold text-[var(--text)]">
                        {req.title}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    <Badge
                      variant="secondary"
                      data-request-hours
                      className="rounded-[999px] bg-[var(--surface-2)] px-3 py-1 text-[12px] font-semibold tabular-nums text-[var(--text)]"
                    >
                      {req.approvedHours} h / {req.requestedHours} h
                    </Badge>
                    <span
                      data-request-status
                      className="inline-flex items-center gap-1 rounded-[999px] bg-[var(--surface-2)] px-3 py-1 text-[12px] font-semibold text-[var(--text)]"
                    >
                      <StatusIcon className="h-3.5 w-3.5" style={{ color: statusTone }} />
                      <span>{req.status}</span>
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </motion.div>
      </section>

      <Dialog
        open={Boolean(selectedRequest)}
        onOpenChange={(open) => {
          if (!open) setSelectedRequest(null);
        }}
      >
        <DialogContent className="rounded-[14px] border-0 bg-[var(--surface)] text-[var(--text)] shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-[18px] font-semibold text-[var(--text)]">{selectedRequest?.title}</DialogTitle>
            <DialogDescription className="text-[14px] text-[var(--text-muted)]">Código #{selectedRequest?.code}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-3 gap-3 py-2">
            <div className="rounded-[10px] bg-[var(--surface-2)] p-3">
              <p className="text-[12px] text-[var(--text-muted)]">Carga</p>
              <p className="text-[16px] font-semibold tabular-nums">{selectedRequest?.requestedHours} h</p>
            </div>
            <div className="rounded-[10px] bg-[var(--surface-2)] p-3">
              <p className="text-[12px] text-[var(--text-muted)]">Aprovada</p>
              <p className="text-[16px] font-semibold tabular-nums">{selectedRequest?.approvedHours} h</p>
            </div>
            <div className="rounded-[10px] bg-[var(--surface-2)] p-3">
              <p className="text-[12px] text-[var(--text-muted)]">Status</p>
              <p className="text-[14px] font-semibold text-[var(--text)]">{selectedRequest?.status}</p>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setSelectedRequest(null)}
              className="rounded-[10px] bg-[var(--surface-2)] text-[var(--text)]"
            >
              Fechar
            </Button>
            <Button asChild className="rounded-[10px] bg-[var(--primary)] text-[var(--primary-fg)]">
              <a href={GURI_HOURS_URL} target="_blank" rel="noopener noreferrer" onClick={() => setSelectedRequest(null)}>
                Abrir no GURI
              </a>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.main>
  );
}
