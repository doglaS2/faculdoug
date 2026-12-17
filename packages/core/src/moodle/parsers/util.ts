import type { CheerioAPI } from 'cheerio';
import { normalizeName } from '../../domain/text';
import { ParseError } from '../../errors';

export type Obj = Record<string, unknown>;

export const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Lista em `data[key]`; senão `ParseError(page)`. */
export function listAt(data: unknown, key: string, page: string): Obj[] {
  const list = isObj(data) ? data[key] : undefined;
  if (!Array.isArray(list)) throw new ParseError(page);
  return list.map((item) => {
    if (!isObj(item)) throw new ParseError(page);
    return item;
  });
}

/** Número (aceita string numérica, como os ids do `core_courseformat_get_state`). */
export function num(v: unknown, page: string): number {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new ParseError(page);
  return n;
}

export const optNum = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};

export const str = (v: unknown): string =>
  typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '';

export const optStr = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

export const collapse = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** Nó do DOM do cheerio (o tipo vem do `domhandler`, que não é dependência direta). */
export type DomNode = Exclude<Parameters<typeof import('cheerio').load>[0], string | Buffer | unknown[]>;
/** Elemento do DOM do cheerio. */
export type DomElement = Extract<DomNode, { attribs: Record<string, string> }>;

// ---------- Tabelas HTML (índices do Moodle, add-task-board §5.1 e §5.2) ----------

/** Cabeçalhos normalizados da tabela, na ordem das colunas. */
export function headersOf($: CheerioAPI, table: DomElement): string[] {
  const head = $(table).find('thead tr').first();
  const row = head.length > 0 ? head : $(table).find('tr').first();
  return row
    .children('th, td')
    .toArray()
    .map((c) => normalizeName($(c).text()));
}

/** Linhas de dados (sem o cabeçalho e sem `tr` de tabela aninhada). */
export function bodyRows($: CheerioAPI, table: DomElement): DomElement[] {
  return $(table)
    .find('tr')
    .toArray()
    .filter((tr) => $(tr).closest('table')[0] === table && $(tr).children('td').length > 0);
}

/** `cmid` do primeiro link da célula cujo caminho termina em `suffix`, resolvido contra `pageUrl`. */
export function cmidFromCell($: CheerioAPI, cell: DomElement | undefined, pageUrl: string, suffix: string): number | null {
  const href = cell ? $(cell).find('a[href]').first().attr('href') : undefined;
  if (!href) return null;
  try {
    const u = new URL(href, pageUrl);
    if (!u.pathname.endsWith(suffix)) return null;
    const id = Number(u.searchParams.get('id'));
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

/** Célula vazia ou `-` = sem valor. */
export const emptyToNull = (s: string): string | null => (s === '' || s === '-' ? null : s);
