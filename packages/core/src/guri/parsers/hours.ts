import { ParseError } from '../../errors';
import type { GuriHours } from '../types';
import { cleanText, intIn, load, type CheerioAPI } from './util';

type Table = ReturnType<CheerioAPI>;

/** Linhas de dados (com `td`) da primeira tabela cujo cabeçalho contém `header`. */
function tableRows($: CheerioAPI, header: string): string[][] | null {
  const table = $('table')
    .toArray()
    .map((t) => $(t) as Table)
    .find((t) =>
      t
        .find('th')
        .toArray()
        .some((th) => cleanText($(th).text()) === header),
    );
  if (!table) return null;
  return table
    .find('tr')
    .toArray()
    .filter((tr) => $(tr).children('td').length > 0)
    .map((tr) =>
      $(tr)
        .children('td')
        .toArray()
        .map((td) => cleanText($(td).text())),
    );
}

/** Horas ACG/ACEE de `/pta/aproveitamento` (design.md §6.7). */
export function parseHours(html: string): GuriHours {
  const $ = load(html);
  const groups = tableRows($, 'Grupo');
  const requests = tableRows($, 'Código');
  if (groups === null || requests === null) throw new ParseError('aproveitamento');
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
