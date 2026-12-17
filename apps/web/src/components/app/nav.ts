/** Título de cada rota de /app (o `h1` da topbar; oculto, exceto a saudação do Início). */
export const PAGE_TITLES: Record<string, string> = {
  '/app': 'Início',
  '/app/tarefas': 'Tarefas',
  '/app/cadeiras': 'Cadeiras',
  '/app/calendario': 'Calendário',
  '/app/caixa': 'Caixa de entrada',
  '/app/caixa/email': 'Caixa de entrada',
  '/app/caixa/chat': 'Caixa de entrada',
  '/app/horas': 'Horas',
  '/app/anotacoes': 'Anotações',
  '/app/biblioteca': 'Biblioteca',
  '/app/notificacoes': 'Notificações',
  '/app/configuracoes': 'Configurações',
  '/app/push': 'Avisos no celular',
};

/** Barra de baixo do celular (add-task-board D17): Tarefas no lugar de Cadeiras, que vai para o "Mais". */
export const BOTTOM_NAV_PATHS = ['/app', '/app/tarefas', '/app/calendario', '/app/anotacoes'] as const;

export const MORE_NAV_PATHS = [
  '/app/cadeiras',
  '/app/grade',
  '/app/caixa',
  '/app/horas',
  '/app/biblioteca',
  '/app/notificacoes',
  '/app/configuracoes',
  '/app/push',
] as const;

/** Verifica se o caminho atual corresponde exatamente à rota ou a uma subrota dela. */
export function matchesNavPath(path: string, to: string, end = false): boolean {
  if (end) return path === to;
  return path === to || path.startsWith(`${to}/`);
}

/** Índice (0..4) do slot ativo na barra flutuante mobile, ou -1 fora das rotas mapeadas. */
export function bottomNavActiveIndex(path: string): number {
  const direct = BOTTOM_NAV_PATHS.findIndex((to, idx) => matchesNavPath(path, to, idx === 0));
  if (direct !== -1) return direct;
  if (MORE_NAV_PATHS.some((to) => matchesNavPath(path, to))) return BOTTOM_NAV_PATHS.length;
  return -1;
}
