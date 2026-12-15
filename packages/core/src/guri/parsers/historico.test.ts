// R1.3: parser do Histórico Escolar sobre o fixture fictício do mock (design.md §4.3 de add-academic-record).
import { describe, expect, it } from 'vitest';
import { reportHtml } from '../../../../mock-unipampa/src/guri-data';
import { ParseError } from '../../errors';
import { parseHistorico } from './historico';

const asGuri = (html: string) => new TextDecoder('iso-8859-1').decode(Buffer.from(html, 'latin1'));

const attempt = (code: string, situation: string, periodo: string, media: string, extra = '') => `<table>
<tr><td>Código</td><td>Atividade</td><td>Situação</td></tr>
<tr><td>${code}</td><td>CADEIRA ${code}</td><td>${situation}</td></tr>${extra}
<tr><td>Período</td><td>Créditos</td><td>C.H.</td><td>Média/Conceito</td></tr>
<tr><td>${periodo}</td><td>4</td><td>60,00</td><td>${media}</td></tr>`;

describe('parseHistorico', () => {
  const hist = parseHistorico(asGuri(reportHtml(4)));

  it('cada tentativa na ordem do documento, mesmo com as tabelas mal fechadas', () => {
    expect(hist.map((a) => `${a.code} ${a.termYear}/${a.termPeriod}`)).toEqual([
      'AL0323 2024/1',
      'AL0324 2024/1',
      'AL0325 2024/1',
      'AL0326 2024/1',
      'AL0327 2024/2',
      'AL0330 2024/2',
      'AL0336 2025/1',
      'UNICI 2026/1',
      'AL9002 2026/0',
      'AL0324 2026/2',
      'AL9001 2026/2',
    ]);
    expect(hist[1]).toEqual({
      code: 'AL0324',
      name: 'LÓGICA MATEMÁTICA',
      situation: 'Reprovado com nota',
      termYear: 2024,
      termPeriod: 1,
      credits: 4,
      ch: 60,
      grade: 3.4,
      teachers: ['DOCENTE FICTÍCIO'],
    });
    expect(hist[0]).toMatchObject({ ch: 120, credits: 8, grade: 7.5 });
    expect(hist[2]).toMatchObject({ situation: 'Reprovado por Frequência', grade: 0 });
  });

  it('período especial (2026/P) vira period 0 e média "-" vira null', () => {
    expect(hist[8]).toMatchObject({ code: 'AL9002', termYear: 2026, termPeriod: 0, grade: 9 });
    expect(hist[10]).toMatchObject({ code: 'AL9001', situation: 'Matrícula', grade: null });
  });

  it('lê docentes e não lê tipo de CH nem o cabeçalho', () => {
    const json = JSON.stringify(hist);
    expect(json).toContain('DOCENTE FICTÍCIO');
    expect(json).not.toContain('Teórica');
    expect(json).not.toContain('ALUNO TESTE');
  });

  it('linhas Tipo CH e de seção entre as duas partes são ignoradas; média vazia vira null', () => {
    const html = `<h3>Histórico Escolar</h3>${attempt('X1', 'Aprovado com nota', '2025/2', '', '<tr><td colspan="4">2º Semestre de 2025</td></tr><tr><td>Tipo CH</td><td>Teórica</td></tr>')}`;
    expect(parseHistorico(html)).toEqual([
      {
        code: 'X1',
        name: 'CADEIRA X1',
        situation: 'Aprovado com nota',
        termYear: 2025,
        termPeriod: 2,
        credits: 4,
        ch: 60,
        grade: null,
        teachers: [],
      },
    ]);
  });

  it('docentes das tentativas em Matrícula: dois para AL9001 e um para AL0324, sem a titulação', () => {
    expect(hist[10]!.teachers).toEqual(['DOCENTE FICTÍCIA DOIS', 'DOCENTE FICTÍCIO TRÊS']);
    expect(hist[9]!.teachers).toEqual(['DOCENTE FICTÍCIO UM']);
  });

  it('tentativa sem linha de docente fica com lista vazia', () => {
    expect(parseHistorico(`<h3>Histórico Escolar</h3>${attempt('X3', 'Matrícula', '2026/2', '-')}`)[0]!.teachers).toEqual([]);
  });

  it('o cabeçalho de semestre (1 célula) encerra a lista de docentes', () => {
    const teachers = (names: string[]) =>
      `<tr><td>Tipo CH</td><td colspan="3">Teórica</td></tr><tr><td><b>Docente (Titulação)</b></td><td></td><td></td><td></td></tr>${names
        .map((n) => `<tr><td>${n}</td><td></td><td></td><td></td></tr>`)
        .join('')}`;
    const html = `<h3>Histórico Escolar</h3>${attempt('X4', 'Matrícula', '2026/2', '-')}${teachers(['DOCENTE FICTÍCIO A (Doutor)', 'DOCENTE FICTÍCIO A (Doutor)'])}
<table><tr><td colspan="4"><b>1º Semestre de 2027</b></td></tr>
<tr><td>DOCENTE FICTÍCIO B (Mestre)</td><td></td><td></td><td></td></tr>
${attempt('X5', 'Matrícula', '2027/1', '-')}`;
    expect(parseHistorico(html).map((a) => [a.code, a.teachers])).toEqual([
      ['X4', ['DOCENTE FICTÍCIO A']],
      ['X5', []],
    ]);
  });

  it('tentativa sem a linha de período é descartada', () => {
    const broken = `<h3>Histórico Escolar</h3><table><tr><td>Código</td><td>Atividade</td><td>Situação</td></tr><tr><td>X0</td><td>CADEIRA X0</td><td>Matrícula</td></tr></table>`;
    expect(parseHistorico(broken + attempt('X2', 'Matrícula', '2026/2', '-')).map((a) => a.code)).toEqual([
      'X2',
    ]);
  });

  it('com o título e sem tentativas: lista vazia (calouro); sem título e sem tentativas: ParseError', () => {
    expect(parseHistorico('<h3>Histórico Escolar</h3><p>Nenhum registro.</p>')).toEqual([]);
    expect(() => parseHistorico('<html><body>outra página</body></html>')).toThrow(ParseError);
    expect(() => parseHistorico('<html><body>outra página</body></html>')).toThrow('parse_historico');
  });
});
