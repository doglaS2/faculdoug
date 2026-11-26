// Normalização e exibição de nomes de cadeira (design.md §6.2).

const CODE_PREFIX = /^\s*[A-Z]{0,3}\d{3,}\s*-\s*/i;
const SMALL_WORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'a', 'o', 'ao', 'aos', 'na', 'no', 'nas', 'nos', 'para', 'com']);
const ROMAN = new Set(['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']);

/** Chave de comparação: sem prefixo de código, sem acento, maiúsculas, só letras/dígitos e espaços. */
export function normalizeName(s: string): string {
  return s
    .replace(CODE_PREFIX, '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Nome para a interface: `fullname` (ou `shortname`), sem prefixo, em Title Case pt-BR. */
export function displayCourseName(shortname: string, fullname = ''): string {
  const base = (fullname.trim() !== '' ? fullname : shortname).replace(CODE_PREFIX, '').trim();
  return base
    .split(/\s+/)
    .filter((w) => w.length > 0)
    .map((word, i) => {
      const upper = word.toLocaleUpperCase('pt-BR');
      if (ROMAN.has(upper)) return upper;
      const lower = word.toLocaleLowerCase('pt-BR');
      if (i > 0 && SMALL_WORDS.has(lower)) return lower;
      return lower.charAt(0).toLocaleUpperCase('pt-BR') + lower.slice(1);
    })
    .join(' ');
}
