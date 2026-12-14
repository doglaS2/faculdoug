import { useLayoutEffect } from 'react';

// O CSS de um chunk lazy, uma vez carregado, fica no documento até o reload. As folhas do login e da landing
// geram utilitários do Tailwind com a escala padrão (por exemplo, `text-2xl` = 24px), que têm o mesmo nome dos do
// app (`text-2xl` = 32px) e vêm depois na cascata. Cada folha tem uma regra de nível superior com um seletor
// marcador; a folha fica ativa só enquanto uma tela que a usa está montada.

export type MarkableSheet = { disabled: boolean; readonly cssRules: CSSRuleList };

const hasMarker = (sheet: MarkableSheet, marker: string): boolean => {
  try {
    // Duck typing, sem `instanceof CSSStyleRule`: o teste roda em Node, sem DOM.
    return Array.from(sheet.cssRules).some((rule) => 'selectorText' in rule && rule.selectorText === marker);
  } catch {
    return false;
  }
};

export function setMarkedSheetsDisabled(sheets: Iterable<MarkableSheet>, marker: string, disabled: boolean): void {
  for (const sheet of sheets) {
    if (hasMarker(sheet, marker)) sheet.disabled = disabled;
  }
}

const mounted = new Map<string, number>();

export function useRouteStylesheet(marker: string): void {
  useLayoutEffect(() => {
    mounted.set(marker, (mounted.get(marker) ?? 0) + 1);
    setMarkedSheetsDisabled(Array.from(document.styleSheets), marker, false);
    return () => {
      const left = (mounted.get(marker) ?? 1) - 1;
      mounted.set(marker, left);
      if (left === 0) setMarkedSheetsDisabled(Array.from(document.styleSheets), marker, true);
    };
  }, [marker]);
}
