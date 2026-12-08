import { ParseError } from '../errors';
import { cleanText, load } from '../guri/parsers/util';

export type RuMealKind = 'lunch' | 'dinner';

export interface RuMealInput {
  date: string;
  meal: RuMealKind;
  main: string | null;
  sides: string | null;
  garnish: string | null;
  vegetarian: string | null;
  salad: string | null;
  dessert: string | null;
  juice: string | null;
}

export interface RuMenuWeek {
  from: string;
  to: string;
  meals: RuMealInput[];
}

const REQUIRED_COLUMNS = [
  'Data',
  'Tipo',
  'Prato Principal',
  'Acompanhamento',
  'Guarnição',
  'Opção Vegetariana',
  'Salada',
  'Sobremesa',
  'Suco',
] as const;

type ColumnName = (typeof REQUIRED_COLUMNS)[number];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseBrDate(raw: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  if (month < 1 || month > 12 || day < 1) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/**
 * Lê a tabela do `campus` da página pública `/run/publico/` do GURI (design §2 de add-ru-menu).
 * Devolve `null` quando a página não traz tabela daquele campus.
 */
export function parseRuMenu(html: string, campus: string): RuMenuWeek | null {
  const cleanCampus = cleanText(campus);
  if (cleanCampus === '') return null;
  const titleRe = new RegExp(
    `^RU\\s*-\\s*${escapeRegex(cleanCampus)}\\s*-\\s*De\\s+(\\d{2}\\/\\d{2}\\/\\d{4})\\s+a\\s+(\\d{2}\\/\\d{2}\\/\\d{4})`,
    'iu',
  );

  const $ = load(html);
  for (const table of $('table.center_table').toArray()) {
    $(table).find('br').replaceWith(' ');
    const rows = $(table)
      .find('tr')
      .toArray()
      .filter((tr) => $(tr).closest('table')[0] === table);
    const firstRow = rows[0];
    if (!firstRow) continue;
    const titleMatch = titleRe.exec(cleanText($(firstRow).text()));
    if (!titleMatch) continue;

    const from = parseBrDate(titleMatch[1]!);
    const to = parseBrDate(titleMatch[2]!);
    if (!from || !to || from > to) throw new ParseError('ru_menu');

    let headerRowIdx = -1;
    let headerCells: string[] = [];
    for (let i = 1; i < rows.length; i++) {
      const cells = $(rows[i])
        .children('th, td')
        .toArray()
        .map((c) => cleanText($(c).text()));
      if (cells.includes('Data') && cells.includes('Tipo')) {
        headerRowIdx = i;
        headerCells = cells;
        break;
      }
    }
    if (headerRowIdx < 0) throw new ParseError('ru_menu');

    const col = {} as Record<ColumnName, number>;
    for (const name of REQUIRED_COLUMNS) {
      const idx = headerCells.indexOf(name);
      if (idx < 0) throw new ParseError('ru_menu');
      col[name] = idx;
    }

    const meals: RuMealInput[] = [];
    const seen = new Set<string>();
    for (let i = headerRowIdx + 1; i < rows.length; i++) {
      const tds = $(rows[i]).children('td');
      const dateMatch = /(\d{2}\/\d{2}\/\d{4})/.exec(cleanText(tds.eq(col.Data).text()));
      if (!dateMatch) continue;
      const date = parseBrDate(dateMatch[1]!);
      if (!date) throw new ParseError('ru_menu');

      const tipo = cleanText(tds.eq(col.Tipo).text()).toLowerCase();
      const meal: RuMealKind | null =
        tipo === 'almoço' ? 'lunch' : tipo === 'janta' || tipo === 'jantar' ? 'dinner' : null;
      if (!meal) continue;

      const key = `${date}|${meal}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const cell = (name: ColumnName): string | null => {
        const v = cleanText(tds.eq(col[name]).text());
        return v === '' ? null : v;
      };

      meals.push({
        date,
        meal,
        main: cell('Prato Principal'),
        sides: cell('Acompanhamento'),
        garnish: cell('Guarnição'),
        vegetarian: cell('Opção Vegetariana'),
        salad: cell('Salada'),
        dessert: cell('Sobremesa'),
        juice: cell('Suco'),
      });
    }

    return { from, to, meals };
  }

  return null;
}
