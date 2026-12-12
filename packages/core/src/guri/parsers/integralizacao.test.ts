// R1.3: parser da Integralização sobre o fixture fictício do mock (design.md §4.2 de add-academic-record).
import { describe, expect, it } from 'vitest';
import { reportHtml } from '../../../../mock-unipampa/src/guri-data';
import {
  CIENCIA_DA_COMPUTACAO,
  ENGENHARIA_CIVIL,
  ENGENHARIA_DE_TELECOMUNICACOES,
  ENGENHARIA_ELETRICA,
  ENGENHARIA_MECANICA,
  type Curriculum,
} from '../../curricula/index';
import { ParseError } from '../../errors';
import { capLabel, capLabels, parseIntegralizacao } from './integralizacao';

/** Mesmo caminho do servidor (bytes latin1) e do cliente (`text('iso-8859-1')`). */
const asGuri = (html: string) => new TextDecoder('iso-8859-1').decode(Buffer.from(html, 'latin1'));

const SECTION = (title: string) => `<tr><td colspan="7"><b>${title}</b></td></tr>`;
const ROW = (cells: string[]) => `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
const page = (
  rows: string[],
  totals: string[] = ['<tr><td>Unipampa Cidadã</td><td>60</td><td>0</td></tr>'],
) =>
  `<table id="data_table_estrutura"><tbody>${totals.join('')}</tbody></table><table id="data_table2"><tbody>${rows.join('')}</tbody></table>`;

describe('parseIntegralizacao', () => {
  const integ = parseIntegralizacao(asGuri(reportHtml(5)));

  it('componentes na ordem do relatório, com o kind da seção', () => {
    expect(integ.components.slice(0, 4)).toEqual([
      {
        code: 'AL9001',
        name: 'TÓPICOS FICTÍCIOS DE COMPUTAÇÃO',
        kind: 'cccg',
        ch: 60,
        situation: 'Matrícula',
        termLabel: '2. Semestre/2026',
        idealSem: null,
      },
      {
        code: 'AL9002',
        name: 'OFICINA FICTÍCIA (EAD)',
        kind: 'cccg',
        ch: 60,
        situation: 'Vencido',
        termLabel: 'Período Letivo Especial - Inverno/2026',
        idealSem: null,
      },
      {
        code: 'AL0324',
        name: 'LÓGICA MATEMÁTICA',
        kind: 'obrigatoria',
        ch: 60,
        situation: 'Matrícula',
        termLabel: '2. Semestre/2026',
        idealSem: 1,
      },
      // "Não Consta" vira null
      {
        code: 'AL0325',
        name: 'MATEMÁTICA DISCRETA',
        kind: 'obrigatoria',
        ch: 0,
        situation: 'Não Vencido',
        termLabel: null,
        idealSem: 1,
      },
    ]);
    const kinds = (k: string) => integ.components.filter((c) => c.kind === k).map((c) => c.code);
    expect(kinds('cccg')).toEqual(['AL9001', 'AL9002']);
    expect(kinds('obrigatoria')).toHaveLength(30);
    expect(kinds('estagio')).toEqual(['AL0352']);
    expect(kinds('tcc')).toEqual(['AL0350', 'AL0351']);
    expect(kinds('acee')).toEqual(['UNICI']);
    expect(integ.components.find((c) => c.code === 'AL0323')).toMatchObject({
      ch: 120,
      situation: 'Vencido',
      termLabel: '1. Semestre/2024',
    });
  });

  it('totais dos dois quadros, com a key; linha sem valor exigido é ignorada', () => {
    expect(integ.totals).toEqual([
      { key: 'acg', label: 'Atividades Complementares de Graduação(ACGs)', required: 360, completed: 20 },
      { key: 'acee', label: 'Unipampa Cidadã', required: 60, completed: 60 },
      {
        key: 'cccg',
        label: 'Componentes Curriculares Complementares de Graduação(CCCGs)',
        required: 480,
        completed: 60,
      },
      {
        key: 'obrigatorias',
        label: 'Demais Componentes Curriculares Obrigatórios de Graduação',
        required: 1920,
        completed: 360,
      },
      { key: 'tcc', label: 'Trabalho de Conclusão de Curso', required: 240, completed: 0 },
      { key: 'estagio', label: 'Estágio Obrigatório', required: 240, completed: 0 },
      { key: 'acev', label: 'Atividades Curriculares de Extensão Vinculadas (ACEVs)', required: 300, completed: 75 },
    ]);
  });

  // add-multi-course-curricula (design §5.2, §8.1): cabeçalho e rótulos não reconhecidos.
  it('cabeçalho com curso, versão e e-MEC (com trim); nenhum rótulo desconhecido', () => {
    expect(integ.header).toEqual({
      name: 'ALES - CURSO DE ENGENHARIA DE SOFTWARE',
      curriculumVersion: '2018T',
      emec: '1103689',
    });
    expect(integ.unknown).toEqual({ categories: [], totals: [] });
  });

  it('"Não Vencido" tem C.H. 0', () => {
    const naoVencidos = integ.components.filter((c) => c.situation === 'Não Vencido');
    expect(naoVencidos.length).toBeGreaterThan(0);
    expect(naoVencidos.every((c) => c.ch === 0)).toBe(true);
  });

  it('não lê os campos de cabeçalho (nome, CPF)', () => {
    expect(JSON.stringify(integ)).not.toContain('ALUNO TESTE');
    expect(JSON.stringify(integ)).not.toContain('000.000.000-00');
  });

  it('seção desconhecida vira kind outro; período ideal vazio vira null; CH com vírgula', () => {
    const r = parseIntegralizacao(
      page([
        SECTION('Atividades Diversas'),
        ROW(['X1', 'COISA', '30,00', '2', 'Vencido', '1. Semestre/2025', '']),
      ]),
    );
    expect(r.components).toEqual([
      {
        code: 'X1',
        name: 'COISA',
        kind: 'outro',
        ch: 30,
        situation: 'Vencido',
        termLabel: '1. Semestre/2025',
        idealSem: null,
      },
    ]);
  });

  it('linhas que não são seção nem componente de 7 colunas são ignoradas', () => {
    const r = parseIntegralizacao(
      page([
        SECTION('Unipampa Cidadã'),
        '<tr><td colspan="3">rodapé</td></tr>',
        ROW(['a', 'b']),
        ROW(['UNICI', 'UNIPAMPA CIDADÃ', '60.00', '4', 'Vencido', 'Não Consta', '']),
      ]),
    );
    expect(r.components.map((c) => c.code)).toEqual(['UNICI']);
  });

  it('cabeçalho sem Curso: dá header null; Versão e e-MEC vazios ou ausentes viram null', () => {
    const comp = ROW(['UNICI', 'UNIPAMPA CIDADÃ', '60.00', '4', 'Vencido', 'Não Consta', '']);
    const field = (label: string, value: string) =>
      `<label>${label}</label><input type="text" readonly="readonly" value="${value}" />`;
    const body = page([SECTION('Unipampa Cidadã'), comp]);
    expect(parseIntegralizacao(field('Versão Currículo:', '2018T') + body).header).toBeNull();
    expect(parseIntegralizacao(field('Curso:', '  ') + body).header).toBeNull();
    expect(
      parseIntegralizacao(field('Curso:', ' X ') + field('Versão Currículo:', '') + field('Curso:', 'Y') + body).header,
    ).toEqual({ name: 'X', curriculumVersion: null, emec: null });
  });

  it('categoria e total desconhecidos entram em unknown; "Unipampa na Comunidade" é acee', () => {
    const r = parseIntegralizacao(
      page(
        [
          SECTION('Práticas Fictícias'),
          ROW(['AL9201', 'PRÁTICA FICTÍCIA', '0.00', '0', 'Não Vencido', 'Não Consta', '1']),
          SECTION('Unipampa na Comunidade'),
          ROW(['UNICO', 'Unipampa na Comunidade', '0.00', '0', 'Não Vencido', 'Não Consta', '']),
          SECTION('Práticas Fictícias'),
        ],
        [
          '<tr><td>Unipampa na Comunidade</td><td>20</td><td>0</td></tr>',
          '<tr><td>Total Fictício</td><td>10</td><td>0</td></tr>',
          '<tr><td>Outro Vazio</td><td></td><td></td></tr>',
        ],
      ),
    );
    expect(r.components.map((c) => [c.code, c.kind])).toEqual([
      ['AL9201', 'outro'],
      ['UNICO', 'acee'],
    ]);
    expect(r.totals.map((t) => [t.label, t.key])).toEqual([
      ['Unipampa na Comunidade', 'acee'],
      ['Total Fictício', null],
    ]);
    expect(r.unknown).toEqual({ categories: ['Práticas Fictícias'], totals: ['Total Fictício'] });
  });

  it('categoria de 200 caracteres entra em unknown cortada em 80', () => {
    const hidden = '<td class="hidden"></td>'.repeat(6);
    const r = parseIntegralizacao(
      page([
        `<tr><td colspan="7"><b>${'Z'.repeat(200)}</b></td>${hidden}</tr>`,
        ROW(['X1', 'COISA', '0.00', '0', 'Não Vencido', 'Não Consta', '']),
      ]),
    );
    expect(r.unknown.categories).toEqual(['Z'.repeat(80)]);
  });

  it('capLabels: no máximo 20, corte em 80 code points, sem repetidos depois do corte', () => {
    const r = Array.from({ length: 25 }, (_, i) => `R${String(i + 1).padStart(2, '0')}`);
    expect(capLabels(r)).toEqual(r.slice(0, 20));
    expect(capLabels(['a'.repeat(90), 'a'.repeat(85)])).toEqual(['a'.repeat(80)]);
    expect(capLabels(['x', 'x', 'y'])).toEqual(['x', 'y']);
  });

  it('capLabel: corta em 80 code points sem partir par substituto', () => {
    expect(capLabel('a'.repeat(90))).toBe('a'.repeat(80));
    expect(capLabel('curto')).toBe('curto');
    const emoji = capLabel('😀'.repeat(90));
    expect([...emoji]).toHaveLength(80);
    expect(emoji).toBe('😀'.repeat(80));
    expect(capLabel(`${'a'.repeat(79)}😀z`)).toBe(`${'a'.repeat(79)}😀`);
  });

  // add-multi-course-curricula (design §7.3, §8.1): fixtures dos outros cursos.
  describe.each([
    ['cc', 'ALCC - CURSO DE CIÊNCIA DA COMPUTAÇÃO', '2023', '103441', 33, CIENCIA_DA_COMPUTACAO],
    ['civil', 'ALEC - CURSO DE ENGENHARIA CIVIL', '2023', '103445', 72, ENGENHARIA_CIVIL],
    ['eletrica', 'ALEE - CURSO DE ENGENHARIA ELÉTRICA', '2023', '103447', 59, ENGENHARIA_ELETRICA],
    ['mecanica', 'ALEM - CURSO DE ENGENHARIA MECÂNICA', '2023', '12250', 62, ENGENHARIA_MECANICA],
    ['telecom', 'ALET - CURSO DE ENGENHARIA DE TELECOMUNICAÇÕES', '2023', '5000908', 63, ENGENHARIA_DE_TELECOMUNICACOES],
    ['desconhecido', 'XXXX - CURSO DE BACHARELADO FICTÍCIO', '2099T', '999999', 6, null],
  ] as [string, string, string, string, number, Curriculum | null][])(
    'fixture %s',
    (course, name, curriculumVersion, emec, length, curriculum) => {
      const r = parseIntegralizacao(asGuri(reportHtml(5, false, course)));

      it('cabeçalho da tabela de §7.3, sem rótulo desconhecido e com o número de componentes', () => {
        expect(r.header).toEqual({ name, curriculumVersion, emec });
        expect(r.unknown).toEqual({ categories: [], totals: [] });
        expect(r.components).toHaveLength(length);
      });

      it.runIf(curriculum !== null)('códigos iguais aos do currículo do curso', () => {
        const codes = r.components.map((c) => c.code).filter((c) => c !== 'UNICI' && c !== 'UNICO');
        expect(codes.sort()).toEqual(curriculum!.components.map((c) => c.code).sort());
      });
    },
  );

  it('ParseError: sem #data_table2, componente antes da primeira seção, sem componentes ou sem totais', () => {
    const comp = ROW(['UNICI', 'UNIPAMPA CIDADÃ', '60.00', '4', 'Vencido', 'Não Consta', '']);
    expect(() => parseIntegralizacao(asGuri(reportHtml(5, true)))).toThrow(ParseError);
    expect(() => parseIntegralizacao(page([comp, SECTION('Unipampa Cidadã')]))).toThrow(ParseError);
    expect(() => parseIntegralizacao(page([SECTION('Unipampa Cidadã')]))).toThrow(ParseError);
    expect(() => parseIntegralizacao(page([SECTION('Unipampa Cidadã'), comp], []))).toThrow(ParseError);
    expect(() => parseIntegralizacao('<html><body>nada</body></html>')).toThrow('parse_integralizacao');
  });
});
