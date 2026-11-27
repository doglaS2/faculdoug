import { describe, expect, it } from 'vitest';
import { attendanceStatus, computeFrequencia } from './attendance';
import { autoLinks, type ExistingLink } from './linking';

describe('frequência e status (design.md §6.8)', () => {
  it('limites de status: 85 ok, 84.9 atenção, 75 atenção, 74.9 risco; null é ok', () => {
    expect(attendanceStatus(85)).toBe('ok');
    expect(attendanceStatus(84.9)).toBe('atencao');
    expect(attendanceStatus(75)).toBe('atencao');
    expect(attendanceStatus(74.9)).toBe('risco');
    expect(attendanceStatus(100)).toBe('ok');
    expect(attendanceStatus(null)).toBe('ok');
  });

  it('1 casa decimal, teto de 100 e null sem aulas lançadas', () => {
    expect(computeFrequencia(59, 51)).toBe(86.4);
    expect(computeFrequencia(22, 16)).toBe(72.7);
    expect(computeFrequencia(20, 16)).toBe(80);
    expect(computeFrequencia(66, 67)).toBe(100);
    expect(computeFrequencia(0, 0)).toBeNull();
  });
});

describe('vínculo GURI↔Moodle (design.md §6.9)', () => {
  const moodle = [
    { id: 101, shortname: '447001-ESTRUTURAS DE DADOS II', fullname: '447001-ESTRUTURAS DE DADOS II' },
    { id: 102, shortname: '447002-CALCULO NUMERICO', fullname: '447002-CALCULO NUMERICO' },
    { id: 104, shortname: 'RP VI 2026.2', fullname: 'RP VI 2026.2' },
  ];

  it('vínculo automático por nome normalizado (acento, caixa e prefixo de código)', () => {
    expect(
      autoLinks(
        [
          { planoId: 1, name: 'ESTRUTURAS DE DADOS II' },
          { planoId: 2, name: 'Cálculo Numérico' },
        ],
        moodle,
        [],
      ),
    ).toEqual([
      { moodleCourseId: 101, guriPlanoId: 1 },
      { moodleCourseId: 102, guriPlanoId: 2 },
    ]);
  });

  it('casa também pelo fullname', () => {
    expect(
      autoLinks([{ planoId: 7, name: 'ADMINISTRACAO E EMPREENDEDORISMO' }], [{ id: 300, shortname: 'ADM-T1', fullname: '442960-ADMINISTRACAO E EMPREENDEDORISMO' }], []),
    ).toEqual([{ moodleCourseId: 300, guriPlanoId: 7 }]);
  });

  it('nome abreviado ("RP VI 2026.2") não vincula', () => {
    expect(autoLinks([{ planoId: 9, name: 'RESOLUÇÃO DE PROBLEMAS VI' }], moodle, [])).toEqual([]);
  });

  it('dois candidatos no Moodle: a turma fica sem vínculo', () => {
    const twins = [
      { id: 401, shortname: 'CALCULO I', fullname: 'CALCULO I' },
      { id: 402, shortname: '445002-CALCULO I', fullname: '' },
    ];
    expect(autoLinks([{ planoId: 3, name: 'CÁLCULO I' }], twins, [])).toEqual([]);
  });

  it('duas turmas com o mesmo nome (teoria e prática) ficam ambas sem vínculo', () => {
    expect(
      autoLinks(
        [
          { planoId: 4, name: 'ESTRUTURAS DE DADOS II' },
          { planoId: 5, name: 'Estruturas de Dados II' },
        ],
        moodle,
        [],
      ),
    ).toEqual([]);
  });

  it('turma ambígua (casa com duas cadeiras) também conta: a outra turma que casaria com uma delas fica sem vínculo', () => {
    // C1 casa "FISICA I" (shortname) e "FISICA I TEORICA" (fullname); C2 casa só "FISICA I TEORICA".
    const courses = [
      { id: 501, shortname: 'FISICA I', fullname: 'FISICA I TEORICA' },
      { id: 502, shortname: 'FISICA I TEORICA', fullname: '' },
    ];
    // Sozinha, B casa só com C1 e é vinculada.
    expect(autoLinks([{ planoId: 2, name: 'Física I' }], courses, [])).toEqual([{ moodleCourseId: 501, guriPlanoId: 2 }]);
    // A (ambígua: C1 e C2) também casaria com C1: nenhuma das duas recebe vínculo.
    expect(
      autoLinks(
        [
          { planoId: 1, name: 'FÍSICA I TEÓRICA' },
          { planoId: 2, name: 'Física I' },
        ],
        courses,
        [],
      ),
    ).toEqual([]);
  });

  it('vínculo manual existente é preservado: a turma e a cadeira não entram de novo', () => {
    const existing: ExistingLink[] = [{ moodleCourseId: 104, guriPlanoId: 9, source: 'manual' }];
    expect(autoLinks([{ planoId: 9, name: 'RESOLUÇÃO DE PROBLEMAS VI' }], moodle, existing)).toEqual([]);
  });

  it('`none` é preservado: a cadeira recusada não recebe vínculo automático', () => {
    const existing: ExistingLink[] = [{ moodleCourseId: 101, guriPlanoId: null, source: 'none' }];
    expect(autoLinks([{ planoId: 1, name: 'ESTRUTURAS DE DADOS II' }], moodle, existing)).toEqual([]);
  });

  it('cadeira já vinculada (a outra turma) não é candidata', () => {
    const existing: ExistingLink[] = [{ moodleCourseId: 101, guriPlanoId: 50, source: 'auto' }];
    expect(autoLinks([{ planoId: 1, name: 'ESTRUTURAS DE DADOS II' }], moodle, existing)).toEqual([]);
  });

  it('turma já vinculada não gera outro vínculo', () => {
    const existing: ExistingLink[] = [{ moodleCourseId: 102, guriPlanoId: 1, source: 'auto' }];
    expect(autoLinks([{ planoId: 1, name: 'ESTRUTURAS DE DADOS II' }], moodle, existing)).toEqual([]);
  });
});
