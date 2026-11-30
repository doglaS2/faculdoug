// Fonte da verdade do sistema visual. Desde a Fase 5, os valores são os de `docs/designs/inicio/tokens.css`
// (design.md §13.4 item 2). `tokens.css` espelha estes valores.

export const TOKEN_NAMES = [
  'bg',
  'surface',
  'surface-2',
  'text',
  'text-muted',
  'border',
  'primary',
  'primary-fg',
  'accent',
  'accent-2',
  'success',
  'warning',
  'danger',
  'ring',
] as const;

export type TokenName = (typeof TOKEN_NAMES)[number];
export type ThemeName = 'light' | 'dark';

export const tokens: Record<ThemeName, Record<TokenName, string>> = {
  light: {
    bg: '#F3F4FA',
    surface: '#FFFFFF',
    'surface-2': '#EAEBF5',
    text: '#0F101C',
    'text-muted': '#55576E',
    border: '#E5E7F2',
    primary: '#7C3AED',
    'primary-fg': '#FFFFFF',
    accent: '#EDE9FE',
    'accent-2': '#5B21B6',
    success: '#047857',
    warning: '#B45309',
    danger: '#BE123C',
    ring: '#7C3AED',
  },
  dark: {
    bg: '#080810',
    surface: '#121220',
    'surface-2': '#1B1B2E',
    text: '#F4F5FA',
    'text-muted': '#9D9FB8',
    border: '#232338',
    primary: '#7C3AED',
    'primary-fg': '#FFFFFF',
    accent: '#221B42',
    'accent-2': '#C4B5FD',
    success: '#34D399',
    warning: '#FBBF24',
    danger: '#FB7185',
    ring: '#A78BFA',
  },
};

/**
 * Variáveis de vidro e tintas de inicio.html (design.md §13.4 item 2, emenda F5.6), globais nos dois temas.
 * Os valores diferentes de cada outro .html ficam em design-screens.css, sob [data-screen].
 */
export const GLASS_TOKEN_NAMES = ['glass-bg', 'glass-sidebar', 'glass-btn', 'glass-btn-shadow', 'glass-nav-active', 'glass-nav-active-shadow', 'glass-nav-hover', 'glass-primary-shadow', 'glass-card-shadow', 'hero-tint', 'card-warn-tint', 'card-danger-tint', 'card-ok-tint'] as const;
export type GlassTokenName = (typeof GLASS_TOKEN_NAMES)[number];

export const glassTokens: Record<ThemeName, Record<GlassTokenName, string>> = {
  light: {
    'glass-bg': 'rgba(255, 255, 255, 0.72)',
    'glass-sidebar': 'rgba(255, 255, 255, 0.68)',
    'glass-btn': 'linear-gradient(180deg, rgba(255, 255, 255, 0.92) 0%, rgba(244, 245, 252, 0.72) 100%)',
    'glass-btn-shadow': '0 4px 14px -4px rgba(15, 16, 28, 0.10), inset 0 1px 1px rgba(255, 255, 255, 0.98), inset 0 -1px 0 rgba(15, 16, 28, 0.04)',
    'glass-nav-active': 'linear-gradient(135deg, rgba(124, 58, 237, 0.16) 0%, rgba(167, 139, 250, 0.10) 100%)',
    'glass-nav-active-shadow': '0 6px 18px -6px rgba(124, 58, 237, 0.28), inset 0 1px 1px rgba(255, 255, 255, 0.92), inset 0 0 0 1px rgba(124, 58, 237, 0.18)',
    'glass-nav-hover': 'rgba(255, 255, 255, 0.78)',
    'glass-primary-shadow': '0 8px 22px -6px rgba(124, 58, 237, 0.48), inset 0 1px 1px rgba(255, 255, 255, 0.38)',
    'glass-card-shadow': '0 12px 32px -12px rgba(15, 16, 28, 0.09), inset 0 1px 1px rgba(255, 255, 255, 0.95), inset 0 0 0 1px rgba(255, 255, 255, 0.55)',
    'hero-tint': 'linear-gradient(135deg, rgba(237, 233, 254, 0.92) 0%, rgba(255, 255, 255, 0.85) 68%, rgba(224, 231, 255, 0.78) 100%)',
    'card-warn-tint': 'linear-gradient(160deg, rgba(254, 243, 199, 0.6) 0%, rgba(255, 255, 255, 0.88) 58%)',
    'card-danger-tint': 'linear-gradient(160deg, rgba(255, 228, 230, 0.62) 0%, rgba(255, 255, 255, 0.88) 58%)',
    'card-ok-tint': 'linear-gradient(160deg, rgba(209, 250, 229, 0.58) 0%, rgba(255, 255, 255, 0.88) 58%)',
  },
  dark: {
    'glass-bg': 'rgba(18, 18, 32, 0.76)',
    'glass-sidebar': 'rgba(16, 16, 28, 0.78)',
    'glass-btn': 'linear-gradient(180deg, rgba(32, 32, 54, 0.85) 0%, rgba(22, 22, 38, 0.78) 100%)',
    'glass-btn-shadow': '0 6px 16px -6px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.12)',
    'glass-nav-active': 'linear-gradient(135deg, rgba(124, 58, 237, 0.30) 0%, rgba(99, 102, 241, 0.16) 100%)',
    'glass-nav-active-shadow': '0 8px 20px -6px rgba(124, 58, 237, 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.18)',
    'glass-nav-hover': 'rgba(255, 255, 255, 0.06)',
    'glass-primary-shadow': '0 8px 24px -6px rgba(124, 58, 237, 0.55), inset 0 1px 1px rgba(255, 255, 255, 0.25)',
    'glass-card-shadow': '0 14px 36px -14px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.09)',
    'hero-tint': 'linear-gradient(135deg, rgba(46, 30, 96, 0.82) 0%, rgba(18, 18, 32, 0.86) 70%, rgba(30, 27, 75, 0.78) 100%)',
    'card-warn-tint': 'linear-gradient(160deg, rgba(180, 83, 9, 0.18) 0%, rgba(18, 18, 32, 0.88) 58%)',
    'card-danger-tint': 'linear-gradient(160deg, rgba(190, 18, 60, 0.2) 0%, rgba(18, 18, 32, 0.88) 58%)',
    'card-ok-tint': 'linear-gradient(160deg, rgba(4, 120, 87, 0.18) 0%, rgba(18, 18, 32, 0.88) 58%)',
  },
};

/** Cores de cadeira (índice = `color`): ponto, borda esquerda e etiqueta; nunca cor de texto. */
export const courseColors = ['#6D5BD0', '#D83F87', '#E98074', '#376E6F', '#3B82C4', '#C99A2E', '#8E5BA8', '#4F8A5B'] as const;

/** Pares de contraste obrigatórios (≥ 4.5:1) nos dois temas (design.md §13.4 item 2): [texto, fundo]. */
export const CONTRAST_PAIRS: readonly (readonly [TokenName, TokenName])[] = [
  ['text', 'bg'],
  ['text', 'surface'],
  ['text', 'surface-2'],
  ['text-muted', 'bg'],
  ['text-muted', 'surface'],
  ['text-muted', 'surface-2'],
  ['primary-fg', 'primary'],
  ['accent-2', 'surface'],
  ['accent-2', 'accent'],
  ['success', 'surface'],
  ['warning', 'surface'],
  ['danger', 'surface'],
];

/** Pares exigidos só no tema claro (design.md §13.4 item 2). */
export const LIGHT_ONLY_CONTRAST_PAIRS: readonly (readonly [TokenName, TokenName])[] = [['primary', 'surface']];

/** Cores de papel dos post-its (design.md §11), na ordem do enum de `Note['color']`. */
export const NOTE_COLORS = ['amarelo', 'rosa', 'lilas', 'verde', 'azul', 'pessego'] as const;
export type NoteColor = (typeof NOTE_COLORS)[number];

export const paperColors: Record<ThemeName, Record<NoteColor, string>> = {
  light: { amarelo: '#FFF1A8', rosa: '#FFC7DD', lilas: '#DCD2FF', verde: '#C9F0D9', azul: '#CDE6FF', pessego: '#FFD9C4' },
  dark: { amarelo: '#5C5121', rosa: '#5E2741', lilas: '#3B2F6B', verde: '#1F4A39', azul: '#1E3D5C', pessego: '#5E3626' },
};

/** Texto do post-it por tema (≥ 4.5:1 sobre toda cor de papel, por teste). */
export const paperText: Record<ThemeName, string> = { light: '#1B1B1F', dark: '#F3EEF8' };
