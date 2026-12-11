// Fonte da verdade do sistema visual (OpenSpec refactor-ui-mobile-theme).
// Paleta global #0131CD (Klein Blue) + #FFFFFF + #B9FC01 (Acid Lime) em claro e escuro.
// `tokens.css` espelha exatamente estes valores; `tokens.test.ts` valida contraste WCAG AA (>= 4.5:1) e paridade.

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
  'brand-rose',
  'success',
  'warning',
  'danger',
  'ring',
] as const;

export type TokenName = (typeof TOKEN_NAMES)[number];
export type ThemeName = 'light' | 'dark';

export const tokens: Record<ThemeName, Record<TokenName, string>> = {
  light: {
    bg: '#F6F9FF',
    surface: '#FFFFFF',
    'surface-2': '#EEF3FF',
    text: '#06123B',
    'text-muted': '#41517D',
    border: '#D2DCF7',
    primary: '#0131CD',
    'primary-fg': '#FFFFFF',
    accent: '#B9FC01',
    'accent-2': '#0131CD',
    'brand-rose': '#B9FC01',
    success: '#047857',
    warning: '#A15100',
    danger: '#BE123C',
    ring: '#0131CD',
  },
  dark: {
    bg: '#040B24',
    surface: '#0A1642',
    'surface-2': '#11225E',
    text: '#F4F7FF',
    'text-muted': '#9EB2E8',
    border: '#1E3580',
    primary: '#0131CD',
    'primary-fg': '#FFFFFF',
    accent: '#15295E',
    'accent-2': '#B9FC01',
    'brand-rose': '#B9FC01',
    success: '#34D399',
    warning: '#F5C26B',
    danger: '#FB7185',
    ring: '#B9FC01',
  },
};

/**
 * Variáveis de vidro e tintas globais nos dois temas: sem halo escuro externo ao redor dos cards
 * para que o fundo animado flua sem contorno perceptível atrás das superfícies.
 */
export const GLASS_TOKEN_NAMES = [
  'glass-bg',
  'glass-sidebar',
  'glass-btn',
  'glass-btn-shadow',
  'glass-nav-active',
  'glass-nav-active-shadow',
  'glass-nav-hover',
  'glass-primary-shadow',
  'glass-card-shadow',
  'hero-tint',
  'card-warn-tint',
  'card-danger-tint',
  'card-ok-tint',
  'scrim',
] as const;
export type GlassTokenName = (typeof GLASS_TOKEN_NAMES)[number];

export const glassTokens: Record<ThemeName, Record<GlassTokenName, string>> = {
  light: {
    'glass-bg': 'rgba(255, 255, 255, 0.84)',
    'glass-sidebar': 'rgba(255, 255, 255, 0.88)',
    'glass-btn': 'linear-gradient(180deg, rgba(255, 255, 255, 0.98) 0%, rgba(238, 243, 255, 0.92) 100%)',
    'glass-btn-shadow': '0 1px 3px rgba(6, 18, 59, 0.08), inset 0 0 0 1px rgba(1, 49, 205, 0.14)',
    'glass-nav-active': 'linear-gradient(135deg, rgba(1, 49, 205, 0.12) 0%, rgba(185, 252, 1, 0.34) 100%)',
    'glass-nav-active-shadow': 'inset 0 0 0 1px rgba(1, 49, 205, 0.24)',
    'glass-nav-hover': 'rgba(1, 49, 205, 0.06)',
    'glass-primary-shadow': '0 4px 12px -4px rgba(1, 49, 205, 0.38)',
    'glass-card-shadow': 'inset 0 0 0 1px rgba(1, 49, 205, 0.12)',
    'hero-tint': 'linear-gradient(135deg, rgba(238, 243, 255, 0.90) 0%, rgba(255, 255, 255, 0.92) 60%, rgba(185, 252, 1, 0.16) 100%)',
    'card-warn-tint': 'linear-gradient(160deg, rgba(254, 243, 199, 0.52) 0%, rgba(255, 255, 255, 0.90) 58%)',
    'card-danger-tint': 'linear-gradient(160deg, rgba(190, 18, 60, 0.10) 0%, rgba(255, 255, 255, 0.90) 58%)',
    'card-ok-tint': 'linear-gradient(160deg, rgba(185, 252, 1, 0.22) 0%, rgba(255, 255, 255, 0.90) 58%)',
    // Fundo escurecido atrás dos diálogos, igual nos dois temas.
    scrim: 'rgba(8, 8, 16, 0.62)',
  },
  dark: {
    'glass-bg': 'rgba(10, 22, 66, 0.74)',
    'glass-sidebar': 'rgba(6, 15, 48, 0.82)',
    'glass-btn': 'linear-gradient(180deg, rgba(17, 34, 94, 0.88) 0%, rgba(10, 22, 66, 0.80) 100%)',
    'glass-btn-shadow': 'inset 0 0 0 1px rgba(185, 252, 1, 0.22)',
    'glass-nav-active': 'linear-gradient(135deg, rgba(1, 49, 205, 0.52) 0%, rgba(185, 252, 1, 0.18) 100%)',
    'glass-nav-active-shadow': 'inset 0 0 0 1px rgba(185, 252, 1, 0.45)',
    'glass-nav-hover': 'rgba(244, 247, 255, 0.08)',
    'glass-primary-shadow': '0 4px 14px -4px rgba(1, 49, 205, 0.48)',
    'glass-card-shadow': 'inset 0 0 0 1px rgba(185, 252, 1, 0.18)',
    'hero-tint': 'linear-gradient(135deg, rgba(1, 49, 205, 0.36) 0%, rgba(10, 22, 66, 0.78) 62%, rgba(185, 252, 1, 0.18) 100%)',
    'card-warn-tint': 'linear-gradient(160deg, rgba(161, 81, 0, 0.22) 0%, rgba(10, 22, 66, 0.80) 58%)',
    'card-danger-tint': 'linear-gradient(160deg, rgba(251, 113, 133, 0.22) 0%, rgba(10, 22, 66, 0.80) 58%)',
    'card-ok-tint': 'linear-gradient(160deg, rgba(185, 252, 1, 0.16) 0%, rgba(10, 22, 66, 0.80) 58%)',
    scrim: 'rgba(8, 8, 16, 0.62)',
  },
};

/** Cores de cadeira (índice = `color`): ponto, borda esquerda e etiqueta; nunca cor de texto. */
export const courseColors = ['#0131CD', '#84CC16', '#2563EB', '#0284C7', '#047857', '#0131CD', '#1D4ED8', '#65A30D'] as const;

/** Pares de contraste obrigatórios (≥ 4.5:1) nos dois temas: [texto, fundo]. */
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

/** Pares exigidos só no tema claro. */
export const LIGHT_ONLY_CONTRAST_PAIRS: readonly (readonly [TokenName, TokenName])[] = [['primary', 'surface']];

/** Cores de papel dos post-its, na ordem do enum de `Note['color']`. */
export const NOTE_COLORS = ['amarelo', 'rosa', 'lilas', 'verde', 'azul', 'pessego'] as const;
export type NoteColor = (typeof NOTE_COLORS)[number];

export const paperColors: Record<ThemeName, Record<NoteColor, string>> = {
  light: { amarelo: '#F4FECB', rosa: '#FFE2EC', lilas: '#DDE7FF', verde: '#D7FCE0', azul: '#CFE2FF', pessego: '#FFE4CC' },
  dark: { amarelo: '#394514', rosa: '#4A1D35', lilas: '#1B2D63', verde: '#153F2F', azul: '#142F63', pessego: '#4C2B1E' },
};

/** Texto do post-it por tema (≥ 4.5:1 sobre toda cor de papel, por teste). */
export const paperText: Record<ThemeName, string> = { light: '#06123B', dark: '#F4F7FF' };
