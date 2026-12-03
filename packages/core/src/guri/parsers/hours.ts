import { ParseError } from '../../errors';
import type { GuriHours } from '../types';
import { cleanText, intIn, load, type CheerioAPI } from './util';

type Table = ReturnType<CheerioAPI>;

/**
 * Linhas de dados das tabelas cujo cabeçalho próprio contém `header`, concatenadas na ordem do
 * documento; `null` se nenhuma tabela casar. Só contam `th` e `tr` da própria tabela
 * (`closest('table')`), para uma tabela de layout externa não casar no lugar dela. Linha com tabela
 * aninhada não é dado: no GURI real, a `tr.content-row` da tabela de grupos carrega a tabela de
 * solicitações daquele grupo (design.md §9 de add-academic-record).
 */
function tableRows($: CheerioAPI, header: string): string[][] | null {
  const own = (t: Table, sel: string) =>
    t
      .find(sel)
      .toArray()
      .filter((el) => $(el).closest('table').get(0) === t.get(0));
  const tables = $('table')
    .toArray()
    .map((t) => $(t) as Table)
    .filter((t) => own(t, 'th').some((th) => cleanText($(th).text()) === header));
  if (tables.length === 0) return null;
  return tables.flatMap((table) =>
    own(table, 'tr')
      .filter((tr) => $(tr).children('td').length > 0 && $(tr).find('table').length === 0)
      .map((tr) =>
        $(tr)
          .children('td')
          .toArray()
          .map((td) => cleanText($(td).text())),
      ),
  );
}

/** Horas ACG/ACEE de `/pta/aproveitamento` (design.md §6.7). */
export function parseHours(html: string): GuriHours {
  const $ = load(html);
  const groups = tableRows($, 'Grupo');
  if (groups === null) throw new ParseError('aproveitamento');
  // Quem nunca fez solicitação pode não ter a tabela "Código": isso é lista vazia, não erro.
  const requests = tableRows($, 'Código') ?? [];
  return {
    groups: groups.map((td) => ({
      grupo: td[0] ?? '',
      chSolicitada: intIn(td[1] ?? '') ?? 0,
      chAprovada: intIn(td[2] ?? '') ?? 0,
      periodo: td[3] ?? '',
    })),
    requests: requests.map((td) => ({
      codigo: td[0] ?? '',
      titulo: td[1] ?? '',
      cargaSolicitada: intIn(td[2] ?? '') ?? 0,
      status: td[3] ?? '',
      cargaAprovada: intIn(td[4] ?? ''),
    })),
  };
}
