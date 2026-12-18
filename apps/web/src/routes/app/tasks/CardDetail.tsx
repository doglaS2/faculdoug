// Detalhe do cartão (add-task-board design §8.2, §8.6, D16, D18): pop-up centrado no HtmlDialog a partir de 900 px
// (fundo desfocado, X no cabeçalho) e bandeja do HtmlDialog abaixo disso.
import type { BoardCard, BoardCardDetail, BoardCardPatch, BoardColumn } from '@faculdoug/core';
import { formatTz } from '@faculdoug/core';
import { AlertTriangle, ArrowRightLeft, ArrowUpRight, Eye, EyeOff, FileText, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { HtmlDialog, HtmlDialogClose, HtmlDialogDescription, HtmlDialogTitle } from '@/components/app/HtmlDialog';
import { columnLabel, dueLabel } from '@/lib/board';
import { useBoardCard } from '@/lib/queries';
import { safeHttpUrl } from '@/lib/url';
import { MoveDropdown } from './BoardCardView';
import { courseDot } from './board-ui';
import { GuideSections } from './GuideSections';
import { revertFields } from './detail-save';
import { draftDue, FIELD, OwnFields, type OwnDraft } from './OwnFields';
import { BACKDROP, BACKDROP_STYLE, DeleteConfirm, PANEL } from './sheets';

export type DetailMode = 'modal' | 'sheet';

/** Salva 800 ms depois da última mudança (§8.6). */
const SAVE_DELAY = 800;

/** Seção do detalhe: título pequeno e o conteúdo logo abaixo. */
function Section({ title, children, name }: { title: string; children: ReactNode; name: string }) {
  const id = useId();
  return (
    <section aria-labelledby={id} data-detail-section={name} className="space-y-2">
      <h3 id={id} className="text-[12.5px] font-semibold" style={{ color: 'var(--board-text-muted)' }}>
        {title}
      </h3>
      {children}
    </section>
  );
}

/** Nome do arquivo sem a extensão, e a extensão em maiúsculas ("PDF"), para o cartão do anexo. */
function splitName(name: string): [string, string | null] {
  const m = /^(.+)\.([a-z0-9]{1,5})$/i.exec(name);
  return m ? [m[1]!, m[2]!.toUpperCase()] : [name, null];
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
  // Quem abriu o detalhe (o cartão): lido no render, antes de o pop-up puxar o foco, e devolvido quando o detalhe sai
  // da tela (Esc, fundo, X ou voltar). O Radix só devolve o foco a um `Dialog.Trigger`, que aqui não existe (o
  // detalhe abre pelo `?cartao=`); o `setTimeout` roda depois de o pop-up soltar o foco.
  const [opener] = useState(() => (document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null));
  useEffect(
    () => () => {
      if (opener) setTimeout(() => opener.isConnected && opener.focus(), 0);
    },
    [opener],
  );
  const requestClose = useCallback(() => {
    flush();
    onClose();
  }, [flush, onClose]);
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
        <div className="space-y-5">
          <Section title="Resumo" name="summary">
            <dl className="board-detail-box grid grid-cols-2 gap-x-4 gap-y-3 rounded-[14px] p-3.5 sm:grid-cols-4">
              {(
                [
                  ['Tipo', card.kind === 'quiz' ? 'Questionário' : 'Tarefa'],
                  ['Coluna', columnLabel(card.column)],
                  ['Aberta em', moodle?.openedAt ? formatTz(new Date(moodle.openedAt), "dd/MM', 'HH:mm") : '—'],
                  ['Prazo', card.dueAt ? dueLabel(card.dueAt).replace(/^até /, '') : 'sem prazo'],
                ] as const
              ).map(([k, v]) => (
                <div key={k} className="min-w-0 space-y-0.5">
                  <dt className="text-[11.5px] font-medium" style={{ color: 'var(--board-text-muted)' }}>
                    {k}
                  </dt>
                  <dd className="text-[13.5px] font-semibold tabular-nums" style={{ color: 'var(--board-text)' }}>
                    {v}
                  </dd>
                </div>
              ))}
            </dl>
            {lateLine ? (
              <p data-detail-late className="board-detail-late flex items-center gap-2 rounded-[12px] px-3 py-2 text-[12.5px] font-semibold">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {lateLine}
              </p>
            ) : null}
          </Section>
          {removed ? (
            <p data-detail-removed className="text-[13px] font-medium" style={{ color: 'var(--board-urgent-fg)' }}>
              Esta atividade não está mais no Moodle.
            </p>
          ) : detail && moodle?.pageReadAt === null ? (
            <p data-detail-pending className="text-[13px]" style={{ color: 'var(--board-text-muted)' }}>
              Os detalhes chegam na próxima sincronização.
            </p>
          ) : null}
          {moodle && ((moodle.intro && moodle.intro.length > 0) || moodle.introTruncated) ? (
            <Section title="Orientações do professor" name="intro">
              <div className="space-y-3">
                {moodle.intro && moodle.intro.length > 0 ? (
                  <GuideSections blocks={moodle.intro} attachmentUrls={new Set(moodle.attachments.map((a) => a.url))} />
                ) : null}
                {moodle.introTruncated ? (
                  <p className="text-[12.5px] font-medium" style={{ color: 'var(--board-text-muted)' }}>
                    O texto continua no Moodle.
                  </p>
                ) : null}
              </div>
            </Section>
          ) : null}
          {moodle && moodle.attachments.length > 0 ? (
            <Section title="Anexos" name="attachments">
              <ul data-detail-attachments className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {moodle.attachments.map((a) => {
                  const href = safeHttpUrl(a.url);
                  const [base, ext] = splitName(a.name);
                  const inner = (
                    <>
                      <span className="board-attachment-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px]" aria-hidden="true">
                        <FileText className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold" title={a.name}>
                          {base}
                        </span>
                        {ext ? (
                          <span className="block text-[11.5px] font-medium" style={{ color: 'var(--board-text-muted)' }}>
                            {ext}
                          </span>
                        ) : null}
                      </span>
                      {href ? <ArrowUpRight className="h-4 w-4 shrink-0" style={{ color: 'var(--board-text-muted)' }} aria-hidden="true" /> : null}
                    </>
                  );
                  return (
                    <li key={a.url} className="min-w-0">
                      {href ? (
                        <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`${a.name} (abre no Moodle)`} className="board-attachment focus-ring flex items-center gap-2.5 rounded-[12px] px-2.5 py-2">
                          {inner}
                        </a>
                      ) : (
                        <span className="board-attachment flex items-center gap-2.5 rounded-[12px] px-2.5 py-2">{inner}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Section>
          ) : null}
          {!removed && moodleHref ? (
            <Section title="Ações" name="actions">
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
            </Section>
          ) : null}
          <Section title="Minhas anotações" name="notes">
            <textarea
              data-field="notes"
              aria-label="Minhas anotações"
              value={notes ?? ''}
              maxLength={5000}
              readOnly={!editable || notes === null}
              rows={4}
              placeholder={editable ? 'Lembretes, dúvidas, o que falta…' : undefined}
              onChange={(e) => {
                setNotes(e.target.value);
                schedule();
              }}
              className={`${FIELD} py-2 leading-relaxed`}
            />
          </Section>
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

  const modal = mode === 'modal';
  return (
    <>
      <HtmlDialog
        open
        onOpenChange={(o) => {
          if (!o) requestClose();
        }}
        backdropClassName={modal ? `${BACKDROP} board-detail-backdrop` : BACKDROP}
        backdropStyle={BACKDROP_STYLE}
        panelClassName={`${PANEL} outline-none ${modal ? 'board-detail-modal max-w-[640px] space-y-5 p-6' : 'max-w-[560px] space-y-4'}`}
        headerClassName={modal ? 'px-6' : 'px-5'}
        bodyClassName={modal ? 'space-y-5 px-6 pb-6 pointer-fine:pr-3' : 'space-y-4 px-5 pb-5 pointer-fine:pr-2'}
        contentProps={{ 'data-board-detail': String(card.id), 'data-detail-mode': mode }}
        onOpenAutoFocus={(e) => {
          // O foco começa no próprio pop-up, não no X (nem na alça): o anel aparece só quando o Tab chega lá.
          e.preventDefault();
          (e.currentTarget as HTMLElement | null)?.focus({ preventScroll: true });
        }}
        header={
          <>
            {modal ? (
              <div className="flex items-start justify-between gap-4">
                <HtmlDialogTitle className="min-w-0 pt-1">{title}</HtmlDialogTitle>
                <HtmlDialogClose data-detail-close aria-label="Fechar" className="board-icon-btn board-close-btn focus-ring -mt-1 -mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full">
                  <X className="h-4 w-4" aria-hidden="true" />
                </HtmlDialogClose>
              </div>
            ) : (
              <HtmlDialogTitle data-sheet-drag>{title}</HtmlDialogTitle>
            )}
            <HtmlDialogDescription className="sr-only">Detalhe do cartão</HtmlDialogDescription>
          </>
        }
      >
        {body}
      </HtmlDialog>
      <DeleteConfirm open={confirmDelete} onOpenChange={setConfirmDelete} onConfirm={confirmDeleteCard} />
    </>
  );
}
