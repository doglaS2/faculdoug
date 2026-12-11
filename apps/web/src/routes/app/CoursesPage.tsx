import type { CourseCard } from '@faculdoug/core';
import { ArrowUpRight, ChevronRight, Layers, Search, Sparkles } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router';
import { attendanceTintVar, attendanceToneVar, DesignRing } from '@/components/app/DesignRing';
import { absencesLine, percentLabel } from '@/lib/format';
import { useCourses } from '@/lib/queries';

// Cadeiras copiado de docs/designs/cadeiras/cadeiras.html (design.md §13.4, emenda F5.6), com os dados da API.
// A moldura fica no AppShell. O clique no card abre o detalhe da cadeira (§8.5), no lugar do pop-up do .html.

export const pendingLabel = (n: number): string =>
  n === 0 ? 'Nenhuma pendência' : n === 1 ? '1 pendência' : `${n} pendências`;

/** Agrupa na ordem que a API devolve (termo decrescente, sem semestre por último). */
function groupByTerm(cards: CourseCard[]) {
  const groups: { semesterLabel: string; courses: CourseCard[] }[] = [];
  for (const c of cards) {
    const label = c.term?.label ?? 'Sem semestre';
    const last = groups.at(-1);
    if (last?.semesterLabel === label) last.courses.push(c);
    else groups.push({ semesterLabel: label, courses: [c] });
  }
  return groups;
}

/** `.reveal-card` do .html: entra com atraso de 45 ms por card (até 320 ms) quando ganha a classe `shown`. */
function useReveal(deps: unknown[]) {
  const [shown, setShown] = useState(false);
  useLayoutEffect(() => {
    setShown(false);
    const id = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return (idx: number) => ({
    className: `reveal-card${shown ? ' shown' : ''}`,
    style: { animationDelay: `${Math.min(idx * 45, 320)}ms` } as CSSProperties,
  });
}

/** Selo `sem-moodle` (§13.4 item 6), no estilo da pílula de pendências. */
function SemMoodleBadge() {
  return (
    <span
      data-sem-moodle
      className="inline-flex items-center gap-1.5 rounded-[999px] px-3 py-1 text-[12px] font-semibold"
      style={{ backgroundColor: 'var(--surface)', color: 'var(--text-muted)' }}
    >
      Sem Moodle
    </span>
  );
}

const TABS = [
  { id: 'atual', label: 'Semestre atual' },
  { id: 'anteriores', label: 'Anteriores' },
] as const;

/** Cadeiras: abas Semestre atual e Anteriores (design.md §8.5 e §13.4). */
export default function CoursesPage() {
  const navigate = useNavigate();
  const { data: currentCourses } = useCourses('current');
  const { data: pastCourses } = useCourses('past');
  const [tab, setTab] = useState<'atual' | 'anteriores'>('atual');
  const [search, setSearch] = useState('');
  const tablistRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [slider, setSlider] = useState<{ width: number; left: number }>({ width: 0, left: 0 });
  const currentCount = currentCourses?.length;
  const pastCount = pastCourses?.length;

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
  }, [tab, currentCount, pastCount]);

  const q = search.trim().toLowerCase();
  const pastSemesters = useMemo(() => groupByTerm(pastCourses ?? []), [pastCourses]);
  const filteredPast = useMemo(
    () =>
      pastSemesters
        .map((g) => ({ ...g, courses: q ? g.courses.filter((c) => c.name.toLowerCase().includes(q)) : g.courses }))
        .filter((g) => g.courses.length > 0),
    [pastSemesters, q],
  );
  const reveal = useReveal([tab, q, currentCourses, pastCourses]);
  const openCourse = (id: string) => void navigate(`/app/cadeiras/${id}`);

  return (
    <main className="mx-auto w-full max-w-[1200px] flex-1 space-y-4 px-4 pt-1 pb-2 sm:space-y-6 sm:py-5 lg:px-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div
          ref={tablistRef}
          role="tablist"
          aria-label="Período das cadeiras"
          className="glass-surface relative grid w-full grid-cols-2 items-center gap-1 rounded-[999px] p-1.5 sm:inline-flex sm:w-auto"
        >
          <span
            className="tab-slider-pill"
            aria-hidden="true"
            style={{ width: `${slider.width}px`, transform: `translate3d(${slider.left}px, 0, 0)` }}
          />
          {TABS.map((t) => {
            const count = t.id === 'atual' ? currentCount : pastCount;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                ref={(el) => {
                  tabRefs.current[t.id] = el;
                }}
                type="button"
                role="tab"
                data-tab={t.id}
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className="focus-ring relative z-10 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[999px] px-3.5 text-[13.5px] font-semibold transition-colors sm:h-auto sm:min-h-0 sm:px-4 sm:py-2 sm:text-[14px]"
                style={{ color: active ? 'var(--primary-fg)' : 'var(--text-muted)' }}
              >
                <span className="truncate">{t.label}</span>
                {typeof count === 'number' ? (
                  <span
                    className="inline-flex min-w-[20px] items-center justify-center rounded-[999px] px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums"
                    style={
                      active
                        ? { backgroundColor: 'rgba(255, 255, 255, 0.22)', color: 'var(--primary-fg)' }
                        : { backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }
                    }
                  >
                    {count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className={`${tab === 'anteriores' ? '' : 'hidden '}relative w-full sm:w-64`}>
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 z-10 h-4 w-4 -translate-y-1/2 sm:left-3"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            id="course-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar cadeira..."
            aria-label="Buscar cadeira anterior"
            className="glass-surface focus-ring h-11 w-full rounded-[12px] pl-10 pr-3 text-[16px] sm:h-10 sm:rounded-[10px] sm:pl-9 sm:text-[14px]"
            style={{ color: 'var(--text)' }}
          />
        </div>
      </div>

      <div id="courses-stage">
        {tab === 'atual' ? (
          <div data-tab-panel="atual" aria-label="Semestre atual" className="cards-grid-3 grid grid-cols-1 gap-3.5 sm:gap-5 md:grid-cols-3">
            {!currentCourses ? (
              [0, 1, 2].map((i) => <div key={i} aria-busy="true" className="glass-surface h-44 animate-pulse rounded-[18px] sm:rounded-[14px]" />)
            ) : currentCourses.length === 0 ? (
              <p className="py-10 text-center text-[14px] md:col-span-3" style={{ color: 'var(--text-muted)' }}>
                Nenhuma cadeira neste semestre.
              </p>
            ) : (
              currentCourses.map((course, idx) => {
                const a = course.attendance;
                const tone = a ? attendanceToneVar(a.status) : 'var(--accent-2)';
                const r = reveal(idx);
                return (
                  <button
                    key={course.id}
                    type="button"
                    data-course-card={course.id}
                    onClick={() => openCourse(course.id)}
                    className={`course-card ${r.className} focus-ring flex h-full flex-col justify-between gap-3.5 rounded-[18px] p-4 text-left active:scale-[0.985] sm:gap-5 sm:rounded-[14px] sm:p-6${a ? '' : ' glass-surface'}`}
                    style={{
                      ...r.style,
                      ...(a ? { background: attendanceTintVar(a.status), boxShadow: 'var(--glass-card-shadow)' } : {}),
                    }}
                  >
                    <div className="w-full space-y-3 sm:space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="course-icon-box flex h-9 w-9 items-center justify-center rounded-[10px] sm:h-11 sm:w-11 sm:rounded-[12px]"
                          style={{ backgroundColor: 'var(--surface)', color: 'var(--accent-2)', boxShadow: 'var(--glass-btn-shadow)' }}
                        >
                          <Layers className="h-4 w-4 sm:h-5 sm:w-5" />
                        </span>
                        <span className="flex flex-wrap items-center justify-end gap-1.5">
                          {course.badges.includes('sem-moodle') ? <SemMoodleBadge /> : null}
                          <span
                            data-pending
                            className="inline-flex items-center gap-1.5 rounded-[999px] px-2.5 py-1 text-[11.5px] font-semibold sm:px-3 sm:text-[12px]"
                            style={{ backgroundColor: 'var(--surface)', color: course.pendingCount > 0 ? tone : 'var(--text-muted)' }}
                          >
                            {course.pendingCount > 0 ? (
                              <span className="h-1.5 w-1.5 rounded-full animate-pulse" style={{ backgroundColor: tone }} />
                            ) : null}
                            {pendingLabel(course.pendingCount)}
                          </span>
                        </span>
                      </div>
                      <h2 data-course-name className="text-[16px] font-semibold leading-snug sm:text-[18px]" style={{ color: 'var(--text)' }}>
                        {course.name}
                      </h2>
                    </div>

                    {a ? (
                      <div className="flex w-full items-center gap-3 rounded-[13px] p-3 sm:gap-3.5 sm:rounded-[14px] sm:p-3.5" style={{ backgroundColor: 'var(--surface)' }}>
                        <DesignRing
                          size="course"
                          percentage={a.frequencia ?? 0}
                          label={a.frequencia === null ? '' : percentLabel(a.frequencia)}
                          toneVar={tone}
                          ringValue={a.frequencia === null ? 'none' : String(a.frequencia)}
                        />
                        <div className="min-w-0 flex-1 space-y-0.5" data-attendance-mini={a.status}>
                          {a.frequencia === null ? (
                            <p className="text-[12px] font-semibold" style={{ color: 'var(--text)' }}>
                              Sem aulas lançadas
                            </p>
                          ) : (
                            <>
                              <p className="text-[12.5px] font-semibold sm:text-[12px]" style={{ color: 'var(--text)' }}>
                                Frequência {percentLabel(a.frequencia)}
                              </p>
                              <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                                {absencesLine(a.faltas, a.aulasLancadas)}
                              </p>
                            </>
                          )}
                        </div>
                        <ArrowUpRight className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                      </div>
                    ) : null}
                  </button>
                );
              })
            )}
          </div>
        ) : (
          <div data-tab-panel="anteriores" aria-label="Cadeiras anteriores" className="space-y-6 sm:space-y-8">
            {!pastCourses ? (
              <div aria-busy="true" className="glass-surface h-44 animate-pulse rounded-[18px] sm:rounded-[14px]" />
            ) : pastCourses.length === 0 ? (
              <p className="py-10 text-center text-[14px]" style={{ color: 'var(--text-muted)' }}>
                Nenhuma cadeira de semestres anteriores.
              </p>
            ) : filteredPast.length === 0 ? (
              <p data-search-empty className="py-10 text-center text-[14px]" style={{ color: 'var(--text-muted)' }}>
                Nenhuma cadeira encontrada para "{search}".
              </p>
            ) : (
              (() => {
                let idx = 0;
                return filteredPast.map((sem) => (
                  <section key={sem.semesterLabel} className="space-y-3 sm:space-y-3.5" data-term-group={sem.semesterLabel}>
                    <div className="flex items-center gap-2.5 px-0.5 sm:px-0">
                      <span
                        className="flex h-7 w-7 items-center justify-center rounded-[999px]"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                      </span>
                      <h2 className="text-[16px] font-semibold sm:text-[18px]" style={{ color: 'var(--text)' }}>
                        {sem.semesterLabel}
                      </h2>
                    </div>
                    <div className="cards-grid-3 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
                      {sem.courses.map((course) => {
                        const r = reveal(idx++);
                        return (
                          <button
                            key={course.id}
                            type="button"
                            data-course-card={course.id}
                            onClick={() => openCourse(course.id)}
                            className={`course-card ${r.className} glass-surface focus-ring flex items-center gap-3.5 rounded-[16px] p-3.5 text-left active:scale-[0.985] sm:items-start sm:rounded-[14px] sm:p-4`}
                            style={r.style}
                          >
                            <span
                              className="course-icon-box flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px]"
                              style={{ backgroundColor: 'var(--surface-2)', color: 'var(--accent-2)' }}
                            >
                              <Layers className="h-4 w-4" />
                            </span>
                            <div className="min-w-0 flex-1 space-y-0.5 sm:space-y-1">
                              <p data-course-name className="text-[14px] font-semibold leading-snug" style={{ color: 'var(--text)' }}>
                                {course.name}
                              </p>
                              <p data-pending className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                                {pendingLabel(course.pendingCount)}
                              </p>
                              {course.badges.includes('sem-moodle') ? <SemMoodleBadge /> : null}
                            </div>
                            <ChevronRight className="h-4 w-4 shrink-0 opacity-40 sm:hidden" aria-hidden="true" />
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ));
              })()
            )}
          </div>
        )}
      </div>
    </main>
  );
}
