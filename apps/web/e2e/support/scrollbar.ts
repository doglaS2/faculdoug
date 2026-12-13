import { evalJs } from './ab';

/** Valores computados que a regra global de globals.css produz no Chromium, por tema (thumb e trilho). */
export const SCROLLBAR = {
  light: 'thin rgba(65, 81, 125, 0.45) rgba(0, 0, 0, 0)',
  dark: 'thin rgba(158, 178, 232, 0.4) rgba(0, 0, 0, 0)',
} as const;

/** `scrollbar-width` e `scrollbar-color` computados do primeiro elemento do seletor, numa string só. */
export const scrollbarOf = (sel: string) =>
  evalJs<string>(`(() => { const s = getComputedStyle(document.querySelector(${JSON.stringify(sel)})); return s.scrollbarWidth + ' ' + s.scrollbarColor; })()`);
