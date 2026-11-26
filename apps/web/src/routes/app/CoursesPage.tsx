import type { CourseCard } from '@faculdoug/core';
import { motion } from 'motion/react';
import { Link } from 'react-router';
import { STATUS_COLOR } from '@/components/app/AttendanceRing';
import { courseColorOf } from '@/components/app/CourseDot';
import { StaggerItem } from '@/components/app/Stagger';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { absencesLine, percentLabel } from '@/lib/format';
import { useCourses } from '@/lib/queries';

export const pendingLabel = (n: number): string =>
  n === 0 ? 'Nenhuma pendência' : n === 1 ? '1 pendência' : `${n} pendências`;

function Card({ c }: { c: CourseCard }) {
  return (
    <motion.div whileHover={{ y: -2 }} transition={{ duration: 0.15 }}>
      <Link
        to={`/app/cadeiras/${c.id}`}
        data-course-card={c.id}
        className="flex h-full flex-col gap-2 rounded-card border border-l-4 border-border bg-surface p-4 shadow-card transition-colors hover:bg-surface-2/50"
        style={{ borderLeftColor: courseColorOf(c.color) }}
      >
        <span className="font-semibold text-text" data-course-name>
          {c.name}
        </span>
        <span className="text-sm text-text-muted" data-pending>
          {pendingLabel(c.pendingCount)}
        </span>
        {c.attendance ? (
          <span className="flex items-center gap-2 text-sm text-text-muted" data-attendance-mini={c.attendance.status}>
            <span aria-hidden className="inline-block size-2.5 shrink-0 rounded-full" style={{ backgroundColor: STATUS_COLOR[c.attendance.status] }} />
            {c.attendance.frequencia === null
              ? 'Sem aulas lançadas'
              : `Frequência ${percentLabel(c.attendance.frequencia)} · ${absencesLine(c.attendance.faltas, c.attendance.aulasLancadas)}`}
          </span>
        ) : null}
        {c.badges.includes('sem-moodle') ? (
          <Badge variant="secondary" className="w-fit">
            Sem Moodle
          </Badge>
        ) : null}
      </Link>
    </motion.div>
  );
}

function Grid({ cards }: { cards: CourseCard[] }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {cards.map((c, i) => (
        <StaggerItem key={c.id} index={i}>
          <Card c={c} />
        </StaggerItem>
      ))}
    </ul>
  );
}

function Loading() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-24 rounded-card" />
      ))}
    </div>
  );
}

function Current() {
  const { data } = useCourses('current');
  if (!data) return <Loading />;
  if (data.length === 0) return <p className="text-sm text-text-muted">Nenhuma cadeira neste semestre.</p>;
  return <Grid cards={data} />;
}

/** Agrupa na ordem que a API devolve (termo decrescente, sem semestre por último). */
function groupByTerm(cards: CourseCard[]) {
  const groups: { label: string; cards: CourseCard[] }[] = [];
  for (const c of cards) {
    const label = c.term?.label ?? 'Sem semestre';
    const last = groups.at(-1);
    if (last?.label === label) last.cards.push(c);
    else groups.push({ label, cards: [c] });
  }
  return groups;
}

function Past() {
  const { data } = useCourses('past');
  if (!data) return <Loading />;
  if (data.length === 0) return <p className="text-sm text-text-muted">Nenhuma cadeira de semestres anteriores.</p>;
  return (
    <div className="flex flex-col gap-8">
      {groupByTerm(data).map((g) => (
        <section key={g.label} data-term-group={g.label} aria-label={g.label}>
          <h2 className="mb-3 text-lg font-semibold text-text">{g.label}</h2>
          <Grid cards={g.cards} />
        </section>
      ))}
    </div>
  );
}

/** Cadeiras: abas Semestre atual e Anteriores (design.md §8.5). */
export default function CoursesPage() {
  return (
    <div className="mx-auto max-w-5xl">
      <Tabs defaultValue="atual">
        <TabsList>
          <TabsTrigger value="atual" data-tab="atual">
            Semestre atual
          </TabsTrigger>
          <TabsTrigger value="anteriores" data-tab="anteriores">
            Anteriores
          </TabsTrigger>
        </TabsList>
        <TabsContent value="atual" className="mt-6" data-tab-panel="atual">
          <Current />
        </TabsContent>
        <TabsContent value="anteriores" className="mt-6" data-tab-panel="anteriores">
          <Past />
        </TabsContent>
      </Tabs>
    </div>
  );
}
