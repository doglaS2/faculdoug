import { describe, expect, it } from 'vitest';
import type { PergamumCopy, PergamumLibraryGroup } from './client';
import { LIBRARY_CAMPUS, summarizeCopies, toLibraryTitle } from './library';

const BASE = 'https://unipampa.pergamum.com.br/';

function copy(over: Partial<PergamumCopy> & { existe_disponibilidade?: string } = {}): PergamumCopy {
  return {
    volume: null,
    desc_situacao: 'Normal',
    desc_local_exemplar: 'Disponível no acervo',
    data_dev_prevista_web: null,
    ...over,
  };
}

describe('toLibraryTitle (design §3.1, §8)', () => {
  it('mapeia os três kind, limpa parênteses do kindLabel, converte year inválido para null e coloca openUrl só no e-book', () => {
    const book = toLibraryTitle(
      {
        cod_acervo: '900001',
        obra: '  Algoritmos   e dados  ',
        autor: '  AUTOR   TESTE  ',
        ano_publicacao: '2020',
        desc_tipo_obra: '( Livros )',
      },
      BASE,
    );
    expect(book).toEqual({
      id: '900001',
      title: 'Algoritmos e dados',
      author: 'AUTOR TESTE',
      year: 2020,
      kind: 'book',
      kindLabel: 'Livros',
      pergamumUrl: `${BASE}acervo/900001`,
      openUrl: null,
    });

    const ebook = toLibraryTitle(
      {
        cod_acervo: '900003',
        obra: 'Cálculo digital',
        autor: '   ',
        ano_publicacao: 's.d.',
        desc_tipo_obra: '( Ebooks )',
      },
      BASE,
    );
    expect(ebook).toEqual({
      id: '900003',
      title: 'Cálculo digital',
      author: null,
      year: null,
      kind: 'ebook',
      kindLabel: 'Ebooks',
      pergamumUrl: `${BASE}acervo/900003`,
      openUrl: `${BASE}acesso-restrito/900003`,
    });

    const other = toLibraryTitle(
      {
        cod_acervo: '900004',
        obra: 'Dados em CD',
        autor: null,
        ano_publicacao: '20',
        desc_tipo_obra: '( CD-ROM )',
      },
      'https://unipampa.pergamum.com.br',
    );
    expect(other).toEqual({
      id: '900004',
      title: 'Dados em CD',
      author: null,
      year: null,
      kind: 'other',
      kindLabel: 'CD-ROM',
      pergamumUrl: `${BASE}acervo/900004`,
      openUrl: null,
    });
  });
});

describe('summarizeCopies (design §3.2, §8)', () => {
  it('exporta LIBRARY_CAMPUS = Alegrete', () => {
    expect(LIBRARY_CAMPUS).toBe('Alegrete');
  });

  it('calcula as contagens de cada situação, nextDue como a menor data, reconhece Alegrete com espaços/caixa, ignora existe_disponibilidade e trata desconhecida como unavailable', () => {
    const groups: PergamumLibraryGroup[] = [
      {
        descLibrary: '  ALEGRETE   ',
        copies: [
          copy({ desc_situacao: 'Normal', desc_local_exemplar: 'Disponível no acervo' }),
          copy({ desc_situacao: 'Consulta local', desc_local_exemplar: 'Disponível no acervo' }),
          copy({
            desc_situacao: 'Emprestado',
            desc_local_exemplar: 'Emprestado',
            data_dev_prevista_web: '20/12/2026 00:00:00',
            existe_disponibilidade: 'S',
          }),
          copy({
            desc_situacao: 'Emprestado',
            desc_local_exemplar: 'Emprestado',
            data_dev_prevista_web: '09/12/2026 00:00:00',
            existe_disponibilidade: 'S',
          }),
          copy({ desc_situacao: 'Em processamento técnico', desc_local_exemplar: 'Setor técnico' }),
          copy({ desc_situacao: 'Normal', desc_local_exemplar: 'Em encadernação' }),
        ],
      },
    ];

    const res = summarizeCopies(groups);
    expect(res).toEqual({
      alegrete: {
        total: 6,
        available: 1,
        localOnly: 1,
        onLoan: 2,
        unavailable: 2,
        nextDue: '2026-12-09',
        volumes: [],
      },
      otherCampuses: [],
    });
  });

  it('volumes só aparece com 2 ou mais valores distintos, na ordem da primeira aparição', () => {
    const singleVolume = summarizeCopies([
      {
        descLibrary: 'Alegrete',
        copies: [copy({ volume: 'V. 1' }), copy({ volume: '  V. 1  ' })],
      },
    ]);
    expect(singleVolume.alegrete.volumes).toEqual([]);

    const multiVolume = summarizeCopies([
      {
        descLibrary: 'Alegrete ',
        copies: [
          copy({ volume: 'V. 2', desc_situacao: 'Emprestado', data_dev_prevista_web: '14/12/2026 00:00:00' }),
          copy({ volume: 'V. 1' }),
          copy({ volume: 'V. 1' }),
          copy({ volume: '   ', desc_situacao: 'Consulta local' }),
        ],
      },
    ]);
    expect(multiVolume.alegrete.volumes).toEqual([
      { volume: 'V. 2', total: 1, available: 0, localOnly: 0, onLoan: 1, unavailable: 0, nextDue: '2026-12-14' },
      { volume: 'V. 1', total: 2, available: 2, localOnly: 0, onLoan: 0, unavailable: 0, nextDue: null },
      { volume: null, total: 1, available: 0, localOnly: 1, onLoan: 0, unavailable: 0, nextDue: null },
    ]);
  });

  it('otherCampuses vem em ordem alfabética pt-BR, sem Alegrete e sem grupos vazios', () => {
    const res = summarizeCopies([
      { descLibrary: 'Uruguaiana ', copies: [copy()] },
      { descLibrary: 'Alegrete  ', copies: [copy()] },
      { descLibrary: 'Bagé ', copies: [copy(), copy()] },
      { descLibrary: 'Águeda', copies: [copy()] },
      { descLibrary: 'Santana do Livramento', copies: [] },
    ]);
    expect(res.otherCampuses).toEqual([
      { name: 'Águeda', total: 1 },
      { name: 'Bagé', total: 2 },
      { name: 'Uruguaiana', total: 1 },
    ]);
  });
});
