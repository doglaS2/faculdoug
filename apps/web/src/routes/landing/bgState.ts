/* O que a rolagem publica para o fundo. É lido a cada quadro pelo canvas dos fios, sem passar pelo
   React nem pelo DOM.
   seam: onde termina o lado escuro, em fração da largura da tela (0.5 na página toda; cai para 0 no
   fecho, quando o lado claro toma a tela).
   scrollAt: hora (performance.now) do último evento de rolagem. Enquanto a página rola, o fundo não
   anda: a rolagem já é movimento suficiente, e cada quadro fica livre para ela. */
export const bg = { seam: 0.5, scrollAt: -1e9 }
export const SCROLL_REST_MS = 220
