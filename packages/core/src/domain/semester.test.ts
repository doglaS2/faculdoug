import { describe, expect, it } from 'vitest';
import { currentTerm, isSameTerm, termFromDate, termFromMoodle, termKey, termLabel, toTerm } from './semester';
import { displayCourseName, normalizeName } from './text';

describe('termFromMoodle', () => {
  const cases: [string, { category: string | null; shortname: string }, { year: number; period: number } | null][] = [
    ['categoria "2. SEMESTRE - 2026"', { category: '2. SEMESTRE - 2026', shortname: '447001-X' }, { year: 2026, period: 2 }],
    ['categoria "1. SEMESTRE - 2024"', { category: '1. SEMESTRE - 2024', shortname: '447001-X' }, { year: 2024, period: 1 }],
    ['shortname "RP VI 2026.2"', { category: 'Diversos', shortname: 'RP VI 2026.2' }, { year: 2026, period: 2 }],
    ['shortname "Algoritmos ES - 2024/1"', { category: null, shortname: 'Algoritmos ES - 2024/1' }, { year: 2024, period: 1 }],
    ['shortname "BD 2024.2"', { category: '', shortname: 'BD 2024.2' }, { year: 2024, period: 2 }],
    ['"Sem padrão"', { category: 'Outros', shortname: 'Sem padrão' }, null],
    ['categoria com espaços e minúsculas', { category: '  2. semestre - 2025 ', shortname: 'X' }, { year: 2025, period: 2 }],
    ['categoria com dígito fora de 1 e 2 vira null', { category: '3. SEMESTRE - 2026', shortname: 'RP VI 2026.2' }, null],
  ];
  it.each(cases)('%s', (_label, course, expected) => {
    expect(termFromMoodle(course)).toEqual(expected);
  });

  it('a categoria vence o shortname', () => {
    expect(termFromMoodle({ category: '1. SEMESTRE - 2025', shortname: 'RP VI 2026.2' })).toEqual({ year: 2025, period: 1 });
  });
});

describe('termFromDate (America/Sao_Paulo, com TZ=UTC no processo)', () => {
  it('2026-07-31 vira 2026/1 e 2026-08-01 vira 2026/2', () => {
    expect(termFromDate(new Date('2026-07-31T12:00:00-03:00'))).toEqual({ year: 2026, period: 1 });
    expect(termFromDate(new Date('2026-08-01T12:00:00-03:00'))).toEqual({ year: 2026, period: 2 });
  });

  it('usa o fuso de São Paulo, não o da máquina', () => {
    expect(process.env.TZ).toBe('UTC');
    // 00:30 UTC de 1º de agosto ainda é 31 de julho em São Paulo.
    expect(termFromDate(new Date('2026-08-01T00:30:00Z'))).toEqual({ year: 2026, period: 1 });
    // 02:30 UTC de 1º de janeiro de 2027 ainda é 2026 em São Paulo.
    expect(termFromDate(new Date('2027-01-01T02:30:00Z'))).toEqual({ year: 2026, period: 2 });
  });
});

describe('termo atual', () => {
  const now = new Date('2026-11-26T12:00:00-03:00');
  it('usa meta.current_term quando a fonte é o GURI', () => {
    expect(currentTerm({ currentTerm: '2027-1', source: 'guri' }, now)).toEqual({ year: 2027, period: 1 });
    expect(currentTerm({ currentTerm: '2026-3', source: 'guri' }, now)).toEqual({ year: 2026, period: 3 });
  });
  it('senão, usa a data', () => {
    expect(currentTerm({ currentTerm: '2027-1', source: 'date' }, now)).toEqual({ year: 2026, period: 2 });
    expect(currentTerm({ currentTerm: null, source: null }, now)).toEqual({ year: 2026, period: 2 });
    expect(currentTerm({ currentTerm: 'lixo', source: 'guri' }, now)).toEqual({ year: 2026, period: 2 });
  });
});

describe('rótulos e helpers de termo', () => {
  it('rótulo de semestre e de inverno', () => {
    expect(termLabel({ year: 2026, period: 2 })).toBe('2º semestre de 2026');
    expect(termLabel({ year: 2025, period: 1 })).toBe('1º semestre de 2025');
    expect(termLabel({ year: 2026, period: 3 })).toBe('Inverno de 2026');
  });
  it('toTerm, termKey e isSameTerm', () => {
    expect(toTerm(2026, 2)).toEqual({ year: 2026, period: 2 });
    expect(toTerm(null, null)).toBeNull();
    expect(toTerm(2026, 0)).toBeNull();
    expect(termKey({ year: 2026, period: 2 })).toBe('2026-2');
    expect(isSameTerm({ year: 2026, period: 2 }, { year: 2026, period: 2 })).toBe(true);
    expect(isSameTerm({ year: 2026, period: 2 }, { year: 2026, period: 1 })).toBe(false);
    expect(isSameTerm(null, { year: 2026, period: 1 })).toBe(false);
  });
});

describe('normalizeName', () => {
  it('remove prefixo de código, acentos e pontuação', () => {
    expect(normalizeName('AL9002-CÁLCULO NUMÉRICO')).toBe('CALCULO NUMERICO');
    expect(normalizeName('447002-CALCULO NUMERICO')).toBe('CALCULO NUMERICO');
    expect(normalizeName('  447686 - Metodologia da   Pesquisa, Acadêmica! ')).toBe('METODOLOGIA DA PESQUISA ACADEMICA');
    expect(normalizeName('RP VI 2026.2')).toBe('RP VI 2026 2');
  });
});

describe('displayCourseName', () => {
  it('Title Case pt-BR sem o prefixo de código', () => {
    expect(displayCourseName('447686-METODOLOGIA DA PESQUISA ACADEMICA', '')).toBe('Metodologia da Pesquisa Academica');
    expect(displayCourseName('x', '447686-METODOLOGIA DA PESQUISA ACADEMICA')).toBe('Metodologia da Pesquisa Academica');
  });
  it('mantém numerais romanos', () => {
    expect(displayCourseName('RESOLUCAO DE PROBLEMAS VI', '')).toBe('Resolucao de Problemas VI');
    expect(displayCourseName('447001-ESTRUTURAS DE DADOS II', '447001-ESTRUTURAS DE DADOS II')).toBe('Estruturas de Dados II');
    expect(displayCourseName('RP VI 2026.2', 'RP VI 2026.2')).toBe('Rp VI 2026.2');
  });
  it('ao, aos, na, no, nas e nos ficam minúsculos (F1.11)', () => {
    expect(displayCourseName('INTRODUCAO AO PROCESSAMENTO DE IMAGENS DIGITAIS', '')).toBe('Introducao ao Processamento de Imagens Digitais');
    expect(displayCourseName('TOPICOS NA ENGENHARIA NOS DADOS NAS REDES NO SOLO AOS POUCOS', '')).toBe(
      'Topicos na Engenharia nos Dados nas Redes no Solo aos Poucos',
    );
    expect(displayCourseName('AO VIVO', '')).toBe('Ao Vivo');
  });

  it('conectivo na primeira palavra fica maiúsculo', () => {
    expect(displayCourseName('DA TERRA E DO MAR', '')).toBe('Da Terra e do Mar');
  });
  it('fullname vazio usa o shortname', () => {
    expect(displayCourseName('ENGENHARIA DE SOFTWARE I', '   ')).toBe('Engenharia de Software I');
  });
});
