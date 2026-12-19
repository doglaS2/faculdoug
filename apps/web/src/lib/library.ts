// Formatação pura dos exemplares em Alegrete e mensagens de erro da Biblioteca (design §6.5).
import { addDaysIso, type LibraryBibliographyResponse, type LibraryCopies, type LibraryLoan, type LibraryTitle } from '@faculdoug/core';

export type AlegreteTone = 'available' | 'loan' | 'none';

export interface BibliographyStats {
  courseCount: number;
  missingCount: number;
  totalTitles: number;
  physicalCount: number;
  ebookCount: number;
  otherCount: number;
}

export function summarizeBibliography(data: LibraryBibliographyResponse): BibliographyStats {
  let totalTitles = 0;
  let physicalCount = 0;
  let ebookCount = 0;
  let otherCount = 0;

  for (const course of data.courses) {
    for (const item of course.items) {
      totalTitles += 1;
      if (item.kind === 'ebook') ebookCount += 1;
      else if (item.kind === 'book') physicalCount += 1;
      else otherCount += 1;
    }
  }

  return {
    courseCount: data.courses.length,
    missingCount: data.missing.length,
    totalTitles,
    physicalCount,
    ebookCount,
    otherCount,
  };
}

export function countTitleKinds(items: readonly LibraryTitle[]): { book: number; ebook: number; other: number } {
  let book = 0;
  let ebook = 0;
  let other = 0;
  for (const item of items) {
    if (item.kind === 'ebook') ebook += 1;
    else if (item.kind === 'book') book += 1;
    else other += 1;
  }
  return { book, ebook, other };
}

const DEFAULT_SUGGESTIONS = ['Algoritmos', 'Banco de dados', 'Cálculo', 'Engenharia de software'] as const;

/** Extrai termos curtos e pesquisáveis das cadeiras do semestre atual (sem inventar dados). */
export function deriveSearchSuggestions(data: LibraryBibliographyResponse | undefined): string[] {
  if (!data) return [...DEFAULT_SUGGESTIONS];

  const names = [...data.courses.map((c) => c.name), ...data.missing.map((m) => m.name)];
  const seen = new Set<string>();
  const out: string[] = [];

  for (const raw of names) {
    const cleaned = raw
      .replace(/^(introdu[çc][ãa]o\s+(ao|à|a)\s+|fundamentos\s+(de|da|do)\s+|t[óo]picos\s+(em|de)\s+)/i, '')
      .replace(/\s+(I|II|III|IV|V|VI|VII|VIII|IX|X)$/i, '')
      .trim();

    if (cleaned.length < 3) continue;
    const words = cleaned.split(/\s+/);
    const term = words.length > 3 ? words.slice(0, 3).join(' ') : cleaned;
    const key = term.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(term);
    if (out.length === 4) break;
  }

  return out.length > 0 ? out : [...DEFAULT_SUGGESTIONS];
}

function formatDate(isoDate: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return null;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function availableWord(n: number): string {
  return n === 1 ? 'disponível' : 'disponíveis';
}

export function formatAlegrete(c: LibraryCopies): { tone: AlegreteTone; lines: string[] } {
  const { alegrete, otherCampuses } = c;
  if (alegrete.total === 0) {
    const lines = ['Nenhum exemplar em Alegrete'];
    if (otherCampuses.length > 0) {
      lines.push(`Também em: ${otherCampuses.map((o) => `${o.name} (${o.total})`).join(', ')}`);
    }
    return { tone: 'none', lines };
  }

  const lines: string[] = [`${alegrete.available} de ${alegrete.total} ${availableWord(alegrete.available)} em Alegrete`];

  const details: string[] = [];
  if (alegrete.localOnly > 0) {
    details.push(`${alegrete.localOnly} só para consulta local`);
  }
  if (alegrete.onLoan > 0) {
    const base = alegrete.onLoan === 1 ? '1 emprestado' : `${alegrete.onLoan} emprestados`;
    const due = alegrete.nextDue ? formatDate(alegrete.nextDue) : null;
    details.push(due ? `${base} (devolução prevista ${due})` : base);
  }
  if (alegrete.unavailable > 0) {
    details.push(alegrete.unavailable === 1 ? '1 indisponível' : `${alegrete.unavailable} indisponíveis`);
  }
  if (details.length > 0) lines.push(details.join(' · '));

  for (const vol of alegrete.volumes) {
    const label = vol.volume ?? 'Sem volume';
    lines.push(`${label}: ${vol.available} de ${vol.total} ${availableWord(vol.available)}`);
  }

  const tone: AlegreteTone = alegrete.available > 0 ? 'available' : alegrete.onLoan > 0 ? 'loan' : 'none';
  return { tone, lines };
}

/** `pergamum_unreachable` é o Pergamum fora do ar; qualquer outro erro é nosso e fica genérico. */
export function libraryErrorText(code: string | null | undefined): string {
  if (code === 'pergamum_unreachable') {
    return 'O Pergamum da UNIPAMPA está fora do ar e não respondeu. Não é um problema do app. Tente de novo em alguns minutos; se continuar, avise a biblioteca do campus.';
  }
  return 'Não consegui carregar. Tente de novo em instantes.';
}

export function libraryCopiesErrorText(code: string | null | undefined): string {
  if (code === 'pergamum_unreachable') {
    return 'O Pergamum está fora do ar agora. Não consegui consultar os exemplares.';
  }
  return 'Não consegui consultar os exemplares.';
}

// ---------- Empréstimos do Meu Pergamum (design §16.6 da change add-push-notifications) ----------

const RENEW_ERROR_TEXT: Record<string, string> = {
  not_renewable: 'Esse empréstimo não pode mais ser renovado. Atualize a página.',
  pergamum_unavailable: 'O Pergamum não respondeu. Nada foi renovado; tente mais tarde.',
  pergamum_renew_unknown: 'O Pergamum não confirmou a renovação. Confira a data na lista antes de tentar de novo.',
  // Trava de repetição (harden-delta-review-findings, D-6).
  renew_too_soon: 'Você acabou de renovar esse empréstimo. Espere um pouco para renovar de novo.',
};

/** Aviso de uma renovação recusada; código desconhecido fica genérico. */
export function renewErrorText(code: string | null | undefined): string {
  return RENEW_ERROR_TEXT[code ?? ''] ?? 'Não foi possível renovar agora.';
}

export type LoanTag = 'Atrasado' | 'Reservado' | 'Vence amanhã';

/** Etiqueta do empréstimo: atrasado vence reservado, que vence "amanhã" (como no protótipo). */
export function loanTag(loan: Pick<LibraryLoan, 'dueDate' | 'reserved'>, today: string): LoanTag | null {
  if (loan.dueDate < today) return 'Atrasado';
  if (loan.reserved) return 'Reservado';
  if (loan.dueDate === addDaysIso(today, 1)) return 'Vence amanhã';
  return null;
}

/** `AAAA-MM-DD` → `dd/MM`. */
export function dayMonthIso(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
}

/** Renováveis que vencem amanhã: o que `?emprestimos=renovar` (destino do aviso da biblioteca) põe no diálogo. */
export function loansDueTomorrow(loans: readonly LibraryLoan[], today: string): LibraryLoan[] {
  const tomorrow = addDaysIso(today, 1);
  return loans.filter((l) => l.renewable && l.dueDate === tomorrow);
}

/**
 * Linha de cada item do resultado (§16.6): renovado mostra a data nova do retrato relido; recusado, a mensagem do
 * Pergamum. Sem título conhecido, usa o código do exemplar.
 */
export function renewResultLine(
  result: { codExemplar: string; ok: boolean; message: string },
  before: readonly LibraryLoan[],
  after: readonly LibraryLoan[],
): string {
  const title = before.find((l) => l.codExemplar === result.codExemplar)?.title ?? result.codExemplar;
  if (result.ok) {
    const due = after.find((l) => l.codExemplar === result.codExemplar)?.dueDate;
    return `${title}: ${due ? `Renovado até ${dayMonthIso(due)}` : 'Renovado'}`;
  }
  return `${title}: ${result.message || 'Não renovado.'}`;
}
