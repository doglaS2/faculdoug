// Fonte da verdade do sistema visual (design.md §8.3). `tokens.css` espelha estes valores.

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
    bg: '#F8F8F9',
    surface: '#FFFFFF',
    'surface-2': '#F1F0F5',
    text: '#111439',
    'text-muted': '#5B5E7A',
    border: '#E4E3EC',
    primary: '#111439',
    'primary-fg': '#FFFFFF',
    accent: '#C2306F',
    'accent-2': '#44318D',
    success: '#376E6F',
    warning: '#9A3B2E',
    danger: '#C2334D',
    ring: '#C2306F',
  },
  dark: {
    bg: '#140F22',
    surface: '#1E1730',
    'surface-2': '#2A1B3D',
    text: '#F3EEF8',
    'text-muted': '#A99FBF',
    border: '#3A2D52',
    primary: '#C2306F',
    'primary-fg': '#FFFFFF',
    accent: '#DA7B93',
    'accent-2': '#44318D',
    success: '#4FA3A0',
    warning: '#E98074',
    danger: '#FF6B81',
    ring: '#DA7B93',
  },
};

/** Cores do `MeshGradient` (Paper Shaders) por tema; velocidade 0.25. */
export const meshColors: Record<ThemeName, readonly string[]> = {
  light: ['#B9A7F5', '#D83F87', '#E98074', '#F8F8F9', '#44318D'],
  dark: ['#140F22', '#44318D', '#C2306F', '#376E6F', '#1C3334'],
};
export const MESH_SPEED = 0.25;

/** Painel "vidro" sobre o gradiente: fundo RGB + alfa e cor do texto. */
export const glassPanel: Record<ThemeName, { rgb: readonly [number, number, number]; alpha: number; text: string }> = {
  light: { rgb: [248, 248, 249], alpha: 0.72, text: tokens.light.text },
  dark: { rgb: [20, 15, 34], alpha: 0.6, text: tokens.dark.text },
};

/** Cores de cadeira (índice = `color`): ponto, borda esquerda e etiqueta; nunca cor de texto. */
export const courseColors = ['#6D5BD0', '#D83F87', '#E98074', '#376E6F', '#3B82C4', '#C99A2E', '#8E5BA8', '#4F8A5B'] as const;

/** Pares de contraste obrigatórios (≥ 4.5:1) nos dois temas: [texto, fundo]. */
export const CONTRAST_PAIRS: readonly (readonly [TokenName, TokenName])[] = [
  ['text', 'bg'],
  ['text', 'surface'],
  ['text', 'surface-2'],
  ['text-muted', 'bg'],
  ['text-muted', 'surface'],
  ['primary-fg', 'primary'],
  ['success', 'surface'],
  ['warning', 'surface'],
  ['danger', 'surface'],
  ['accent', 'surface'],
];

/** Cores de papel dos post-its (design.md §11), na ordem do enum de `Note['color']`. */
export const NOTE_COLORS = ['amarelo', 'rosa', 'lilas', 'verde', 'azul', 'pessego'] as const;
export type NoteColor = (typeof NOTE_COLORS)[number];

export const paperColors: Record<ThemeName, Record<NoteColor, string>> = {
  light: { amarelo: '#FFF1A8', rosa: '#FFC7DD', lilas: '#DCD2FF', verde: '#C9F0D9', azul: '#CDE6FF', pessego: '#FFD9C4' },
  dark: { amarelo: '#5C5121', rosa: '#5E2741', lilas: '#3B2F6B', verde: '#1F4A39', azul: '#1E3D5C', pessego: '#5E3626' },
};

/** Texto do post-it por tema (≥ 4.5:1 sobre toda cor de papel, por teste). */
export const paperText: Record<ThemeName, string> = { light: '#1B1B1F', dark: '#F3EEF8' };
