import { Bell, BookOpen, CalendarDays, Clock, House, Settings, type LucideIcon } from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  Icon: LucideIcon;
  end?: boolean;
}

/** Itens principais da barra inferior (Fases 0 a 2). Anotações entra na Fase 3. */
export const MAIN_NAV: NavItem[] = [
  { to: '/app', label: 'Início', Icon: House, end: true },
  { to: '/app/cadeiras', label: 'Cadeiras', Icon: BookOpen },
  { to: '/app/calendario', label: 'Calendário', Icon: CalendarDays },
];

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
  '/app/notificacoes': 'Notificações',
  '/app/configuracoes': 'Configurações',
};
