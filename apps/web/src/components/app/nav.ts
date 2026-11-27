import { Bell, BookOpen, CalendarDays, Clock, House, Settings, StickyNote, type LucideIcon } from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  Icon: LucideIcon;
  end?: boolean;
}

/** Itens principais da sidebar e da barra inferior. Anotações (Fase 3) fica antes de "Mais" na barra inferior. */
export const MAIN_NAV: NavItem[] = [
  { to: '/app', label: 'Início', Icon: House, end: true },
  { to: '/app/cadeiras', label: 'Cadeiras', Icon: BookOpen },
  { to: '/app/calendario', label: 'Calendário', Icon: CalendarDays },
];

export const NOTES_NAV: NavItem = { to: '/app/anotacoes', label: 'Anotações', Icon: StickyNote };

/** Itens da barra inferior antes de "Mais": 5 itens no total a partir da Fase 3 (design.md §8.4). */
export const BOTTOM_NAV: NavItem[] = [...MAIN_NAV, NOTES_NAV];

/** Horas (Fase 2): na sidebar, depois de Calendário; no layout estreito, dentro de "Mais". */
export const HOURS_NAV: NavItem = { to: '/app/horas', label: 'Horas', Icon: Clock };
export const NOTIFICATIONS_NAV: NavItem = { to: '/app/notificacoes', label: 'Notificações', Icon: Bell };
export const SETTINGS_NAV: NavItem = { to: '/app/configuracoes', label: 'Configurações', Icon: Settings };

/** Itens da sheet "Mais" no layout estreito. */
export const MORE_NAV: NavItem[] = [HOURS_NAV, NOTIFICATIONS_NAV, SETTINGS_NAV];

export const PAGE_TITLES: Record<string, string> = {
  '/app': 'Início',
  '/app/cadeiras': 'Cadeiras',
  '/app/calendario': 'Calendário',
  '/app/horas': 'Horas',
  '/app/anotacoes': 'Anotações',
  '/app/notificacoes': 'Notificações',
  '/app/configuracoes': 'Configurações',
};
