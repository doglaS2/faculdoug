/** Página vazia da Fase 0: o título fica na topbar; o conteúdo entra na Fase 1. */
export function EmptyPage({ name }: { name: string }) {
  return <section aria-label={name} data-empty-page={name} />;
}
