// Detalhe do cartão (add-task-board design §8.2, §8.6, D16, D18): ao lado (≥ 1280), flutuando (900–1279) ou no HtmlDialog abaixo de 900 px.
import type { BoardCard, BoardCardDetail, BoardCardPatch, BoardColumn, BoardIntroBlock, BoardIntroRun } from '@faculdoug/core';
import { formatTz } from '@faculdoug/core';
import { ArrowRightLeft, ArrowUpRight, Eye, EyeOff, Paperclip, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { HtmlDialog, HtmlDialogDescription, HtmlDialogTitle } from '@/components/app/HtmlDialog';
import { columnLabel, dueLabel } from '@/lib/board';
import { useBoardCard } from '@/lib/queries';
import { safeHttpUrl } from '@/lib/url';
import { MoveDropdown } from './BoardCardView';
import { courseDot } from './board-ui';
import { revertFields } from './detail-save';
import { draftDue, FIELD, OwnFields, type OwnDraft } from './OwnFields';
import { BACKDROP, BACKDROP_STYLE, DeleteConfirm, PANEL } from './sheets';

export type DetailMode = 'docked' | 'overlay' | 'sheet';

/** Salva 800 ms depois da última mudança (§8.6). */
const SAVE_DELAY = 800;

function Run({ run }: { run: BoardIntroRun }) {
  let node: ReactNode = run.text;
  if (run.strong) node = <strong>{node}</strong>;
  if (run.em) node = <em>{node}</em>;
  const href = run.href ? safeHttpUrl(run.href) : null;
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className="underline" style={{ color: 'var(--board-brand-text)' }}>
      {node}
    </a>
  ) : (
    <>{node}</>
  );
}

/** Texto do professor em blocos de texto puro (§5.5): nunca HTML. */
function IntroBlocks({ blocks }: { blocks: BoardIntroBlock[] }) {
  return (
    <div data-detail-intro className="space-y-2 text-[13.5px] leading-relaxed break-words" style={{ color: 'var(--board-text)' }}>
      {blocks.map((b, i) => {
        const runs = b.runs.map((r, j) => <Run key={j} run={r} />);
        switch (b.kind) {
          case 'heading':
            return (
              <p key={i} className="font-semibold">
                {runs}
              </p>
            );
          case 'item':
            return (
              <p key={i} className="pl-4 -indent-3">
                • {runs}
              </p>
            );
          case 'quote':
            return (
              <blockquote key={i} className="border-l-2 pl-3" style={{ borderColor: 'var(--board-border)', color: 'var(--board-text-muted)' }}>
                {runs}
              </blockquote>
            );
          case 'code':
            return (
              <pre key={i} className="board-field overflow-x-auto rounded-[10px] p-2 text-[12.5px] whitespace-pre-wrap">
                {runs}
              </pre>
            );
          default:
            return <p key={i}>{runs}</p>;
        }
      })}
    </div>
  );
}

const ownDraftOf = (d: BoardCardDetail): OwnDraft => {
  const due = d.dueAt ? new Date(d.dueAt) : null;
  return {
    title: d.title,
    dueDate: due ? formatTz(due, 'yyyy-MM-dd') : null,
    dueTime: due ? formatTz(due, 'HH:mm') : '23:59',
    courseId: d.courseId,
    description: d.own?.description ?? '',
    steps: d.own?.steps ?? [],
    links: d.own?.links ?? [],
    observations: d.own?.observations ?? '',
  };
};

/** Diferença entre o rascunho e o que o servidor tem, como corpo do PATCH. */
function ownPatch(prev: OwnDraft, next: OwnDraft): BoardCardPatch {
  const p: BoardCardPatch = {};
  if (next.title.trim() !== '' && next.title !== prev.title) p.title = next.title;
  if (next.dueDate !== prev.dueDate || (next.dueDate !== null && next.dueTime !== prev.dueTime)) p.due = draftDue(next);
  if (next.courseId !== prev.courseId) p.courseId = next.courseId;
  if (next.description !== prev.description) p.description = next.description;
  if (JSON.stringify(next.steps) !== JSON.stringify(prev.steps)) p.steps = next.steps;
  if (JSON.stringify(next.links) !== JSON.stringify(prev.links)) p.links = next.links;
  if (next.observations !== prev.observations) p.observations = next.observations;
  return p;
}

function Badges({ card }: { card: BoardCard }) {
  const b = card.badges;
  const pills: [boolean, string, string, string][] = [
    [b.noDue, 'noDue', 'sem prazo', 'board-pill-neutral'],
    [b.dueToday, 'dueToday', 'Hoje', 'board-pill-urgent'],
    [b.dueTomorrow, 'dueTomorrow', 'Amanhã', 'board-pill-urgent'],
    [b.late, 'late', 'entregue com atraso', 'board-pill-warn'],
    [b.graded, 'graded', 'Nota saiu', 'board-pill-ok'],
    [b.acceptsLate, 'acceptsLate', 'ainda aceita envios', 'board-pill-warn'],
    [b.removed, 'removed', 'removida do Moodle', 'board-pill-urgent'],
  ];
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span data-badge="origin" className={`board-pill ${card.origin === 'moodle' ? 'board-pill-moodle' : 'board-pill-own'}`}>
        {card.origin === 'moodle' ? 'Moodle' : 'Minha'}
      </span>
      {pills
        .filter(([on]) => on)
        .map(([, key, text, cls]) => (
          <span key={key} data-badge={key} className={`board-pill ${cls}`}>
            {text}
          </span>
        ))}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-[13px]">
      <span className="shrink-0 font-medium" style={{ color: 'var(--board-text-muted)' }}>
        {label}
      </span>
      <span className="min-w-0 text-right font-semibold tabular-nums" style={{ color: 'var(--board-text)' }}>
        {children}
      </span>
    </div>
  );
}

export function CardDetail({
  cardId,
  fallback,
  mode,
  past,
  courses,
  onClose,
  onPatch,
  onMove,
  onMoveSheet,
  onDelete,
}: {
  cardId: number;
  /** Cartão da lista, mostrado enquanto o detalhe carrega. */
  fallback: BoardCard | undefined;
  mode: DetailMode;
  past: boolean;
  courses: { id: number; name: string }[];
  onClose: () => void;
  onPatch: (id: number, body: BoardCardPatch) => Promise<BoardCardDetail | null>;
  onMove: (card: BoardCard, col: BoardColumn) => void;
  onMoveSheet: (card: BoardCard) => void;
  onDelete: (id: number) => Promise<boolean>;
}) {
  const { data } = useBoardCard(cardId);
  const detail = data && data.id === cardId ? data : undefined;
  const card: BoardCard | undefined = detail ?? fallback;

  // Rascunho local da própria e das anotações: começa no que o servidor tem e é salvo por campo, 800 ms depois.
  const [draft, setDraft] = useState<OwnDraft | null>(null);
  const [notes, setNotes] = useState<string | null>(null);
  const saved = useRef<{ draft: OwnDraft | null; notes: string | null }>({ draft: null, notes: null });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** Cartão excluído: nada mais é gravado nele. */
  const deleted = useRef(false);
  const loadedFor = useRef<number | null>(null);
  useEffect(() => {
    if (!detail || loadedFor.current === detail.id) return;
    loadedFor.current = detail.id;
    const d = detail.origin === 'own' ? ownDraftOf(detail) : null;
    // Anotações só existem no cartão do Moodle; `null` até o detalhe chegar (o campo fica só leitura até lá).
    const n = detail.moodle ? (detail.moodle.notes ?? '') : null;
    saved.current = { draft: d, notes: n };
    setDraft(d);
    setNotes(n);
  }, [detail]);

  const latest = useRef({ draft, notes });
  latest.current = { draft, notes };
  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (deleted.current) return;
    const body: BoardCardPatch = {};
    const { draft: d, notes: n } = latest.current;
    if (d && saved.current.draft) Object.assign(body, ownPatch(saved.current.draft, d));
    if (n !== null && n !== saved.current.notes) body.notes = n;
    if (Object.keys(body).length === 0) return;
    const before = saved.current;
    saved.current = { draft: d && before.draft ? { ...d, title: body.title ?? before.draft.title } : before.draft, notes: n };
    // Falhou: só os campos deste PATCH voltam a contar como não salvos (outro PATCH pode ter saído depois), e a
    // próxima edição ou o fechar tenta de novo.
    void onPatch(cardId, body).then((res) => {
      if (res !== null || deleted.current) return;
      saved.current = revertFields(saved.current, before, body);
    });
  }, [cardId, onPatch]);
  const schedule = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DELAY);
  }, [flush]);
  // Fechar ou trocar de cartão com gravação pendente grava antes (D16).
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => () => flushRef.current(), []);
  const requestClose = useCallback(() => {
    flush();
    onClose();
  }, [flush, onClose]);
  useEffect(() => {
    if (mode === 'sheet') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role="dialog"],[role="alertdialog"],[role="menu"]')) requestClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mode, requestClose]);

  const confirmDeleteCard = () => {
    if (!card) return;
    // Gravação pendente não vai para um cartão que está sendo excluído.
    deleted.current = true;
    if (timer.current) clearTimeout(timer.current);
    void onDelete(card.id).then((ok) => {
      if (ok) onClose();
      else deleted.current = false;
    });
  };
  if (!card) return null;
  const removed = card.badges.removed;
  const editable = !past && !card.readOnly;
  const canDelete = editable && (card.origin === 'own' || removed);
  const moodle = detail?.moodle ?? null;
  const pastDue = card.dueAt !== null && new Date(card.dueAt).getTime() < Date.now();
  const lateLine =
    card.kind === 'assign' && pastDue && card.column !== 'delivered' && moodle && moodle.acceptsSubmission !== null
      ? moodle.acceptsSubmission
        ? 'Envio atrasado: o Moodle ainda aceita'
        : 'Envio atrasado: encerrado no Moodle'
      : null;
  const moodleHref = moodle ? safeHttpUrl(moodle.url) : null;
  const moveButton = (
    <button type="button" data-detail-move className="board-btn focus-ring inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-semibold">
      <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
      Mover para…
    </button>
  );

  const body = (
    <>
      <div className="space-y-2">
        <Badges card={card} />
        {card.courseName ? (
          <p className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-medium" style={{ color: 'var(--board-text-muted)' }}>
            <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: courseDot(card.courseColor) }} />
            <span className="truncate">{card.courseName}</span>
            {past && card.term ? <span className="shrink-0 tabular-nums">· {card.term}</span> : null}
          </p>
        ) : null}
      </div>

      {editable || card.allowedMoves.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          {editable && card.allowedMoves.length > 0 ? (
            mode === 'sheet' ? (
              <button type="button" data-detail-move onClick={() => onMoveSheet(card)} className="board-btn focus-ring inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-semibold">
                <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Mover para…
              </button>
            ) : (
              <MoveDropdown card={card} onMove={(col) => onMove(card, col)} trigger={moveButton} />
            )
          ) : null}
          {editable ? (
            <button
              type="button"
              data-card-hide
              aria-pressed={card.hidden}
              onClick={() => void onPatch(card.id, { hidden: !card.hidden })}
              className="board-btn focus-ring inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-semibold"
            >
              {card.hidden ? <Eye className="h-3.5 w-3.5" aria-hidden="true" /> : <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />}
              {card.hidden ? 'Mostrar' : 'Ocultar'}
            </button>
          ) : null}
          {canDelete ? (
            <button type="button" data-card-delete onClick={() => setConfirmDelete(true)} className="board-btn-danger-soft focus-ring inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-semibold">
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Excluir
            </button>
          ) : null}
        </div>
      ) : null}

      {card.origin === 'moodle' ? (
        <div className="space-y-4">
          <div className="board-detail-box space-y-2 rounded-[14px] p-3">
            <Row label="Tipo">{card.kind === 'quiz' ? 'Questionário' : 'Tarefa'}</Row>
            <Row label="Coluna">{columnLabel(card.column)}</Row>
            {moodle?.openedAt ? <Row label="Aberta em">{formatTz(new Date(moodle.openedAt), "dd/MM', 'HH:mm")}</Row> : null}
            <Row label="Prazo">{card.dueAt ? dueLabel(card.dueAt).replace(/^até /, '') : 'sem prazo'}</Row>
            {lateLine ? (
              <p data-detail-late className="pt-1 text-[12.5px] font-semibold" style={{ color: 'var(--board-warn-fg)' }}>
                {lateLine}
              </p>
            ) : null}
          </div>
          {removed ? (
            <p data-detail-removed className="text-[13px] font-medium" style={{ color: 'var(--board-urgent-fg)' }}>
              Esta atividade não está mais no Moodle.
            </p>
          ) : detail && moodle?.pageReadAt === null ? (
            <p data-detail-pending className="text-[13px]" style={{ color: 'var(--board-text-muted)' }}>
              Os detalhes chegam na próxima sincronização.
            </p>
          ) : null}
          {moodle?.intro && moodle.intro.length > 0 ? <IntroBlocks blocks={moodle.intro} /> : null}
          {moodle?.introTruncated ? (
            <p className="text-[12.5px] font-medium" style={{ color: 'var(--board-text-muted)' }}>
              O texto continua no Moodle.
            </p>
          ) : null}
          {moodle && moodle.attachments.length > 0 ? (
            <ul data-detail-attachments className="space-y-1.5">
              {moodle.attachments.map((a) => {
                const href = safeHttpUrl(a.url);
                return (
                  <li key={a.url} className="flex min-w-0 items-center gap-2 text-[13px]">
                    <Paperclip className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--board-text-muted)' }} aria-hidden="true" />
                    {href ? (
                      <a href={href} target="_blank" rel="noopener noreferrer" className="truncate font-medium underline" style={{ color: 'var(--board-brand-text)' }}>
                        {a.name}
                      </a>
                    ) : (
                      <span className="truncate">{a.name}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : null}
          {!removed && moodleHref ? (
            <a
              href={moodleHref}
              target="_blank"
              rel="noopener noreferrer"
              data-detail-moodle
              className="board-btn-primary focus-ring inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold"
            >
              Abrir no Moodle
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </a>
          ) : null}
          <label className="block space-y-1.5 text-[12.5px] font-semibold" style={{ color: 'var(--board-text)' }}>
            Minhas anotações
            <textarea
              data-field="notes"
              value={notes ?? ''}
              maxLength={5000}
              readOnly={!editable || notes === null}
              rows={4}
              onChange={(e) => {
                setNotes(e.target.value);
                schedule();
              }}
              className={`${FIELD} py-2 leading-relaxed`}
            />
          </label>
        </div>
      ) : draft ? (
        <OwnFields
          draft={draft}
          courses={courses}
          readOnly={!editable}
          onChange={(p) => {
            setDraft((d) => (d ? { ...d, ...p } : d));
            schedule();
          }}
        />
      ) : null}
    </>
  );

  const title = (
    <span data-detail-title className="block text-[17px] leading-snug font-semibold tracking-[-0.015em] break-words" style={{ color: 'var(--board-text)' }}>
      {card.origin === 'own' && draft ? draft.title || card.title : card.title}
    </span>
  );

  if (mode === 'sheet') {
    return (
      <>
        <HtmlDialog
          open
          onOpenChange={(o) => {
            if (!o) requestClose();
          }}
          backdropClassName={BACKDROP}
          backdropStyle={BACKDROP_STYLE}
          panelClassName={`${PANEL} max-w-[560px] space-y-4`}
          contentProps={{ 'data-board-detail': String(card.id), 'data-detail-mode': 'sheet' }}
        >
          <HtmlDialogTitle data-sheet-drag>{title}</HtmlDialogTitle>
          <HtmlDialogDescription className="sr-only">Detalhe do cartão</HtmlDialogDescription>
          {body}
        </HtmlDialog>
        <DeleteConfirm open={confirmDelete} onOpenChange={setConfirmDelete} onConfirm={confirmDeleteCard} />
      </>
    );
  }
  return (
    <aside
      data-board-detail={card.id}
      data-detail-mode={mode}
      aria-label={`Detalhe: ${card.title}`}
      className={`board-detail flex min-h-0 flex-col rounded-[20px] ${mode === 'overlay' ? 'absolute top-0 right-0 bottom-0 z-30' : 'h-full'}`}
      style={mode === 'overlay' ? { width: 'min(400px, 50%)' } : undefined}
    >
      <div className="flex shrink-0 items-start justify-between gap-3 px-4 pt-4 pb-3">
        <h2 className="min-w-0">{title}</h2>
        <button type="button" data-detail-close aria-label="Fechar" onClick={requestClose} className="board-icon-btn focus-ring flex h-9 w-9 shrink-0 items-center justify-center rounded-full">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="board-scroll min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-4">{body}</div>
      <DeleteConfirm open={confirmDelete} onOpenChange={setConfirmDelete} onConfirm={confirmDeleteCard} />
    </aside>
  );
}
