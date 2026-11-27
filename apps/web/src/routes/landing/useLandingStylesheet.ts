import { useLayoutEffect } from 'react';

// O CSS da landing (landing.css) gera utilitários do Tailwind com a escala padrão (por exemplo, `text-2xl` = 24px),
// que têm o mesmo nome dos do app (`text-2xl` = 32px) e vêm depois na cascata. Depois de visitar a landing ou
// /login, a folha continua no documento: sem isto, ela mudaria /app até um reload. A folha fica ativa só enquanto
// uma tela que a usa está montada.

const isLandingSheet = (sheet: CSSStyleSheet): boolean => {
  try {
    return Array.from(sheet.cssRules).some((r) => r instanceof CSSStyleRule && r.selectorText === '.landing-root');
  } catch {
    return false;
  }
};

let mounted = 0;

function setLandingSheets(enabled: boolean): void {
  for (const sheet of Array.from(document.styleSheets)) {
    const node = sheet.ownerNode as HTMLLinkElement | HTMLStyleElement | null;
    if (node && isLandingSheet(sheet)) sheet.disabled = !enabled;
  }
}

export function useLandingStylesheet(): void {
  useLayoutEffect(() => {
    mounted += 1;
    setLandingSheets(true);
    return () => {
      mounted -= 1;
      if (mounted === 0) setLandingSheets(false);
    };
  }, []);
}
