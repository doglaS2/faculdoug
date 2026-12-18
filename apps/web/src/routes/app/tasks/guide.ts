// Orientações do professor em seções (add-task-board §5.5): os blocos de texto puro do parser viram peças com cara de
// produto. Nada aqui é HTML; só agrupa e classifica os blocos que já existem.
import type { BoardIntroBlock, BoardIntroRun } from '@faculdoug/core';

/** Rótulos que o parser põe no lugar de imagem e de vídeo/áudio/iframe (core/moodle/parsers/intro.ts). */
export const MEDIA_TEXTS = ['Imagem no Moodle', 'Conteúdo no Moodle'] as const;

export interface GuideChip {
  text: string;
  href: string | null;
  kind: 'image' | 'media' | 'link';
}
export interface GuidePair {
  label: string;
  value: string;
}
export type GuidePiece =
  | { t: 'text'; runs: BoardIntroRun[] }
  | { t: 'list'; items: BoardIntroRun[][] }
  | { t: 'pairs'; legend: string[] | null; rows: GuidePair[] }
  | { t: 'chips'; chips: GuideChip[] }
  | { t: 'quote'; runs: BoardIntroRun[] }
  | { t: 'code'; runs: BoardIntroRun[] };
export interface GuideSection {
  /** Texto do título do professor; `null` na seção de abertura (o que vem antes do primeiro título). */
  title: string | null;
  pieces: GuidePiece[];
}

const textOf = (runs: BoardIntroRun[]) => runs.map((r) => r.text).join('');

/** Linha de tabela achatada pelo parser ("Item · Peso"): células curtas e não vazias. */
function cellsOf(b: BoardIntroBlock): string[] | null {
  if (b.kind !== 'paragraph') return null;
  const text = textOf(b.runs);
  if (text.length > 160) return null;
  const cells = text.split(' · ').map((c) => c.trim());
  return cells.length >= 2 && cells.every((c) => c !== '' && c.length <= 80) ? cells : null;
}

/** Parágrafo que é só um link ou só uma mídia: vira chip de ação. */
function chipOf(b: BoardIntroBlock): GuideChip | null {
  if (b.kind !== 'paragraph' || b.runs.length !== 1) return null;
  const run = b.runs[0]!;
  if ((MEDIA_TEXTS as readonly string[]).includes(run.text)) return { text: run.text, href: run.href ?? null, kind: run.text === MEDIA_TEXTS[0] ? 'image' : 'media' };
  return run.href ? { text: run.text, href: run.href, kind: 'link' } : null;
}

const hasDigit = (cells: string[]) => cells.some((c) => /\d/.test(c));

function pairsOf(rows: string[][]): GuidePiece {
  // Primeira linha sem número e as outras com número: é o cabeçalho da tabela, vira legenda.
  const legend = rows.length >= 2 && !hasDigit(rows[0]!) && rows.slice(1).some(hasDigit) ? rows[0]! : null;
  const body = legend ? rows.slice(1) : rows;
  return { t: 'pairs', legend, rows: body.map((c) => ({ label: c[0]!, value: c.slice(1).join(' · ') })) };
}

/**
 * Agrupa os blocos em seções: cada título do professor abre uma; o que vem antes do primeiro título fica na seção de
 * abertura. Itens seguidos viram uma lista, linhas "a · b" seguidas viram pares rótulo/valor, links e mídias soltos
 * viram chips. Parágrafo que é só o link de um anexo some (o anexo já está na seção Anexos).
 */
export function buildGuide(blocks: BoardIntroBlock[], attachmentUrls: ReadonlySet<string> = new Set()): GuideSection[] {
  const sections: GuideSection[] = [];
  let current: GuideSection = { title: null, pieces: [] };
  /** Linhas "a · b" da peça de pares que está aberta (a última da seção), ou `null`. */
  let rows: string[][] | null = null;
  const push = (piece: GuidePiece) => {
    rows = null;
    current.pieces.push(piece);
  };
  const close = () => {
    if (current.title !== null || current.pieces.length > 0) sections.push(current);
  };
  for (const b of blocks) {
    const prev = current.pieces.at(-1);
    if (b.kind === 'heading') {
      close();
      current = { title: textOf(b.runs), pieces: [] };
      rows = null;
      continue;
    }
    if (b.kind === 'item') {
      if (prev?.t === 'list') prev.items.push(b.runs);
      else push({ t: 'list', items: [b.runs] });
      continue;
    }
    const chip = chipOf(b);
    if (chip) {
      if (chip.kind === 'link' && chip.href && attachmentUrls.has(chip.href)) continue;
      if (prev?.t === 'chips') prev.chips.push(chip);
      else push({ t: 'chips', chips: [chip] });
      continue;
    }
    const cells = cellsOf(b);
    if (cells) {
      if (rows) {
        rows.push(cells);
        current.pieces[current.pieces.length - 1] = pairsOf(rows);
      } else {
        push(pairsOf([cells]));
        rows = [cells];
      }
      continue;
    }
    if (b.kind === 'quote') push({ t: 'quote', runs: b.runs });
    else if (b.kind === 'code') push({ t: 'code', runs: b.runs });
    else push({ t: 'text', runs: b.runs });
  }
  close();
  return sections;
}
