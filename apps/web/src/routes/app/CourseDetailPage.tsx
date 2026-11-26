import type { Activity, AssignmentStatus } from '@faculdoug/core';
import {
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
import { useParams } from 'react-router';
import { courseColorOf } from '@/components/app/CourseDot';
import { StaggerItem } from '@/components/app/Stagger';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api';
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

function AssignmentCard({ a }: { a: AssignmentStatus }) {
  return (
    <article data-assignment={a.cmid} className="rounded-card border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-text">{a.name}</h3>
        {a.submitted ? <Badge variant="secondary">Enviada</Badge> : null}
      </div>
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

      <section aria-labelledby="tarefas" data-section="tarefas">
        <h2 id="tarefas" className="mb-3 text-lg font-semibold text-text">
          Tarefas
        </h2>
        {data.assignments.length === 0 ? (
          <p className="text-sm text-text-muted">Nenhuma tarefa lida ainda.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {data.assignments.map((a) => (
              <AssignmentCard key={a.cmid} a={a} />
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
    </div>
  );
}
