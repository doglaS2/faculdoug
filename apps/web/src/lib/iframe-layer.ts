// Opacidade quase 1 nos iframes que ficam sobre o canvas de nuvens (`#cloud-shader-canvas`).
//
// No Opera com GPU no Windows, um iframe sandbox (corpo do e-mail, PDF de anexo) sobre o canvas fixo fazia o
// compositor deixar uma coluna da largura do iframe, do topo ao fim da tela, sem o canvas: só o `--bg` da página
// aparecia. Com opacidade diferente de 1 o iframe vira uma superfície própria, e a coluna some. Testado no Opera
// do usuário, rolando o e-mail e trocando de mensagem; `preserveDrawingBuffer`, `alpha: false` no canvas e
// `isolation`/`contain: paint` no contêiner do iframe não resolveram. A diferença de 0,1% não é visível.
export const IFRAME_OVER_CANVAS_OPACITY = 0.999;
