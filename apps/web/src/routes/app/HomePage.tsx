import type { AttendanceSummary, Deadline } from '@faculdoug/core';
import { ArrowRight, ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { AttendanceRing } from '@/components/app/AttendanceRing';
import { CourseDot } from '@/components/app/CourseDot';
import { NotePaper } from '@/components/app/NotePaper';
import { NotificationItem } from '@/components/app/NotificationItem';
import { StaggerItem } from '@/components/app/Stagger';
import { SubmissionDialog } from '@/components/app/SubmissionDialog';
import { useCourseNames } from '@/components/app/useNoteActions';
import { useOpenNotification } from '@/components/app/useOpenNotification';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { absencesLine, ATTENDANCE_STATUS_LABEL, countdownText, groupByDay, shortDateTime, timeLabel, todayLongLabel } from '@/lib/format';
import { useDashboard, useSyncStatus } from '@/lib/queries';
import { safeHttpUrl } from '@/lib/url';

/** Relógio que muda a cada minuto, para a contagem regressiva. */
function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function NextDeadlineCard({ d }: { d: Deadline }) {
  const now = useMinuteClock();
  const href = safeHttpUrl(d.url);
  const [open, setOpen] = useState(false);
  const canSubmit = d.modname === 'assign' && d.cmid !== null && d.submitted !== true;
  return (
    <section
      aria-labelledby="vence-primeiro"
      data-next-deadline={d.eventId}
      className="rounded-card border border-l-4 border-border border-l-brand-accent bg-surface p-5 shadow-card"
    >
      <h2 id="vence-primeiro" className="text-xs font-semibold tracking-wide text-text-muted">
        Vence primeiro
      </h2>
      <p className="mt-2 text-xl font-semibold text-text" data-next-deadline-name>
        {d.name}
      </p>
      <p className="mt-1 flex items-center gap-2 text-sm text-text-muted">
        <CourseDot color={d.courseColor} />
        {d.courseName}
      </p>
      <p className="mt-3 text-lg font-medium text-text" data-countdown>
        {countdownText(new Date(d.dueAt), now)}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {canSubmit ? (
          <Button data-submission-open={d.cmid} onClick={() => setOpen(true)}>
            Entregar
          </Button>
        ) : null}
        <Button asChild variant={canSubmit ? 'outline' : 'default'}>
          <Link to={`/app/cadeiras/m${d.courseId}`}>
            Ver detalhes
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        </Button>
        {href ? (
          <Button asChild variant="outline">
            <a href={href} target="_blank" rel="noopener noreferrer">
              Abrir no Moodle
              <ExternalLink className="size-4" aria-hidden />
            </a>
          </Button>
        ) : null}
      </div>
      {open && d.cmid !== null ? (
        <SubmissionDialog
          target={{ cmid: d.cmid, taskName: d.name, courseName: d.courseName, dueText: shortDateTime(new Date(d.dueAt)), moodleUrl: d.url }}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </section>
  );
}

function Upcoming({ items }: { items: Deadline[] }) {
  if (items.length === 0) {
    return <p className="rounded-card border border-border bg-surface p-5 text-sm text-text-muted">Nada vencendo nos próximos 14 dias.</p>;
  }
  let i = 0;
  return (
    <div className="flex flex-col gap-4">
      {groupByDay(items, (d) => d.dueAt).map((group) => (
        <div key={group.key} data-day-group={group.key}>
          <h3 className="mb-1.5 text-sm font-semibold text-text">{group.label}</h3>
          <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-surface">
            {group.items.map((d) => (
              <StaggerItem key={d.eventId} index={i++} data-upcoming-item={d.eventId} className="flex items-center gap-3 px-4 py-3">
                <CourseDot color={d.courseColor} />
                <span className="min-w-0 flex-1">
                  {safeHttpUrl(d.url) ? (
                    <a
                      href={safeHttpUrl(d.url)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block truncate text-sm font-medium text-text hover:underline"
                    >
                      {d.name}
                    </a>
                  ) : (
                    <span className="block truncate text-sm font-medium text-text">{d.name}</span>
                  )}
                  <span className="block truncate text-xs text-text-muted">{d.courseName}</span>
                </span>
                <span className="text-sm text-text-muted tabular-nums">{timeLabel(new Date(d.dueAt))}</span>
              </StaggerItem>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** Grade "Frequência" (Fase 2): um card por cadeira atual com diário lido. */
function Attendance({ items }: { items: AttendanceSummary[] }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {items.map((a, i) => (
        <StaggerItem
          key={a.guriPlanoId}
          index={i}
          data-attendance-card={a.guriPlanoId}
          data-attendance-status={a.status}
          className="flex items-center gap-4 rounded-card border border-border bg-surface p-4"
        >
          <AttendanceRing frequencia={a.frequencia} status={a.status} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-text">{a.courseName}</span>
            <span className="block text-xs text-text-muted" data-attendance-line>
              {a.frequencia === null ? 'Sem aulas lançadas' : absencesLine(a.faltas, a.aulasLancadas)}
            </span>
            <span className="mt-1 block text-xs font-medium text-text-muted">{ATTENDANCE_STATUS_LABEL[a.status]}</span>
          </span>
        </StaggerItem>
      ))}
    </ul>
  );
}

function HomeSkeleton() {
  return (
    <div data-home-loading className="flex flex-col gap-4">
      <p className="text-sm text-text-muted" role="status">
        Buscando seus dados no Moodle…
      </p>
      <Skeleton className="h-44 rounded-card" />
      <Skeleton className="h-24 rounded-card" />
      <Skeleton className="h-24 rounded-card" />
    </div>
  );
}

/** Início (design.md §8.5). */
export default function HomePage() {
  const { data: sync } = useSyncStatus();
  const { data, isPending } = useDashboard();
  const open = useOpenNotification();
  const courseNames = useCourseNames();
  // Até existir uma execução do Moodle terminada, a tela mostra o carregamento (§8.5).
  const neverSynced = sync !== undefined && !sync.lastRun.moodle?.finishedAt;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-8">
      <header>
        <p className="font-serif text-[44px] leading-tight text-text" data-greeting>
          {data?.firstName ? `Olá, ${data.firstName}` : 'Olá!'}
        </p>
        <p className="mt-1 text-sm text-text-muted first-letter:uppercase" data-today>
          {todayLongLabel()}
          {data ? ` · ${data.term.label}` : ''}
        </p>
      </header>

      {neverSynced || isPending || !data ? (
        <HomeSkeleton />
      ) : (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="flex flex-col gap-8">
            {data.nextDeadline ? <NextDeadlineCard key={data.nextDeadline.eventId} d={data.nextDeadline} /> : null}
            <section aria-labelledby="proximos" data-upcoming>
              <h2 id="proximos" className="mb-3 text-lg font-semibold text-text">
                Próximos 14 dias
              </h2>
              <Upcoming items={data.upcoming} />
            </section>
            {data.attendance.length > 0 ? (
              <section aria-labelledby="frequencia" data-attendance>
                <h2 id="frequencia" className="mb-1 text-lg font-semibold text-text">
                  Frequência
                </h2>
                <p className="mb-3 text-xs text-text-muted">Frequência até agora, pelo diário do GURI.</p>
                <Attendance items={data.attendance} />
              </section>
            ) : null}
          </div>
          <div className="flex flex-col gap-8">
          <section aria-labelledby="novidades" data-recent>
            <h2 id="novidades" className="mb-3 text-lg font-semibold text-text">
              Novidades
            </h2>
            {data.recent.length === 0 ? (
              <p className="text-sm text-text-muted">Nenhuma novidade por enquanto.</p>
            ) : (
              <ul className="flex flex-col rounded-card border border-border bg-surface p-1">
                {data.recent.map((n, i) => (
                  <StaggerItem key={n.id} index={i}>
                    <NotificationItem n={n} onOpen={(x) => void open(x)} />
                  </StaggerItem>
                ))}
              </ul>
            )}
          </section>
          {data.pinnedNotes.length > 0 ? (
            <section aria-labelledby="fixadas" data-pinned-notes>
              <div className="mb-3 flex items-baseline gap-3">
                <h2 id="fixadas" className="text-lg font-semibold text-text">
                  Anotações fixadas
                </h2>
                <Link to="/app/anotacoes" className="text-sm font-medium text-text-muted underline-offset-4 hover:text-text hover:underline">
                  Abrir o mural
                </Link>
              </div>
              <div className="flex flex-col gap-3">
                {data.pinnedNotes.slice(0, 3).map((n) => (
                  <NotePaper
                    key={n.id}
                    note={n}
                    courseName={n.courseId !== null ? courseNames.get(n.courseId) : null}
                    data-pinned-note={n.id}
                  />
                ))}
              </div>
            </section>
          ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
