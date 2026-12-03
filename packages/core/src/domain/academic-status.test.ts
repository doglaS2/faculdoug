// R1.5: situação derivada e semestre do curso (design.md §6 e §12 de add-academic-record).
import { describe, expect, it } from 'vitest';
import { compareAttempts, componentStatus, courseSemester, type StatusAttempt } from './academic-status';

let pos = 0;
const att = (code: string, situation: string, termYear: number, termPeriod: number): StatusAttempt => ({
  code,
  situation,
  termYear,
  termPeriod,
  position: pos++,
});

describe('componentStatus', () => {
  it('"Vencido" dá concluida, mesmo com reprovação anterior', () => {
    expect(
      componentStatus({ code: 'X', situation: 'Vencido' }, [att('X', 'Reprovado com nota', 2024, 1)]),
    ).toBe('concluida');
  });

  it('situação que começa com "Aprovado" dá concluida', () => {
    expect(componentStatus({ code: 'X', situation: 'Aprovado com nota' }, [])).toBe('concluida');
  });

  it('"Matrícula" com reprovação anterior dá cursando (Reprovada sendo refeita)', () => {
    const attempts = [att('AL0324', 'Reprovado com nota', 2024, 1), att('AL0324', 'Matrícula', 2026, 2)];
    expect(componentStatus({ code: 'AL0324', situation: 'Matrícula' }, attempts)).toBe('cursando');
  });

  it('"Não Vencido" com a última tentativa reprovada dá reprovada', () => {
    const attempts = [
      att('AL0325', 'Reprovado por Frequência', 2024, 1),
      att('OUTRA', 'Aprovado com nota', 2025, 1),
    ];
    expect(componentStatus({ code: 'AL0325', situation: 'Não Vencido' }, attempts)).toBe('reprovada');
  });

  it('"Não Vencido" com a última tentativa aprovada (ou trancada) dá nao_cursada', () => {
    const attempts = [att('X', 'Reprovado com nota', 2024, 1), att('X', 'Trancado', 2024, 2)];
    expect(componentStatus({ code: 'X', situation: 'Não Vencido' }, attempts)).toBe('nao_cursada');
  });

  it('"Não Vencido" sem tentativa dá nao_cursada', () => {
    expect(
      componentStatus({ code: 'X', situation: 'Não Vencido' }, [att('Y', 'Reprovado com nota', 2024, 1)]),
    ).toBe('nao_cursada');
  });

  it('a mais recente segue o período especial entre o 1 e o 2 do mesmo ano', () => {
    // Reprovado no especial de 2025, que vem depois do 2025/1 e antes do 2025/2.
    const especialDepoisDo1 = [
      att('X', 'Reprovado com nota', 2025, 0),
      att('X', 'Aprovado com nota', 2025, 1),
    ];
    expect(componentStatus({ code: 'X', situation: 'Não Vencido' }, especialDepoisDo1)).toBe('reprovada');
    const especialAntesDo2 = [
      att('X', 'Aprovado com nota', 2025, 2),
      att('X', 'Reprovado com nota', 2025, 0),
    ];
    expect(componentStatus({ code: 'X', situation: 'Não Vencido' }, especialAntesDo2)).toBe('nao_cursada');
  });
});

describe('compareAttempts', () => {
  it('ordena por ano, período (1, 0, 2) e position', () => {
    const a = att('A', '', 2025, 2);
    const b = att('B', '', 2025, 0);
    const c = att('C', '', 2025, 1);
    const d = att('D', '', 2024, 2);
    const e = att('E', '', 2025, 1);
    expect([a, b, c, d, e].sort(compareAttempts).map((x) => x.code)).toEqual(['D', 'C', 'E', 'B', 'A']);
  });
});

describe('courseSemester', () => {
  const history = [
    att('S', 'Matrícula', 2026, 2),
    att('P', 'Aprovado com nota', 2026, 0),
    att('F', 'Aprovado com nota', 2024, 1),
  ];

  it('ingresso em 2024/1: 2024/1 dá 1 e 2026/2 dá 6', () => {
    expect(courseSemester(history[2]!, history)).toBe(1);
    expect(courseSemester(history[0]!, history)).toBe(6);
  });

  it('período especial dá null', () => {
    expect(courseSemester(history[1]!, history)).toBeNull();
  });

  it('ingresso no segundo semestre: 2024/2 dá 1 e 2025/1 dá 2', () => {
    const h = [att('A', '', 2025, 1), att('B', '', 2024, 2)];
    expect(courseSemester(h[1]!, h)).toBe(1);
    expect(courseSemester(h[0]!, h)).toBe(2);
  });

  it('sem nenhuma tentativa regular: null', () => {
    const only = [att('P', '', 2026, 0)];
    expect(courseSemester(only[0]!, only)).toBeNull();
  });
});
