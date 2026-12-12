// add-multi-course-curricula (design §6.2, §8.1): dado fixo por curso e casamento em duas etapas.
import { describe, expect, it } from 'vitest';
import { CURRICULA, ENGENHARIA_CIVIL, ENGENHARIA_DE_SOFTWARE, findCurriculum, gradeCodes } from './index';

const civilCodes = ENGENHARIA_CIVIL.components.map((x) => x.code);

describe('gradeCodes', () => {
  it('só obrigatoria, estagio e tcc com período ideal >= 1, sem repetição, na ordem da lista', () => {
    expect(
      gradeCodes([
        { code: 'A', kind: 'obrigatoria', idealSem: 1 },
        { code: 'B', kind: 'cccg', idealSem: null },
        { code: 'C', kind: 'estagio', idealSem: 0 },
        { code: 'D', kind: 'tcc', idealSem: 8 },
        { code: 'A', kind: 'obrigatoria', idealSem: 1 },
        { code: 'E', kind: 'obrigatoria', idealSem: null },
      ]),
    ).toEqual(['A', 'D']);
  });
});

describe('findCurriculum', () => {
  it('e-MEC certo casa por emec', () => {
    for (const c of CURRICULA)
      expect(findCurriculum({ emec: c.emec }, [])).toEqual({ curriculum: c, matchedBy: 'emec' });
  });

  it('e-MEC errado, nulo ou sem curso: casa Civil pelos códigos', () => {
    const civil = { curriculum: ENGENHARIA_CIVIL, matchedBy: 'codes' };
    expect(findCurriculum({ emec: '000000' }, civilCodes)).toEqual(civil);
    expect(findCurriculum({ emec: null }, civilCodes)).toEqual(civil);
    expect(findCurriculum(null, civilCodes)).toEqual(civil);
  });

  it('códigos de outro campus não casam', () => {
    expect(findCurriculum({ emec: '999999' }, ['AL9101', 'AL9102', 'AL9103', 'AL9104', 'AL9105'])).toBeNull();
  });

  it('empate fica com o primeiro na ordem de CURRICULA', () => {
    expect(findCurriculum({ emec: null }, ['AL0363', 'AL0010'])).toEqual({
      curriculum: ENGENHARIA_CIVIL,
      matchedBy: 'codes',
    });
  });

  it('metade exata não casa; mais da metade casa', () => {
    expect(findCurriculum({ emec: null }, ['AL0363', 'AL9101'])).toBeNull();
    expect(findCurriculum({ emec: null }, ['AL0363', 'AL0010', 'AL9101'])).toEqual({
      curriculum: ENGENHARIA_CIVIL,
      matchedBy: 'codes',
    });
  });

  it('lista vazia sem e-MEC conhecido dá null', () => {
    expect(findCurriculum({ emec: '999999' }, [])).toBeNull();
    expect(findCurriculum(null, [])).toBeNull();
  });

  it('e-MEC vence os códigos', () => {
    expect(findCurriculum({ emec: '1103689' }, civilCodes)).toEqual({
      curriculum: ENGENHARIA_DE_SOFTWARE,
      matchedBy: 'emec',
    });
  });
});

describe('CURRICULA', () => {
  it('pré-requisitos são códigos do próprio currículo; códigos sem repetição; e-MEC distintos', () => {
    for (const c of CURRICULA) {
      const codes = c.components.map((x) => x.code);
      expect(new Set(codes).size).toBe(codes.length);
      for (const x of c.components) for (const p of x.prereqs) expect(codes).toContain(p);
    }
    expect(new Set(CURRICULA.map((c) => c.emec)).size).toBe(6);
  });

  it('dados por curso, literais', () => {
    expect(
      CURRICULA.map((c) => ({
        slug: c.slug,
        emec: c.emec,
        displayName: c.displayName,
        cccgSlots: c.cccgSlots,
        shortcuts: c.shortcuts.map((s) => s.code),
        acgMinimum: c.acgMinimum,
        offerByParity: c.offerByParity,
        n: c.components.length,
      })),
    ).toEqual([
      {
        slug: 'engenharia-de-software',
        emec: '1103689',
        displayName: 'Engenharia de Software',
        cccgSlots: [5, 6, 7, 8],
        shortcuts: ['AL0330', 'AL0334', 'AL0326'],
        acgMinimum: 36,
        offerByParity: true,
        n: 33,
      },
      {
        slug: 'ciencia-da-computacao',
        emec: '103441',
        displayName: 'Ciência da Computação',
        cccgSlots: [5, 5, 6, 7, 7, 7, 7, 7, 8, 8, 9],
        shortcuts: ['AL0493', 'AL0495', 'AL0506'],
        acgMinimum: 24,
        offerByParity: false,
        n: 32,
      },
      {
        slug: 'engenharia-civil',
        emec: '103445',
        displayName: 'Engenharia Civil',
        cccgSlots: [7, 8, 9],
        shortcuts: ['AL0375', 'AL0378', 'AL0381'],
        acgMinimum: 7.5,
        offerByParity: false,
        n: 71,
      },
      {
        slug: 'engenharia-eletrica',
        emec: '103447',
        displayName: 'Engenharia Elétrica',
        cccgSlots: [6, 7, 8],
        shortcuts: ['AL0363', 'AL0010', 'AL0413'],
        acgMinimum: 18,
        offerByParity: false,
        n: 57,
      },
      {
        slug: 'engenharia-mecanica',
        emec: '12250',
        displayName: 'Engenharia Mecânica',
        cccgSlots: [7, 8],
        shortcuts: ['AL0363', 'AL0010', 'AL0002'],
        acgMinimum: 15,
        offerByParity: false,
        n: 60,
      },
      {
        slug: 'engenharia-de-telecomunicacoes',
        emec: '5000908',
        displayName: 'Engenharia de Telecomunicações',
        cccgSlots: [9, 9],
        shortcuts: ['AL0363', 'AL0010', 'AL0021'],
        acgMinimum: 6,
        offerByParity: false,
        n: 62,
      },
    ]);
  });
});
