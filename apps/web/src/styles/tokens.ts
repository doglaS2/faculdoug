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

/** Pares exigidos só no tema claro: no escuro, texto que o design pinta com `--primary` usa `--accent-2`. */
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
