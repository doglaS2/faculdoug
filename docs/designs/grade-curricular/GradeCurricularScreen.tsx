import * as React from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BookOpen,
  Calendar,
  Clock,
  FileText,
  GitBranch,
  Home,
  Layers,
  Moon,
  MoreHorizontal,
  RefreshCw,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { GlassSurface } from './GlassSurface';

export type CurriculumArea = 'math' | 'comp' | 'es' | 'prof' | 'undef';

export interface CurriculumCourse {
  id: string;
  name: string;
  semester: number;
  area: CurriculumArea;
  prereqs: string[];
}

export interface GradeCurricularScreenProps {
  studentName?: string;
  studentInitial?: string;
  lastUpdatedLabel?: string;
  unreadCount?: number;
  courses?: CurriculumCourse[];
  theme?: 'light' | 'dark';
  onThemeChange?: (next: 'light' | 'dark') => void;
  onSync?: () => void;
  onNavigate?: (route: string) => void;
}

export const AREA_META: Record<CurriculumArea, { label: string; colorVar: string }> = {
  math: { label: 'Fundamentos da Matemática', colorVar: 'var(--warning)' },
  comp: { label: 'Fundamentos da Computação', colorVar: 'var(--primary)' },
  es: { label: 'Engenharia de Software', colorVar: 'var(--success)' },
  prof: { label: 'Contexto Profissional', colorVar: 'var(--accent-2)' },
  undef: { label: 'Não Definido', colorVar: 'var(--text-muted)' },
};

export const DEFAULT_COURSES: CurriculumCourse[] = [
  // 1º Semestre (Ímpar)
  { id: 'lm', name: 'Lógica Matemática', semester: 1, area: 'math', prereqs: [] },
  { id: 'md', name: 'Matemática Discreta', semester: 1, area: 'math', prereqs: [] },
  { id: 'ap', name: 'Algoritmos e Programação', semester: 1, area: 'comp', prereqs: [] },
  { id: 'rp1', name: 'Resolução de Problemas I', semester: 1, area: 'es', prereqs: [] },
  // 2º Semestre (Par)
  { id: 'bd', name: 'Banco de Dados', semester: 2, area: 'comp', prereqs: [] },
  { id: 'poo', name: 'Programação Orientada a Objetos', semester: 2, area: 'comp', prereqs: ['ap'] },
  { id: 'rp2', name: 'Resolução de Problemas II', semester: 2, area: 'es', prereqs: [] },
  { id: 'ihc', name: 'Interação Humano-Computador', semester: 2, area: 'es', prereqs: [] },
  { id: 'cs', name: 'Computação e Sociedade', semester: 2, area: 'prof', prereqs: [] },
  // 3º Semestre (Ímpar)
  { id: 'aoc', name: 'Arquitetura e Organização de Computadores', semester: 3, area: 'comp', prereqs: [] },
  { id: 'ed', name: 'Estruturas de Dados', semester: 3, area: 'comp', prereqs: ['poo'] },
  { id: 'lf', name: 'Linguagens Formais', semester: 3, area: 'comp', prereqs: [] },
  { id: 'aps', name: 'Análise e Projeto de Software', semester: 3, area: 'es', prereqs: ['poo'] },
  { id: 'rp3', name: 'Resolução de Problemas III', semester: 3, area: 'es', prereqs: ['rp1'] },
  { id: 'ic', name: 'Inovação e Criatividade', semester: 3, area: 'prof', prereqs: [] },
  // 4º Semestre (Par)
  { id: 'pe', name: 'Probabilidade e Estatística', semester: 4, area: 'math', prereqs: [] },
  { id: 'apa', name: 'Análise e Projeto de Algoritmo', semester: 4, area: 'comp', prereqs: ['ed'] },
  { id: 'so', name: 'Sistemas Operacionais', semester: 4, area: 'comp', prereqs: [] },
  { id: 'pqs', name: 'Processo e Qualidade de Software', semester: 4, area: 'es', prereqs: [] },
  { id: 'rp4', name: 'Resolução de Problemas IV', semester: 4, area: 'es', prereqs: ['rp2', 'aps'] },
  { id: 'vv', name: 'Verificação e Validação', semester: 4, area: 'es', prereqs: [] },
  // 5º Semestre (Ímpar)
  { id: 'rc', name: 'Redes de Computadores', semester: 5, area: 'comp', prereqs: [] },
  { id: 'ma', name: 'Medição e Análise', semester: 5, area: 'es', prereqs: [] },
  { id: 'rp5', name: 'Resolução de Problemas V', semester: 5, area: 'es', prereqs: ['rp1', 'rp2', 'poo', 'aps'] },
  { id: 'ae', name: 'Administração e Empreendedorismo', semester: 5, area: 'prof', prereqs: [] },
  { id: 'cccg5', name: 'CCCGs', semester: 5, area: 'undef', prereqs: [] },
  // 6º Semestre (Par)
  { id: 'mpa', name: 'Metodologia da Pesquisa Acadêmica', semester: 6, area: 'es', prereqs: [] },
  { id: 'rp6', name: 'Resolução de Problemas VI', semester: 6, area: 'es', prereqs: ['rp1', 'rp2', 'poo', 'aps'] },
  { id: 'cccg6', name: 'CCCGs', semester: 6, area: 'undef', prereqs: [] },
  // 7º Semestre (Ímpar)
  { id: 'ee', name: 'Engenharia Econômica', semester: 7, area: 'prof', prereqs: [] },
  { id: 'el', name: 'Ética e Legislação', semester: 7, area: 'prof', prereqs: [] },
  { id: 'tcc1', name: 'Trabalho de Conclusão de Curso I', semester: 7, area: 'es', prereqs: [] },
  { id: 'cccg7', name: 'CCCGs', semester: 7, area: 'undef', prereqs: [] },
  // 8º Semestre (Par)
  { id: 'tc', name: 'Teoria da Computação', semester: 8, area: 'comp', prereqs: ['md'] },
  { id: 'tcc2', name: 'Trabalho de Conclusão de Curso II', semester: 8, area: 'es', prereqs: ['tcc1'] },
  { id: 'cccg8', name: 'CCCGs', semester: 8, area: 'undef', prereqs: [] },
  // 9º Semestre (Ímpar)
  { id: 'eo', name: 'Estágio Obrigatório', semester: 9, area: 'prof', prereqs: [] },
];

function computeDependencyGraph(courses: CurriculumCourse[], selectedId: string | null) {
  const byId = new Map(courses.map((c) => [c.id, c]));
  const dependentsMap = new Map<string, string[]>();
  courses.forEach((c) => {
    c.prereqs.forEach((p) => {
      const list = dependentsMap.get(p) ?? [];
      list.push(c.id);
      dependentsMap.set(p, list);
    });
  });

  if (!selectedId || !byId.has(selectedId)) {
    return {
      ancestors: new Set<string>(),
      descendants: new Set<string>(),
      activeEdges: [] as Array<{ from: string; to: string; kind: 'prereq' | 'blocks' }>,
    };
  }

  const ancestors = new Set<string>();
  const descendants = new Set<string>();
  const activeEdges: Array<{ from: string; to: string; kind: 'prereq' | 'blocks' }> = [];

  const upQueue = [selectedId];
  while (upQueue.length > 0) {
    const cur = upQueue.shift()!;
    const node = byId.get(cur);
    if (!node) continue;
    node.prereqs.forEach((p) => {
      activeEdges.push({ from: p, to: cur, kind: 'prereq' });
      if (!ancestors.has(p)) {
        ancestors.add(p);
        upQueue.push(p);
      }
    });
  }

  const downQueue = [selectedId];
  while (downQueue.length > 0) {
    const cur = downQueue.shift()!;
    const deps = dependentsMap.get(cur) ?? [];
    deps.forEach((d) => {
      activeEdges.push({ from: cur, to: d, kind: 'blocks' });
      if (!descendants.has(d)) {
        descendants.add(d);
        downQueue.push(d);
      }
    });
  }

  return { ancestors, descendants, activeEdges };
}

export function GradeCurricularScreen({
  studentName = 'Ana',
  studentInitial = 'A',
  lastUpdatedLabel = 'Atualizado há 8 minutos',
  unreadCount = 3,
  courses = DEFAULT_COURSES,
  theme = 'dark',
  onThemeChange,
  onSync,
  onNavigate,
}: GradeCurricularScreenProps) {
  const prefersReducedMotion = useReducedMotion();
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [areaFilter, setAreaFilter] = React.useState<CurriculumArea | 'all'>('all');
  const [showAllLines, setShowAllLines] = React.useState(false);

  const boardRef = React.useRef<HTMLDivElement | null>(null);
  const cardRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});
  const [svgPaths, setSvgPaths] = React.useState<
    Array<{ id: string; d: string; kind: 'prereq' | 'blocks' | 'ambient' }>
  >([]);
  const [boardSize, setBoardSize] = React.useState({ w: 0, h: 0 });

  const { ancestors, descendants, activeEdges } = React.useMemo(
    () => computeDependencyGraph(courses, selectedId),
    [courses, selectedId]
  );

  const selectedCourse = React.useMemo(
    () => courses.find((c) => c.id === selectedId) ?? null,
    [courses, selectedId]
  );

  const semesters = React.useMemo(() => {
    const grouped = new Map<number, CurriculumCourse[]>();
    for (let s = 1; s <= 9; s += 1) grouped.set(s, []);
    courses.forEach((c) => {
      const list = grouped.get(c.semester) ?? [];
      list.push(c);
      grouped.set(c.semester, list);
    });
    return Array.from(grouped.entries());
  }, [courses]);

  const recalcPaths = React.useCallback(() => {
    const board = boardRef.current;
    if (!board) return;
    const bRect = board.getBoundingClientRect();
    setBoardSize({ w: board.scrollWidth, h: board.scrollHeight });

    const activeKeys = new Set(activeEdges.map((e) => `${e.from}->${e.to}`));
    const ambientEdges = showAllLines
      ? courses.flatMap((c) =>
          c.prereqs
            .filter((p) => !activeKeys.has(`${p}->${c.id}`))
            .map((p) => ({ from: p, to: c.id, kind: 'ambient' as const }))
        )
      : [];
    const edgesToDraw = [...ambientEdges, ...activeEdges];

    const nextPaths: Array<{ id: string; d: string; kind: 'prereq' | 'blocks' | 'ambient' }> = [];
    edgesToDraw.forEach((edge, idx) => {
      const fromEl = cardRefs.current[edge.from];
      const toEl = cardRefs.current[edge.to];
      if (!fromEl || !toEl) return;
      const fr = fromEl.getBoundingClientRect();
      const tr = toEl.getBoundingClientRect();
      const x1 = fr.right - bRect.left + board.scrollLeft;
      const y1 = fr.top + fr.height / 2 - bRect.top + board.scrollTop;
      const x2 = tr.left - bRect.left + board.scrollLeft;
      const y2 = tr.top + tr.height / 2 - bRect.top + board.scrollTop;
      const midX = x1 + (x2 - x1) * 0.5;
      const d = Math.abs(y1 - y2) < 4
        ? `M ${x1} ${y1} L ${x2} ${y2}`
        : `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`;
      nextPaths.push({ id: `${edge.from}-${edge.to}-${idx}`, d, kind: edge.kind });
    });
    setSvgPaths(nextPaths);
  }, [activeEdges, courses, selectedId, showAllLines]);

  React.useLayoutEffect(() => {
    recalcPaths();
    window.addEventListener('resize', recalcPaths);
    return () => window.removeEventListener('resize', recalcPaths);
  }, [recalcPaths]);

  const isDark = theme === 'dark';

  const navItems = [
    { id: 'inicio', label: 'Início', icon: Home },
    { id: 'cadeiras', label: 'Cadeiras', icon: BookOpen },
    { id: 'grade', label: 'Grade', icon: GitBranch, active: true },
    { id: 'calendario', label: 'Calendário', icon: Calendar },
    { id: 'horas', label: 'Horas', icon: Clock },
    { id: 'anotacoes', label: 'Anotações', icon: FileText },
    { id: 'notificacoes', label: 'Notificações', icon: Bell, badge: unreadCount },
  ];

  return (
    <div
      className="relative flex min-h-screen w-full"
      style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}
    >
      {/* Borderless Sidebar */}
      <aside
        aria-label="Navegação principal"
        className="hidden w-[248px] shrink-0 flex-col justify-between px-4 py-6 lg:flex"
        style={{ backgroundColor: 'var(--surface)' }}
      >
        <div className="space-y-7">
          <div className="flex items-center gap-3 px-2">
            <span
              className="flex h-10 w-10 items-center justify-center rounded-[999px] text-[14px] font-semibold"
              style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
            >
              {studentInitial}
            </span>
            <div className="min-w-0">
              <p className="truncate text-[14px] font-semibold">{studentName}</p>
              <p className="truncate text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {lastUpdatedLabel}
              </p>
            </div>
          </div>
          <div className="space-y-2">
            <p className="px-3 text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Menu
            </p>
            <nav className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={item.active ? 'page' : undefined}
                    onClick={() => onNavigate?.(item.id)}
                    className="flex w-full items-center justify-between rounded-[10px] px-3 py-2.5 text-[14px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
                    style={{
                      backgroundColor: item.active ? 'var(--accent)' : 'transparent',
                      color: item.active ? 'var(--accent-2)' : 'var(--text-muted)',
                      outlineColor: 'var(--ring)',
                    }}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    {item.badge && item.badge > 0 ? (
                      <span
                        className="flex h-5 min-w-5 items-center justify-center rounded-[999px] px-1.5 text-[11px] font-semibold"
                        style={{ backgroundColor: 'var(--danger)', color: 'var(--primary-fg)' }}
                      >
                        {item.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate?.('configuracoes')}
          className="flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-[14px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
          style={{ color: 'var(--text-muted)', outlineColor: 'var(--ring)' }}
        >
          <Settings className="h-4 w-4 shrink-0" />
          <span>Configurações</span>
        </button>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col pb-24 lg:pb-6">
        <header className="flex h-16 items-center justify-end gap-3 px-4 pt-2 lg:px-8">
          <h1 className="sr-only">Grade Curricular — Engenharia de Software</h1>
          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label="Alternar tema"
              className="relative inline-flex items-center gap-0.5 rounded-[999px] p-1"
              style={{ backgroundColor: 'var(--surface)' }}
            >
              <button
                type="button"
                aria-label="Tema claro"
                onClick={() => onThemeChange?.('light')}
                className="flex h-8 w-8 items-center justify-center rounded-[999px]"
                style={{
                  backgroundColor: !isDark ? 'var(--accent)' : 'transparent',
                  color: !isDark ? 'var(--accent-2)' : 'var(--text-muted)',
                }}
              >
                <Sun className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Tema escuro"
                onClick={() => onThemeChange?.('dark')}
                className="flex h-8 w-8 items-center justify-center rounded-[999px]"
                style={{
                  backgroundColor: isDark ? 'var(--accent)' : 'transparent',
                  color: isDark ? 'var(--accent-2)' : 'var(--text-muted)',
                }}
              >
                <Moon className="h-4 w-4" />
              </button>
            </div>
            <button
              type="button"
              aria-label="Sincronizar"
              onClick={() => {
                onSync?.();
                toast.success('Sincronização iniciada');
              }}
              className="flex h-10 w-10 items-center justify-center rounded-[999px]"
              style={{ backgroundColor: 'var(--surface)', color: 'var(--text)' }}
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Notificações"
              onClick={() => onNavigate?.('notificacoes')}
              className="relative flex h-10 w-10 items-center justify-center rounded-[999px]"
              style={{ backgroundColor: 'var(--surface)', color: 'var(--text)' }}
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 ? (
                <span
                  className="absolute right-0 top-0 flex h-4 min-w-4 items-center justify-center rounded-[999px] px-1 text-[11px] font-semibold"
                  style={{ backgroundColor: 'var(--danger)', color: 'var(--primary-fg)' }}
                >
                  {unreadCount}
                </span>
              ) : null}
            </button>
          </div>
        </header>

        <main className="flex min-w-0 flex-1 flex-col gap-4 px-4 py-2 lg:px-8">
          {/* Legend + Area Filter + Lines Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAreaFilter('all')}
                className="rounded-[999px] px-3 py-1.5 text-[12px] font-semibold transition-colors"
                style={{
                  backgroundColor: areaFilter === 'all' ? 'var(--primary)' : 'var(--surface)',
                  color: areaFilter === 'all' ? 'var(--primary-fg)' : 'var(--text-muted)',
                }}
              >
                Todas
              </button>
              {(Object.keys(AREA_META) as CurriculumArea[]).map((areaKey) => {
                const meta = AREA_META[areaKey];
                const active = areaFilter === areaKey;
                return (
                  <button
                    key={areaKey}
                    type="button"
                    onClick={() => setAreaFilter(active ? 'all' : areaKey)}
                    className="inline-flex items-center gap-2 rounded-[999px] px-3 py-1.5 text-[12px] font-medium transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--accent)' : 'var(--surface)',
                      color: active ? 'var(--accent-2)' : 'var(--text-muted)',
                    }}
                  >
                    <span
                      className="h-2 w-2 rounded-[999px]"
                      style={{ backgroundColor: meta.colorVar }}
                    />
                    <span>{meta.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setShowAllLines((v) => !v)}
                className="h-9 gap-2 rounded-[999px] px-3.5 text-[12px] font-medium"
                style={{
                  backgroundColor: showAllLines ? 'var(--accent)' : 'var(--surface)',
                  color: showAllLines ? 'var(--accent-2)' : 'var(--text-muted)',
                }}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>{showAllLines ? 'Ocultar mapa geral' : 'Ver todas as conexões'}</span>
              </Button>
            </div>
          </div>

          {/* Interactive Dependency Graph Board */}
          <div
            ref={boardRef}
            onClick={(e) => {
              if (e.target === e.currentTarget) setSelectedId(null);
            }}
            className="relative flex-1 overflow-x-auto rounded-[14px] p-5"
            style={{ backgroundColor: 'var(--surface)' }}
          >
            <svg
              aria-hidden="true"
              width={boardSize.w}
              height={boardSize.h}
              className="pointer-events-none absolute left-0 top-0 z-10"
            >
              {svgPaths.map((p) => (
                <path
                  key={p.id}
                  d={p.d}
                  fill="none"
                  stroke={
                    p.kind === 'prereq'
                      ? 'var(--success)'
                      : p.kind === 'blocks'
                        ? 'var(--danger)'
                        : 'var(--text-muted)'
                  }
                  strokeWidth={p.kind === 'ambient' ? 1.25 : 2.5}
                  strokeOpacity={p.kind === 'ambient' ? 0.2 : 0.9}
                  strokeLinecap="round"
                />
              ))}
            </svg>

            <div className="relative z-20 flex min-w-max items-start gap-12 pb-10 pt-2">
              {semesters.map(([sem, list]) => {
                const isOdd = sem % 2 === 1;
                return (
                  <div key={sem} className="flex w-[196px] shrink-0 flex-col gap-3">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-[13px] font-semibold">{sem}º Semestre</span>
                      <Badge
                        variant="secondary"
                        className="rounded-[999px] border-0 px-2 py-0.5 text-[10px] font-semibold"
                        style={{
                          backgroundColor: isOdd ? 'var(--accent)' : 'var(--surface-2)',
                          color: isOdd ? 'var(--accent-2)' : 'var(--text-muted)',
                        }}
                      >
                        {isOdd ? 'Ímpar' : 'Par'}
                      </Badge>
                    </div>

                    <div className="flex flex-col gap-4">
                      {list.map((course) => {
                        const isSelected = selectedId === course.id;
                        const isPrereq = ancestors.has(course.id);
                        const isBlocked = descendants.has(course.id);
                        const dimmed =
                          (selectedId !== null && !isSelected && !isPrereq && !isBlocked) ||
                          (areaFilter !== 'all' && course.area !== areaFilter);

                        return (
                          <button
                            key={course.id}
                            ref={(el) => {
                              cardRefs.current[course.id] = el;
                            }}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedId(isSelected ? null : course.id);
                            }}
                            className="group relative flex min-h-[78px] w-full flex-col justify-between rounded-[12px] p-3 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2"
                            style={{
                              backgroundColor: isSelected ? 'var(--accent)' : 'var(--surface-2)',
                              opacity: dimmed ? 0.28 : 1,
                              outlineColor: 'var(--ring)',
                              boxShadow: isSelected
                                ? '0 0 0 2px var(--primary)'
                                : isPrereq
                                  ? '0 0 0 2px var(--success)'
                                  : isBlocked
                                    ? '0 0 0 2px var(--danger)'
                                    : 'none',
                            }}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className="h-2 w-2 rounded-[999px]"
                                style={{ backgroundColor: AREA_META[course.area].colorVar }}
                              />
                              {isPrereq ? (
                                <span
                                  className="text-[10px] font-semibold"
                                  style={{ color: 'var(--success)' }}
                                >
                                  Pré-requisito
                                </span>
                              ) : isBlocked ? (
                                <span
                                  className="text-[10px] font-semibold"
                                  style={{ color: 'var(--danger)' }}
                                >
                                  Bloqueada
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-1.5 text-[13px] font-semibold leading-snug">
                              {course.name}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Floating Dependency Inspector */}
          <AnimatePresence>
            {selectedCourse ? (
              <motion.section
                key={selectedCourse.id}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
                transition={{ duration: 0.22 }}
                className="flex flex-col gap-4 rounded-[14px] p-5 lg:flex-row lg:items-center lg:justify-between"
                style={{ backgroundColor: 'var(--surface)' }}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[16px] font-semibold">{selectedCourse.name}</h2>
                    <Badge
                      variant="secondary"
                      className="rounded-[999px] border-0 text-[11px]"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
                    >
                      {selectedCourse.semester}º Semestre ·{' '}
                      {selectedCourse.semester % 2 === 1 ? 'Oferta Ímpar' : 'Oferta Par'}
                    </Badge>
                  </div>
                  <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    {descendants.size > 0
                      ? `Se reprovar nesta cadeira, ${descendants.size} cadeira(s) ficam bloqueadas na sequência.`
                      : 'Nenhuma cadeira posterior depende diretamente desta.'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex items-center gap-2 text-[12px]">
                    <span style={{ color: 'var(--success)' }} className="font-semibold">
                      Pré-requisitos ({ancestors.size})
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                    <span style={{ color: 'var(--danger)' }} className="inline-flex items-center gap-1 font-semibold">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Bloqueia ({descendants.size})
                    </span>
                  </div>

                  <button
                    type="button"
                    aria-label="Limpar seleção"
                    onClick={() => setSelectedId(null)}
                    className="flex h-8 w-8 items-center justify-center rounded-[999px]"
                    style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </motion.section>
            ) : null}
          </AnimatePresence>
        </main>

        {/* Mobile Floating Meta Liquid Glass Bottom Navbar */}
        <div className="pointer-events-none fixed inset-x-0 bottom-3 z-30 flex justify-center px-3 lg:hidden">
          <GlassSurface width={366} height={64} borderRadius={999} className="pointer-events-auto">
            <nav
              aria-label="Navegação inferior"
              className="grid h-full w-full grid-cols-5 items-center px-1.5"
            >
              {[
                { id: 'inicio', label: 'Início', icon: Home },
                { id: 'cadeiras', label: 'Cadeiras', icon: BookOpen },
                { id: 'calendario', label: 'Calendário', icon: Calendar },
                { id: 'anotacoes', label: 'Anotações', icon: FileText },
                { id: 'mais', label: 'Mais', icon: MoreHorizontal, active: true },
              ].map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onNavigate?.(tab.id)}
                    className="mx-0.5 flex h-[50px] flex-col items-center justify-center gap-0.5 rounded-[999px] text-[11px] font-medium"
                    style={{
                      backgroundColor: tab.active ? 'var(--accent)' : 'transparent',
                      color: tab.active ? 'var(--accent-2)' : 'var(--text)',
                    }}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          </GlassSurface>
        </div>
      </div>
    </div>
  );
}

export default GradeCurricularScreen;
