import { load, type CheerioAPI } from 'cheerio';

export { load, type CheerioAPI };

/** Texto colapsado, em NFC (o GURI usa entidades combinantes, como `c&#807;`). */
export const cleanText = (s: string): string => s.normalize('NFC').replace(/\s+/g, ' ').trim();

/** Primeiro inteiro do texto (`"60h"` vira 60); `null` se não houver. */
export function intIn(s: string): number | null {
  const m = /\d+/.exec(s);
  return m ? Number(m[0]) : null;
}

/** Número decimal do texto inteiro, com ponto ou vírgula (`"60.00"`, `"60,00"`, `"3.40"`); `null` se não for. */
export function decimalIn(s: string): number | null {
  const t = s.trim().replace(',', '.');
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}
