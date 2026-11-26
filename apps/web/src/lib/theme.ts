// Tema do cliente (design.md §8.3): `localStorage['faculdoug-theme']` = light | dark | system.
// A classe inicial é aplicada pelo script inline do index.html, antes da primeira pintura.
import { useSyncExternalStore } from 'react';

export type ThemeChoice = 'light' | 'dark' | 'system';
export const THEME_STORAGE_KEY = 'faculdoug-theme';

const listeners = new Set<() => void>();
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

export function getThemeChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function resolveTheme(choice: ThemeChoice = getThemeChoice()): 'light' | 'dark' {
  if (choice === 'system') return media().matches ? 'dark' : 'light';
  return choice;
}

function apply(): void {
  document.documentElement.classList.toggle('dark', resolveTheme() === 'dark');
  for (const l of listeners) l();
}

export function setThemeChoice(choice: ThemeChoice): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, choice);
  } catch {
    // sem localStorage: vale só nesta aba
  }
  apply();
}

let watching = false;
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!watching) {
    watching = true;
    media().addEventListener('change', () => {
      if (getThemeChoice() === 'system') apply();
    });
  }
  return () => listeners.delete(listener);
}

/** Escolha atual e tema efetivo, atualizados quando o usuário ou o SO trocam. */
export function useTheme(): { choice: ThemeChoice; resolved: 'light' | 'dark'; setChoice: (c: ThemeChoice) => void } {
  const choice = useSyncExternalStore(subscribe, getThemeChoice, () => 'system' as const);
  const resolved = useSyncExternalStore(subscribe, () => resolveTheme(), () => 'light' as const);
  return { choice, resolved, setChoice: setThemeChoice };
}
