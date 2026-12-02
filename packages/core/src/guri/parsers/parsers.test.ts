// F2.1: parsers do GURI sobre as fixtures do mock, em bytes ISO-8859-1 decodificados como o cliente faz.
import { describe, expect, it } from 'vitest';
import {
  classRecords,
  currentTermHtml,
  diaryListHtml,
  guriClasses,
  hoursHtml,
  renderCurrentTerm,
  renderDiary,
  renderDiaryList,
  renderHours,
  type DiaryOptions,
  type DiaryStatus,
} from '../../../../mock-unipampa/src/guri-data';
import { attendanceStatus, computeFrequencia } from '../../domain/attendance';
import { ParseError } from '../../errors';
import { parseCurrentTerm } from './current-term';
import { parseDiary } from './diary';
import { parseDiaryList } from './diary-list';
import { parseHours } from './hours';

const BASE = 'http://127.0.0.1:4400/guri/';

/** Mesmo caminho do servidor (bytes latin1) e do cliente (`text('iso-8859-1')`). */
const asGuri = (html: string) => new TextDecoder('iso-8859-1').decode(Buffer.from(html, 'latin1'));

const diary = (o: Omit<DiaryOptions, 'base' | 'componente' | 'chTotal'> & Partial<DiaryOptions>) =>
  parseDiary(asGuri(renderDiary({ base: BASE, componente: 'AL0000-TESTE', chTotal: 60, ...o })));

const fixtureDiary = (planoId: number) => {
  const c = guriClasses().find((x) => x.planoId === planoId)!;
  const records = classRecords(c);
  return diary({ componente: c.componente, chTotal: c.chTotal, aulas: records.length, pmj: c.diary.presente + c.diary.justificada, records });
};

describe('parseCurrentTerm', () => {
  it('2026 e 102 selecionados viram 2026/2', () => {
    expect(parseCurrentTerm(asGuri(currentTermHtml()))).toEqual({ year: 2026, period: 2 });
  });

  it('101 vira 1 e 104 ("Período Letivo Especial - Inverno") vira 3', () => {
    expect(parseCurrentTerm(asGuri(renderCurrentTerm(2027, '101')))).toEqual({ year: 2027, period: 1 });
    expect(parseCurrentTerm(asGuri(renderCurrentTerm(2026, '104')))).toEqual({ year: 2026, period: 3 });
  });

  it('outro valor de semestre, ou nada selecionado, devolve null', () => {
    expect(parseCurrentTerm(asGuri(renderCurrentTerm(2026, '103')))).toBeNull();
    expect(parseCurrentTerm('<html><body>sem selects</body></html>')).toBeNull();
  });
});

describe('parseDiaryList', () => {
  it('lê as 6 turmas do mock com código, nome, termo, CH e ano', () => {
    const list = parseDiaryList(asGuri(diaryListHtml(BASE)));
    expect(list).toHaveLength(6);
    expect(list[0]).toEqual({
      planoId: 100101,
      code: 'AL9001',
      name: 'ESTRUTURAS DE DADOS II',
      period: 2,
      chTotal: 60,
      year: 2026,
      term: { year: 2026, period: 2 },
    });
    expect(list.find((c) => c.planoId === 100102)?.name).toBe('CÁLCULO NUMÉRICO');
    expect(list.find((c) => c.planoId === 90002)).toMatchObject({ code: 'AL8002', name: 'INTRODUÇÃO À EXTENSÃO', term: { year: 2025, period: 1 } });
  });

  it('divide no primeiro "-": o resto do nome fica inteiro', () => {
    const [c] = parseDiaryList(
      asGuri(renderDiaryList(BASE, [{ planoId: 1, componente: 'AL0001-TÓPICOS - PARTE A', semestre: '1. Semestre', chTotal: 30, ano: 2024 }])),
    );
    expect(c).toMatchObject({ code: 'AL0001', name: 'TÓPICOS - PARTE A', term: { year: 2024, period: 1 } });
  });

  it('"Período Letivo Especial - Inverno" vira período 3; semestre desconhecido vira 0 com term = null', () => {
    const list = parseDiaryList(
      asGuri(
        renderDiaryList(BASE, [
          { planoId: 2, componente: 'AL0002-CURSO DE INVERNO', semestre: 'Período Letivo Especial - Inverno', chTotal: 30, ano: 2026 },
          { planoId: 3, componente: 'AL0003-SEM PERIODO', semestre: 'Anual', chTotal: 60, ano: 2025 },
        ]),
      ),
    );
    expect(list[0]).toMatchObject({ period: 3, term: { year: 2026, period: 3 } });
    expect(list[1]).toMatchObject({ period: 0, term: null, year: 2025 });
  });

  it('página sem a tabela do diário lança ParseError', () => {
    expect(() => parseDiaryList('<html><body><h3>Painel</h3></body></html>')).toThrow(ParseError);
  });

  it('tabela presente sem turmas devolve lista vazia', () => {
    expect(parseDiaryList(asGuri(renderDiaryList(BASE, [])))).toEqual([]);
  });
});

describe('parseDiary', () => {
  it('diário de referência 59/51/8: frequência 86.4, status ok, 59 registros e nenhum warning', () => {
    const d = fixtureDiary(100101);
    expect(d.aulasLancadas).toBe(59);
    expect(d.presencasMaisJustificadas).toBe(51);
    expect(d.records).toHaveLength(59);
    expect(d).toMatchObject({ presencas: 51, justificadas: 0, faltas: 8, warnings: [], unknownAltCount: 0, chTotal: 60 });
    const freq = computeFrequencia(d.aulasLancadas, d.presencasMaisJustificadas);
    expect(freq).toBe(86.4);
    expect(attendanceStatus(freq)).toBe('ok');
  });

  it('registros: data ISO, modalidade, tipo, conteúdo em NFC e seq a partir de 0', () => {
    const d = fixtureDiary(100101);
    expect(d.records[0]).toEqual({
      seq: 0,
      date: '2026-08-17',
      modalidade: 'Presencial',
      tipo: 'Aula Teórica',
      conteudo: '[Ambos] Apresentação do plano de ensino.',
      status: 'presente',
    });
    expect(d.records[0]!.conteudo).toBe(d.records[0]!.conteudo!.normalize('NFC'));
    expect(d.records[58]).toMatchObject({ seq: 58, status: 'falta' });
  });

  it('diário com "Falta Justificada" (20/16/4): justificadas contadas, frequência 80.0 em atenção', () => {
    const d = fixtureDiary(100103);
    expect(d).toMatchObject({ aulasLancadas: 20, presencasMaisJustificadas: 16, presencas: 15, justificadas: 1, faltas: 4, warnings: [] });
    expect(d.records.filter((r) => r.status === 'justificada')).toHaveLength(1);
    expect(computeFrequencia(d.aulasLancadas, d.presencasMaisJustificadas)).toBe(80);
    expect(attendanceStatus(80)).toBe('atencao');
  });

  it('66 lançadas e 67 presenças + justificadas com 66 registros: frequência 100.0 e warnings []', () => {
    const d = diary({ aulas: 66, pmj: 67, records: Array<DiaryStatus>(66).fill('presente') });
    expect(d.warnings).toEqual([]);
    expect(d.faltas).toBe(0);
    expect(computeFrequencia(d.aulasLancadas, d.presencasMaisJustificadas)).toBe(100);
  });

  it('contagem divergente (10 lançadas, 8 pres.+just., 9 registros): count_mismatch, resumo pelo cabeçalho', () => {
    const d = diary({ aulas: 10, pmj: 8, records: [...Array<DiaryStatus>(8).fill('presente'), 'falta'] });
    expect(d.warnings).toEqual(['count_mismatch']);
    expect(d.faltas).toBe(2);
    expect(d.presencas).toBe(8);
    expect(d.justificadas).toBe(0);
    expect(computeFrequencia(d.aulasLancadas, d.presencasMaisJustificadas)).toBe(80);
  });

  it('alt desconhecido: linha ignorada e unknownAltCount aumenta', () => {
    const d = diary({ aulas: 3, pmj: 2, records: ['presente', { alt: 'Aula Cancelada' }, 'presente'] });
    expect(d.unknownAltCount).toBe(1);
    expect(d.records.map((r) => [r.seq, r.status])).toEqual([
      [0, 'presente'],
      [1, 'presente'],
    ]);
    expect(d.warnings).toEqual(['count_mismatch']);
  });

  it('sem tabela de registros: faltas pelo cabeçalho e presenças/justificadas nulas', () => {
    const d = diary({ aulas: 12, pmj: 9, records: [], omitRecords: true });
    expect(d).toMatchObject({ records: [], presencas: null, justificadas: null, faltas: 3 });
  });

  it('cabeçalho com espaço duplo ou quebra de linha entre as palavras ainda é lido', () => {
    const html = `<html><body><p>Aulas  lançadas:\n 12</p><p>Presenças +  Aulas recuperadas/Faltas\n Justificadas:  9</p></body></html>`;
    expect(parseDiary(html)).toMatchObject({ aulasLancadas: 12, presencasMaisJustificadas: 9, faltas: 3 });
  });

  it('página sem o cabeçalho "Aulas lançadas" lança ParseError', () => {
    expect(() => parseDiary('<html><body>outra página</body></html>')).toThrow(ParseError);
  });
});

describe('parseHours', () => {
  it('layout real do mock: 3 grupos e as 4 solicitações, na ordem do documento, sem a tabela aninhada virar grupo', () => {
    const h = parseHours(asGuri(hoursHtml()));
    expect(h.groups).toEqual([
      { grupo: 'ACEE - Unipampa Cidadã', chSolicitada: 60, chAprovada: 60, periodo: '2026/1' },
      { grupo: 'ACG - Grupo I - Atividades de Ensino', chSolicitada: 30, chAprovada: 20, periodo: '2026/1' },
      { grupo: 'ACG - Grupo II - Atividades de Pesquisa', chSolicitada: 0, chAprovada: 0, periodo: '2026/2' },
    ]);
    expect(h.groups.some((g) => g.grupo.includes('Código'))).toBe(false);
    expect(h.requests).toEqual([
      { codigo: '90001', titulo: 'Unipampa Cidadã', cargaSolicitada: 60, status: 'Deferido', cargaAprovada: 60 },
      { codigo: '90002', titulo: 'Curso online de Git', cargaSolicitada: 20, status: 'Deferido', cargaAprovada: 20 },
      { codigo: '90003', titulo: 'Oficina de testes', cargaSolicitada: 10, status: 'Em análise', cargaAprovada: null },
      { codigo: '90004', titulo: 'Grupo de estudos fictício', cargaSolicitada: 8, status: 'Indeferido', cargaAprovada: 0 },
    ]);
  });

  it('layout real mínimo: um grupo com a content-row da solicitação dele dá um grupo e uma solicitação', () => {
    const html = `<table id="data_table_grupos"><thead><tr><th>Grupo</th><th>Ch. Solicitada</th><th>Ch. Aprovada</th><th>Ano/Período</th><th>Solicitações</th></tr></thead>
      <tbody><tr><td>ACEE - Unipampa Cidadã</td><td>60h</td><td>60h</td><td>2026/1</td><td><button>Solicitações</button></td></tr>
      <tr class="content-row" style="display:none;"><td colspan="5"><table class="table">
        <tr><th>Código</th><th>Título da Atividade</th><th>Carga Solicitada</th><th>Status</th><th>Carga Aprovada</th></tr>
        <tr><td>90001</td><td>Unipampa Cidadã</td><td>60h</td><td>Deferido</td><td>60h</td></tr>
      </table></td></tr></tbody></table>`;
    expect(parseHours(html)).toEqual({
      groups: [{ grupo: 'ACEE - Unipampa Cidadã', chSolicitada: 60, chAprovada: 60, periodo: '2026/1' }],
      requests: [{ codigo: '90001', titulo: 'Unipampa Cidadã', cargaSolicitada: 60, status: 'Deferido', cargaAprovada: 60 }],
    });
  });

  it('carga aprovada vazia vira null', () => {
    const h = parseHours(
      asGuri(
        renderHours({
          groups: [
            {
              grupo: 'ACG - Ensino',
              chSolicitada: '20h',
              chAprovada: '0h',
              periodo: '2026/2',
              requests: [{ codigo: 'B2', titulo: 'Curso fictício', cargaSolicitada: '20h', status: 'Em análise', cargaAprovada: '' }],
            },
          ],
        }),
      ),
    );
    expect(h.requests).toEqual([{ codigo: 'B2', titulo: 'Curso fictício', cargaSolicitada: 20, status: 'Em análise', cargaAprovada: null }]);
    expect(h.groups.map((g) => g.grupo)).toEqual(['ACG - Ensino']);
  });

  it('tabela de layout externa não é confundida com a de grupos', () => {
    const nested = `<table><tr><td><table><tr><th>Grupo</th><th>Ch. Solicitada</th><th>Ch. Aprovada</th><th>Ano/Período</th></tr>
      <tr><td>ACG - Ensino</td><td>10h</td><td>5h</td><td>2025/2</td></tr></table>
      <table><tr><th>Código</th><th>Título da Atividade</th><th>Carga Solicitada</th><th>Status</th><th>Carga Aprovada</th></tr>
      <tr><td>C3</td><td>Monitoria fictícia</td><td>10h</td><td>Deferido</td><td>5h</td></tr></table></td></tr></table>`;
    const h = parseHours(nested);
    expect(h.groups).toEqual([{ grupo: 'ACG - Ensino', chSolicitada: 10, chAprovada: 5, periodo: '2025/2' }]);
    expect(h.requests.map((r) => r.codigo)).toEqual(['C3']);
  });

  it('sem a tabela de solicitações (aluno sem nenhuma), os grupos são lidos e requests fica []', () => {
    const onlyGroups = `<table><tr><th>Grupo</th><th>Ch. Solicitada</th><th>Ch. Aprovada</th><th>Ano/Período</th></tr>
      <tr><td>ACG - Ensino</td><td>0h</td><td>0h</td><td>2026/2</td></tr></table>`;
    expect(parseHours(onlyGroups)).toEqual({
      groups: [{ grupo: 'ACG - Ensino', chSolicitada: 0, chAprovada: 0, periodo: '2026/2' }],
      requests: [],
    });
  });

  it('página sem a tabela de grupos lança ParseError, mesmo com a de solicitações', () => {
    expect(() => parseHours('<html><body>nada</body></html>')).toThrow(ParseError);
    const onlyRequests = `<table><tr><th>Código</th><th>Título da Atividade</th><th>Carga Solicitada</th><th>Status</th><th>Carga Aprovada</th></tr>
      <tr><td>C3</td><td>Monitoria fictícia</td><td>10h</td><td>Deferido</td><td>5h</td></tr></table>`;
    expect(() => parseHours(onlyRequests)).toThrow(ParseError);
  });
});
