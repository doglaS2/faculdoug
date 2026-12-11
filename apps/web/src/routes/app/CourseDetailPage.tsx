import type { Activity, AssignmentStatus, CourseDetail } from '@faculdoug/core';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Folder,
  Link2,
  MessageSquare,
  Paperclip,
  Search,
  Upload,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { SubmissionDialog } from '@/components/app/SubmissionDialog';
import { useRevealOnScroll } from '@/components/app/useRevealOnScroll';
import { NumberTicker } from '@/components/magicui/number-ticker';
import { ApiError } from '@/lib/api';
import {
  ATTENDANCE_LABEL,
  attendanceMargin,
  dueToday,
  dueTodayLabel,
  isoToBr,
  recordStatus,
  resourceType,
  sourcesLabel,
  taskState,
  type ResourceType,
  type TaskState,
} from '@/lib/course-detail';
import { absencesLine, percentLabel } from '@/lib/format';
import { useCourse, useDashboard } from '@/lib/queries';
import { safeHttpUrl } from '@/lib/url';

// Detalhe da cadeira copiado de docs/designs/cadeira-detalhe/cadeira_detalhe.html (design.md §13.4 item 11,
// emenda F5.8), com os dados de GET /api/courses/:id. A moldura (com o botão "Cadeiras") fica no AppShell.
// O detalhe não tem seção de anotações: elas ficam no mural.

const TYPE_META: Record<ResourceType, { Icon: LucideIcon; color: string; label: string }> = {
  forum: { Icon: MessageSquare, color: 'var(--accent-2)', label: 'Fórum' },
  file: { Icon: FileText, color: 'var(--success)', label: 'Arquivo' },
  folder: { Icon: Folder, color: 'var(--warning)', label: 'Pasta' },
  link: { Icon: Link2, color: 'var(--primary)', label: 'Link' },
};

const BADGE: Record<TaskState, { bg: string; color: string; label: string }> = {
  submitted: { bg: 'var(--success-soft)', color: 'var(--success)', label: 'Enviada' },
  urgent: { bg: 'var(--warning-soft)', color: 'var(--warning)', label: 'Vence hoje' },
  overdue: { bg: 'var(--danger-soft)', color: 'var(--danger)', label: 'Atrasada' },
  // fora do .html (§13.4 item 11): o card de "Vence hoje" com --text-muted no lugar de --warning
  pending: { bg: 'var(--warning-soft)', color: 'var(--text-muted)', label: 'Pendente' },
};
const REMAINING_COLOR: Record<TaskState, string> = {
  submitted: 'var(--success)',
  urgent: 'var(--warning)',
  overdue: 'var(--danger)',
  pending: 'var(--text-muted)',
};

const STATUS_COLOR = { ok: 'var(--success)', atencao: 'var(--warning)', risco: 'var(--danger)' } as const;
const RING_COLOR = { ok: 'var(--success)', atencao: 'var(--warning-ring)', risco: 'var(--danger)' } as const;
const RING_C = 219.91;
const INSET = { backgroundColor: 'var(--surface-2)', boxShadow: 'var(--surface-inset-ring)' };

type Tab = 'all' | 'tasks' | 'content' | 'attendance';

function TaskCard({ a, state, onDeliver }: { a: AssignmentStatus; state: TaskState; onDeliver: () => void }) {
  const badge = BADGE[state];
  return (
    <article
      data-assignment={a.cmid}
      data-task-state={state}
      className="task-card glass-surface flex flex-col justify-between gap-4 rounded-[14px] p-5"
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-[999px] px-2.5 py-0.5 text-[11px] font-semibold"
            style={{ backgroundColor: badge.bg, color: badge.color }}
          >
            {badge.label}
          </span>
          {a.gradingStatus ? (
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {a.gradingStatus}
            </span>
          ) : null}
        </div>
        <h3 className="text-[14px] font-semibold leading-snug">{a.name}</h3>
        <div className="space-y-1.5 rounded-[12px] p-3 text-[12px]" style={INSET}>
          {a.dueText ? (
            <p style={{ color: 'var(--text-muted)' }}>
              <strong style={{ color: 'var(--text)' }}>Prazo:</strong> {a.dueText}
            </p>
          ) : null}
          {a.timeRemainingText ? (
            <p style={{ color: REMAINING_COLOR[state], fontWeight: 500 }}>{a.timeRemainingText}</p>
          ) : null}
          {a.files.map((f) => (
            <span
              key={f}
              data-task-file
              className="mt-1 mr-1 inline-flex max-w-full items-center gap-1.5 rounded-[999px] px-2.5 py-1 text-[11px] font-semibold"
              style={{ backgroundColor: 'var(--surface)', color: 'var(--accent-2)' }}
            >
              <Paperclip className="h-3 w-3 shrink-0" />
              <span className="truncate">{f}</span>
            </span>
          ))}
          {a.grade ? (
            <p data-grade style={{ color: 'var(--text-muted)' }}>
              <strong style={{ color: 'var(--text)' }}>Nota:</strong> {a.grade}
            </p>
          ) : null}
          {a.feedbackText ? (
            <p data-feedback style={{ color: 'var(--text-muted)' }}>
              <strong style={{ color: 'var(--text)' }}>Feedback:</strong> {a.feedbackText}
            </p>
          ) : null}
        </div>
      </div>
      {state !== 'submitted' ? (
        <button
          type="button"
          data-submission-open={a.cmid}
          onClick={onDeliver}
          className="focus-ring inline-flex h-9 w-full items-center justify-center gap-2 rounded-[10px] text-[13px] font-semibold transition-opacity hover:opacity-90"
          style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
        >
          <Upload className="h-3.5 w-3.5" />
          <span>Entregar</span>
        </button>
      ) : a.submissionStatus ? (
        <div
          className="flex h-9 items-center justify-center gap-1.5 rounded-[10px] text-[12px] font-semibold"
          style={{ backgroundColor: 'var(--success-soft)', color: 'var(--success)' }}
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          <span>{a.submissionStatus}</span>
        </div>
      ) : null}
    </article>
  );
}

function ResourceRow({ a }: { a: Activity }) {
  const meta = TYPE_META[resourceType(a.modname)];
  const href = safeHttpUrl(a.url);
  const inner = (
    <>
      <span className="flex min-w-0 items-center gap-2.5">
        <meta.Icon className="h-4 w-4 shrink-0" style={{ color: meta.color }} />
        <span className="truncate text-[13px] font-medium">{a.name}</span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {a.isNew ? (
          <span
            data-new-badge
            className="rounded-[999px] px-2 py-0.5 text-[10px] font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
          >
            Novo
          </span>
        ) : null}
        <span
          className="rounded-[999px] px-2 py-0.5 text-[10px] font-medium"
          style={{ backgroundColor: 'var(--surface)', color: 'var(--text-muted)' }}
        >
          {meta.label}
        </span>
        {href ? <ArrowUpRight className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} /> : null}
      </span>
    </>
  );
  const cls =
    'resource-row focus-ring flex w-full items-center justify-between gap-2.5 rounded-[10px] px-3 py-2.5 text-left';
  return href ? (
    <a
      data-activity={a.cmid}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cls}
      style={INSET}
    >
      {inner}
    </a>
  ) : (
    <div data-activity={a.cmid} className={cls} style={INSET}>
      {inner}
    </div>
  );
}

function Hero({ data, dueTodayCount }: { data: CourseDetail; dueTodayCount: number }) {
  const { course } = data;
  const summary = data.attendance?.summary ?? null;
  const moodleHref = safeHttpUrl(course.moodleUrl);
  const [offset, setOffset] = useState(RING_C);
  useEffect(() => {
    if (!summary || summary.frequencia === null) {
      setOffset(RING_C);
      return;
    }
    const target = (RING_C * (1 - Math.max(0, Math.min(100, summary.frequencia)) / 100)).toFixed(2);
    const id = requestAnimationFrame(() => setOffset(Number(target)));
    return () => cancelAnimationFrame(id);
  }, [summary]);
  return (
    <section className="reveal-item glass-surface flex flex-col justify-between gap-6 rounded-[14px] p-6 lg:flex-row lg:items-center">
      <div className="space-y-3.5">
        <div className="flex flex-wrap items-center gap-2">
          {course.term ? (
            <span
              className="inline-flex items-center gap-1.5 rounded-[999px] px-3 py-1 text-[12px] font-semibold"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
            >
              {course.term.label}
            </span>
          ) : null}
          {sourcesLabel(course) ? (
            <span
              data-course-sources
              className="inline-flex items-center gap-1.5 rounded-[999px] px-3 py-1 text-[12px] font-medium"
              style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }}
            >
              {sourcesLabel(course)}
            </span>
          ) : null}
          {course.badges.includes('sem-moodle') ? (
            <span
              data-sem-moodle
              className="inline-flex items-center gap-1.5 rounded-[999px] px-3 py-1 text-[12px] font-medium"
              style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }}
            >
              Sem Moodle
            </span>
          ) : null}
        </div>
        <h1
          data-course-title
          className="max-w-[620px] text-[24px] font-semibold leading-tight tracking-[-0.02em] sm:text-[28px]"
        >
          {course.name}
        </h1>
        {moodleHref || dueTodayCount > 0 ? (
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            {moodleHref ? (
              <a
                href={moodleHref}
                target="_blank"
                rel="noopener noreferrer"
                className="focus-ring inline-flex h-10 items-center gap-2 rounded-[10px] px-4 text-[14px] font-semibold transition-opacity hover:opacity-90"
                style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
              >
                <span>Abrir no Moodle</span>
                <ExternalLink className="h-4 w-4" />
              </a>
            ) : null}
            {dueTodayCount > 0 ? (
              <span
                data-due-today
                className="inline-flex h-10 items-center gap-2 rounded-[10px] px-3.5 text-[13px] font-medium"
                style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}
              >
                <Clock className="h-4 w-4" />
                <span>{dueTodayLabel(dueTodayCount)}</span>
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      {summary ? (
        <div
          data-attendance-summary
          className="flex items-center gap-4 self-start rounded-[14px] px-5 py-4 lg:self-center"
          style={{ background: 'var(--hero-ring-card-bg)', boxShadow: 'var(--hero-ring-card-ring)' }}
        >
          <div
            className="relative flex h-[86px] w-[86px] shrink-0 items-center justify-center"
            data-attendance-ring={summary.frequencia ?? 'none'}
          >
            <svg className="-rotate-90 h-[86px] w-[86px]" viewBox="0 0 86 86" aria-hidden="true">
              <circle cx="43" cy="43" r="35" fill="none" stroke="var(--border)" strokeWidth="7" />
              <circle
                className="ring-progress"
                cx="43"
                cy="43"
                r="35"
                fill="none"
                stroke={RING_COLOR[summary.status]}
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={RING_C}
                strokeDashoffset={offset}
              />
            </svg>
            <span data-attendance-percent className="absolute text-[16px] font-semibold tabular-nums">
              {summary.frequencia === null ? '—' : percentLabel(summary.frequencia)}
            </span>
          </div>
          <div className="space-y-1">
            <p className="text-[13px] font-semibold">Frequência até agora</p>
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }} data-attendance-line>
              {summary.frequencia === null
                ? 'Sem aulas lançadas'
                : absencesLine(summary.faltas, summary.aulasLancadas)}
            </p>
            <span
              className="inline-flex items-center gap-1.5 text-[12px] font-semibold"
              style={{ color: STATUS_COLOR[summary.status] }}
            >
              <span
                className="h-2 w-2 rounded-[999px]"
                style={{ backgroundColor: RING_COLOR[summary.status] }}
              />
              {ATTENDANCE_LABEL[summary.status]}
            </span>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/** Detalhe da cadeira (design.md §8.5 e §13.4 item 11). A `key` zera abas, busca e diálogo ao trocar de cadeira. */
export default function CourseDetailRoute() {
  const { id = '' } = useParams();
  return <CourseDetailPage key={id} id={id} />;
}

function CourseDetailPage({ id }: { id: string }) {
  const { data, error, isPending } = useCourse(id);
  const { data: dashboard } = useDashboard();
  const [tab, setTab] = useState<Tab>('all');
  const [query, setQuery] = useState('');
  const [attFilter, setAttFilter] = useState<'all' | 'presente' | 'falta'>('all');
  const [showEmpty, setShowEmpty] = useState(false);
  const [delivering, setDelivering] = useState<AssignmentStatus | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [slider, setSlider] = useState({ width: 0, left: 0 });
  useRevealOnScroll(mainRef, [data, tab]);

  const hasMoodle = data ? data.course.moodleCourseId !== null : false;
  const hasGuri = data ? data.attendance !== null : false;
  const tabs = useMemo(
    () =>
      [
        { id: 'all' as const, label: 'Visão geral', show: true },
        { id: 'tasks' as const, label: `Tarefas (${data?.assignments.length ?? 0})`, show: hasMoodle },
        { id: 'content' as const, label: 'Conteúdo', show: hasMoodle },
        { id: 'attendance' as const, label: 'Frequência', show: hasGuri },
      ].filter((t) => t.show),
    [data, hasMoodle, hasGuri],
  );

  const tablistRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const update = () => {
      const el = tabRefs.current[tab];
      if (el) setSlider({ width: el.offsetWidth, left: el.offsetLeft });
    };
    update();
    window.addEventListener('resize', update);
    const ro = typeof ResizeObserver !== 'undefined' && tablistRef.current ? new ResizeObserver(update) : null;
    if (ro && tablistRef.current) ro.observe(tablistRef.current);
    return () => {
      window.removeEventListener('resize', update);
      ro?.disconnect();
    };
  }, [tab, tabs]);

  if (isPending) {
    return (
      <main className="mx-auto w-full max-w-[1040px] flex-1 space-y-6 px-4 py-3 lg:px-8">
        <div aria-busy="true" className="glass-surface h-48 animate-pulse rounded-[14px]" />
      </main>
    );
  }
  if (error || !data) {
    return (
      <main className="mx-auto w-full max-w-[1040px] flex-1 space-y-6 px-4 py-3 lg:px-8">
        <p
          className="glass-surface rounded-[14px] p-6 text-center text-[13px]"
          style={{ color: 'var(--text-muted)' }}
        >
          {error instanceof ApiError && error.status === 404
            ? 'Cadeira não encontrada.'
            : 'Não consegui carregar esta cadeira.'}
        </p>
      </main>
    );
  }

  const { course } = data;
  const today = dueToday(dashboard?.upcoming ?? [], course.moodleCourseId);
  const todayCmids = new Set(today.map((d) => d.cmid).filter((c): c is number => c !== null));
  const q = query.trim().toLowerCase();
  const show = (t: Exclude<Tab, 'all'>) => tab === 'all' || tab === t;

  const tasks = data.assignments.filter(
    (a) => !q || a.name.toLowerCase().includes(q) || (a.dueText ?? '').toLowerCase().includes(q),
  );
  const emptySections = data.sections.filter((s) => s.activities.length === 0).length;
  const activeModules = data.sections.length - emptySections;
  const sections = data.sections
    .filter((s) => showEmpty || s.activities.length > 0)
    .map((s) => ({
      ...s,
      activities: q
        ? s.activities.filter((a) => a.name.toLowerCase().includes(q) || s.title.toLowerCase().includes(q))
        : s.activities,
    }))
    .filter((s) => !q || s.activities.length > 0 || s.title.toLowerCase().includes(q));
  const records = (data.attendance?.records ?? []).filter((r) => {
    const st = recordStatus(r.status).kind;
    if (attFilter !== 'all' && st !== attFilter) return false;
    if (!q) return true;
    return (
      (r.conteudo ?? '').toLowerCase().includes(q) ||
      isoToBr(r.date).includes(q) ||
      (r.tipo ?? '').toLowerCase().includes(q)
    );
  });
  const summary = data.attendance?.summary ?? null;
  const margin = summary ? attendanceMargin(summary.frequencia) : null;
  const moodleUrlOf = (cmid: number) =>
    data.sections.flatMap((s) => s.activities).find((x) => x.cmid === cmid)?.url ?? null;

  return (
    <main
      ref={mainRef}
      data-course-detail={course.id}
      className="mx-auto w-full max-w-[1040px] flex-1 space-y-6 px-4 py-3 lg:px-8"
    >
      <Hero data={data} dueTodayCount={today.length} />

      <div className="reveal-item flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          ref={tablistRef}
          role="tablist"
          aria-label="Seções da cadeira"
          className="glass-surface relative flex min-h-[48px] w-full items-center gap-1 overflow-x-auto rounded-[999px] p-1 sm:inline-flex sm:h-[44px] sm:min-h-0 sm:w-auto sm:overflow-visible sm:self-start"
        >
          <span
            className="tab-slider-pill"
            aria-hidden="true"
            style={{ width: `${slider.width}px`, transform: `translate3d(${slider.left}px, 0, 0)` }}
          />
          {tabs.map((t) => (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current[t.id] = el;
              }}
              type="button"
              role="tab"
              data-detail-tab={t.id}
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className="focus-ring relative z-10 inline-flex min-h-[40px] shrink-0 flex-1 items-center justify-center whitespace-nowrap rounded-[999px] px-3 text-[12px] font-semibold transition-colors sm:h-[36px] sm:min-h-0 sm:flex-none sm:px-4 sm:text-[13px]"
              style={{ color: tab === t.id ? 'var(--primary-fg)' : 'var(--text-muted)' }}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-[310px]">
          <Search
            className="pointer-events-none absolute left-4 top-1/2 z-10 h-4 w-4 -translate-y-1/2"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            id="course-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Buscar tarefas, notebooks ou aulas"
            placeholder="Buscar tarefas, notebooks ou aulas..."
            className="glass-surface focus-ring h-[44px] w-full rounded-[999px] pl-11 pr-4 text-[16px] placeholder:opacity-70 sm:text-[13px]"
            style={{ color: 'var(--text)' }}
          />
        </div>
      </div>

      {hasMoodle ? (
        <section
          data-section="tarefas"
          className={`reveal-item space-y-3.5${show('tasks') ? '' : ' hidden'}`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-[16px] font-semibold">Tarefas</h2>
              <span
                className="rounded-[999px] px-2 py-0.5 text-[11px] font-semibold"
                style={{ backgroundColor: 'var(--surface)', color: 'var(--text-muted)' }}
              >
                {tasks.length}
              </span>
            </div>
            <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              Sincronizadas do Moodle
            </span>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {tasks.length === 0 ? (
              <div
                className="glass-surface col-span-full rounded-[14px] p-6 text-center text-[13px]"
                style={{ color: 'var(--text-muted)' }}
              >
                {q ? `Nenhuma tarefa encontrada para "${query}".` : 'Nenhuma tarefa lida ainda.'}
              </div>
            ) : (
              tasks.map((a) => (
                <TaskCard
                  key={a.cmid}
                  a={a}
                  state={taskState(a, todayCmids)}
                  onDeliver={() => setDelivering(a)}
                />
              ))
            )}
          </div>
        </section>
      ) : null}

      {hasMoodle ? (
        <section
          data-section="conteudo"
          className={`reveal-item space-y-3.5${show('content') ? '' : ' hidden'}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-[16px] font-semibold">Conteúdo</h2>
              <span
                className="rounded-[999px] px-2 py-0.5 text-[11px] font-semibold"
                style={{ backgroundColor: 'var(--surface)', color: 'var(--text-muted)' }}
              >
                {activeModules} {activeModules === 1 ? 'módulo ativo' : 'módulos ativos'}
              </span>
            </div>
            {emptySections > 0 ? (
              <button
                type="button"
                data-toggle-empty
                onClick={() => setShowEmpty((v) => !v)}
                className="focus-ring rounded-[999px] px-3 py-1 text-[12px] font-medium transition-opacity hover:opacity-80"
                style={{ backgroundColor: 'var(--surface)', color: 'var(--text-muted)' }}
              >
                {showEmpty
                  ? 'Ocultar seções vazias'
                  : `Mostrar ${emptySections} ${emptySections === 1 ? 'seção vazia' : 'seções vazias'}`}
              </button>
            ) : null}
          </div>
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {data.sections.length === 0 ? (
              <div
                className="glass-surface col-span-full rounded-[14px] p-6 text-center text-[13px]"
                style={{ color: 'var(--text-muted)' }}
              >
                O conteúdo desta cadeira ainda não foi sincronizado.
              </div>
            ) : sections.length === 0 ? (
              <div
                className="glass-surface col-span-full rounded-[14px] p-6 text-center text-[13px]"
                style={{ color: 'var(--text-muted)' }}
              >
                {q ? `Nenhum material encontrado para "${query}".` : 'Nenhuma seção com atividades.'}
              </div>
            ) : (
              sections.map((sec) => (
                <div
                  key={sec.id}
                  data-course-section={sec.id}
                  className="glass-surface space-y-2.5 rounded-[14px] p-4"
                >
                  <div className="flex items-center justify-between px-0.5">
                    <h3 className="text-[14px] font-semibold">{sec.title || 'Seção sem título'}</h3>
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {sec.activities.length} {sec.activities.length === 1 ? 'item' : 'itens'}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {sec.activities.length === 0 ? (
                      <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                        Sem atividades.
                      </p>
                    ) : (
                      sec.activities.map((a) => <ResourceRow key={a.cmid} a={a} />)
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      ) : null}

      {summary && data.attendance ? (
        <section
          data-section="frequencia"
          className={`reveal-item space-y-4${show('attendance') ? '' : ' hidden'}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 className="text-[16px] font-semibold">Frequência</h2>
              <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                Lida do GURI
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'Todas' },
                  { id: 'presente', label: 'Presenças' },
                  { id: 'falta', label: 'Faltas' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  data-att-filter={f.id}
                  aria-pressed={attFilter === f.id}
                  onClick={() => setAttFilter(f.id)}
                  className="focus-ring inline-flex min-h-[44px] items-center rounded-[999px] px-3.5 py-1 text-[12px] font-semibold transition-colors sm:min-h-0 sm:px-3"
                  style={{
                    backgroundColor: attFilter === f.id ? 'var(--accent)' : 'var(--surface)',
                    color: attFilter === f.id ? 'var(--accent-2)' : 'var(--text-muted)',
                  }}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="glass-surface space-y-4 rounded-[14px] p-5" data-attendance-kpis>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(
                [
                  ['Aulas lançadas', summary.aulasLancadas, undefined],
                  ['Presenças', summary.presencas, 'var(--success)'],
                  ['Justificadas', summary.justificadas, 'var(--text-muted)'],
                  ['Faltas', summary.faltas, 'var(--danger)'],
                ] as const
              )
                .filter(([, v]) => v !== null)
                .map(([label, value, color]) => (
                  <div key={label} className="rounded-[12px] p-3.5" style={INSET}>
                    <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                      {label}
                    </p>
                    <p
                      className="mt-1 text-[22px] font-semibold tabular-nums"
                      style={color ? { color } : undefined}
                    >
                      {value !== null ? <NumberTicker value={value} /> : null}
                    </p>
                  </div>
                ))}
            </div>
            {summary.frequencia !== null && margin !== null ? (
              <div className="space-y-1.5" data-attendance-margin>
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[12px]">
                  <span style={{ color: 'var(--text-muted)' }}>Margem em relação ao mínimo de 75%</span>
                  <span
                    className="font-semibold tabular-nums"
                    style={{ color: STATUS_COLOR[summary.status] }}
                  >
                    {percentLabel(summary.frequencia)} atual ({margin >= 0 ? '+' : ''}
                    {percentLabel(margin)})
                  </span>
                </div>
                <div
                  className="relative h-2.5 w-full overflow-hidden rounded-[999px]"
                  style={{ backgroundColor: 'var(--surface-2)' }}
                >
                  <div
                    className="h-full rounded-[999px]"
                    style={{
                      width: `${Math.max(0, Math.min(100, summary.frequencia))}%`,
                      backgroundColor: RING_COLOR[summary.status],
                    }}
                  />
                  <div
                    title="Mínimo obrigatório: 75%"
                    className="absolute top-0 bottom-0 w-0.5"
                    style={{ left: '75%', backgroundColor: 'var(--text)' }}
                  />
                </div>
              </div>
            ) : null}
          </div>

          <div data-attendance-list className="glass-surface space-y-1.5 rounded-[14px] p-3.5">
            {data.attendance.records.length === 0 ? (
              <p
                data-attendance-no-records
                className="p-4 text-center text-[13px]"
                style={{ color: 'var(--text-muted)' }}
              >
                Registros indisponíveis; mostrando o resumo
              </p>
            ) : records.length === 0 ? (
              <p className="p-4 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
                Nenhum registro de aula encontrado.
              </p>
            ) : (
              records.map((r, i) => {
                const st = recordStatus(r.status);
                const tone =
                  st.kind === 'presente'
                    ? { bg: 'var(--success-soft)', color: 'var(--success)', Icon: CheckCircle2 }
                    : st.kind === 'justificada'
                      ? { bg: 'var(--warning-soft)', color: 'var(--warning)', Icon: AlertTriangle }
                      : { bg: 'var(--danger-soft)', color: 'var(--danger)', Icon: XCircle };
                return (
                  <div
                    key={i}
                    data-attendance-record={st.kind}
                    className="flex flex-col justify-between gap-2 rounded-[10px] px-3.5 py-2.5 sm:flex-row sm:items-center"
                    style={{ backgroundColor: 'var(--surface-2)' }}
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2.5 sm:flex-nowrap">
                      <span data-record-date className="shrink-0 text-[12px] font-semibold tabular-nums">
                        {isoToBr(r.date)}
                      </span>
                      {r.tipo ? (
                        <span
                          data-record-type
                          className="shrink-0 rounded-[999px] px-2.5 py-0.5 text-[11px] font-medium"
                          style={{ backgroundColor: 'var(--surface)', color: 'var(--text-muted)' }}
                        >
                          {r.tipo}
                        </span>
                      ) : null}
                      {r.conteudo ? (
                        <p data-record-content className="truncate text-[13px]">
                          {r.conteudo}
                        </p>
                      ) : null}
                    </div>
                    <span
                      data-record-status
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-[999px] px-2.5 py-1 text-[12px] font-semibold"
                      style={{ backgroundColor: tone.bg, color: tone.color }}
                    >
                      <tone.Icon className="h-3.5 w-3.5" />
                      <span>{st.label}</span>
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </section>
      ) : null}

      {delivering ? (
        <SubmissionDialog
          target={{
            cmid: delivering.cmid,
            taskName: delivering.name,
            courseName: course.name,
            dueText: delivering.dueText,
            moodleUrl: moodleUrlOf(delivering.cmid),
          }}
          onClose={() => setDelivering(null)}
        />
      ) : null}
    </main>
  );
}
