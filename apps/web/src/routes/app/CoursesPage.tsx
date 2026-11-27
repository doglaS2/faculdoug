import type { CourseCard } from '@faculdoug/core';
import { ArrowUpRight, Layers, Search, Sparkles } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { attendanceToneVar, DesignRing } from '@/components/app/DesignRing';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/app/design-card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { absencesLine, percentLabel } from '@/lib/format';
import { useCourses } from '@/lib/queries';

// Cadeiras portado de docs/designs/cadeiras/CadeirasScreen.tsx (design.md §13.4). A moldura fica no AppShell.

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

function Loading() {
  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-3" aria-busy="true">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-44 rounded-[14px] bg-[var(--surface)]" />
      ))}
    </div>
  );
}

function SemMoodleBadge() {
  return (
    <Badge
      variant="secondary"
      className="rounded-[999px] bg-[var(--surface-2)] px-3 py-1 text-[12px] font-semibold text-[var(--text-muted)]"
    >
      Sem Moodle
    </Badge>
  );
}

/** Cadeiras: abas Semestre atual e Anteriores (design.md §8.5 e §13.4). */
export default function CoursesPage() {
  const prefersReducedMotion = useReducedMotion();
  const navigate = useNavigate();
  const { data: currentCourses } = useCourses('current');
  const { data: pastCourses } = useCourses('past');
  const [activeTab, setActiveTab] = useState<'atual' | 'anteriores'>('atual');
  const [searchTerm, setSearchTerm] = useState('');

  const normalizedQuery = searchTerm.trim().toLowerCase();
  const pastSemesters = useMemo(() => groupByTerm(pastCourses ?? []), [pastCourses]);
  const filteredPastSemesters = useMemo(() => {
    if (!normalizedQuery) return pastSemesters;
    return pastSemesters
      .map((group) => ({ ...group, courses: group.courses.filter((c) => c.name.toLowerCase().includes(normalizedQuery)) }))
      .filter((g) => g.courses.length > 0);
  }, [pastSemesters, normalizedQuery]);

  const openCourse = (id: string) => void navigate(`/app/cadeiras/${id}`);

  return (
    <motion.main
      initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: prefersReducedMotion ? 0 : 0.28 }}
      className="mx-auto w-full max-w-[1200px] flex-1 space-y-6 px-4 py-5 lg:px-8"
    >
      {/* Controls Row: Glass Segmented Tabs + Search (when viewing Anteriores) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Período das cadeiras"
          className="inline-flex items-center gap-1 rounded-[999px] bg-[var(--surface)] p-1.5 shadow-xs"
        >
          {(
            [
              { id: 'atual', label: 'Semestre atual' },
              { id: 'anteriores', label: 'Anteriores' },
            ] as const
          ).map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-tab={tab.id}
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className={`relative rounded-[999px] px-4 py-2 text-[14px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                  selected ? 'text-[var(--primary-fg)]' : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                {selected && (
                  <motion.span
                    layoutId="cadeiras-tab-pill"
                    transition={prefersReducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-[999px] bg-[var(--primary)] shadow-xs"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {activeTab === 'anteriores' && (
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <Input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar cadeira..."
              aria-label="Buscar cadeira anterior"
              className="h-10 rounded-[10px] border-0 bg-[var(--surface)] pl-9 text-[14px] text-[var(--text)] shadow-xs placeholder:text-[var(--text-muted)] focus-visible:ring-[var(--ring)]"
            />
          </div>
        )}
      </div>

      {/* TAB CONTENT */}
      <AnimatePresence mode="wait">
        {activeTab === 'atual' ? (
          <motion.section
            key="atual"
            data-tab-panel="atual"
            initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.24 }}
            aria-label="Semestre atual"
            className="grid grid-cols-1 gap-5 md:grid-cols-3"
          >
            {!currentCourses ? (
              <div className="md:col-span-3">
                <Loading />
              </div>
            ) : currentCourses.length === 0 ? (
              <p className="text-[14px] text-[var(--text-muted)] md:col-span-3">Nenhuma cadeira neste semestre.</p>
            ) : (
              currentCourses.map((course, idx) => {
                const a = course.attendance;
                const toneVar = a ? attendanceToneVar(a.status) : 'var(--text-muted)';
                return (
                  <motion.div
                    key={course.id}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: prefersReducedMotion ? 0 : 0.24, delay: prefersReducedMotion ? 0 : idx * 0.05 }}
                  >
                    <Card
                      data-course-card={course.id}
                      onClick={() => openCourse(course.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openCourse(course.id);
                        }
                      }}
                      className="group h-full cursor-pointer border-0 rounded-[14px] bg-[var(--surface)] shadow-xs transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                    >
                      <CardContent className="flex h-full flex-col justify-between gap-5 p-6">
                        <div className="space-y-4">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              aria-hidden="true"
                              className="flex h-11 w-11 items-center justify-center rounded-[12px] bg-[var(--accent)] text-[var(--accent-2)] transition-transform group-hover:scale-105"
                            >
                              <Layers className="h-5 w-5" />
                            </span>

                            <span className="flex flex-wrap items-center justify-end gap-1.5">
                              {course.badges.includes('sem-moodle') ? <SemMoodleBadge /> : null}
                              <Badge
                                variant="secondary"
                                data-pending
                                className="rounded-[999px] bg-[var(--surface-2)] px-3 py-1 text-[12px] font-semibold"
                                style={{ color: course.pendingCount > 0 ? 'var(--text)' : 'var(--text-muted)' }}
                              >
                                {pendingLabel(course.pendingCount)}
                              </Badge>
                            </span>
                          </div>

                          <h2 data-course-name className="text-[18px] font-semibold leading-snug text-[var(--text)]">
                            {course.name}
                          </h2>
                        </div>

                        {a ? (
                          <div className="flex items-center justify-between gap-4 rounded-[14px] bg-[var(--surface-2)] p-3.5">
                            <DesignRing
                              percentage={a.frequencia ?? 0}
                              label={a.frequencia === null ? '' : percentLabel(a.frequencia)}
                              toneVar={toneVar}
                              ringValue={a.frequencia === null ? 'none' : String(a.frequencia)}
                            />
                            <div className="min-w-0 flex-1 space-y-0.5" data-attendance-mini={a.status}>
                              {a.frequencia === null ? (
                                <p className="text-[12px] font-semibold text-[var(--text)]">Sem aulas lançadas</p>
                              ) : (
                                <>
                                  <p className="text-[12px] font-semibold text-[var(--text)]">
                                    Frequência {percentLabel(a.frequencia)}
                                  </p>
                                  <p className="text-[12px] text-[var(--text-muted)]">{absencesLine(a.faltas, a.aulasLancadas)}</p>
                                </>
                              )}
                            </div>
                            <ArrowUpRight className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                          </div>
                        ) : null}
                      </CardContent>
                    </Card>
                  </motion.div>
                );
              })
            )}
          </motion.section>
        ) : (
          <motion.section
            key="anteriores"
            data-tab-panel="anteriores"
            initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.24 }}
            aria-label="Cadeiras anteriores"
            className="space-y-8"
          >
            {!pastCourses ? (
              <Loading />
            ) : pastCourses.length === 0 ? (
              <p className="text-[14px] text-[var(--text-muted)]">Nenhuma cadeira de semestres anteriores.</p>
            ) : (
              filteredPastSemesters.map((semester) => (
                <div key={semester.semesterLabel} className="space-y-3.5" data-term-group={semester.semesterLabel}>
                  <div className="flex items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="flex h-7 w-7 items-center justify-center rounded-[999px] bg-[var(--accent)] text-[var(--accent-2)]"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                    </span>
                    <h2 className="text-[18px] font-semibold text-[var(--text)]">{semester.semesterLabel}</h2>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {semester.courses.map((course, idx) => (
                      <motion.button
                        key={course.id}
                        type="button"
                        data-course-card={course.id}
                        initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: prefersReducedMotion ? 0 : 0.22, delay: prefersReducedMotion ? 0 : idx * 0.04 }}
                        onClick={() => openCourse(course.id)}
                        className="group flex items-start gap-3.5 rounded-[14px] bg-[var(--surface)] p-4 text-left shadow-xs transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                      >
                        <span
                          aria-hidden="true"
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--surface-2)] text-[var(--accent-2)] transition-transform group-hover:scale-105"
                        >
                          <Layers className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1 space-y-1">
                          <p data-course-name className="text-[14px] font-semibold leading-snug text-[var(--text)]">
                            {course.name}
                          </p>
                          <p data-pending className="text-[12px] text-[var(--text-muted)]">
                            {pendingLabel(course.pendingCount)}
                          </p>
                          {course.badges.includes('sem-moodle') ? <SemMoodleBadge /> : null}
                        </div>
                      </motion.button>
                    ))}
                  </div>
                </div>
              ))
            )}
          </motion.section>
        )}
      </AnimatePresence>
    </motion.main>
  );
}
