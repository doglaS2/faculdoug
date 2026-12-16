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
