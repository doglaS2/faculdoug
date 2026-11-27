import type { Activity, AssignmentStatus, CourseDetail } from '@faculdoug/core';
import {
  CircleCheck,
  CircleMinus,
  CircleX,
  ClipboardList,
  ExternalLink,
  File,
  FileText,
  Folder,
  Link2,
  ListChecks,
  MessagesSquare,
  Shapes,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { AttendanceRing, STATUS_COLOR } from '@/components/app/AttendanceRing';
import { courseColorOf } from '@/components/app/CourseDot';
import { NotePaper } from '@/components/app/NotePaper';
import { StaggerItem } from '@/components/app/Stagger';
import { SubmissionDialog } from '@/components/app/SubmissionDialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api';
import { ATTENDANCE_STATUS_LABEL, absencesLine } from '@/lib/format';
import { useCourse } from '@/lib/queries';
import { safeHttpUrl } from '@/lib/url';

const ICONS: Record<string, LucideIcon> = {
  assign: ClipboardList,
  forum: MessagesSquare,
  resource: File,
  folder: Folder,
  url: Link2,
  quiz: ListChecks,
  page: FileText,
};

function Field({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div>
      <dt className="text-xs text-text-muted">{label}</dt>
      <dd className="text-sm text-text">{value}</dd>
    </div>
  );
}

function AssignmentCard({ a, courseName, url }: { a: AssignmentStatus; courseName: string; url: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <article data-assignment={a.cmid} className="rounded-card border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-text">{a.name}</h3>
        {a.submitted ? <Badge variant="secondary">Enviada</Badge> : null}
        {!a.submitted ? (
          <Button size="sm" className="ml-auto" data-submission-open={a.cmid} onClick={() => setOpen(true)}>
            Entregar
          </Button>
        ) : null}
      </div>
      {open ? (
        <SubmissionDialog
          target={{ cmid: a.cmid, taskName: a.name, courseName, dueText: a.dueText, moodleUrl: url }}
          onClose={() => setOpen(false)}
        />
      ) : null}
      <dl className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Status do envio" value={a.submissionStatus} />
        <Field label="Avaliação" value={a.gradingStatus} />
        <Field label="Prazo" value={a.dueText} />
        <Field label="Tempo restante" value={a.timeRemainingText} />
        <Field label="Arquivos" value={a.files.length > 0 ? a.files.join(', ') : null} />
      </dl>
      {a.grade || a.feedbackText ? (
        <div data-feedback className="mt-3 rounded-lg bg-surface-2 p-3">
          <p className="text-xs font-semibold text-text-muted">Feedback</p>
          {a.grade ? (
            <p className="mt-1 text-sm text-text" data-grade>
              Nota: {a.grade}
            </p>
          ) : null}
          {a.feedbackText ? <p className="mt-1 text-sm text-text">{a.feedbackText}</p> : null}
        </div>
      ) : null}
    </article>
  );
}

function ActivityRow({ a, index }: { a: Activity; index: number }) {
  const Icon = ICONS[a.modname] ?? Shapes;
  const content = (
    <>
      <Icon className="size-4 shrink-0 text-text-muted" aria-hidden />
      <span className="min-w-0 flex-1 truncate">{a.name}</span>
      {a.isNew ? <Badge data-new-badge>Novo</Badge> : null}
    </>
  );
  const href = safeHttpUrl(a.url);
  return (
    <StaggerItem index={index} data-activity={a.cmid}>
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-text hover:bg-surface-2"
        >
          {content}
        </a>
      ) : (
        <span className="flex items-center gap-3 px-3 py-2 text-sm text-text">{content}</span>
      )}
    </StaggerItem>
  );
}

const RECORD_STATUS: Record<string, { label: string; Icon: LucideIcon; color: string }> = {
  presente: { label: 'Presença', Icon: CircleCheck, color: 'var(--success)' },
  justificada: { label: 'Falta justificada', Icon: CircleMinus, color: 'var(--warning)' },
  falta: { label: 'Falta', Icon: CircleX, color: 'var(--danger)' },
};

const isoToBr = (iso: string) => iso.split('-').reverse().join('/');

function Attendance({ attendance }: { attendance: NonNullable<CourseDetail['attendance']> }) {
  const { summary, records } = attendance;
  const counts: [string, number | null][] = [
    ['Aulas lançadas', summary.aulasLancadas],
    ['Presenças', summary.presencas],
    ['Justificadas', summary.justificadas],
    ['Faltas', summary.faltas],
  ];
  return (
    <section aria-labelledby="frequencia" data-section="frequencia">
      <h2 id="frequencia" className="mb-3 text-lg font-semibold text-text">
        Frequência
      </h2>
      <div className="flex flex-wrap items-center gap-5 rounded-card border border-border bg-surface p-4" data-attendance-summary>
        <AttendanceRing frequencia={summary.frequencia} status={summary.status} size={88} />
        <div className="flex flex-col gap-1">
          <p className="text-sm font-semibold text-text">Frequência até agora</p>
          <p className="text-sm text-text-muted" data-attendance-line>
            {summary.frequencia === null ? 'Sem aulas lançadas' : absencesLine(summary.faltas, summary.aulasLancadas)}
          </p>
          <p className="flex items-center gap-2 text-xs font-medium text-text-muted">
            <span aria-hidden className="inline-block size-2.5 rounded-full" style={{ backgroundColor: STATUS_COLOR[summary.status] }} />
            {ATTENDANCE_STATUS_LABEL[summary.status]}
          </p>
        </div>
        <dl className="ml-auto grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4">
          {counts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-text-muted">{label}</dt>
              <dd className="text-sm font-medium text-text tabular-nums">{value ?? '—'}</dd>
            </div>
          ))}
        </dl>
      </div>
      {records.length === 0 ? (
        <p className="mt-3 text-sm text-text-muted" data-attendance-no-records>
          Registros indisponíveis; mostrando o resumo do GURI.
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-card border border-border bg-surface">
          <table className="w-full text-left text-sm" data-attendance-table>
            <thead>
              <tr className="border-b border-border text-xs text-text-muted">
                <th scope="col" className="px-4 py-2 font-medium">Data</th>
                <th scope="col" className="px-4 py-2 font-medium">Tipo</th>
                <th scope="col" className="px-4 py-2 font-medium">Conteúdo</th>
                <th scope="col" className="px-4 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {records.map((r, i) => {
                const st = RECORD_STATUS[r.status] ?? RECORD_STATUS.falta!;
                return (
                  <tr key={i} className="border-b border-border last:border-0" data-attendance-record={r.status}>
                    <td className="px-4 py-2 whitespace-nowrap text-text tabular-nums">{isoToBr(r.date)}</td>
                    <td className="px-4 py-2 whitespace-nowrap text-text-muted">{r.tipo ?? '—'}</td>
                    <td className="px-4 py-2 text-text">{r.conteudo ?? '—'}</td>
                    <td className="px-4 py-2 whitespace-nowrap text-text">
                      <span className="inline-flex items-center gap-1.5">
                        <st.Icon className="size-4" style={{ color: st.color }} aria-hidden />
                        {st.label}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Detalhe da cadeira (design.md §8.5). */
export default function CourseDetailPage() {
  const { id = '' } = useParams();
  const { data, error, isPending } = useCourse(id);

  if (isPending) return <Skeleton className="mx-auto h-64 max-w-5xl rounded-card" />;
  if (error || !data) {
    return (
      <p className="text-sm text-text-muted">
        {error instanceof ApiError && error.status === 404 ? 'Cadeira não encontrada.' : 'Não consegui carregar esta cadeira.'}
      </p>
    );
  }
  const { course } = data;
  let i = 0;
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-8" data-course-detail={course.id}>
      <header className="border-l-4 pl-4" style={{ borderLeftColor: courseColorOf(course.color) }}>
        <h2 className="font-serif text-4xl leading-tight text-text" data-course-title>
          {course.name}
        </h2>
        <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-text-muted">
          <span>{course.term?.label ?? 'Sem semestre'}</span>
          {safeHttpUrl(course.moodleUrl) ? (
            <a
              href={safeHttpUrl(course.moodleUrl)!}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-text underline-offset-4 hover:underline"
            >
              Abrir no Moodle
              <ExternalLink className="size-3.5" aria-hidden />
            </a>
          ) : null}
          {course.badges.includes('sem-moodle') ? <Badge variant="secondary">Sem Moodle</Badge> : null}
        </div>
      </header>

      {course.moodleCourseId !== null ? (
        <>
          <section aria-labelledby="tarefas" data-section="tarefas">
            <h2 id="tarefas" className="mb-3 text-lg font-semibold text-text">
              Tarefas
            </h2>
            {data.assignments.length === 0 ? (
              <p className="text-sm text-text-muted">Nenhuma tarefa lida ainda.</p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {data.assignments.map((a) => (
                  <AssignmentCard
                    key={a.cmid}
                    a={a}
                    courseName={course.name}
                    url={data.sections.flatMap((s) => s.activities).find((x) => x.cmid === a.cmid)?.url ?? null}
                  />
                ))}
              </div>
            )}
          </section>

          <section aria-labelledby="conteudo" data-section="conteudo">
            <h2 id="conteudo" className="mb-3 text-lg font-semibold text-text">
              Conteúdo
            </h2>
            {data.sections.length === 0 ? (
              <p className="text-sm text-text-muted">O conteúdo desta cadeira ainda não foi sincronizado.</p>
            ) : (
              <div className="flex flex-col gap-4">
                {data.sections.map((s) => (
                  <div key={s.id} data-course-section={s.id} className="rounded-card border border-border bg-surface p-2">
                    <h3 className="px-3 pt-2 pb-1 text-sm font-semibold text-text">{s.title || 'Seção sem título'}</h3>
                    {s.activities.length === 0 ? (
                      <p className="px-3 pb-2 text-sm text-text-muted">Sem atividades.</p>
                    ) : (
                      <ul>
                        {s.activities.map((a) => (
                          <ActivityRow key={a.cmid} a={a} index={i++} />
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      ) : null}

      {data.attendance ? <Attendance attendance={data.attendance} /> : null}

      {data.course.moodleCourseId !== null ? (
        <section aria-labelledby="anotacoes" data-section="anotacoes">
          <div className="mb-3 flex items-baseline gap-3">
            <h2 id="anotacoes" className="text-lg font-semibold text-text">
              Anotações
            </h2>
            <Link to="/app/anotacoes" className="text-sm font-medium text-text-muted underline-offset-4 hover:text-text hover:underline">
              Abrir o mural
            </Link>
          </div>
          {data.notes.length === 0 ? (
            <p className="text-sm text-text-muted">Nenhuma anotação ligada a esta cadeira.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {data.notes.map((n) => (
                <NotePaper key={n.id} note={n} data-course-note={n.id} />
              ))}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
