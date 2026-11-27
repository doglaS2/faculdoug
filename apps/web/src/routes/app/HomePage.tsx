import type { Deadline } from '@faculdoug/core';
import { formatDistanceToNowStrict } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { ArrowRight, Calendar, Clock, ExternalLink, Pin, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { attendanceTintVar, attendanceToneVar, DesignRing } from '@/components/app/DesignRing';
import { HtmlDialog, HtmlDialogDescription, HtmlDialogTitle } from '@/components/app/HtmlDialog';
import { SubmissionDialog } from '@/components/app/SubmissionDialog';
import { useCourseNames } from '@/components/app/useNoteActions';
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

// Início copiado de docs/designs/inicio/inicio.html (design.md §13.4, emenda F5.6), com os dados da API.
// A moldura (sidebar, topbar com a saudação, barra inferior e o canvas de nuvens) fica no AppShell.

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

const MAIN_CLASS = 'main-grid-12 enter-fade mx-auto grid w-full max-w-[1200px] flex-1 grid-cols-1 gap-6 px-4 py-5 lg:grid-cols-12 lg:px-8';

/** Início (design.md §8.5 e §13.4). */
export default function HomePage() {
  const navigate = useNavigate();
  const now = useMinuteClock();
  const { data: sync } = useSyncStatus();
  const { data, isPending, isError, refetch } = useDashboard();
  const courseNames = useCourseNames();
  const [selectedDay, setSelectedDay] = useState<string>('all');
  const [details, setDetails] = useState<{ deadline: Deadline; desc: string } | null>(null);
  const [delivering, setDelivering] = useState<Deadline | null>(null);
  // Até existir uma execução do Moodle terminada, a tela mostra o carregamento (§8.5).
  const neverSynced = sync !== undefined && !sync.lastRun.moodle?.finishedAt;

  // Estados que o .html não desenha (§13.4 item 6), com a superfície dos cards vizinhos.
  if (isError && !data) {
    return (
      <main className={MAIN_CLASS}>
        <section
          data-home-error
          className="glass-surface main-span flex flex-wrap items-center justify-between gap-3 rounded-[14px] p-5 lg:col-span-8"
        >
          <p role="alert" className="text-[14px]" style={{ color: 'var(--text)' }}>
            Não consegui carregar o Início. Tente de novo.
          </p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="glass-btn-primary focus-ring inline-flex h-10 items-center justify-center rounded-[10px] px-5 text-[14px] font-medium"
          >
            Tentar de novo
          </button>
        </section>
      </main>
    );
  }

  if (neverSynced || isPending || !data) {
    return (
      <main className={MAIN_CLASS}>
        <div data-home-loading className="main-span space-y-6 lg:col-span-8">
          <p className="text-[14px]" style={{ color: 'var(--text-muted)' }} role="status">
            Buscando seus dados no Moodle…
          </p>
          <div className="glass-surface h-44 animate-pulse rounded-[14px]" />
          <div className="glass-surface h-24 animate-pulse rounded-[14px]" />
          <div className="glass-surface h-24 animate-pulse rounded-[14px]" />
        </div>
      </main>
    );
  }

  const upcomingGroups = groupByDay(data.upcoming, (d) => d.dueAt);
  const visibleGroups = selectedDay === 'all' ? upcomingGroups : upcomingGroups.filter((g) => g.label === selectedDay);
  const priority = data.nextDeadline;
  const priorityHref = priority ? safeHttpUrl(priority.url) : null;

  return (
    <main className={MAIN_CLASS}>
      {/* CENTER COLUMN (8 cols) */}
      <div className="main-span space-y-6 lg:col-span-8">
        {priority ? (
          <section
            data-next-deadline={priority.eventId}
            className="rounded-[14px] p-6 space-y-5"
            style={{ background: 'var(--hero-tint)', boxShadow: 'var(--glass-card-shadow)' }}
          >
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className="rounded-[999px] px-3 py-1 text-[12px] font-semibold"
                  style={{ backgroundColor: 'var(--surface)', color: 'var(--accent-2)' }}
                >
                  Vence primeiro
                </span>
                <span
                  className="inline-flex items-center gap-1.5 rounded-[999px] px-3 py-1 text-[12px] font-semibold"
                  style={{ backgroundColor: 'var(--surface)', color: 'var(--warning)' }}
                >
                  <Clock className="h-3.5 w-3.5" />
                  <span data-countdown>{countdownText(new Date(priority.dueAt), now)}</span>
                </span>
              </div>

              <h2
                data-next-deadline-name
                className="text-[20px] sm:text-[24px] font-semibold leading-snug tracking-tight"
                style={{ color: 'var(--text)' }}
              >
                {priority.name}
              </h2>

              <p className="text-[14px]" style={{ color: 'var(--text-muted)' }}>
                {priority.courseName}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {canSubmit(priority) ? (
                <button
                  type="button"
                  data-submission-open={priority.cmid}
                  onClick={() => {
                    setDelivering(priority);
                    toast('Fluxo de entrega aberto para a tarefa.');
                  }}
                  className="glass-btn-primary focus-ring inline-flex h-10 items-center justify-center rounded-[10px] px-5 text-[14px] font-medium"
                >
                  Entregar
                </button>
              ) : null}
              {/* §8.5: "Ver detalhes" leva ao detalhe da cadeira (no .html, abre o pop-up). */}
              <Link
                to={`/app/cadeiras/m${priority.courseId}`}
                className="glass-btn focus-ring inline-flex h-10 items-center justify-center gap-1.5 rounded-[10px] px-4 text-[14px] font-medium"
                style={{ color: 'var(--text)' }}
              >
                <span>Ver detalhes</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              {priorityHref ? (
                <a
                  href={priorityHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="glass-btn focus-ring inline-flex h-10 items-center justify-center gap-1.5 rounded-[10px] px-4 text-[14px] font-medium"
                  style={{ color: 'var(--text)' }}
                >
                  <span>Abrir no Moodle</span>
                  <ExternalLink className="h-4 w-4" />
                </a>
              ) : null}
            </div>
          </section>
        ) : null}

        {data.attendance.length > 0 ? (
          <section className="space-y-3" data-attendance>
            <div>
              <h2 className="text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
                Frequência
              </h2>
              <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                Frequência até agora, pelo diário do GURI.
              </p>
            </div>
            <div className="freq-grid-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
              {data.attendance.map((item) => {
                const tone = attendanceToneVar(item.status);
                return (
                  <article
                    key={item.guriPlanoId}
                    data-attendance-card={item.guriPlanoId}
                    data-attendance-status={item.status}
                    className="rounded-[14px] p-5 flex flex-col justify-between gap-4"
                    style={{ background: attendanceTintVar(item.status), boxShadow: 'var(--glass-card-shadow)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <DesignRing
                        percentage={item.frequencia ?? 0}
                        label={item.frequencia === null ? '' : percentLabel(item.frequencia)}
                        toneVar={tone}
                        ringValue={item.frequencia === null ? 'none' : String(item.frequencia)}
                      />
                      <span
                        className="rounded-[999px] px-2.5 py-1 text-[12px] font-semibold"
                        style={{ backgroundColor: 'var(--surface)', color: tone }}
                      >
                        {ATTENDANCE_STATUS_LABEL[item.status]}
                      </span>
                    </div>
                    <div className="space-y-1">
                      <p className="line-clamp-2 text-[14px] font-semibold leading-snug" style={{ color: 'var(--text)' }}>
                        {item.courseName}
                      </p>
                      <p className="text-[12px]" style={{ color: 'var(--text-muted)' }} data-attendance-line>
                        {item.frequencia === null ? 'Sem aulas lançadas' : absencesLine(item.faltas, item.aulasLancadas)}
                      </p>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ) : null}

        <section className="glass-surface rounded-[14px] p-5 space-y-3.5" data-recent>
          <h2 className="text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
            Novidades
          </h2>
          <div className="space-y-2.5">
            {data.recent.length === 0 ? (
              <p className="text-[14px]" style={{ color: 'var(--text-muted)' }}>
                Nenhuma novidade por enquanto.
              </p>
            ) : (
              data.recent.map((item) => (
                <div
                  key={item.id}
                  data-recent-item={item.id}
                  className="flex items-start gap-3.5 rounded-[14px] p-3.5"
                  style={{ backgroundColor: 'var(--surface-2)' }}
                >
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
                  >
                    <Sparkles className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-[14px] font-medium leading-snug" style={{ color: 'var(--text)' }}>
                      {item.title}
                    </p>
                    <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                      {item.body ? `${item.body} · ` : ''}há {formatDistanceToNowStrict(new Date(item.createdAt), { locale: ptBR })}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* RIGHT RAIL (4 cols): Próximos 14 dias + Anotações fixadas */}
      <div className="main-span space-y-6 lg:col-span-4">
        <section className="glass-surface rounded-[14px] p-5 space-y-4" data-upcoming>
          <h2 className="text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
            Próximos 14 dias
          </h2>
          {upcomingGroups.length === 0 ? (
            <p className="text-[14px]" style={{ color: 'var(--text-muted)' }}>
              Nada vencendo nos próximos 14 dias.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap gap-1.5">
                {[{ key: 'all', label: 'Todos', value: 'all' }, ...upcomingGroups.map((g) => ({ key: g.key, label: g.label, value: g.label }))].map(
                  (pill) => {
                    const active = selectedDay === pill.value;
                    return (
                      <button
                        key={pill.key}
                        type="button"
                        data-day-chip={pill.key === 'all' ? undefined : pill.key}
                        aria-pressed={active}
                        onClick={() => setSelectedDay(pill.value)}
                        className="glass-btn focus-ring rounded-[10px] px-3 py-1.5 text-[12px] font-semibold"
                        style={{
                          backgroundColor: active ? 'var(--accent)' : 'var(--surface-2)',
                          color: active ? 'var(--accent-2)' : 'var(--text-muted)',
                        }}
                      >
                        {pill.label}
                      </button>
                    );
                  },
                )}
              </div>
              <div className="space-y-2.5">
                {visibleGroups.map((group) =>
                  group.items.map((item) => (
                    <button
                      key={item.eventId}
                      type="button"
                      data-upcoming-item={item.eventId}
                      onClick={() =>
                        setDetails({ deadline: item, desc: `${item.courseName} · ${group.label} às ${timeLabel(new Date(item.dueAt))}` })
                      }
                      className="focus-ring flex w-full items-start gap-3 rounded-[14px] p-3.5 text-left transition-opacity hover:opacity-90"
                      style={{ backgroundColor: 'var(--surface-2)' }}
                    >
                      <span
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
                      >
                        <Calendar className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="line-clamp-2 text-[14px] font-medium leading-snug" style={{ color: 'var(--text)' }}>
                          {item.name}
                        </p>
                        <p className="truncate text-[12px]" style={{ color: 'var(--text-muted)' }}>
                          {item.courseName}
                        </p>
                        <p className="text-[12px] font-semibold" style={{ color: 'var(--accent-2)' }}>
                          {group.label} · {timeLabel(new Date(item.dueAt))}
                        </p>
                      </div>
                    </button>
                  )),
                )}
              </div>
            </>
          )}
        </section>

        {data.pinnedNotes.length > 0 ? (
          <section className="glass-surface rounded-[14px] p-5 space-y-3" data-pinned-notes>
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
                Anotações fixadas
              </h2>
              <button
                type="button"
                onClick={() => void navigate('/app/anotacoes')}
                className="focus-ring rounded-[10px] px-2 py-1 text-[12px] font-medium hover:underline"
                style={{ color: 'var(--accent-2)' }}
              >
                Abrir o mural
              </button>
            </div>
            {data.pinnedNotes.slice(0, 3).map((note) => {
              const courseLabel = note.courseId !== null ? courseNames.get(note.courseId) : undefined;
              return (
                <button
                  key={note.id}
                  type="button"
                  data-pinned-note={note.id}
                  onClick={() => void navigate('/app/anotacoes')}
                  className="focus-ring block w-full rounded-[14px] p-4 text-left transition-opacity hover:opacity-95"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    <Pin className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-2)' }} />
                    {courseLabel ? (
                      <span
                        className="max-w-[140px] truncate rounded-[999px] px-2.5 py-0.5 text-[12px] font-medium"
                        style={{ backgroundColor: 'var(--surface)', color: 'var(--text)' }}
                      >
                        {courseLabel}
                      </span>
                    ) : null}
                    {note.dueDate ? (
                      <span
                        className="rounded-[999px] px-2.5 py-0.5 text-[12px] font-medium tabular-nums"
                        style={{ backgroundColor: 'var(--surface)', color: 'var(--text-muted)' }}
                      >
                        {noteDateLabel(note.dueDate)}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[14px] leading-relaxed" style={{ color: 'var(--text)' }}>
                    {note.text}
                  </p>
                </button>
              );
            })}
          </section>
        ) : null}
      </div>

      <HtmlDialog
        open={Boolean(details)}
        onOpenChange={(open) => {
          if (!open) setDetails(null);
        }}
        backdropClassName="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
        panelClassName="w-full max-w-md rounded-[14px] p-6 space-y-4 shadow-2xl"
        panelStyle={{ backgroundColor: 'var(--surface)', color: 'var(--text)' }}
        contentProps={{ 'data-details-dialog': '' }}
      >
        <div className="space-y-1.5">
          <HtmlDialogTitle className="text-[18px] font-semibold">{details?.deadline.name}</HtmlDialogTitle>
          <HtmlDialogDescription className="text-[14px]" style={{ color: 'var(--text-muted)' }}>
            {details?.desc}
          </HtmlDialogDescription>
        </div>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setDetails(null)}
            className="focus-ring h-10 rounded-[10px] px-4 text-[14px] font-medium"
            style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
          >
            Fechar
          </button>
          {details && canSubmit(details.deadline) ? (
            <button
              type="button"
              data-dialog-deliver
              onClick={() => {
                setDelivering(details.deadline);
                setDetails(null);
                toast('Fluxo de entrega aberto.');
              }}
              className="focus-ring h-10 rounded-[10px] px-4 text-[14px] font-medium"
              style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
            >
              Entregar
            </button>
          ) : null}
        </div>
      </HtmlDialog>

      {delivering && delivering.cmid !== null ? (
        <SubmissionDialog target={submissionTarget(delivering)} onClose={() => setDelivering(null)} />
      ) : null}
    </main>
  );
}
