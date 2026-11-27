import type { Deadline } from '@faculdoug/core';
import { formatDistanceToNowStrict } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { ArrowRight, Calendar, Clock, ExternalLink, Pin, Sparkles } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { attendanceToneVar, DesignRing } from '@/components/app/DesignRing';
import { SubmissionDialog } from '@/components/app/SubmissionDialog';
import { useCourseNames } from '@/components/app/useNoteActions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/app/design-card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import {
  absencesLine,
  ATTENDANCE_STATUS_LABEL,
  countdownText,
  groupByDay,
  percentLabel,
  shortDateTime,
  timeLabel,
} from '@/lib/format';
import { noteDateLabel } from '@/lib/notes';
import { useDashboard, useSyncStatus } from '@/lib/queries';
import { safeHttpUrl } from '@/lib/url';

// Início portado de docs/designs/inicio/InicioScreen.tsx (design.md §13.4). A moldura fica no AppShell.

/** Relógio que muda a cada minuto, para a contagem regressiva. */
function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

const canSubmit = (d: Deadline) => d.modname === 'assign' && d.cmid !== null && d.submitted !== true;

const submissionTarget = (d: Deadline) => ({
  cmid: d.cmid!,
  taskName: d.name,
  courseName: d.courseName,
  dueText: shortDateTime(new Date(d.dueAt)),
  moodleUrl: d.url,
});

function HomeSkeleton() {
  return (
    <div data-home-loading className="space-y-6">
      <p className="text-[14px] text-[var(--text-muted)]" role="status">
        Buscando seus dados no Moodle…
      </p>
      <Skeleton className="h-44 rounded-[14px] bg-[var(--surface)]" />
      <Skeleton className="h-24 rounded-[14px] bg-[var(--surface)]" />
      <Skeleton className="h-24 rounded-[14px] bg-[var(--surface)]" />
    </div>
  );
}

/** Início (design.md §8.5 e §13.4). */
export default function HomePage() {
  const prefersReducedMotion = useReducedMotion();
  const navigate = useNavigate();
  const now = useMinuteClock();
  const { data: sync } = useSyncStatus();
  const { data, isPending, isError, refetch } = useDashboard();
  const courseNames = useCourseNames();
  const [selectedDay, setSelectedDay] = useState<string>('all');
  const [selectedTask, setSelectedTask] = useState<{ deadline: Deadline; timeInfo: string } | null>(null);
  const [delivering, setDelivering] = useState<Deadline | null>(null);
  // Até existir uma execução do Moodle terminada, a tela mostra o carregamento (§8.5).
  const neverSynced = sync !== undefined && !sync.lastRun.moodle?.finishedAt;

  const pageTransition = prefersReducedMotion
    ? { initial: { opacity: 1, y: 0 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0 } }
    : {
        initial: { opacity: 0, y: 8 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.28, ease: [0.22, 1, 0.36, 1] as const },
      };

  if (isError && !data) {
    return (
      <motion.main {...pageTransition} className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-5 lg:px-8">
        <div data-home-error className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] bg-[var(--surface)] p-5 shadow-xs">
          <p role="alert" className="text-[14px] text-[var(--text)]">
            Não consegui carregar o Início. Tente de novo.
          </p>
          <Button
            type="button"
            onClick={() => void refetch()}
            className="h-10 rounded-[10px] bg-[var(--primary)] px-5 text-[14px] font-medium text-[var(--primary-fg)] hover:opacity-90 focus-visible:ring-[var(--ring)]"
          >
            Tentar de novo
          </Button>
        </div>
      </motion.main>
    );
  }

  if (neverSynced || isPending || !data) {
    return (
      <motion.main {...pageTransition} className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-5 lg:px-8">
        <HomeSkeleton />
      </motion.main>
    );
  }

  const upcomingGroups = groupByDay(data.upcoming, (d) => d.dueAt);
  const visibleGroups = selectedDay === 'all' ? upcomingGroups : upcomingGroups.filter((g) => g.label === selectedDay);
  const priority = data.nextDeadline;
  const priorityHref = priority ? safeHttpUrl(priority.url) : null;

  return (
    <motion.main
      {...pageTransition}
      className="mx-auto grid w-full max-w-[1200px] flex-1 grid-cols-1 gap-6 px-4 py-5 lg:grid-cols-12 lg:px-8"
    >
      {/* CENTER COLUMN (8 cols) */}
      <div className="space-y-6 lg:col-span-8">
        {priority ? (
          <Card
            data-next-deadline={priority.eventId}
            className="border-0 rounded-[14px] shadow-xs"
            style={{ background: 'linear-gradient(135deg, var(--accent) 0%, var(--surface) 72%)' }}
          >
            <CardContent className="flex flex-col justify-between gap-5 p-6">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge
                    variant="secondary"
                    className="rounded-[999px] bg-[var(--surface)] px-3 py-1 text-[12px] font-semibold text-[var(--accent-2)]"
                  >
                    Vence primeiro
                  </Badge>
                  <span className="inline-flex items-center gap-1.5 rounded-[999px] bg-[var(--surface)] px-3 py-1 text-[12px] font-semibold text-[var(--warning)]">
                    <Clock className="h-3.5 w-3.5" />
                    <span data-countdown>{countdownText(new Date(priority.dueAt), now)}</span>
                  </span>
                </div>

                <h2
                  data-next-deadline-name
                  className="text-[24px] font-semibold leading-snug tracking-tight text-[var(--text)]"
                >
                  {priority.name}
                </h2>

                <p className="text-[14px] text-[var(--text-muted)]">{priority.courseName}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {canSubmit(priority) ? (
                  <Button
                    type="button"
                    data-submission-open={priority.cmid}
                    onClick={() => {
                      setDelivering(priority);
                      toast.success('Fluxo de entrega aberto para a tarefa.');
                    }}
                    className="h-10 rounded-[10px] bg-[var(--primary)] px-5 text-[14px] font-medium text-[var(--primary-fg)] hover:opacity-90 focus-visible:ring-[var(--ring)]"
                  >
                    Entregar
                  </Button>
                ) : null}

                <Button
                  asChild
                  variant="ghost"
                  className="h-10 rounded-[10px] bg-[var(--surface)] px-4 text-[14px] font-medium text-[var(--text)] hover:bg-[var(--surface-2)] focus-visible:ring-[var(--ring)]"
                >
                  <Link to={`/app/cadeiras/m${priority.courseId}`}>
                    <span>Ver detalhes</span>
                    <ArrowRight className="ml-1.5 h-4 w-4" />
                  </Link>
                </Button>

                {priorityHref ? (
                  <Button
                    asChild
                    variant="ghost"
                    className="h-10 rounded-[10px] bg-[var(--surface)] px-4 text-[14px] font-medium text-[var(--text)] hover:bg-[var(--surface-2)] focus-visible:ring-[var(--ring)]"
                  >
                    <a href={priorityHref} target="_blank" rel="noopener noreferrer">
                      <span>Abrir no Moodle</span>
                      <ExternalLink className="ml-1.5 h-4 w-4" />
                    </a>
                  </Button>
                ) : null}
              </div>
            </CardContent>
          </Card>
        ) : null}

        {data.attendance.length > 0 ? (
          <section aria-labelledby="freq-title" className="space-y-3" data-attendance>
            <div>
              <h2 id="freq-title" className="text-[16px] font-semibold text-[var(--text)]">
                Frequência
              </h2>
              <p className="text-[12px] text-[var(--text-muted)]">Frequência até agora, pelo diário do GURI.</p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {data.attendance.map((item, idx) => {
                const toneVar = attendanceToneVar(item.status);
                return (
                  <motion.div
                    key={item.guriPlanoId}
                    data-attendance-card={item.guriPlanoId}
                    data-attendance-status={item.status}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: prefersReducedMotion ? 0 : 0.24, delay: prefersReducedMotion ? 0 : idx * 0.05 }}
                  >
                    <Card className="h-full border-0 rounded-[14px] bg-[var(--surface)] shadow-xs">
                      <CardContent className="flex h-full flex-col justify-between gap-4 p-5">
                        <div className="flex items-center justify-between gap-2">
                          <DesignRing
                            percentage={item.frequencia ?? 0}
                            label={item.frequencia === null ? '' : percentLabel(item.frequencia)}
                            toneVar={toneVar}
                            ringValue={item.frequencia === null ? 'none' : String(item.frequencia)}
                          />
                          <span className="rounded-[999px] bg-[var(--surface-2)] px-2.5 py-1 text-[12px] font-semibold text-[var(--text)]">
                            {ATTENDANCE_STATUS_LABEL[item.status]}
                          </span>
                        </div>
                        <div className="space-y-1">
                          <p className="line-clamp-2 text-[14px] font-semibold leading-snug text-[var(--text)]">
                            {item.courseName}
                          </p>
                          <p className="text-[12px] text-[var(--text-muted)]" data-attendance-line>
                            {item.frequencia === null ? 'Sem aulas lançadas' : absencesLine(item.faltas, item.aulasLancadas)}
                          </p>
                        </div>
                      </CardContent>
                    </Card>
                  </motion.div>
                );
              })}
            </div>
          </section>
        ) : null}

        <Card className="border-0 rounded-[14px] bg-[var(--surface)] shadow-xs" data-recent>
          <CardHeader className="pb-3 pt-5 px-5">
            <CardTitle className="text-[16px] font-semibold text-[var(--text)]">Novidades</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 px-5 pb-5">
            {data.recent.length === 0 ? (
              <p className="text-[14px] text-[var(--text-muted)]">Nenhuma novidade por enquanto.</p>
            ) : (
              data.recent.map((item) => (
                <div
                  key={item.id}
                  data-recent-item={item.id}
                  className="flex items-start gap-3.5 rounded-[14px] bg-[var(--surface-2)] p-3.5"
                >
                  <span
                    aria-hidden="true"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--accent)] text-[var(--accent-2)]"
                  >
                    <Sparkles className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-[14px] font-medium leading-snug text-[var(--text)]">{item.title}</p>
                    <p className="text-[12px] text-[var(--text-muted)]">
                      {item.body ? `${item.body} · ` : ''}há {formatDistanceToNowStrict(new Date(item.createdAt), { locale: ptBR })}
                    </p>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* RIGHT RAIL (4 cols): Próximos 14 dias + Anotações fixadas */}
      <div className="space-y-6 lg:col-span-4">
        <Card className="border-0 rounded-[14px] bg-[var(--surface)] shadow-xs" data-upcoming>
          <CardHeader className="pb-3 pt-5 px-5">
            <CardTitle className="text-[16px] font-semibold text-[var(--text)]">Próximos 14 dias</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 px-5 pb-5">
            {upcomingGroups.length === 0 ? (
              <p className="text-[14px] text-[var(--text-muted)]">Nada vencendo nos próximos 14 dias.</p>
            ) : (
              <>
                <div role="tablist" aria-label="Filtrar por data" className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={selectedDay === 'all'}
                    onClick={() => setSelectedDay('all')}
                    className={`rounded-[10px] px-3 py-1.5 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                      selectedDay === 'all'
                        ? 'bg-[var(--accent)] text-[var(--accent-2)]'
                        : 'bg-[var(--surface-2)] text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    Todos
                  </button>
                  {upcomingGroups.map((g) => {
                    const active = selectedDay === g.label;
                    return (
                      <button
                        key={g.key}
                        type="button"
                        role="tab"
                        data-day-chip={g.key}
                        aria-selected={active}
                        onClick={() => setSelectedDay(g.label)}
                        className={`rounded-[10px] px-3 py-1.5 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                          active
                            ? 'bg-[var(--accent)] text-[var(--accent-2)]'
                            : 'bg-[var(--surface-2)] text-[var(--text-muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {g.label}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-2.5">
                  {visibleGroups.map((group) =>
                    group.items.map((item) => (
                      <button
                        key={item.eventId}
                        type="button"
                        data-upcoming-item={item.eventId}
                        onClick={() =>
                          setSelectedTask({ deadline: item, timeInfo: `${group.label} às ${timeLabel(new Date(item.dueAt))}` })
                        }
                        className="flex w-full items-start gap-3 rounded-[14px] bg-[var(--surface-2)] p-3.5 text-left transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                      >
                        <span
                          aria-hidden="true"
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--accent)] text-[var(--accent-2)]"
                        >
                          <Calendar className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="line-clamp-2 text-[14px] font-medium leading-snug text-[var(--text)]">{item.name}</p>
                          <p className="truncate text-[12px] text-[var(--text-muted)]">{item.courseName}</p>
                          <p className="text-[12px] font-semibold text-[var(--accent-2)]">
                            {group.label} · {timeLabel(new Date(item.dueAt))}
                          </p>
                        </div>
                      </button>
                    )),
                  )}
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {data.pinnedNotes.length > 0 ? (
          <Card className="border-0 rounded-[14px] bg-[var(--surface)] shadow-xs" data-pinned-notes>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3 pt-5 px-5">
              <CardTitle className="text-[16px] font-semibold text-[var(--text)]">Anotações fixadas</CardTitle>
              <button
                type="button"
                onClick={() => void navigate('/app/anotacoes')}
                className="rounded-[10px] px-2 py-1 text-[12px] font-medium text-[var(--accent-2)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
              >
                Abrir o mural
              </button>
            </CardHeader>
            <CardContent className="space-y-2.5 px-5 pb-5">
              {data.pinnedNotes.slice(0, 3).map((note) => {
                const courseLabel = note.courseId !== null ? courseNames.get(note.courseId) : undefined;
                return (
                  <button
                    key={note.id}
                    type="button"
                    data-pinned-note={note.id}
                    onClick={() => void navigate('/app/anotacoes')}
                    className="block w-full rounded-[14px] bg-[var(--accent)] p-4 text-left transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                  >
                    <div className="mb-2 flex flex-wrap items-center gap-1.5">
                      <Pin className="h-3.5 w-3.5 shrink-0 text-[var(--accent-2)]" />
                      {courseLabel ? (
                        <span className="max-w-[140px] truncate rounded-[999px] bg-[var(--surface)] px-2.5 py-0.5 text-[12px] font-medium text-[var(--text)]">
                          {courseLabel}
                        </span>
                      ) : null}
                      {note.dueDate ? (
                        <span className="rounded-[999px] bg-[var(--surface)] px-2.5 py-0.5 text-[12px] font-medium tabular-nums text-[var(--text-muted)]">
                          {noteDateLabel(note.dueDate)}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-[14px] leading-relaxed text-[var(--text)]">{note.text}</p>
                  </button>
                );
              })}
            </CardContent>
          </Card>
        ) : null}
      </div>

      {/* Task Details Dialog */}
      <Dialog
        open={Boolean(selectedTask)}
        onOpenChange={(open) => {
          if (!open) setSelectedTask(null);
        }}
      >
        <DialogContent className="rounded-[14px] border-0 bg-[var(--surface)] text-[var(--text)] shadow-xl">
          <DialogHeader>
            <DialogTitle className="text-[18px] font-semibold text-[var(--text)]">{selectedTask?.deadline.name}</DialogTitle>
            <DialogDescription className="text-[14px] text-[var(--text-muted)]">
              {selectedTask?.deadline.courseName} · {selectedTask?.timeInfo}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setSelectedTask(null)}
              className="rounded-[10px] bg-[var(--surface-2)] text-[var(--text)]"
            >
              Fechar
            </Button>
            {selectedTask && canSubmit(selectedTask.deadline) ? (
              <Button
                type="button"
                onClick={() => {
                  setDelivering(selectedTask.deadline);
                  setSelectedTask(null);
                  toast.success('Entrega aberta.');
                }}
                className="rounded-[10px] bg-[var(--primary)] text-[var(--primary-fg)]"
              >
                Entregar
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {delivering && delivering.cmid !== null ? (
        <SubmissionDialog target={submissionTarget(delivering)} onClose={() => setDelivering(null)} />
      ) : null}
    </motion.main>
  );
}
