// R1.3: parser da Integralização sobre o fixture fictício do mock (design.md §4.2 de add-academic-record).
import { describe, expect, it } from 'vitest';
import { reportHtml } from '../../../../mock-unipampa/src/guri-data';
import { ParseError } from '../../errors';
import { parseIntegralizacao } from './integralizacao';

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
        ch: 60,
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

  it('totais dos dois quadros, com a key; cabeçalho de grupo (exigida vazia) é ignorado e rótulo desconhecido fica com key null', () => {
    expect(integ.totals).toEqual([
      {
        key: 'cccg',
        label: 'Componentes Curriculares Complementares de Graduação',
        required: 480,
        completed: 60,
      },
      {
        key: 'obrigatorias',
        label: 'Demais Componentes Curriculares Obrigatórios',
        required: 1920,
        completed: 360,
      },
      { key: 'tcc', label: 'Trabalho de Conclusão de Curso', required: 240, completed: 0 },
      { key: 'estagio', label: 'Estágio Obrigatório', required: 240, completed: 0 },
      { key: 'acg', label: 'Atividades Complementares de Graduação', required: 360, completed: 20 },
      { key: 'acee', label: 'Unipampa Cidadã', required: 60, completed: 60 },
      { key: 'acev', label: 'Atividades Curriculares de Extensão Vinculadas', required: 300, completed: 75 },
      { key: null, label: 'Carga Horária Total do Curso', required: 3300, completed: 575 },
    ]);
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

  it('ParseError: sem #data_table2, componente antes da primeira seção, sem componentes ou sem totais', () => {
    const comp = ROW(['UNICI', 'UNIPAMPA CIDADÃ', '60.00', '4', 'Vencido', 'Não Consta', '']);
    expect(() => parseIntegralizacao(asGuri(reportHtml(5, true)))).toThrow(ParseError);
    expect(() => parseIntegralizacao(page([comp, SECTION('Unipampa Cidadã')]))).toThrow(ParseError);
    expect(() => parseIntegralizacao(page([SECTION('Unipampa Cidadã')]))).toThrow(ParseError);
    expect(() => parseIntegralizacao(page([SECTION('Unipampa Cidadã'), comp], []))).toThrow(ParseError);
    expect(() => parseIntegralizacao('<html><body>nada</body></html>')).toThrow('parse_integralizacao');
  });
});
