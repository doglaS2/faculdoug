import { load } from 'cheerio';
import { collapse } from './util';

/** Nome completo em `/user/profile.php`: `#page-header h1`, `.page-header-headings h1` ou `.usertext`. */
export function parseProfileName(html: string): string | null {
  const $ = load(html);
  for (const sel of ['#page-header h1', '.page-header-headings h1', '.usertext']) {
    const text = collapse($(sel).first().text());
    if (text !== '') return text;
  }
  return null;
}

/** Primeira palavra com só a inicial maiúscula ("ALUNO TESTE" → "Aluno"). */
export function firstNameFrom(fullName: string): string | null {
  const word = fullName.trim().split(/\s+/)[0] ?? '';
  if (word === '') return null;
  const lower = word.toLocaleLowerCase('pt-BR');
  return lower.charAt(0).toLocaleUpperCase('pt-BR') + lower.slice(1);
}
