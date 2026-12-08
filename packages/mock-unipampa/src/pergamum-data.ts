// Catálogo, exemplares e bibliografia fictícios do Pergamum (design §7 da change add-library).

export interface MockPergamumRecord {
  cod_acervo: string;
  obra: string;
  autor: string | null;
  ano_publicacao: string | null;
  desc_tipo_obra: string;
  tot_exemplares: number;
}

export interface MockPergamumCopy {
  volume: string | null;
  desc_situacao: string;
  desc_local_exemplar: string | null;
  data_dev_prevista_web: string | null;
  existe_disponibilidade: 'S' | 'N';
}

export interface MockPergamumLibraryGroup {
  descLibrary: string;
  copies: MockPergamumCopy[];
}

export const PERGAMUM_NOT_FOUND_MESSAGE = 'Não existe registro cadastrado com o(s) filtro(s) utilizado(s).';

const availableCopy = (volume: string | null = null): MockPergamumCopy => ({
  volume,
  desc_situacao: 'Normal',
  desc_local_exemplar: 'Disponível no acervo',
  data_dev_prevista_web: null,
  existe_disponibilidade: 'S',
});

const FILLER_RECORDS: MockPergamumRecord[] = [1, 2, 3, 4, 5].map((n) => ({
  cod_acervo: String(900007 + n),
  obra: `Dados de preenchimento ${n} / 2010`,
  autor: 'AUTOR TESTE',
  ano_publicacao: '2010',
  desc_tipo_obra: '( Livros )',
  tot_exemplares: 1,
}));

/** Catálogo fixo de 12 títulos fictícios na ordem de design §7. */
export const PERGAMUM_CATALOG: MockPergamumRecord[] = [
  {
    cod_acervo: '900001',
    obra: 'Algoritmos e dados fictícios - 1. ed. / 2020',
    autor: 'AUTOR TESTE',
    ano_publicacao: '2020',
    desc_tipo_obra: '( Livros )',
    tot_exemplares: 2,
  },
  {
    cod_acervo: '900002',
    obra: 'Banco de dados de teste - 3. ed. / 2019',
    autor: 'AUTOR TESTE',
    ano_publicacao: '2019',
    desc_tipo_obra: '( Livros )',
    tot_exemplares: 3,
  },
  {
    cod_acervo: '900003',
    obra: 'Cálculo com dados simulados [recurso eletrônico] - 1. ed. / 2021',
    autor: 'AUTOR TESTE',
    ano_publicacao: '2021',
    desc_tipo_obra: '( Ebooks )',
    tot_exemplares: 0,
  },
  {
    cod_acervo: '900004',
    obra: 'Dados em CD de exemplo / 2015',
    autor: 'AUTOR TESTE',
    ano_publicacao: '2015',
    desc_tipo_obra: '( CD-ROM )',
    tot_exemplares: 1,
  },
  {
    cod_acervo: '900005',
    obra: 'Estruturas de dados imaginárias - 2. ed. / 2018',
    autor: 'AUTOR TESTE',
    ano_publicacao: '2018',
    desc_tipo_obra: '( Livros )',
    tot_exemplares: 3,
  },
  {
    cod_acervo: '900006',
    obra: 'Mineração de dados inventada - 1. ed. / 2017',
    autor: 'AUTOR TESTE',
    ano_publicacao: '2017',
    desc_tipo_obra: '( Livros )',
    tot_exemplares: 2,
  },
  {
    cod_acervo: '900007',
    obra: 'Modelagem de dados fictícia - 1. ed. / 2016',
    autor: 'AUTOR TESTE',
    ano_publicacao: '2016',
    desc_tipo_obra: '( Livros )',
    tot_exemplares: 1,
  },
  ...FILLER_RECORDS,
];

const BY_ID = new Map(PERGAMUM_CATALOG.map((r) => [r.cod_acervo, r]));

/** Exemplares por `cod_acervo`; `descLibrary` leva espaços no fim, como o Pergamum real. */
const COPIES_BY_ID: Record<string, MockPergamumLibraryGroup[]> = {
  '900001': [{ descLibrary: 'Alegrete   ', copies: [availableCopy(), availableCopy()] }],
  '900002': [
    {
      descLibrary: 'Alegrete   ',
      copies: [
        availableCopy(),
        {
          volume: null,
          desc_situacao: 'Consulta local',
          desc_local_exemplar: 'Disponível no acervo',
          data_dev_prevista_web: null,
          existe_disponibilidade: 'S',
        },
        {
          volume: null,
          desc_situacao: 'Emprestado',
          desc_local_exemplar: 'Emprestado',
          data_dev_prevista_web: '14/12/2026 00:00:00',
          existe_disponibilidade: 'S',
        },
      ],
    },
  ],
  '900003': [],
  '900004': [{ descLibrary: 'Alegrete   ', copies: [availableCopy()] }],
  '900005': [
    {
      descLibrary: 'Alegrete   ',
      copies: [
        availableCopy('V. 1'),
        availableCopy('V. 1'),
        {
          volume: 'V. 2',
          desc_situacao: 'Emprestado',
          desc_local_exemplar: 'Emprestado',
          data_dev_prevista_web: null,
          existe_disponibilidade: 'S',
        },
      ],
    },
  ],
  '900006': [{ descLibrary: 'Bagé   ', copies: [availableCopy(), availableCopy()] }],
  '900007': [
    {
      descLibrary: 'Alegrete   ',
      copies: [
        {
          volume: null,
          desc_situacao: 'Em processamento técnico',
          desc_local_exemplar: 'Processamento técnico',
          data_dev_prevista_web: null,
          existe_disponibilidade: 'N',
        },
      ],
    },
  ],
  ...Object.fromEntries(FILLER_RECORDS.map((r) => [r.cod_acervo, [{ descLibrary: 'Alegrete   ', copies: [availableCopy()] }]])),
};

const BIBLIOGRAPHY_BY_COURSE: Record<string, string[]> = {
  AL9001: ['900002', '900006', '900003'],
  AL9003: ['900001', '900005'],
};

function foldText(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

export function searchPergamumCatalog(term: string, page: number, perPage: number): { totalRegistros: number; registros: MockPergamumRecord[] } | null {
  const needle = foldText(term.trim());
  if (!needle) return null;
  const matched = PERGAMUM_CATALOG.filter(
    (r) => foldText(r.obra).includes(needle) || (r.autor !== null && foldText(r.autor).includes(needle)),
  );
  if (matched.length === 0) return null;
  const start = (Math.max(1, page) - 1) * Math.max(1, perPage);
  return { totalRegistros: matched.length, registros: matched.slice(start, start + Math.max(1, perPage)) };
}

export function pergamumCopies(cod: string): MockPergamumLibraryGroup[] | null {
  return Object.prototype.hasOwnProperty.call(COPIES_BY_ID, cod) ? COPIES_BY_ID[cod]! : null;
}

export function pergamumBibliography(code: string, page: number, perPage: number): { totalRegistros: number; registros: MockPergamumRecord[] } | null {
  const ids = BIBLIOGRAPHY_BY_COURSE[code.trim().toUpperCase()];
  if (!ids) return null;
  const records = ids.map((id) => BY_ID.get(id)).filter((r): r is MockPergamumRecord => r !== undefined);
  const start = (Math.max(1, page) - 1) * Math.max(1, perPage);
  return { totalRegistros: records.length, registros: records.slice(start, start + Math.max(1, perPage)) };
}
