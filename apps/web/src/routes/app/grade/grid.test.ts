// add-multi-course-curricula (design §6.3, §8.1): montagem da grade a partir da Integralização.
import {
  CIENCIA_DA_COMPUTACAO,
  ENGENHARIA_DE_SOFTWARE,
  type AcademicComponent,
  type Curriculum,
} from '@faculdoug/core';
import { describe, expect, it } from 'vitest';
import { buildGrid, matchCurriculum, reconcileSelection } from './grid';

const comp = (code: string, kind: AcademicComponent['kind'], idealSem: number | null, name = `NOME ${code}`): AcademicComponent =>
  ({ code, name, kind, ch: 0, situation: 'Não Vencido', status: 'nao_cursada', termLabel: null, idealSem, attempts: [] });
/** Linhas do anexo do currículo, como o GURI as listaria: Sem. do anexo, kind pela seção "Dados do curso". */
const rows = (c: Curriculum, sems: Record<string, number>, estagio: string[], tcc: string[]): AcademicComponent[] =>
  c.components.map((x) => comp(x.code, estagio.includes(x.code) ? 'estagio' : tcc.includes(x.code) ? 'tcc' : 'obrigatoria', sems[x.code]!));

/** Coluna Sem. do Anexo A. */
const semsA: Record<string, number> = {
  AL0324: 1, AL0325: 1, AL0323: 1, AL0326: 1, AL0327: 2, AL0330: 2, AL0331: 2, AL0329: 2, AL0328: 2,
  AL0333: 3, AL0334: 3, AL0336: 3, AL0332: 3, AL0337: 3, AL0335: 3, AL0022: 4, AL0338: 4, AL0341: 4,
  AL0340: 4, AL0343: 4, AL0342: 4, AL0344: 5, AL0345: 5, AL0346: 5, AL0104: 5, AL0339: 6, AL0347: 6,
  AL0125: 7, AL0348: 7, AL0350: 7, AL0349: 8, AL0351: 8, AL0352: 9,
};
/** Coluna Sem. do Anexo B. */
const semsB: Record<string, number> = {
  AL0493: 1, AL0494: 1, AL0013: 1, AL0495: 1, AL0324: 1, AL0506: 2, AL0023: 2, AL0002: 2, AL0496: 2,
  AL0348: 2, AL0335: 2, AL0507: 3, AL0050: 3, AL0508: 3, AL0009: 3, AL0497: 3, AL0498: 4, AL0499: 4,
  AL0509: 4, AL0510: 4, AL0022: 4, AL0336: 5, AL0069: 5, AL0500: 5, AL0511: 5, AL0501: 6, AL0512: 6,
  AL0504: 6, AL0502: 6, AL0503: 6, AL0350: 8, AL0351: 9,
};
const ES = rows(ENGENHARIA_DE_SOFTWARE, semsA, ['AL0352'], ['AL0350', 'AL0351']);
const CC = rows(CIENCIA_DA_COMPUTACAO, semsB, [], ['AL0350', 'AL0351']);
const novo = comp('AL9999', 'obrigatoria', 1, 'COMPONENTE NOVO');

describe('buildGrid', () => {
  it('ES: 37 caixas, 9 colunas, vagas de CCCG e AL0331 em comp com AL0323', () => {
    const g = buildGrid(ES, ENGENHARIA_DE_SOFTWARE);
    expect(g.boxes).toHaveLength(37);
    expect(g.semesters).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(g.boxes.filter((b) => b.id.startsWith('cccg-')).map((b) => b.id)).toEqual([
      'cccg-5-1',
      'cccg-6-1',
      'cccg-7-1',
      'cccg-8-1',
    ]);
    expect(g.byId.get('AL0331')).toMatchObject({ area: 'comp', prereqs: ['AL0323'] });
    expect(g.areas).toBe(ENGENHARIA_DE_SOFTWARE.areas);
    expect(g.showAreaFilters).toBe(true);
    expect(g.showOffer).toBe(true);
  });

  it('CC sem semestre 7: a coluna 7 existe e tem as 5 vagas', () => {
    const g = buildGrid(CC, CIENCIA_DA_COMPUTACAO);
    expect(g.semesters).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(g.boxes.filter((b) => b.sem === 7).map((b) => b.id)).toEqual([
      'cccg-7-1',
      'cccg-7-2',
      'cccg-7-3',
      'cccg-7-4',
      'cccg-7-5',
    ]);
    expect(g.showOffer).toBe(false);
  });

  it('CC sem estágio: legenda obrigatoria, tcc e undef, nessa ordem', () => {
    expect(Object.keys(buildGrid(CC, CIENCIA_DA_COMPUTACAO).areas)).toEqual(['obrigatoria', 'tcc', 'undef']);
  });

  it('currículo nulo: sem pré-requisito, sem área, sem vaga, sem filtro e sem atalho', () => {
    const g = buildGrid([comp('AL9101', 'obrigatoria', 1), comp('AL9102', 'obrigatoria', 2), comp('AL9105', 'estagio', 3)], null);
    expect(g.boxes).toHaveLength(3);
    expect(g.boxes.every((b) => b.prereqs.length === 0 && b.area === 'undef')).toBe(true);
    expect(g.boxes.some((b) => b.id.startsWith('cccg-'))).toBe(false);
    expect(g.showAreaFilters).toBe(false);
    expect(Object.keys(g.areas)).toEqual(['undef']);
    expect(g.shortcuts).toEqual([]);
    expect(g.showOffer).toBe(false);
  });

  it('componente fora do currículo: nome do GURI, área undef em ES e obrigatoria em CC, depois das do anexo', () => {
    const es = buildGrid([novo, ...ES], ENGENHARIA_DE_SOFTWARE);
    expect(es.byId.get('AL9999')).toMatchObject({ name: 'COMPONENTE NOVO', area: 'undef' });
    expect(es.boxes.filter((b) => b.sem === 1).map((b) => b.id)).toEqual(['AL0324', 'AL0325', 'AL0323', 'AL0326', 'AL9999']);
    expect(buildGrid([...CC, novo], CIENCIA_DA_COMPUTACAO).byId.get('AL9999')?.area).toBe('obrigatoria');
  });

  it('pré-requisito que não é caixa é descartado', () => {
    const g = buildGrid(
      ES.filter((c) => c.code !== 'AL0323'),
      ENGENHARIA_DE_SOFTWARE,
    );
    expect(g.byId.get('AL0331')?.prereqs).toEqual([]);
  });

  it('atalho sem caixa não aparece', () => {
    const g = buildGrid(
      ES.filter((c) => c.code !== 'AL0334'),
      ENGENHARIA_DE_SOFTWARE,
    );
    expect(g.shortcuts.map((s) => s.id)).toEqual(['AL0330', 'AL0326']);
  });

  it('cccg, acee e componente sem período ideal não viram caixa', () => {
    const g = buildGrid([comp('X1', 'cccg', null), comp('X2', 'acee', null), comp('X3', 'obrigatoria', null)], null);
    expect(g.boxes).toEqual([]);
  });

  it('lista vazia: sem caixas nem colunas, mesmo com currículo', () => {
    for (const c of [ENGENHARIA_DE_SOFTWARE, null]) {
      const g = buildGrid([], c);
      expect(g.boxes).toEqual([]);
      expect(g.semesters).toEqual([]);
    }
  });
});

describe('matchCurriculum', () => {
  it('sem dados dá null; e-MEC de CC dá Ciência da Computação por emec', () => {
    expect(matchCurriculum(undefined)).toBeNull();
    expect(
      matchCurriculum({ syncedAt: 1, course: { name: 'X', curriculumVersion: null, emec: '103441' }, components: [], totals: [] }),
    ).toEqual({ curriculum: CIENCIA_DA_COMPUTACAO, matchedBy: 'emec' });
  });
});

describe('reconcileSelection', () => {
  const es = buildGrid(rows(ENGENHARIA_DE_SOFTWARE, semsA, [], []), ENGENHARIA_DE_SOFTWARE);
  const unknown = buildGrid([comp('XX0001', 'obrigatoria', 1)], null);
  const area = Object.keys(es.areas)[0]!;

  it('mantém id e área que continuam na grade', () => {
    expect(es.showAreaFilters).toBe(true);
    expect(reconcileSelection(es, 'AL0324', area)).toEqual({ selectedId: 'AL0324', areaFilter: area });
    expect(reconcileSelection(es, null, 'all')).toEqual({ selectedId: null, areaFilter: 'all' });
  });

  it('id que saiu da grade vira null', () => {
    expect(reconcileSelection(es, 'ZZ9999', 'all')).toEqual({ selectedId: null, areaFilter: 'all' });
  });

  it('área que não existe mais vira all', () => {
    expect(reconcileSelection(es, 'AL0324', 'area-inexistente')).toEqual({ selectedId: 'AL0324', areaFilter: 'all' });
    expect(reconcileSelection(es, null, 'toString')).toEqual({ selectedId: null, areaFilter: 'all' });
  });

  it('sem filtros de área, filtro ativo vira all', () => {
    expect(unknown.showAreaFilters).toBe(false);
    const key = Object.keys(unknown.areas)[0] ?? area;
    expect(reconcileSelection(unknown, 'XX0001', key)).toEqual({ selectedId: 'XX0001', areaFilter: 'all' });
  });
});
