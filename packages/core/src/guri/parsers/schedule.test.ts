// Parser da grade de Meus Horários sobre a grade sintética do mock (design §3 e §10 de add-class-schedule).
import { describe, expect, it } from 'vitest';
import { currentTermHtml } from '../../../../mock-unipampa/src/guri-data';
import { ParseError } from '../../errors';
import { parseSchedule } from './schedule';

/** Mesmo caminho do servidor (bytes latin1) e do cliente (`text('iso-8859-1')`). */
const asGuri = (html: string) => new TextDecoder('iso-8859-1').decode(Buffer.from(html, 'latin1'));

const entry = (o: { horario?: string; periodos?: string; label?: string; code?: string; sala?: string } = {}) => `
  <div class="mh_cada_materia_horario">
    <div class="mh_header_horario">
      <div class="mh_horario"><span>${o.horario ?? '19:30 - 22:15'}</span></div>
      <div class="mh_calendario"><div class="mh_periodos">${o.periodos ?? '<p>De: 17/08/2026</p><p>Até: 19/12/2026</p>'}</div></div>
    </div>
    <div class="mh_conteudo_materia">
      <h4 class="mh_titulo_materia">CADEIRA FICTÍCIA</h4>
      <p class="mh_codigo_materia">${o.code ?? '10 - AL0001 | CURSO FICTÍCIO | CH: 60.00 h | Hora/Aula: 4 | Créditos: 4'}</p>
      <p class="mh_codigo_materia">${o.sala ?? ''}</p>
    </div>
    ${o.label ?? '<p class="mh_label mh_label_teorica">Presencial - Teórica</p>'}
  </div>`;

const table = (day: string, body: string) =>
  `<div class="mh_tabela_horarios"><div class="mh_coluna_dia"><header class="mh_cabecalho_dia">${day}</header>${body}</div></div>`;

const parseError = (html: string) => {
  try {
    parseSchedule(html);
  } catch (err) {
    return err;
  }
  return null;
};

describe('parseSchedule', () => {
  const slots = parseSchedule(asGuri(currentTermHtml(Date.UTC(2026, 10, 27, 15))));

  it('devolve 7 slots, com a segunda-feira completa e a sala sem o sufixo', () => {
    expect(slots).toHaveLength(7);
    expect(slots[0]).toEqual({
      weekday: 1,
      start: '19:30',
      end: '22:15',
      code: 'AL9001',
      name: 'ESTRUTURAS DE DADOS II',
      room: 'A1 - Prédio Fictício 304 - Sala de Aula Fictícia',
      kind: 'teorica',
      startsOn: '2026-09-28',
      endsOn: '2027-01-26',
    });
    expect(slots.map((s) => `${s.weekday} ${s.start} ${s.code} ${s.kind}`)).toEqual([
      '1 19:30 AL9001 teorica',
      '2 18:30 AL9002 teorica',
      '2 19:30 AL9003 pratica',
      '3 19:30 AL9001 pratica',
      '4 19:30 AL9999 extensao',
      '5 18:30 AL9003 teorica',
      '5 19:30 AL9002 teorica',
    ]);
  });

  it('descarta o sábado "Extensao sem Horario"', () => {
    expect(slots.some((s) => s.weekday === 6)).toBe(false);
  });

  it('turma compartilhada 10/70 dá o código AL9999 com tipo extensao', () => {
    expect(slots.find((s) => s.weekday === 4)).toMatchObject({ code: 'AL9999', kind: 'extensao' });
  });

  it('tabela ausente lança ParseError meus_horarios_grade', () => {
    const err = parseError('<html><body><select id="cmbAno"></select></body></html>');
    expect(err).toBeInstanceOf(ParseError);
    expect((err as ParseError).page).toBe('meus_horarios_grade');
  });

  it('dia desconhecido lança ParseError', () => {
    expect(parseError(table('Segunda', entry()))).toBeInstanceOf(ParseError);
  });

  it('horário sem espaços lança ParseError', () => {
    expect(parseError(table('Segunda-feira', entry({ horario: '19:30-22:15' })))).toBeInstanceOf(ParseError);
  });

  it('De: ausente lança ParseError', () => {
    expect(parseError(table('Segunda-feira', entry({ periodos: '<p>Até: 19/12/2026</p>' })))).toBeInstanceOf(ParseError);
  });

  it('rótulo sem classe conhecida lança ParseError', () => {
    expect(parseError(table('Segunda-feira', entry({ label: '<p class="mh_label mh_label_outra">Outra</p>' })))).toBeInstanceOf(ParseError);
  });

  it('tabela sem entradas devolve []', () => {
    expect(parseSchedule(table('Segunda-feira', ''))).toEqual([]);
  });

  it('o HTML inline válido vira um slot, com sala vazia como null', () => {
    expect(parseSchedule(table('Sábado', entry()))).toEqual([
      { weekday: 6, start: '19:30', end: '22:15', code: 'AL0001', name: 'CADEIRA FICTÍCIA', room: null, kind: 'teorica', startsOn: '2026-08-17', endsOn: '2026-12-19' },
    ]);
  });
});
