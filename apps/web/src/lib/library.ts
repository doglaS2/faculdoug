// Formatação pura dos exemplares em Alegrete e mensagens de erro da Biblioteca (design §6.5).
import type { LibraryCopies } from '@faculdoug/core';

export type AlegreteTone = 'available' | 'loan' | 'none';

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

export function libraryErrorText(code: string | null | undefined): string {
  if (code === 'pergamum_unreachable') {
    return 'Não consegui falar com o Pergamum agora. Tente de novo em instantes.';
  }
  if (code === 'pergamum_unexpected') {
    return 'O Pergamum respondeu num formato que o app não reconhece.';
  }
  return 'Não consegui carregar. Tente de novo em instantes.';
}
