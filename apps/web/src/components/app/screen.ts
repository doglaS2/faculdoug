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
  | 'configuracoes';

const BY_PATH: Record<string, ScreenId> = {
  '/app': 'inicio',
  '/app/cadeiras': 'cadeiras',
  '/app/grade': 'grade',
  '/app/calendario': 'calendario',
  '/app/horas': 'horas',
  '/app/anotacoes': 'anotacoes',
  '/app/notificacoes': 'notificacoes',
  '/app/configuracoes': 'configuracoes',
};

/** Tela da rota; `null` numa rota sem design (fica com os valores globais de inicio.html). */
export function screenOf(pathname: string): ScreenId | null {
  const path = pathname.replace(/\/+$/, '') || '/app';
  if (/^\/app\/cadeiras\/[^/]+$/.test(path)) return 'cadeira-detalhe';
  return BY_PATH[path] ?? null;
}

/** Rotas com o canvas de nuvens (§13.4 item 9). */
export const CLOUD_SCREENS: ReadonlySet<ScreenId> = new Set(['inicio', 'cadeiras', 'calendario', 'horas']);

/** Duração da onda de troca de tema em cada `.html`. */
export function waveDuration(screen: ScreenId | null): number {
  if (screen === 'inicio') return 540;
  if (screen === 'notificacoes' || screen === 'configuracoes') return 460;
  return 420;
}

/** Classe da coluna principal em cada `.html`. */
export function mainColumnClass(screen: ScreenId | null): string {
  if (screen === 'inicio' || screen === 'cadeiras' || screen === 'calendario') return 'flex min-w-0 flex-1 flex-col';
  if (screen === 'configuracoes') return 'flex min-w-0 flex-1 flex-col pb-24 lg:pb-10';
  if (screen === 'cadeira-detalhe') return 'flex min-w-0 flex-1 flex-col pb-24 lg:pb-12';
  if (screen === 'grade') return 'flex min-w-0 flex-1 flex-col pb-24 lg:pb-6';
  return 'flex min-w-0 flex-1 flex-col pb-24 lg:pb-0';
}

/** Rótulo e título do botão Sincronizar, como em cada `.html`. */
export function syncButtonText(screen: ScreenId | null, lastSynced: string): { label: string; title: string } {
  if (screen === 'inicio' || screen === 'cadeiras') return { label: `Sincronizar (${lastSynced})`, title: `Sincronizar · ${lastSynced}` };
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
export const WIDE_DOCK_SCREENS: ReadonlySet<ScreenId> = new Set(['configuracoes', 'cadeira-detalhe', 'grade']);

/** Telas cujo contêiner usa overflow-x-clip em vez de overflow-hidden. */
export const CLIP_X_SCREENS: ReadonlySet<ScreenId> = new Set(['configuracoes', 'cadeira-detalhe', 'grade']);
