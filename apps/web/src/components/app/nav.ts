import { Bell, BookOpen, CalendarDays, House, Settings, type LucideIcon } from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  Icon: LucideIcon;
  end?: boolean;
}

/** Itens principais (Fases 0 a 1). Horas entra na Fase 2 e Anotações na Fase 3. */
export const MAIN_NAV: NavItem[] = [
  { to: '/app', label: 'Início', Icon: House, end: true },
  { to: '/app/cadeiras', label: 'Cadeiras', Icon: BookOpen },
  { to: '/app/calendario', label: 'Calendário', Icon: CalendarDays },
];

export const NOTIFICATIONS_NAV: NavItem = { to: '/app/notificacoes', label: 'Notificações', Icon: Bell };
export const SETTINGS_NAV: NavItem = { to: '/app/configuracoes', label: 'Configurações', Icon: Settings };

/** Itens da sheet "Mais" no layout estreito. */
export const MORE_NAV: NavItem[] = [NOTIFICATIONS_NAV, SETTINGS_NAV];

export const PAGE_TITLES: Record<string, string> = {
  '/app': 'Início',
  '/app/cadeiras': 'Cadeiras',
  '/app/calendario': 'Calendário',
  '/app/notificacoes': 'Notificações',
  '/app/configuracoes': 'Configurações',
};
