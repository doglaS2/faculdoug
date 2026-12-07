// RU1.1: parser do cardápio público do RU sobre o HTML ISO-8859-1 do mock (design §2, §7 e §8 de add-ru-menu).
import { describe, expect, it } from 'vitest';
import { ruMenuHtml } from '../../../mock-unipampa/src/guri-data';
import { ParseError } from '../errors';
import { parseRuMenu } from './menu-parser';

/** Mesmo caminho do servidor (bytes latin1) e do cliente (`text('iso-8859-1')`). */
const asGuri = (html: string) => new TextDecoder('iso-8859-1').decode(Buffer.from(html, 'latin1'));

// Quarta-feira, 09/12/2026 12:00 em São Paulo (semana de 07/12/2026 a 12/12/2026).
const WED_SP = Date.parse('2026-12-09T15:00:00Z');

describe('parseRuMenu', () => {
  it('escolhe a tabela de Alegrete, ignora a de Bagé, lê o período from/to e as 11 refeições da semana', () => {
    const html = asGuri(ruMenuHtml(WED_SP));
    expect(html).toContain('RU - Bagé');
    expect(html).not.toContain('</tr>');

    const week = parseRuMenu(html, 'Alegrete');
    expect(week).not.toBeNull();
    expect(week!.from).toBe('2026-12-07');
    expect(week!.to).toBe('2026-12-12');
    expect(week!.meals).toHaveLength(11);
    expect(JSON.stringify(week)).not.toContain('Bagé');
    expect(week!.meals[0]).toEqual({
      date: '2026-12-07',
      meal: 'lunch',
      main: 'Prato teste segunda almoço',
      sides: 'Arroz e feijão segunda',
      garnish: 'Guarnição teste segunda almoço',
      vegetarian: 'Omelete fictício ou PTS segunda almoço',
      salad: 'Salada teste segunda',
      dessert: 'Sobremesa teste segunda',
      juice: 'Suco teste segunda',
    });
    expect(parseRuMenu(html, 'alegrete')).toEqual(week);
  });

  it('sábado tem só almoço', () => {
    const week = parseRuMenu(asGuri(ruMenuHtml(WED_SP)), 'Alegrete')!;
    const saturday = week.meals.filter((m) => m.date === '2026-12-12');
    expect(saturday).toHaveLength(1);
    expect(saturday[0]!.meal).toBe('lunch');
    expect(saturday[0]!.main).toBe('Prato teste sábado almoço');
  });

  it('colapsa quebra de linha em espaço único e converte célula vazia em null', () => {
    const week = parseRuMenu(asGuri(ruMenuHtml(WED_SP)), 'Alegrete')!;
    const wedLunch = week.meals.find((m) => m.date === '2026-12-09' && m.meal === 'lunch')!;
    expect(wedLunch.vegetarian).toBe('Omelete fictício ou PTS quarta almoço');
    expect(wedLunch.vegetarian).not.toContain('\n');
    expect(wedLunch.garnish).toBeNull();
  });

  it('no domingo em America/Sao_Paulo, o mock gera a semana encerrada no sábado anterior', () => {
    // Domingo, 13/12/2026 10:00 em São Paulo -> semana 07/12/2026 a 12/12/2026.
    const sunSp = Date.parse('2026-12-13T13:00:00Z');
    const week = parseRuMenu(asGuri(ruMenuHtml(sunSp)), 'Alegrete')!;
    expect({ from: week.from, to: week.to }).toEqual({ from: '2026-12-07', to: '2026-12-12' });
  });

  it('página sem a tabela do campus devolve null', () => {
    const html = asGuri(ruMenuHtml(WED_SP));
    expect(parseRuMenu(html, 'Uruguaiana')).toBeNull();
    const onlyBage = html.replace('RU - Alegrete', 'RU - Santana do Livramento');
    expect(parseRuMenu(onlyBage, 'Alegrete')).toBeNull();
  });

  it('falta de um título na tabela do campus lança ParseError("ru_menu")', () => {
    const missingMain = asGuri(ruMenuHtml(WED_SP)).replace(/<td>Prato Principal<\/td>/g, '<td>Principal</td>');
    expect(() => parseRuMenu(missingMain, 'Alegrete')).toThrowError(new ParseError('ru_menu'));

    const noHeaders = `<table class="center_table">
      <tr><td colspan="9"><b>RU - Alegrete -  De </b>07/12/2026  <b> a </b>12/12/2026</td>
      <tr><td>Segunda-Feira <br>07/12/2026</td><td>Almoço</td></table>`;
    expect(() => parseRuMenu(noHeaders, 'Alegrete')).toThrowError(new ParseError('ru_menu'));
  });

  it('ignora tipo desconhecido, aceita Jantar como dinner e mantém a primeira ocorrência de data+refeição repetida', () => {
    const html = `<table class="center_table">
      <tr><td colspan="9"><b>RU - Alegrete -  De </b>07/12/2026  <b> a </b>12/12/2026</td>
      <tr><td>Data</td><td>Tipo</td><td>Prato Principal</td><td>Acompanhamento</td><td>Guarnição</td><td>Opção Vegetariana</td><td>Salada</td><td>Sobremesa</td><td>Suco</td>
      <tr><td>Segunda-Feira <br>07/12/2026</td><td>Lanche</td><td>Bolo</td><td></td><td></td><td></td><td></td><td></td><td></td>
      <tr><td>Segunda-Feira <br>07/12/2026</td><td>Jantar</td><td>Primeiro jantar</td><td>Arroz</td><td></td><td></td><td></td><td></td><td></td>
      <tr><td>Segunda-Feira <br>07/12/2026</td><td>Janta</td><td>Segundo jantar</td><td>Arroz</td><td></td><td></td><td></td><td></td><td></td>
    </table>`;
    const week = parseRuMenu(html, 'Alegrete')!;
    expect(week.meals).toHaveLength(1);
    expect(week.meals[0]).toMatchObject({ date: '2026-12-07', meal: 'dinner', main: 'Primeiro jantar', sides: 'Arroz', garnish: null });
  });

  it('tabela do campus sem refeições devolve meals vazio e data inválida lança ParseError("ru_menu")', () => {
    const emptyWeek = `<table class="center_table">
      <tr><td colspan="9"><b>RU - Alegrete -  De </b>07/12/2026  <b> a </b>12/12/2026</td>
      <tr><td>Data</td><td>Tipo</td><td>Prato Principal</td><td>Acompanhamento</td><td>Guarnição</td><td>Opção Vegetariana</td><td>Salada</td><td>Sobremesa</td><td>Suco</td>
    </table>`;
    expect(parseRuMenu(emptyWeek, 'Alegrete')).toEqual({ from: '2026-12-07', to: '2026-12-12', meals: [] });

    const badTitleDate = emptyWeek.replace('12/12/2026', '31/02/2026');
    expect(() => parseRuMenu(badTitleDate, 'Alegrete')).toThrowError(new ParseError('ru_menu'));

    const badRowDate = `<table class="center_table">
      <tr><td colspan="9"><b>RU - Alegrete -  De </b>07/12/2026  <b> a </b>12/12/2026</td>
      <tr><td>Data</td><td>Tipo</td><td>Prato Principal</td><td>Acompanhamento</td><td>Guarnição</td><td>Opção Vegetariana</td><td>Salada</td><td>Sobremesa</td><td>Suco</td>
      <tr><td>Segunda-Feira <br>32/12/2026</td><td>Almoço</td><td>Prato</td><td></td><td></td><td></td><td></td><td></td><td></td>
    </table>`;
    expect(() => parseRuMenu(badRowDate, 'Alegrete')).toThrowError(new ParseError('ru_menu'));
  });
});
