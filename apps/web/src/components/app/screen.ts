// Tela portada de cada rota (design.md §13.4 itens 2, 9 e 10): escolhe o `[data-screen]` dos overrides de
// design-screens.css e as diferenças de moldura entre os `.html`.

export type ScreenId =
  | 'inicio'
  | 'cadeiras'
  | 'cadeira-detalhe'
  | 'grade'
  | 'calendario'
  | 'horas'
  | 'anotacoes'
  | 'notificacoes'
  | 'configuracoes'
  | 'push';

const BY_PATH: Record<string, ScreenId> = {
  '/app': 'inicio',
  '/app/cadeiras': 'cadeiras',
  '/app/grade': 'grade',
  '/app/calendario': 'calendario',
  '/app/horas': 'horas',
  '/app/anotacoes': 'anotacoes',
  '/app/notificacoes': 'notificacoes',
  '/app/configuracoes': 'configuracoes',
  '/app/push': 'push',
};

/** Tela da rota; `null` numa rota sem design (fica com os valores globais do Início). */
export function screenOf(pathname: string): ScreenId | null {
  const path = pathname.replace(/\/+$/, '') || '/app';
  if (/^\/app\/cadeiras\/[^/]+$/.test(path)) return 'cadeira-detalhe';
  return BY_PATH[path] ?? null;
}

/** Duração da onda de troca de tema em cada `.html`. */
export function waveDuration(screen: ScreenId | null): number {
  // Início (emenda F5.9): 480 ms
  if (screen === 'inicio') return 480;
  if (screen === 'notificacoes' || screen === 'configuracoes' || screen === 'push') return 460;
  return 420;
}

/** Classe da coluna principal em cada `.html`. No mobile (<1024px), todas reservam folga uniforme acima da dock + safe-area. */
const MOBILE_BOTTOM_PAD = 'pb-[calc(6.5rem+env(safe-area-inset-bottom))]';

export function mainColumnClass(screen: ScreenId | null): string {
  if (screen === 'cadeiras' || screen === 'calendario') return `flex min-w-0 flex-1 flex-col ${MOBILE_BOTTOM_PAD} lg:pb-0`;
  if (screen === 'inicio' || screen === 'configuracoes' || screen === 'push') return `flex min-w-0 flex-1 flex-col ${MOBILE_BOTTOM_PAD} lg:pb-10`;
  if (screen === 'cadeira-detalhe') return `flex min-w-0 flex-1 flex-col ${MOBILE_BOTTOM_PAD} lg:pb-12`;
  if (screen === 'grade') return `flex min-w-0 flex-1 flex-col ${MOBILE_BOTTOM_PAD} lg:pb-6`;
  return `flex min-w-0 flex-1 flex-col ${MOBILE_BOTTOM_PAD} lg:pb-0`;
}

/** Rótulo e título do botão Sincronizar, como em cada `.html`. */
export function syncButtonText(screen: ScreenId | null, lastSynced: string): { label: string; title: string } {
  if (screen === 'cadeiras') return { label: `Sincronizar (${lastSynced})`, title: `Sincronizar · ${lastSynced}` };
  if (screen === 'calendario' || screen === 'horas') return { label: 'Sincronizar', title: `Sincronizar · ${lastSynced}` };
  return { label: 'Sincronizar', title: 'Sincronizar' };
}

/** Toast do botão Sincronizar em cada `.html`. */
export function syncToast(screen: ScreenId | null): string {
  switch (screen) {
    case 'cadeiras':
      return 'Sincronizando cadeiras com GURI e Moodle...';
    case 'calendario':
      return 'Calendário sincronizado com GURI e Moodle.';
    case 'horas':
      return 'Horas sincronizadas com o GURI.';
    case 'anotacoes':
      return 'Mural sincronizado.';
    case 'notificacoes':
      return 'Notificações atualizadas.';
    case 'cadeira-detalhe':
      return 'Sincronizando GURI e Moodle...';
    case 'grade':
      return 'Grade sincronizada';
    default:
      return 'Sincronizando com GURI e Moodle...';
  }
}

/** Telas cujo .html monta os mapas do vidro líquido com 366 px no dock e desfoque de 8 px no botão. */
export const WIDE_DOCK_SCREENS: ReadonlySet<ScreenId> = new Set(['inicio', 'configuracoes', 'cadeira-detalhe', 'grade', 'push']);

/**
 * Telas cujo contêiner usa overflow-x-clip; nas outras, o overflow-hidden do .html vira overflow-clip (o mesmo
 * recorte, sem criar contêiner de rolagem), para o trilho sticky da sidebar (§13.4 item 12) funcionar.
 */
export const CLIP_X_SCREENS: ReadonlySet<ScreenId> = new Set(['inicio', 'configuracoes', 'cadeira-detalhe', 'grade', 'push']);
