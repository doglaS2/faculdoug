/**
 * Pedido de fechar o Composer, venha de onde vier (Esc, toque fora, arrasto da bandeja, botão Descartar):
 * durante o envio não fecha; com rascunho sujo abre a confirmação "Descartar este e-mail?"; sem rascunho fecha.
 */
export function composerCloseAction(dirty: boolean, sending: boolean): 'ignore' | 'confirm' | 'close' {
  if (sending) return 'ignore';
  return dirty ? 'confirm' : 'close';
}
