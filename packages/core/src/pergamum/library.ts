// Regras puras da biblioteca (design §3 da change add-library).
import type { LibraryCopies, LibraryCopyCounts, LibraryKind, LibraryTitle, LibraryVolume } from '../api-types';
import type { PergamumCopy, PergamumLibraryGroup, PergamumRecord } from './client';

export const LIBRARY_CAMPUS = 'Alegrete';

function collapseSpaces(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

function fold(s: string): string {
  return s.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

const ALEGRETE_KEY = fold(LIBRARY_CAMPUS);

function parseYear(raw: string | null): number | null {
  if (raw === null) return null;
  const trimmed = raw.trim();
  return /^[1-9]\d{3}$/.test(trimmed) ? Number(trimmed) : null;
}

function cleanKindLabel(raw: string): string {
  return raw.trim().replace(/^\(\s*/, '').replace(/\s*\)$/, '').trim();
}

function kindFromLabel(label: string): LibraryKind {
  const lower = label.toLowerCase();
  if (lower === 'livros') return 'book';
  if (lower === 'ebooks') return 'ebook';
  return 'other';
}

/** Mapeia um registro cru do Pergamum para `LibraryTitle` (design §3.1). */
export function toLibraryTitle(record: PergamumRecord, baseUrl: string): LibraryTitle {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const id = record.cod_acervo.trim();
  const title = collapseSpaces(record.obra);
  const authorClean = record.autor !== null ? collapseSpaces(record.autor) : '';
  const kindLabel = cleanKindLabel(record.desc_tipo_obra);
  const kind = kindFromLabel(kindLabel);
  return {
    id,
    title,
    author: authorClean.length > 0 ? authorClean : null,
    year: parseYear(record.ano_publicacao),
    kind,
    kindLabel,
    pergamumUrl: `${base}acervo/${encodeURIComponent(id)}`,
    openUrl: kind === 'ebook' ? `${base}acesso-restrito/${encodeURIComponent(id)}` : null,
  };
}

function parseDueDate(raw: string | null): string | null {
  if (raw === null) return null;
  const match = /^\s*(\d{2})\/(\d{2})\/(\d{4})(?:\s|$)/.exec(raw);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) return null;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

type CopyStatus = 'available' | 'localOnly' | 'onLoan' | 'unavailable';

function classifyCopy(copy: PergamumCopy): { status: CopyStatus; due: string | null } {
  const sit = fold(copy.desc_situacao);
  if (sit === 'emprestado') return { status: 'onLoan', due: parseDueDate(copy.data_dev_prevista_web) };
  if (sit === 'consulta local') return { status: 'localOnly', due: null };
  if (sit === 'normal' && copy.desc_local_exemplar !== null && fold(copy.desc_local_exemplar).startsWith('disponivel')) {
    return { status: 'available', due: null };
  }
  return { status: 'unavailable', due: null };
}

function countCopies(copies: PergamumCopy[]): LibraryCopyCounts {
  let available = 0;
  let localOnly = 0;
  let onLoan = 0;
  let unavailable = 0;
  let nextDue: string | null = null;

  for (const copy of copies) {
    const { status, due } = classifyCopy(copy);
    if (status === 'available') available++;
    else if (status === 'localOnly') localOnly++;
    else if (status === 'onLoan') {
      onLoan++;
      if (due !== null && (nextDue === null || due < nextDue)) nextDue = due;
    } else unavailable++;
  }

  return { total: copies.length, available, localOnly, onLoan, unavailable, nextDue };
}

/** Resume a disponibilidade em Alegrete, volumes e outros campi (design §3.2). */
export function summarizeCopies(groups: PergamumLibraryGroup[]): LibraryCopies {
  const alegreteCopies: PergamumCopy[] = [];
  const otherCampuses: { name: string; total: number }[] = [];

  for (const group of groups) {
    if (fold(group.descLibrary) === ALEGRETE_KEY) {
      alegreteCopies.push(...group.copies);
    } else if (group.copies.length > 0) {
      otherCampuses.push({ name: group.descLibrary.trim(), total: group.copies.length });
    }
  }

  otherCampuses.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  const byVolume = new Map<string | null, PergamumCopy[]>();
  for (const copy of alegreteCopies) {
    const vol = copy.volume !== null ? copy.volume.trim() || null : null;
    const list = byVolume.get(vol);
    if (list) list.push(copy);
    else byVolume.set(vol, [copy]);
  }

  const volumes: LibraryVolume[] =
    byVolume.size >= 2 ? [...byVolume.entries()].map(([volume, list]) => ({ volume, ...countCopies(list) })) : [];

  return {
    alegrete: { ...countCopies(alegreteCopies), volumes },
    otherCampuses,
  };
}
