import type { LibraryCopies, LibraryTitle } from '@faculdoug/core';
import { describe, expect, it } from 'vitest';
import {
  countTitleKinds,
  dayMonthIso,
  loansDueTomorrow,
  loanTag,
  renewErrorText,
  renewResultLine,
  deriveSearchSuggestions,
  formatAlegrete,
  libraryCopiesErrorText,
  libraryErrorText,
  summarizeBibliography,
} from './library';

function makeCopies(
  alegrete: Partial<LibraryCopies['alegrete']> = {},
  otherCampuses: LibraryCopies['otherCampuses'] = [],
): LibraryCopies {
  return {
    alegrete: {
      total: 0,
      available: 0,
      localOnly: 0,
      onLoan: 0,
      unavailable: 0,
      nextDue: null,
      volumes: [],
      ...alegrete,
    },
    otherCampuses,
  };
}

describe('formatAlegrete (design §6.5, §8)', () => {
  it('total 0 sem outros campi: tone none e só "Nenhum exemplar em Alegrete"', () => {
    expect(formatAlegrete(makeCopies())).toEqual({
      tone: 'none',
      lines: ['Nenhum exemplar em Alegrete'],
    });
  });

  it('total 0 com outros campi: inclui "Também em: ..."', () => {
    expect(
      formatAlegrete(
        makeCopies({}, [
          { name: 'Bagé', total: 2 },
          { name: 'Uruguaiana', total: 1 },
        ]),
      ),
    ).toEqual({
      tone: 'none',
      lines: ['Nenhum exemplar em Alegrete', 'Também em: Bagé (2), Uruguaiana (1)'],
    });
  });

  it('singular e plural de disponível, consulta local, emprestado com data dd/mm/aaaa e indisponível', () => {
    expect(
      formatAlegrete(
        makeCopies({
          total: 3,
          available: 1,
          localOnly: 1,
          onLoan: 1,
          unavailable: 0,
          nextDue: '2026-12-14',
        }),
      ),
    ).toEqual({
      tone: 'available',
      lines: [
        '1 de 3 disponível em Alegrete',
        '1 só para consulta local · 1 emprestado (devolução prevista 14/12/2026)',
      ],
    });

    expect(
      formatAlegrete(
        makeCopies({
          total: 6,
          available: 2,
          localOnly: 0,
          onLoan: 2,
          unavailable: 2,
          nextDue: '2026-12-09',
        }),
      ),
    ).toEqual({
      tone: 'available',
      lines: [
        '2 de 6 disponíveis em Alegrete',
        '2 emprestados (devolução prevista 09/12/2026) · 2 indisponíveis',
      ],
    });

    expect(
      formatAlegrete(
        makeCopies({
          total: 2,
          available: 0,
          localOnly: 0,
          onLoan: 1,
          unavailable: 1,
          nextDue: null,
        }),
      ),
    ).toEqual({
      tone: 'loan',
      lines: ['0 de 2 disponíveis em Alegrete', '1 emprestado · 1 indisponível'],
    });

    expect(
      formatAlegrete(
        makeCopies({
          total: 1,
          available: 0,
          localOnly: 0,
          onLoan: 0,
          unavailable: 1,
          nextDue: null,
        }),
      ),
    ).toEqual({
      tone: 'none',
      lines: ['0 de 1 disponíveis em Alegrete', '1 indisponível'],
    });
  });

  it('mostra uma linha por volume após as anteriores, usando "Sem volume" quando volume é null', () => {
    expect(
      formatAlegrete(
        makeCopies({
          total: 4,
          available: 2,
          localOnly: 1,
          onLoan: 1,
          unavailable: 0,
          nextDue: null,
          volumes: [
            { volume: 'V. 1', total: 2, available: 1, localOnly: 1, onLoan: 0, unavailable: 0, nextDue: null },
            { volume: 'V. 2', total: 1, available: 0, localOnly: 0, onLoan: 1, unavailable: 0, nextDue: null },
            { volume: null, total: 1, available: 1, localOnly: 0, onLoan: 0, unavailable: 0, nextDue: null },
          ],
        }),
      ),
    ).toEqual({
      tone: 'available',
      lines: [
        '2 de 4 disponíveis em Alegrete',
        '1 só para consulta local · 1 emprestado',
        'V. 1: 1 de 2 disponível',
        'V. 2: 0 de 1 disponíveis',
        'Sem volume: 1 de 1 disponível',
      ],
    });
  });
});

describe('libraryErrorText (design §6.5, §8)', () => {
  it('pergamum_unreachable diz que o Pergamum está fora do ar; pergamum_unexpected e o resto ficam genéricos', () => {
    expect(libraryErrorText('pergamum_unreachable')).toBe(
      'O Pergamum da UNIPAMPA está fora do ar e não respondeu. Não é um problema do app. Tente de novo em alguns minutos; se continuar, avise a biblioteca do campus.',
    );
    expect(libraryErrorText('pergamum_unexpected')).toBe('Não consegui carregar. Tente de novo em instantes.');
    expect(libraryErrorText('internal')).toBe('Não consegui carregar. Tente de novo em instantes.');
    expect(libraryErrorText('other')).toBe('Não consegui carregar. Tente de novo em instantes.');
    expect(libraryErrorText(null)).toBe('Não consegui carregar. Tente de novo em instantes.');
  });
});

describe('libraryCopiesErrorText', () => {
  it('pergamum_unreachable avisa que o Pergamum está fora do ar; o resto mantém o texto genérico', () => {
    expect(libraryCopiesErrorText('pergamum_unreachable')).toBe(
      'O Pergamum está fora do ar agora. Não consegui consultar os exemplares.',
    );
    expect(libraryCopiesErrorText('pergamum_unexpected')).toBe('Não consegui consultar os exemplares.');
    expect(libraryCopiesErrorText(null)).toBe('Não consegui consultar os exemplares.');
  });
});

function makeTitle(id: string, kind: LibraryTitle['kind'] = 'book'): LibraryTitle {
  return {
    id,
    title: `Título ${id}`,
    author: 'Autor Teste',
    year: 2024,
    kind,
    kindLabel: kind === 'ebook' ? 'Ebooks' : kind === 'book' ? 'Livros' : 'CD-ROM',
    pergamumUrl: `https://example.test/acervo/${id}`,
    openUrl: kind === 'ebook' ? `https://example.test/acesso-restrito/${id}` : null,
  };
}

describe('summarizeBibliography, countTitleKinds e deriveSearchSuggestions', () => {
  it('soma cadeiras, títulos físicos, e-books e outros formatos', () => {
    const items = [makeTitle('1', 'book'), makeTitle('2', 'ebook'), makeTitle('3', 'other')];
    expect(countTitleKinds(items)).toEqual({ book: 1, ebook: 1, other: 1 });
    expect(
      summarizeBibliography({
        courses: [
          { code: 'AL9001', name: 'Estruturas de Dados II', items },
          { code: 'AL9003', name: 'Engenharia de Software I', items: [makeTitle('4', 'book')] },
        ],
        missing: [{ code: 'AL9002', name: 'Cálculo Numérico' }],
      }),
    ).toEqual({
      courseCount: 2,
      missingCount: 1,
      totalTitles: 4,
      physicalCount: 2,
      ebookCount: 1,
      otherCount: 1,
    });
  });

  it('gera sugestões limpas a partir das cadeiras do semestre e usa fallback quando vazio', () => {
    expect(deriveSearchSuggestions(undefined)).toEqual([
      'Algoritmos',
      'Banco de dados',
      'Cálculo',
      'Engenharia de software',
    ]);
    expect(
      deriveSearchSuggestions({
        courses: [
          { code: 'AL1', name: 'Introdução ao Processamento de Imagens Digitais', items: [] },
          { code: 'AL2', name: 'Engenharia de Software II', items: [] },
        ],
        missing: [{ code: 'AL3', name: 'Resolução de Problemas VI' }],
      }),
    ).toEqual(['Processamento de Imagens', 'Engenharia de Software', 'Resolução de Problemas']);
  });
});

describe('empréstimos (add-push-notifications §16.6)', () => {
  const base = { codExemplar: '1', codBibliotecaExemplar: '9', title: 'Livro Fictício', library: 'Biblioteca Fictícia', dueDate: '2026-12-17', renewals: 0, renewalsAllowed: 10, reserved: false, renewable: true };

  it('etiqueta: atrasado, depois reservado, depois vence amanhã', () => {
    expect(loanTag({ dueDate: '2026-12-15', reserved: true }, '2026-12-16')).toBe('Atrasado');
    expect(loanTag({ dueDate: '2026-12-17', reserved: true }, '2026-12-16')).toBe('Reservado');
    expect(loanTag({ dueDate: '2026-12-17', reserved: false }, '2026-12-16')).toBe('Vence amanhã');
    expect(loanTag({ dueDate: '2026-12-16', reserved: false }, '2026-12-16')).toBeNull();
    expect(loanTag({ dueDate: '2027-01-01', reserved: false }, '2026-12-31')).toBe('Vence amanhã');
  });

  it('dd/MM', () => {
    expect(dayMonthIso('2026-12-07')).toBe('07/12');
  });

  it('?emprestimos=renovar pega só os renováveis que vencem amanhã', () => {
    const loans = [base, { ...base, codExemplar: '2', renewable: false }, { ...base, codExemplar: '3', dueDate: '2026-12-26' }];
    expect(loansDueTomorrow(loans, '2026-12-16').map((l) => l.codExemplar)).toEqual(['1']);
  });

  it('linha do resultado usa a data relida ou a mensagem do Pergamum', () => {
    const after = [{ ...base, dueDate: '2026-12-31' }];
    expect(renewResultLine({ codExemplar: '1', ok: true, message: 'ok' }, [base], after)).toBe('Livro Fictício: Renovado até 31/12');
    expect(renewResultLine({ codExemplar: '1', ok: true, message: '' }, [base], [])).toBe('Livro Fictício: Renovado');
    expect(renewResultLine({ codExemplar: '1', ok: false, message: 'Exemplar com reserva.' }, [base], after)).toBe('Livro Fictício: Exemplar com reserva.');
    expect(renewResultLine({ codExemplar: '7', ok: false, message: '' }, [base], after)).toBe('7: Não renovado.');
  });
});

describe('renewErrorText (harden-delta-review-findings)', () => {
  it('renew_too_soon pede para esperar; os textos de antes ficam; desconhecido é genérico', () => {
    expect(renewErrorText('renew_too_soon')).toBe('Você acabou de renovar esse empréstimo. Espere um pouco para renovar de novo.');
    expect(renewErrorText('not_renewable')).toBe('Esse empréstimo não pode mais ser renovado. Atualize a página.');
    expect(renewErrorText('pergamum_unavailable')).toBe('O Pergamum não respondeu. Nada foi renovado; tente mais tarde.');
    expect(renewErrorText('pergamum_renew_unknown')).toBe('O Pergamum não confirmou a renovação. Confira a data na lista antes de tentar de novo.');
    expect(renewErrorText(null)).toBe('Não foi possível renovar agora.');
  });
});
