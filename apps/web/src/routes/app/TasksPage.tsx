// Quadro de tarefas (change add-task-board, design §8): seis colunas fixas, arrasto com só os destinos permitidos,
// detalhe sem modal, Semestres anteriores só leitura e, abaixo de 900 px, uma coluna por vez (D18).
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import type { BoardCard, BoardColumn, BoardResponse } from '@faculdoug/core';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ChevronsDown, Inbox, Lock, ArrowDown, Plus, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import {
  BOARD_COLUMNS,
  BOARD_RANGE_KEY,
  BOARD_RANGES,
  boardChip,
  columnCards,
  columnLabel,
  deliveredWindow,
  dropHint,
  dropTarget,
  emptyText,
  readBoardRange,
  type BoardRange,
} from '@/lib/board';
import { useBoard } from '@/lib/queries';
import { BoardCardView, type CardDragData, type CardDropData } from './tasks/BoardCardView';
import { COLUMN_DOT } from './tasks/board-ui';
import { DOCKED_QUERY, MOBILE_QUERY, useBoardActions, useMedia } from './tasks/board-hooks';
import { CardDetail, type DetailMode } from './tasks/CardDetail';
import { MoveSheet, NewTaskDialog, RangeSheet } from './tasks/sheets';
import { Reveal } from './tasks/Reveal';
import './tasks/tasks.css';

const VIEW_KEY = 'faculdoug.board.view';
const MISSING = 'Esse cartão não está mais no quadro.';

const readSession = (key: string): string | null => {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
};
const writeSession = (key: string, value: string) => {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // sessão do navegador indisponível: a escolha vale só nesta tela
  }
};

/** Altura do quadro: da sua posição até o fim da janela, menos a folga da barra de baixo (a página não rola). */
function useFitHeight<T extends HTMLElement>(): [React.RefObject<T | null>, number | null] {
  const ref = useRef<T>(null);
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const parent = el.parentElement;
      const pad = parent ? parseFloat(getComputedStyle(parent).paddingBottom) || 0 : 0;
      setHeight(Math.max(320, Math.floor(window.innerHeight - el.getBoundingClientRect().top - pad - 12)));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  return [ref, height];
}

function ColumnShell({
  col,
  mobile,
  count,
  forbidden,
  hint,
  dropEnabled,
  header,
  children,
}: {
  col: BoardColumn;
  mobile: boolean;
  count: number;
  forbidden: boolean;
  hint: 'lock' | 'drop' | null;
  dropEnabled: boolean;
  header?: ReactNode;
  children: ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id: `col-${col}`, data: { column: col, cardId: null } satisfies CardDropData, disabled: !dropEnabled });
  return (
    <section
      ref={setNodeRef}
      data-board-column={col}
      data-forbidden={forbidden ? 'true' : undefined}
      data-drop-state={hint === null ? undefined : hint === 'lock' ? 'forbidden' : 'allowed'}
      aria-label={columnLabel(col)}
      className="board-col flex min-h-0 min-w-0 flex-col rounded-[20px]"
    >
      <div className={mobile ? 'sr-only' : 'shrink-0 px-3 pt-3 pb-2'}>
        <div className="flex min-w-0 items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COLUMN_DOT[col], boxShadow: `0 0 0 3px color-mix(in srgb, ${COLUMN_DOT[col]} 18%, transparent)` }} />
            <h2 className="truncate text-[13.5px] font-semibold tracking-[-0.015em]" style={{ color: 'var(--board-text)' }}>
              {columnLabel(col)}
            </h2>
            <span data-board-count className="board-count">
              {count}
            </span>
          </div>
          {hint ? (
            <span data-drop-hint={hint} className={`board-drop-hint ${hint === 'drop' ? 'is-drop' : 'is-lock'}`}>
              {hint === 'drop' ? (
                <>
                  <ArrowDown className="h-3 w-3" aria-hidden="true" />
                  Soltar
                </>
              ) : (
                <Lock className="h-3 w-3" aria-label="Movimento não permitido" />
              )}
            </span>
          ) : null}
        </div>
      </div>
      {/* No desktop o controle do topo da coluna usa o mesmo recuo e o mesmo início da lista, para começar na linha do
          primeiro cartão das colunas vizinhas; o pb-1 somado ao pt-1 da lista dá o gap-2 entre os itens. No celular o nome
          e a contagem da coluna ficam na barra do topo do quadro. */}
      {header ? <div className={mobile ? 'px-3 pt-3' : 'shrink-0 px-2 pt-1 pb-1'}>{header}</div> : null}
      <div data-board-list={col} className="board-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pt-1 pb-3">
        {children}
      </div>
    </section>
  );
}

export default function TasksPage() {
  const [params, setParams] = useSearchParams();
  const mobile = useMedia(MOBILE_QUERY, false);
  const docked = useMedia(DOCKED_QUERY, true);
  const [view, setViewState] = useState<'current' | 'past'>(() => (readSession(VIEW_KEY) === 'past' ? 'past' : 'current'));
  const [range, setRangeState] = useState<BoardRange>(() => readBoardRange(readSession(BOARD_RANGE_KEY)));
  const [expanded, setExpanded] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [moveFor, setMoveFor] = useState<BoardCard | null>(null);
  const [dragging, setDragging] = useState<BoardCard | null>(null);
  const [overCol, setOverCol] = useState<BoardColumn | null>(null);
  const [activeCol, setActiveCol] = useState(() => Math.max(0, BOARD_COLUMNS.indexOf((params.get('coluna') ?? '') as BoardColumn)));
  const current = useBoard('current');
  const actions = useBoardActions();
  const [fitRef, height] = useFitHeight<HTMLDivElement>();
  const trackRef = useRef<HTMLDivElement>(null);

  const setView = (v: 'current' | 'past') => {
    setViewState(v);
    writeSession(VIEW_KEY, v);
  };
  const setRange = (r: BoardRange) => {
    setRangeState(r);
    setExpanded(false);
    writeSession(BOARD_RANGE_KEY, r);
  };

  // ?cartao= e ?cmid= (§8.7): abre o detalhe; cartão de termo anterior abre Semestres anteriores; sem cartão, aviso.
  const wantedId = params.get('cartao');
  const wantedCmid = params.get('cmid');
  // Semestres anteriores só são lidos na visão deles ou para achar um cartão do link que não está no atual.
  const linkMissingInCurrent =
    (wantedId !== null || wantedCmid !== null) &&
    current.data !== undefined &&
    !current.data.cards.some((c) => (wantedId !== null && String(c.id) === wantedId) || (wantedCmid !== null && String(c.cmid) === wantedCmid));
  const past = useBoard('past', view === 'past' || linkMissingInCurrent);
  const board = view === 'past' ? past : current;
  // "Agora" do quadro: muda a cada leitura (janela do Entregue e chip de data).
  const now = useMemo(() => new Date(), [board.dataUpdatedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const lookupDone = useRef<string | null>(null);
  useEffect(() => {
    const key = `${wantedId ?? ''}|${wantedCmid ?? ''}`;
    if ((!wantedId && !wantedCmid) || lookupDone.current === key) return;
    const match = (cards: BoardCard[] | undefined) =>
      cards?.find((c) => (wantedId !== null && String(c.id) === wantedId) || (wantedCmid !== null && String(c.cmid) === wantedCmid));
    if (!current.data) return;
    const inCurrent = match(current.data.cards);
    // Semestres anteriores ainda carregando: espera; falhou, conta como não encontrado.
    if (!inCurrent && !past.data && !past.isError) return;
    lookupDone.current = key;
    const inPast = inCurrent ? undefined : match(past.data?.cards);
    const found = inCurrent ?? inPast;
    if (found) {
      if (inPast && view !== 'past') setView('past');
      if (inCurrent && view !== 'current') setView('current');
      if (mobile) setActiveCol(BOARD_COLUMNS.indexOf(found.column));
    } else toast(MISSING);
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('cmid');
        if (found) next.set('cartao', String(found.id));
        else next.delete('cartao');
        return next;
      },
      { replace: true },
    );
  }, [wantedId, wantedCmid, current.data, past.data, past.isError, view, mobile, setParams]);

  const openId = wantedId !== null && /^\d+$/.test(wantedId) && !wantedCmid ? Number(wantedId) : null;
  const openCard = useCallback(
    (id: number | null) =>
      setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id === null) next.delete('cartao');
        else next.set('cartao', String(id));
        return next;
      },
        { replace: false },
      ),
    [setParams],
  );

  const data: BoardResponse | undefined = board.data;
  const cards = useMemo(() => data?.cards ?? [], [data]);
  const isPast = view === 'past';
  const byCol = useMemo(() => new Map(BOARD_COLUMNS.map((c) => [c, columnCards(cards, c)])), [cards]);
  const openCardData = openId !== null ? cards.find((c) => c.id === openId) : undefined;
  const detailMode: DetailMode = mobile ? 'sheet' : docked ? 'docked' : 'overlay';

  // Celular: coluna inteira por vez, com snap; setas, pontos e deslizar trocam a coluna.
  const scrollTarget = useRef<number | null>(null);
  const setColumnParam = useCallback(
    (idx: number) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('coluna', BOARD_COLUMNS[idx]!);
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );
  const goCol = (i: number) => {
    const idx = Math.max(0, Math.min(BOARD_COLUMNS.length - 1, i));
    setActiveCol(idx);
    setColumnParam(idx);
    const track = trackRef.current;
    if (!track) return;
    // Rolagem suave programada: as colunas do meio do caminho não acendem a barra. Já na coluna, não há rolagem.
    if (Math.abs(track.scrollLeft - idx * track.clientWidth) < 2) return;
    scrollTarget.current = idx;
    track.scrollTo({ left: idx * track.clientWidth, behavior: 'smooth' });
  };
  useLayoutEffect(() => {
    if (!mobile) return;
    const track = trackRef.current;
    if (track && track.clientWidth > 0) track.scrollLeft = activeCol * track.clientWidth;
  }, [mobile, data !== undefined]); // eslint-disable-line react-hooks/exhaustive-deps
  const onTrackScroll = () => {
    const track = trackRef.current;
    if (!mobile || !track || track.clientWidth === 0) return;
    const idx = Math.round(track.scrollLeft / track.clientWidth);
    if (scrollTarget.current !== null) {
      if (Math.abs(track.scrollLeft - scrollTarget.current * track.clientWidth) < 2) scrollTarget.current = null;
      return;
    }
    if (idx !== activeCol && idx >= 0 && idx < BOARD_COLUMNS.length) {
      setActiveCol(idx);
      setColumnParam(idx);
    }
  };

  // Arrasto (≥ 900 px): PointerSensor com 4 px, como as Anotações.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const onDragStart = (e: DragStartEvent) => {
    const card = (e.active.data.current as CardDragData | undefined)?.card;
    setDragging(card ?? null);
    setOverCol(card?.column ?? null);
  };
  const onDragOver = (e: DragOverEvent) => setOverCol((e.over?.data.current as CardDropData | undefined)?.column ?? null);
  const onDragEnd = (e: DragEndEvent) => {
    const card = dragging;
    setDragging(null);
    setOverCol(null);
    const over = e.over?.data.current as CardDropData | undefined;
    if (!card || !over) return;
    const col = over.column;
    if (col !== card.column && !card.allowedMoves.includes(col)) return;
    const list = byCol.get(col) ?? [];
    const target = dropTarget(list, card.id, over.cardId);
    if (!target) return;
    if (col === card.column) {
      // Mesma coluna e mesmo lugar: nada a gravar.
      const prevId = list[list.findIndex((c) => c.id === card.id) - 1]?.id ?? null;
      if (target.afterId === prevId || (target.afterId === null && list.length <= 1)) return;
    }
    void actions.move(card.id, col, target.afterId);
  };
  const moveTo = useCallback((card: BoardCard, col: BoardColumn) => void actions.move(card.id, col, null), [actions]);

  const courses = data?.courses ?? current.data?.courses ?? [];
  const createTask = async (input: Parameters<typeof actions.create>[0]) => {
    const saved = await actions.create(input);
    if (saved && mobile) goCol(BOARD_COLUMNS.indexOf(saved.column));
    return saved !== null;
  };

  const header = (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-1 pb-3">
      <div className="flex min-w-0 items-center gap-2.5">
        {/* Abaixo de 640 px o título já está na barra do topo. */}
        <h1 className="text-[22px] leading-none font-semibold tracking-[-0.025em] max-sm:sr-only lg:text-[24px]" style={{ color: 'var(--board-text)' }}>
          Tarefas
        </h1>
        {data ? (
          <span data-board-chip className="board-chip inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium tabular-nums">
            <CalendarDays className="h-3.5 w-3.5" style={{ color: 'var(--board-brand-text)' }} aria-hidden="true" />
            {boardChip(now, data.term)}
          </span>
        ) : null}
      </div>
      <div className="flex items-center gap-2">
        <div role="group" aria-label="Semestre" className="board-segment inline-flex h-9 items-center rounded-full p-[3px]">
          {(['current', 'past'] as const).map((v) => (
            <button
              key={v}
              type="button"
              data-board-term={v}
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className="board-segment-btn focus-ring h-[30px] rounded-full px-3 text-[12.5px] font-semibold"
            >
              {v === 'current' ? 'Semestre atual' : 'Semestres anteriores'}
            </button>
          ))}
        </div>
        {!isPast && !mobile ? (
          <button type="button" data-board-new onClick={() => setNewOpen(true)} className="board-btn-primary focus-ring inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold">
            <Plus className="h-4 w-4" strokeWidth={2.4} aria-hidden="true" />
            Nova tarefa
          </button>
        ) : null}
      </div>
    </div>
  );

  let content: ReactNode;
  if (board.isError && !data) {
    content = (
      <div data-board-error className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-[14px] font-medium" style={{ color: 'var(--board-text)' }}>
          Não foi possível carregar o quadro.
        </p>
        <button type="button" onClick={() => void board.refetch()} className="board-btn focus-ring inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold">
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Tentar de novo
        </button>
      </div>
    );
  } else if (!data) {
    content = (
      <div data-board data-board-loading aria-busy="true" className="board-grid grid min-h-0 flex-1 gap-2.5">
        {(mobile ? BOARD_COLUMNS.slice(0, 1) : BOARD_COLUMNS).map((c) => (
          <div key={c} className="board-col-wrap">
            <div className="board-col animate-pulse rounded-[20px]" />
          </div>
        ))}
      </div>
    );
  } else {
    const columns = BOARD_COLUMNS.map((col) => {
      const all = byCol.get(col) ?? [];
      // Entregue: todos os cartões ficam montados; os de fora da janela abrem e fecham animados (Reveal).
      const recent = col === 'delivered' && !isPast ? deliveredWindow(all, range, false, now) : null;
      const recentIds = recent ? new Set(recent.visible.map((c) => c.id)) : null;
      const extra = recent?.hidden ?? 0;
      let order = 0;
      const forbidden = dragging !== null && col !== dragging.column && !dragging.allowedMoves.includes(col);
      const hint = dragging ? dropHint(dragging, col, overCol) : null;
      const rangeControl =
        col === 'delivered' && !isPast ? (
          mobile ? (
            <button type="button" data-board-range-open onClick={() => setRangeOpen(true)} className="board-btn focus-ring mb-1 inline-flex h-9 items-center gap-1 rounded-full px-3 text-[12.5px] font-semibold">
              {BOARD_RANGES.find((r) => r.value === range)?.label}
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : (
            <div role="group" aria-label="Período do Entregue" className="board-range flex items-center gap-0.5 rounded-[11px] p-1">
              {BOARD_RANGES.map((r) => (
                <button
                  key={r.value}
                  type="button"
                  data-board-range={r.value}
                  aria-pressed={range === r.value}
                  title={r.label}
                  onClick={() => setRange(r.value)}
                  className="board-range-btn focus-ring min-w-0 flex-1 overflow-hidden rounded-[8px] px-0 py-1 text-[10.5px] font-semibold tracking-[-0.02em] whitespace-nowrap"
                >
                  {r.label.replace(' dias', 'd').replace('Semestre', 'Sem.')}
                </button>
              ))}
            </div>
          )
        ) : undefined;
      return (
        <div key={col} className="board-col-wrap flex min-h-0 min-w-0 flex-col">
          <ColumnShell col={col} mobile={mobile} count={all.length} forbidden={forbidden} hint={hint} dropEnabled={!isPast && !mobile && (dragging === null || !forbidden)} header={rangeControl}>
            {all.length === 0 ? (
              <div data-board-empty className="board-empty flex flex-col items-center justify-center rounded-[16px] px-3 py-8 text-center">
                <Inbox className="mb-2 h-4 w-4" style={{ color: 'var(--board-text-subtle)' }} aria-hidden="true" />
                <p className="text-[12.5px] font-semibold" style={{ color: 'var(--board-text-muted)' }}>
                  {emptyText(col, isPast ? 'semester' : range)}
                </p>
              </div>
            ) : null}
            {all.map((card) => {
              const open = recentIds === null || expanded || recentIds.has(card.id);
              const view = (
                <BoardCardView
                  key={card.id}
                  card={card}
                  mobile={mobile}
                  past={isPast}
                  dragEnabled={open && !isPast && !mobile && !card.readOnly && !card.badges.removed}
                  dropEnabled={open && !isPast && !mobile && !forbidden && dragging?.id !== card.id}
                  onOpen={openCard}
                  onMove={moveTo}
                  onMoveSheet={setMoveFor}
                />
              );
              if (recentIds === null) return view;
              return (
                <Reveal key={card.id} open={open} order={recentIds.has(card.id) ? 0 : order++}>
                  {view}
                </Reveal>
              );
            })}
            {extra > 0 ? (
              // Um só botão que alterna: o foco fica nele ao abrir e ao recolher.
              <button
                type="button"
                data-board-expand={expanded ? undefined : ''}
                data-board-collapse={expanded ? '' : undefined}
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
                className="board-btn board-expand-btn focus-ring flex w-full items-center justify-center gap-1.5 rounded-[13px] py-2.5 text-[12px] font-semibold"
              >
                <ChevronsDown className="board-expand-icon h-3.5 w-3.5" aria-hidden="true" />
                {expanded ? 'Recolher anteriores' : `Ver todas (+${extra})`}
              </button>
            ) : null}
            {col === 'todo' && !isPast ? (
              <button type="button" data-board-new-col onClick={() => setNewOpen(true)} className="board-add focus-ring flex w-full items-center justify-center gap-1.5 rounded-[13px] py-2 text-[12.5px] font-semibold">
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Nova tarefa
              </button>
            ) : null}
          </ColumnShell>
        </div>
      );
    });
    const activeName = BOARD_COLUMNS[activeCol]!;
    content = (
      <>
        {!isPast && data.moodleSyncedAt === null ? (
          <p data-board-unsynced className="board-note mb-2 rounded-[14px] px-3 py-2 text-[13px] font-medium">
            O quadro aparece depois da primeira sincronização com o Moodle.
          </p>
        ) : null}
        {isPast && cards.length === 0 ? (
          <p data-board-past-empty className="board-note mb-2 rounded-[14px] px-3 py-2 text-[13px] font-medium">
            Nenhum cartão de semestres anteriores.
          </p>
        ) : null}
        {mobile ? (
          <div className="board-mobile-bar mb-2 flex shrink-0 items-center justify-between rounded-[16px] px-2.5 py-2">
            <button type="button" data-col-prev aria-label="Coluna anterior" disabled={activeCol === 0} onClick={() => goCol(activeCol - 1)} className="board-icon-btn focus-ring flex h-9 w-9 items-center justify-center rounded-full disabled:opacity-25">
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="flex min-w-0 flex-col items-center gap-1.5">
              <div className="flex items-center gap-2">
                <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: COLUMN_DOT[activeName] }} />
                <span data-col-name className="text-[14px] font-semibold tracking-[-0.01em]" style={{ color: 'var(--board-text)' }}>
                  {columnLabel(activeName)}
                </span>
                <span data-col-count className="board-count">
                  {(byCol.get(activeName) ?? []).length}
                </span>
              </div>
              <div role="tablist" aria-label="Colunas do quadro" className="flex items-center gap-1">
                {BOARD_COLUMNS.map((c, i) => (
                  <button
                    key={c}
                    type="button"
                    role="tab"
                    data-col-dot={c}
                    aria-selected={i === activeCol}
                    aria-label={columnLabel(c)}
                    onClick={() => goCol(i)}
                    className="board-dot-btn focus-ring flex h-6 items-center justify-center px-0.5"
                  >
                    <span className={`board-dot ${i === activeCol ? 'is-active' : ''}`} />
                  </button>
                ))}
              </div>
            </div>
            <button type="button" data-col-next aria-label="Próxima coluna" disabled={activeCol === BOARD_COLUMNS.length - 1} onClick={() => goCol(activeCol + 1)} className="board-icon-btn focus-ring flex h-9 w-9 items-center justify-center rounded-full disabled:opacity-25">
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}
        <div className={`board-layout relative flex min-h-0 flex-1 gap-3 ${detailMode === 'docked' && openId !== null ? 'is-docked' : ''}`}>
          <DndContext sensors={sensors} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => {
              setDragging(null);
              setOverCol(null);
            }}>
            <div
              ref={trackRef}
              data-board
              data-board-view={view}
              data-dragging={dragging ? 'true' : undefined}
              onScroll={onTrackScroll}
              onScrollEnd={() => {
                // Rolagem programada interrompida pelo dedo: a coluna onde parou vale.
                scrollTarget.current = null;
                onTrackScroll();
              }}
              className="board-grid relative min-h-0 min-w-0 flex-1"
            >
              {columns}
            </div>
            <DragOverlay dropAnimation={null}>
              {dragging ? (
                <div className="board-ghost rounded-[16px] px-3 py-2.5">
                  <p className="board-card-title text-[13.5px] font-semibold">{dragging.title}</p>
                </div>
              ) : null}
            </DragOverlay>
          </DndContext>
          {openId !== null && detailMode !== 'sheet' ? (
            <CardDetail
              key={openId}
              cardId={openId}
              fallback={openCardData}
              mode={detailMode}
              past={isPast}
              courses={courses}
              onClose={() => openCard(null)}
              onPatch={actions.patch}
              onMove={moveTo}
              onMoveSheet={setMoveFor}
              onDelete={actions.remove}
            />
          ) : null}
        </div>
      </>
    );
  }

  return (
    <main ref={fitRef} data-tasks-page className="board-page flex flex-col px-3 pt-2 sm:px-4 lg:px-5" style={height !== null ? { height } : undefined}>
      {header}
      {content}
      {openId !== null && detailMode === 'sheet' && data ? (
        <CardDetail
          key={openId}
          cardId={openId}
          fallback={openCardData}
          mode="sheet"
          past={isPast}
          courses={courses}
          onClose={() => openCard(null)}
          onPatch={actions.patch}
          onMove={moveTo}
          onMoveSheet={setMoveFor}
          onDelete={actions.remove}
        />
      ) : null}
      {mobile && !isPast ? (
        <button type="button" data-board-new data-board-fab aria-label="Nova tarefa" onClick={() => setNewOpen(true)} className="board-btn-primary board-fab focus-ring fixed right-4 z-30 flex h-12 items-center gap-2 rounded-full px-4 text-[13.5px] font-semibold">
          <Plus className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
          Nova tarefa
        </button>
      ) : null}
      <NewTaskDialog open={newOpen} courses={courses} onClose={() => setNewOpen(false)} onCreate={createTask} />
      <MoveSheet card={moveFor} onClose={() => setMoveFor(null)} onMove={moveTo} />
      <RangeSheet open={rangeOpen} value={range} onClose={() => setRangeOpen(false)} onChange={setRange} />
    </main>
  );
}
