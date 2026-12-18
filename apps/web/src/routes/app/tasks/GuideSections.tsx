// Orientações do professor desenhadas em seções (guide.ts faz o agrupamento). Texto puro sempre: nada vira HTML.
import type { BoardIntroBlock, BoardIntroRun } from '@faculdoug/core';
import {
  ArrowUpRight,
  CircleCheck,
  ImageIcon,
  Info,
  Link2,
  MessageSquareQuote,
  PlayCircle,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { safeHttpUrl } from '@/lib/url';
import { buildGuide, type GuideChip, type GuidePiece, type GuideSection } from './guide';

function Run({ run }: { run: BoardIntroRun }) {
  let node: ReactNode = run.text;
  if (run.strong) node = <strong>{node}</strong>;
  if (run.em) node = <em>{node}</em>;
  const href = run.href ? safeHttpUrl(run.href) : null;
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {node}
    </a>
  ) : (
    <>{node}</>
  );
}

const Runs = ({ runs }: { runs: BoardIntroRun[] }) => (
  <>
    {runs.map((r, i) => (
      <Run key={i} run={r} />
    ))}
  </>
);

const CHIP_ICON: Record<GuideChip['kind'], LucideIcon> = { image: ImageIcon, media: PlayCircle, link: Link2 };

function Chip({ chip }: { chip: GuideChip }) {
  const Icon = CHIP_ICON[chip.kind];
  const href = chip.href ? safeHttpUrl(chip.href) : null;
  const inner = (
    <>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{chip.text}</span>
      {href ? <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" /> : null}
    </>
  );
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className="board-guide-chip focus-ring">
      {inner}
    </a>
  ) : (
    <span className="board-guide-chip">{inner}</span>
  );
}

function Piece({ piece }: { piece: GuidePiece }) {
  switch (piece.t) {
    case 'text':
      return (
        <p className="board-guide-p">
          <Runs runs={piece.runs} />
        </p>
      );
    case 'list':
      return (
        <ul className="board-guide-list">
          {piece.items.map((runs, i) => (
            <li key={i}>
              <CircleCheck className="board-guide-check h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0">
                <Runs runs={runs} />
              </span>
            </li>
          ))}
        </ul>
      );
    case 'pairs':
      return (
        <div className="board-guide-pairs">
          {piece.legend ? (
            <p className="board-guide-legend" aria-hidden="true">
              <span>{piece.legend[0]}</span>
              <span>{piece.legend.slice(1).join(' · ')}</span>
            </p>
          ) : null}
          <dl>
            {piece.rows.map((r, i) => (
              <div key={i} className="board-guide-pair">
                <dt>{r.label}</dt>
                <dd>{r.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      );
    case 'chips':
      return (
        <div className="flex flex-wrap gap-2">
          {piece.chips.map((c, i) => (
            <Chip key={i} chip={c} />
          ))}
        </div>
      );
    case 'quote':
      return (
        <div className="board-guide-callout">
          <MessageSquareQuote className="h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            <Runs runs={piece.runs} />
          </p>
        </div>
      );
    case 'code':
      return (
        <pre className="board-guide-code">
          <Runs runs={piece.runs} />
        </pre>
      );
  }
}

function SectionBody({ section }: { section: GuideSection }) {
  return (
    <div className="board-guide-body">
      {section.pieces.map((p, i) => (
        <Piece key={i} piece={p} />
      ))}
    </div>
  );
}

/** Seções numeradas num trilho vertical, sem caixa em volta; só as peças têm superfície. */
function GuideTrack({ sections }: { sections: GuideSection[] }) {
  let n = 0;
  return (
    <ol className="board-guide board-guide-track">
      {sections.map((s, i) => (
        <li key={i} className="board-guide-step">
          <span className="board-guide-marker" aria-hidden="true">
            {s.title === null ? <Info className="h-3.5 w-3.5" /> : ++n}
          </span>
          <div className="min-w-0">
            <h4 className="board-guide-title">{s.title ?? 'Visão geral'}</h4>
            {s.pieces.length > 0 ? <SectionBody section={s} /> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function GuideSections({ blocks, attachmentUrls }: { blocks: BoardIntroBlock[]; attachmentUrls: ReadonlySet<string> }) {
  const sections = buildGuide(blocks, attachmentUrls);
  if (sections.length === 0) return null;
  return (
    <div data-detail-intro>
      <GuideTrack sections={sections} />
    </div>
  );
}
