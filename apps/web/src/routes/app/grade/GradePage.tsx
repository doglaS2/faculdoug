import type { AcademicComponent } from '@faculdoug/core';
import { AlertTriangle, ArrowLeftCircle, Check, Layers, MousePointerClick, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAcademic } from '@/lib/queries';
import { buildGrid, getChain, matchCurriculum, reconcileSelection, type Edge, type GridBox } from './grid';

// Grade curricular copiada de docs/designs/grade-curricular/grade_curricular.html (design.md §13.4 item 11,
// emenda F5.8). As caixas vêm da Integralização do aluno e o resto do currículo casado (design §6.3 e §6.4
// de add-multi-course-curricula, em grid.ts). Filtros por área, linhas de dependência, seleção em cascata,
// inspetor e arrastar para rolar funcionam no cliente, como no .html. A moldura (com o título, o selo do curso
// e a dica da topbar) fica no AppShell.

const SVG_NS = 'http://www.w3.org/2000/svg';

// Situação real de cada cadeira, de GET /api/academic (design §8.1 de add-academic-record). Fora do .html da Grade.
type AcademicStatus = AcademicComponent['status'];
const STATUS_LABEL: Record<AcademicStatus, string> = {
  concluida: 'Concluída',
  cursando: 'Cursando',
  reprovada: 'Reprovada',
  nao_cursada: 'Não cursada',
};
/** `--danger-soft` não existe no escopo da Grade: cai numa mistura do `--danger` com a superfície. */
const DANGER_SOFT = 'var(--danger-soft, color-mix(in srgb, var(--danger) 14%, var(--surface-2)))';

const formatGrade = (grade: number | null) =>
  grade === null ? 'Sem média' : `Média ${grade.toFixed(2).replace('.', ',')}`;

function StatusMark({ status }: { status: AcademicStatus | undefined }) {
  if (status === 'concluida') {
    return (
      <Check
        data-status-mark
        role="img"
        aria-label="Concluída"
        className="h-3.5 w-3.5"
        style={{ color: 'var(--success)' }}
      />
    );
  }
  if (status !== 'reprovada' && status !== 'cursando') return null;
  const reprovada = status === 'reprovada';
  return (
    <span
      data-status-mark
      className="rounded-[999px] px-2 py-0.5 text-[10px] font-semibold"
      style={
        reprovada
          ? { backgroundColor: 'var(--danger)', color: 'var(--surface)' }
          : { backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }
      }
    >
      {STATUS_LABEL[status]}
    </span>
  );
}

interface Box {
  id: string;
  sem: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  cy: number;
}

function buildRoundedPolyline(pts: { x: number; y: number }[], radius: number): string {
  if (pts.length < 2) return '';
  let d = `M ${pts[0]!.x} ${pts[0]!.y}`;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const prev = pts[i - 1]!;
    const curr = pts[i]!;
    const next = pts[i + 1]!;
    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    if (len1 < 0.5 || len2 < 0.5) continue;
    const r = Math.min(radius, len1 / 2, len2 / 2);
    const p1x = curr.x - (v1x / len1) * r;
    const p1y = curr.y - (v1y / len1) * r;
    const p2x = curr.x + (v2x / len2) * r;
    const p2y = curr.y + (v2y / len2) * r;
    d += ` L ${p1x.toFixed(1)} ${p1y.toFixed(1)} Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${p2x.toFixed(1)} ${p2y.toFixed(1)}`;
  }
  const last = pts[pts.length - 1]!;
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

function computeCorridorY(
  fromSem: number,
  toSem: number,
  preferY: number,
  cardRects: Box[],
  boardTop: number,
  boardBottom: number,
  laneIdx: number,
): number {
  const intermediate = cardRects.filter((c) => c.sem > fromSem && c.sem < toSem);
  const hitsAny = (yVal: number) => intermediate.some((c) => yVal >= c.top - 6 && yVal <= c.bottom + 6);
  if (!hitsAny(preferY)) return preferY;
  const candidates: number[] = [];
  candidates.push(boardTop + 6 + (laneIdx % 3) * 6);
  candidates.push(boardBottom + 10 + (laneIdx % 4) * 7);
  const uniqueBottoms = Array.from(new Set(intermediate.map((c) => Math.round(c.bottom)))).sort(
    (a, b) => a - b,
  );
  for (const b of uniqueBottoms) {
    const midCorridor = b + 8;
    if (!hitsAny(midCorridor)) candidates.push(midCorridor);
  }
  let best = candidates[0]!;
  let bestDist = Infinity;
  for (const cy of candidates) {
    if (!hitsAny(cy)) {
      const dist = Math.abs(cy - preferY);
      if (dist < bestDist) {
        bestDist = dist;
        best = cy;
      }
    }
  }
  return best;
}

/** Desenha as rotas ortogonais do .html no <svg> do quadro (mesmo algoritmo, mesmas cores e marcadores). */
function drawEdges(
  board: HTMLElement,
  svg: SVGSVGElement,
  nodeEls: Map<string, HTMLElement>,
  boxes: GridBox[],
  activeEdges: Edge[],
  showAllLines: boolean,
  hasSelection: boolean,
) {
  const bRect = board.getBoundingClientRect();
  svg.setAttribute('width', String(board.scrollWidth));
  svg.setAttribute('height', String(board.scrollHeight));
  svg.replaceChildren();

  const activeKeySet = new Set(activeEdges.map((e) => `${e.from}->${e.to}`));
  const ambientEdges: Edge[] = showAllLines
    ? boxes.flatMap((c) =>
        c.prereqs
          .filter((p) => !activeKeySet.has(`${p}->${c.id}`))
          .map((p) => ({ from: p, to: c.id, kind: 'ambient' as const })),
      )
    : [];
  const listToDraw = [...ambientEdges, ...activeEdges];
  if (!listToDraw.length) return;

  const cardRects: Box[] = [];
  let minCardTop = Infinity;
  let maxCardBottom = 0;
  for (const c of boxes) {
    const el = nodeEls.get(c.id);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    const box: Box = {
      id: c.id,
      sem: c.sem,
      left: r.left - bRect.left + board.scrollLeft,
      right: r.right - bRect.left + board.scrollLeft,
      top: r.top - bRect.top + board.scrollTop,
      bottom: r.bottom - bRect.top + board.scrollTop,
      cy: r.top + r.height / 2 - bRect.top + board.scrollTop,
    };
    cardRects.push(box);
    if (box.top < minCardTop) minCardTop = box.top;
    if (box.bottom > maxCardBottom) maxCardBottom = box.bottom;
  }
  const boxById = new Map(cardRects.map((b) => [b.id, b]));

  const defs = document.createElementNS(SVG_NS, 'defs');
  for (const { id, color } of [
    { id: 'arrow-prereq', color: 'var(--prereq-line)' },
    { id: 'arrow-blocks', color: 'var(--block-line)' },
    { id: 'arrow-ambient', color: 'var(--ambient-line)' },
  ]) {
    const marker = document.createElementNS(SVG_NS, 'marker');
    marker.setAttribute('id', id);
    marker.setAttribute('viewBox', '0 0 10 10');
    marker.setAttribute('refX', '8.5');
    marker.setAttribute('refY', '5');
    marker.setAttribute('markerWidth', '6');
    marker.setAttribute('markerHeight', '6');
    marker.setAttribute('orient', 'auto');
    const poly = document.createElementNS(SVG_NS, 'path');
    poly.setAttribute('d', 'M 1 1.5 L 8.5 5 L 1 8.5 z');
    poly.setAttribute('fill', color);
    marker.appendChild(poly);
    defs.appendChild(marker);
  }
  svg.appendChild(defs);

  const outCount = new Map<string, number>();
  const inCount = new Map<string, number>();
  for (const e of listToDraw) {
    outCount.set(e.from, (outCount.get(e.from) ?? 0) + 1);
    inCount.set(e.to, (inCount.get(e.to) ?? 0) + 1);
  }
  const outSeen = new Map<string, number>();
  const inSeen = new Map<string, number>();
  let jumpLane = 0;

  for (const edge of listToDraw) {
    const fromBox = boxById.get(edge.from);
    const toBox = boxById.get(edge.to);
    if (!fromBox || !toBox) continue;
    const oTotal = outCount.get(edge.from) ?? 1;
    const oIdx = outSeen.get(edge.from) ?? 0;
    outSeen.set(edge.from, oIdx + 1);
    const iTotal = inCount.get(edge.to) ?? 1;
    const iIdx = inSeen.get(edge.to) ?? 0;
    inSeen.set(edge.to, iIdx + 1);
    const yOffsetOut = (oIdx - (oTotal - 1) / 2) * 10;
    const yOffsetIn = (iIdx - (iTotal - 1) / 2) * 10;
    const x1 = fromBox.right + 2;
    const y1 = fromBox.cy + yOffsetOut;
    const x2 = toBox.left - 4;
    const y2 = toBox.cy + yOffsetIn;
    const span = toBox.sem - fromBox.sem;
    let pts: { x: number; y: number }[];
    if (span <= 1) {
      if (Math.abs(y1 - y2) < 4) {
        pts = [
          { x: x1, y: y1 },
          { x: x2, y: y2 },
        ];
      } else {
        const midX = x1 + (x2 - x1) * 0.5 + (oIdx - (oTotal - 1) / 2) * 4;
        pts = [
          { x: x1, y: y1 },
          { x: midX, y: y1 },
          { x: midX, y: y2 },
          { x: x2, y: y2 },
        ];
      }
    } else {
      const preferY = (y1 + y2) / 2;
      const corridorY = computeCorridorY(
        fromBox.sem,
        toBox.sem,
        preferY,
        cardRects,
        minCardTop - 26,
        maxCardBottom,
        jumpLane,
      );
      jumpLane += 1;
      const gutterOut = x1 + 14 + (oIdx % 3) * 6;
      const gutterIn = x2 - 14 - (iIdx % 3) * 6;
      pts = [
        { x: x1, y: y1 },
        { x: gutterOut, y: y1 },
        { x: gutterOut, y: corridorY },
        { x: gutterIn, y: corridorY },
        { x: gutterIn, y: y2 },
        { x: x2, y: y2 },
      ];
    }

    const d = buildRoundedPolyline(pts, 10);
    const strokeColor =
      edge.kind === 'prereq'
        ? 'var(--prereq-line)'
        : edge.kind === 'blocks'
          ? 'var(--block-line)'
          : 'var(--ambient-line)';
    const basePath = document.createElementNS(SVG_NS, 'path');
    basePath.setAttribute('d', d);
    basePath.setAttribute('fill', 'none');
    basePath.setAttribute('stroke', strokeColor);
    basePath.setAttribute('stroke-linecap', 'round');
    basePath.setAttribute('stroke-linejoin', 'round');
    basePath.setAttribute('data-dep-edge', edge.kind);
    if (edge.kind === 'ambient') {
      basePath.setAttribute('stroke-width', '1.6');
      basePath.setAttribute('stroke-opacity', hasSelection ? '0.16' : '0.46');
      basePath.setAttribute('marker-end', 'url(#arrow-ambient)');
      svg.appendChild(basePath);
    } else {
      basePath.setAttribute('stroke-width', '2.5');
      basePath.setAttribute('stroke-opacity', '0.94');
      basePath.setAttribute(
        'marker-end',
        edge.kind === 'prereq' ? 'url(#arrow-prereq)' : 'url(#arrow-blocks)',
      );
      basePath.setAttribute('class', 'dep-edge-base');
      svg.appendChild(basePath);
      const len = Math.ceil(basePath.getTotalLength());
      basePath.style.setProperty('--path-len', String(len));
      const flowPath = document.createElementNS(SVG_NS, 'path');
      flowPath.setAttribute('d', d);
      flowPath.setAttribute('fill', 'none');
      flowPath.setAttribute('stroke', 'var(--primary-fg)');
      flowPath.setAttribute('stroke-width', '1.4');
      flowPath.setAttribute('stroke-opacity', '0.48');
      flowPath.setAttribute('stroke-linecap', 'round');
      flowPath.setAttribute('stroke-linejoin', 'round');
      flowPath.setAttribute('class', 'dep-edge-flow');
      svg.appendChild(flowPath);
    }
  }
}

/** Situação e tentativas da cadeira no inspetor (design §8.1 de add-academic-record). */
function AcademicBlock({ component }: { component: AcademicComponent }) {
  const status = component.status;
  const attempts = component.attempts;
  const pill =
    status === 'reprovada'
      ? { backgroundColor: DANGER_SOFT, color: 'var(--danger)' }
      : status === 'nao_cursada'
        ? { backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }
        : { backgroundColor: 'var(--accent)', color: 'var(--accent-2)' };
  return (
    <div data-academic data-academic-status={status} className="flex flex-wrap items-start gap-3">
      <span className="rounded-[999px] px-2.5 py-0.5 text-[11px] font-semibold" style={pill}>
        {STATUS_LABEL[status]}
      </span>
      {attempts.length === 0 ? (
        <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
          Nenhuma tentativa no histórico.
        </p>
      ) : (
        <ul className="space-y-1 text-[13px]">
          {attempts.map((a, i) => (
            <li key={i} data-academic-attempt>
              {a.termLabel} · {a.situation} · {formatGrade(a.grade)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Grade curricular do curso do aluno, montada da Integralização (design §6.4 de add-multi-course-curricula). */
export default function GradePage() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** `'all'` ou a chave de uma área de `grid.areas` (`string | 'all'` de design §6.4, que o lint reduz a `string`). */
  const [areaFilter, setAreaFilter] = useState<string>('all');
  const [showAllLines, setShowAllLines] = useState(false);
  const [popTick, setPopTick] = useState(0);
  const boardRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const nodeEls = useRef(new Map<string, HTMLButtonElement>());
  const academic = useAcademic();
  const grid = useMemo(
    () => buildGrid(academic.data?.components ?? [], matchCurriculum(academic.data)?.curriculum ?? null),
    [academic.data],
  );
  const { ancestors, descendants } = getChain(grid, selectedId);

  // Um novo sync pode tirar da grade a cadeira selecionada ou a área filtrada: volta ao neutro.
  useEffect(() => {
    const next = reconcileSelection(grid, selectedId, areaFilter);
    if (next.selectedId !== selectedId) setSelectedId(next.selectedId);
    if (next.areaFilter !== areaFilter) setAreaFilter(next.areaFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reconcilia só quando a grade muda; seleção e filtro mudam pela mão do aluno
  }, [grid]);

  const selectCourse = useCallback((id: string | null, scrollIntoView: boolean) => {
    setSelectedId(id);
    setPopTick((t) => t + 1);
    if (scrollIntoView && id) {
      requestAnimationFrame(() =>
        nodeEls.current.get(id)?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' }),
      );
    }
  }, []);

  // "spring focus pop": reinicia a animação em lote via RAF (sem forced synchronous reflow em loop)
  useLayoutEffect(() => {
    if (popTick === 0) return;
    const targets: HTMLElement[] = [];
    for (const [id, el] of nodeEls.current) {
      el.classList.remove('just-popped');
      if (id === selectedId || ancestors.has(id) || descendants.has(id)) {
        targets.push(el);
      }
    }
    if (targets.length === 0) return;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        for (const el of targets) el.classList.add('just-popped');
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [popTick]);

  // Linhas: um quadro depois do layout, como no .html, e de novo a cada redimensionamento.
  useEffect(() => {
    const draw = () => {
      if (boardRef.current && svgRef.current) {
        drawEdges(
          boardRef.current,
          svgRef.current,
          nodeEls.current,
          grid.boxes,
          getChain(grid, selectedId).edges,
          showAllLines,
          selectedId !== null,
        );
      }
    };
    // um redesenho por quadro, também durante o redimensionamento
    let raf = requestAnimationFrame(draw);
    const onResize = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(draw);
    };
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    };
  }, [grid, selectedId, showAllLines, areaFilter]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedId(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // Arrastar o quadro para rolar na horizontal (o clique fora de uma cadeira limpa a seleção). Liga quando o
  // quadro aparece (grade vazia não tem quadro).
  const hasBoard = grid.boxes.length > 0;
  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    let panning = false;
    let startX = 0;
    let startScroll = 0;
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      if ((e.target as HTMLElement).closest('button')) return;
      panning = true;
      startX = e.clientX;
      startScroll = board.scrollLeft;
      board.classList.add('is-panning');
    };
    const move = (e: PointerEvent) => {
      if (panning) board.scrollLeft = startScroll - (e.clientX - startX);
    };
    const up = () => {
      if (!panning) return;
      panning = false;
      board.classList.remove('is-panning');
    };
    board.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      board.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [hasBoard]);

  // Carregando: nada na tela, sem `data-grade-page` (os E2E só seguem com o quadro ou a frase vazia).
  if (academic.isPending)
    return <main className="enter-fade flex min-w-0 flex-1 flex-col gap-4 px-4 py-2 lg:px-8" />;
  // Sem caixa (sem dados, erro sem cache ou resposta sem componente da grade): só a frase (design §6.5).
  if (!hasBoard) {
    return (
      <main data-grade-page className="enter-fade flex min-w-0 flex-1 flex-col gap-4 px-4 py-2 lg:px-8">
        <p data-grade-empty className="text-[14px]" style={{ color: 'var(--text-muted)' }}>
          Sincronize o GURI para ver a sua grade.
        </p>
      </main>
    );
  }

  const selected = selectedId ? grid.byId.get(selectedId) : undefined;
  const chip = (id: string, bg: string, color: string) => {
    const c = grid.byId.get(id)!;
    return (
      <button
        key={id}
        type="button"
        data-insp-chip={id}
        onClick={() => selectCourse(id, true)}
        className="focus-ring rounded-[999px] px-2.5 py-1 text-[12px] font-medium transition-opacity hover:opacity-80"
        style={{ backgroundColor: bg, color }}
      >
        {c.sem}º · {c.name}
      </button>
    );
  };
  const bySem = (a: string, b: string) => grid.byId.get(a)!.sem - grid.byId.get(b)!.sem;

  return (
    <main data-grade-page className="enter-fade flex min-w-0 flex-1 flex-col gap-4 px-4 py-2 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div id="area-filters" className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-area-filter="all"
            aria-pressed={areaFilter === 'all'}
            onClick={() => setAreaFilter('all')}
            className="focus-ring inline-flex min-h-[44px] items-center rounded-[999px] px-4 py-1.5 text-[12px] font-semibold transition-colors sm:min-h-0 sm:px-3.5"
            style={{
              backgroundColor: areaFilter === 'all' ? 'var(--primary)' : 'var(--surface)',
              color: areaFilter === 'all' ? 'var(--primary-fg)' : 'var(--text-muted)',
            }}
          >
            Todas
          </button>
          {grid.showAreaFilters &&
            Object.entries(grid.areas).map(([key, meta]) => {
              const active = areaFilter === key;
              return (
                <button
                  key={key}
                  type="button"
                  data-area-filter={key}
                  aria-pressed={active}
                  title={meta.label}
                  onClick={() => setAreaFilter(active ? 'all' : key)}
                  className="focus-ring inline-flex min-h-[44px] items-center gap-2 rounded-[999px] px-3.5 py-1.5 text-[12px] font-medium transition-colors sm:min-h-0 sm:px-3"
                  style={{
                    backgroundColor: active ? 'var(--accent)' : 'var(--surface)',
                    color: active ? 'var(--accent-2)' : 'var(--text-muted)',
                  }}
                >
                  <span className="h-2 w-2 rounded-[999px]" style={{ backgroundColor: meta.color }} />
                  <span>{meta.short}</span>
                </button>
              );
            })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[14px] px-3.5 py-2 text-[12px] xl:rounded-[999px] xl:py-1.5"
            style={{ backgroundColor: 'var(--surface)' }}
          >
            <span
              className="inline-flex items-center gap-1.5 font-medium"
              style={{ color: 'var(--prereq-text)' }}
            >
              <span className="h-2 w-2 rounded-[999px]" style={{ backgroundColor: 'var(--prereq-line)' }} />
              Pré-requisito
            </span>
            <span
              className="inline-flex items-center gap-1.5 font-medium"
              style={{ color: 'var(--block-text)' }}
            >
              <span className="h-2 w-2 rounded-[999px]" style={{ backgroundColor: 'var(--block-line)' }} />
              Bloqueada se reprovar
            </span>
            <span
              data-status-legend
              className="inline-flex items-center gap-3 font-medium"
              style={{ color: 'var(--text-muted)' }}
            >
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3 w-3" style={{ color: 'var(--success)' }} aria-hidden="true" />
                Concluída
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-[999px]" style={{ backgroundColor: 'var(--accent-2)' }} />
                Cursando
              </span>
              <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--danger)' }}>
                <span className="h-2 w-2 rounded-[999px]" style={{ backgroundColor: 'var(--danger)' }} />
                Reprovada
              </span>
            </span>
          </div>
          <button
            id="toggle-all-lines"
            type="button"
            data-toggle-lines
            aria-pressed={showAllLines}
            onClick={() => setShowAllLines((v) => !v)}
            className="glass-surface focus-ring inline-flex h-9 items-center gap-2 rounded-[999px] px-3.5 text-[12px] font-medium transition-opacity hover:opacity-85"
            style={
              showAllLines
                ? { backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }
                : { color: 'var(--text-muted)' }
            }
          >
            <Layers className="h-3.5 w-3.5" />
            <span>{showAllLines ? 'Ocultar linhas gerais' : 'Mostrar todas as linhas'}</span>
          </button>
        </div>
      </div>

      <div
        ref={boardRef}
        id="grade-board"
        data-grade-board
        onClick={(e) => {
          if (!(e.target as HTMLElement).closest('button') && selectedId) selectCourse(null, false);
        }}
        className="grade-board relative flex-1 overflow-x-auto rounded-[14px] px-6 py-7"
      >
        <svg
          ref={svgRef}
          id="dep-svg"
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-0 z-10 overflow-visible"
        />
        <div id="semesters-track" className="relative z-20 flex min-w-max items-start gap-12 pb-10 pt-2">
          {grid.semesters.map((sem) => {
            const isOdd = sem % 2 === 1;
            return (
              <div key={sem} className="flex w-[198px] shrink-0 flex-col gap-3.5" data-semester={sem}>
                <div className="flex items-center justify-between px-1">
                  <span className="text-[13px] font-semibold">{sem}º Semestre</span>
                  {grid.showOffer && (
                    <span
                      data-semester-offer
                      className="rounded-[999px] px-2 py-0.5 text-[10px] font-semibold"
                      style={{
                        backgroundColor: isOdd ? 'var(--accent)' : 'var(--surface-2)',
                        color: isOdd ? 'var(--accent-2)' : 'var(--text-muted)',
                      }}
                    >
                      {isOdd ? 'Ímpar' : 'Par'}
                    </span>
                  )}
                </div>
                <div className="flex flex-col gap-4">
                  {grid.boxes
                    .filter((c) => c.sem === sem)
                    .map((course) => {
                      const isSelected = selectedId === course.id;
                      const isPrereq = ancestors.has(course.id);
                      const isBlocked = descendants.has(course.id);
                      const areaDim = areaFilter !== 'all' && course.area !== areaFilter;
                      const graphDim = selectedId !== null && !isSelected && !isPrereq && !isBlocked;
                      const depCount = (grid.dependentsMap.get(course.id) ?? []).length;
                      const reqCount = course.prereqs.length;
                      const tag = isSelected
                        ? { text: 'Selecionada', bg: 'var(--primary)', color: 'var(--primary-fg)' }
                        : isPrereq
                          ? {
                              text: 'Pré-requisito',
                              bg: 'var(--prereq-pill-bg)',
                              color: 'var(--prereq-text)',
                            }
                          : isBlocked
                            ? { text: 'Bloqueada', bg: 'var(--block-pill-bg)', color: 'var(--block-text)' }
                            : null;
                      const status = course.component?.status;
                      // A seleção do simulador tem prioridade visual sobre a reprovação.
                      const failedLook = status === 'reprovada' && !isSelected && !isPrereq && !isBlocked;
                      return (
                        <button
                          key={course.id}
                          ref={(el) => {
                            if (el) nodeEls.current.set(course.id, el);
                            else nodeEls.current.delete(course.id);
                          }}
                          type="button"
                          data-course-id={course.id}
                          data-node-state={tag ? tag.text : undefined}
                          data-status={status}
                          style={
                            failedLook
                              ? { backgroundColor: DANGER_SOFT, boxShadow: '0 0 0 1.6px var(--danger)' }
                              : undefined
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            selectCourse(selectedId === course.id ? null : course.id, false);
                          }}
                          className={
                            'course-node focus-ring flex min-h-[82px] w-full flex-col justify-between rounded-[12px] p-3 text-left' +
                            (isSelected ? ' is-selected' : '') +
                            (isPrereq ? ' is-prereq' : '') +
                            (isBlocked ? ' is-blocked' : '') +
                            (areaDim || graphDim ? ' is-dimmed' : '')
                          }
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5">
                              <span
                                className="h-2.5 w-2.5 rounded-[999px]"
                                style={{ backgroundColor: grid.areas[course.area]?.color }}
                              />
                              <StatusMark status={status} />
                            </span>
                            {tag ? (
                              <span
                                data-node-tag
                                className="node-status-tag rounded-[999px] px-2 py-0.5 text-[10px] font-semibold"
                                style={{ backgroundColor: tag.bg, color: tag.color }}
                              >
                                {tag.text}
                              </span>
                            ) : (
                              <span
                                className="node-hint-counts flex items-center gap-1.5 text-[10px] font-medium"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {reqCount > 0 ? (
                                  <span title={`${reqCount} pré-requisito(s)`}>←{reqCount}</span>
                                ) : null}
                                {depCount > 0 ? (
                                  <span title={`Libera ${depCount} cadeira(s)`}>→{depCount}</span>
                                ) : null}
                              </span>
                            )}
                          </div>
                          <p className="mt-2 text-[13px] font-semibold leading-snug">{course.name}</p>
                        </button>
                      );
                    })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <section
        id="inspector-panel"
        data-inspector
        aria-live="polite"
        className="glass-surface rounded-[14px] p-5"
      >
        {!selected ? (
          <div id="inspector-empty" className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span
                className="flex h-9 w-9 items-center justify-center rounded-[10px]"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
              >
                <MousePointerClick className="h-4 w-4" />
              </span>
              <div>
                <p className="text-[14px] font-semibold">Simulador de dependências</p>
                <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  Toque em qualquer cadeira para iluminar os pré-requisitos e tudo o que ela tranca sem linhas
                  sobrepostas.
                </p>
              </div>
            </div>
            {grid.shortcuts.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {grid.shortcuts.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    data-quick-select={id}
                    onClick={() => selectCourse(id, true)}
                    className="focus-ring rounded-[999px] px-3 py-1.5 text-[12px] font-medium transition-opacity hover:opacity-85"
                    style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div id="inspector-active" className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 rounded-[999px]"
                    style={{ backgroundColor: grid.areas[selected.area]?.color }}
                  />
                  <h2 data-insp-title className="text-[16px] font-semibold">
                    {selected.name}
                  </h2>
                  <span
                    data-insp-sem
                    className="rounded-[999px] px-2.5 py-0.5 text-[11px] font-semibold"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
                  >
                    {grid.showOffer
                      ? `${selected.sem}º Semestre · ${selected.sem % 2 === 1 ? 'Oferta Ímpar' : 'Oferta Par'}`
                      : `${selected.sem}º Semestre`}
                  </span>
                  <span
                    className="rounded-[999px] px-2.5 py-0.5 text-[11px] font-medium"
                    style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }}
                  >
                    {grid.areas[selected.area]?.label}
                  </span>
                </div>
                <p data-insp-impact className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
                  {grid.showOffer
                    ? descendants.size > 0
                      ? `Se reprovar nesta cadeira, ${descendants.size} cadeira${descendants.size > 1 ? 's ficam bloqueadas' : ' fica bloqueada'} em cascata (e ela só reabre em semestre ${selected.sem % 2 === 1 ? 'ímpar' : 'par'}).`
                      : `Nenhuma cadeira posterior depende desta. Oferta regular em semestre ${selected.sem % 2 === 1 ? 'ímpar' : 'par'}.`
                    : descendants.size > 0
                      ? `Se reprovar nesta cadeira, ${descendants.size} cadeira${descendants.size > 1 ? 's ficam bloqueadas' : ' fica bloqueada'} em cascata.`
                      : 'Nenhuma cadeira posterior depende desta.'}
                </p>
              </div>
              <button
                type="button"
                data-clear-selection
                aria-label="Limpar seleção"
                onClick={() => selectCourse(null, false)}
                className="focus-ring inline-flex h-8 items-center gap-1.5 rounded-[999px] px-3 text-[12px] font-medium transition-opacity hover:opacity-85"
                style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }}
              >
                <X className="h-3.5 w-3.5" />
                <span>Limpar</span>
              </button>
            </div>
            {selected.component && <AcademicBlock component={selected.component} />}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="rounded-[12px] p-3.5" style={{ backgroundColor: 'var(--surface-2)' }}>
                <p
                  className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold"
                  style={{ color: 'var(--prereq-text)' }}
                >
                  <ArrowLeftCircle className="h-3.5 w-3.5" />
                  <span>Pré-requisitos ({ancestors.size})</span>
                </p>
                <div className="flex flex-wrap gap-1.5" data-insp-prereqs>
                  {ancestors.size === 0 ? (
                    <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                      Sem pré-requisitos — pode cursar direto.
                    </span>
                  ) : (
                    Array.from(ancestors)
                      .sort(bySem)
                      .map((id) => chip(id, 'var(--prereq-pill-bg)', 'var(--prereq-text)'))
                  )}
                </div>
              </div>
              <div className="rounded-[12px] p-3.5" style={{ backgroundColor: 'var(--surface-2)' }}>
                <p
                  className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold"
                  style={{ color: 'var(--block-text)' }}
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>Bloqueia se reprovar ({descendants.size})</span>
                </p>
                <div className="flex flex-wrap gap-1.5" data-insp-blocks>
                  {descendants.size === 0 ? (
                    <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                      Não tranca nenhuma cadeira futura.
                    </span>
                  ) : (
                    Array.from(descendants)
                      .sort(bySem)
                      .map((id) => chip(id, 'var(--block-pill-bg)', 'var(--block-text)'))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
