// HTML de e-mail é conteúdo hostil (design §12.4 e §15 da change add-google-workspace-integration): tags ativas
// removidas, iframe sandbox sem script nem mesma origem, CSP própria e imagens remotas bloqueadas por padrão.

/** Atributos exatos do `sandbox` do iframe do corpo (design §12.4). */
export const MAIL_IFRAME_SANDBOX = 'allow-popups allow-popups-to-escape-sandbox';

function stripOnce(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe\s*>/gi, '')
    .replace(/<\/?(?:script|iframe)\b[^>]*>/gi, '')
    .replace(/<\/?(?:meta|base|link|form)\b[^>]*>/gi, '');
}

/**
 * Remove, sem diferença de maiúsculas, `<meta>`, `<base>`, `<link>`, `<form>`/`</form>` e os blocos
 * `<script>…</script>` e `<iframe>…</iframe>`. Sobras sem par (`<script>` sem fechamento) também saem. Repete
 * até o texto parar de mudar: uma tag montada pela remoção de outra (`<me<form>ta …>`) também sai.
 */
export function stripActiveTags(html: string): string {
  let prev: string;
  let out = html;
  do {
    prev = out;
    out = stripOnce(out);
  } while (out !== prev);
  return out;
}

/** O corpo tem imagem? Só então "Mostrar imagens" aparece. */
export const hasImages = (html: string): boolean => /<img\b/i.test(html);

/** CSP do `srcdoc`: `img-src data: cid:` por padrão e ` https:` depois de "Mostrar imagens". */
export function mailCsp(showImages: boolean): string {
  return `default-src 'none'; style-src 'unsafe-inline'; img-src data: cid:${showImages ? ' https:' : ''}; font-src data:; form-action 'none'`;
}

/** Como o corpo é pintado: no tema claro, no escuro adaptado, ou o original (branco) pedido por "Ver original". */
export type MailLook = 'light' | 'dark' | 'original';

const BASE_CSS =
  'body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;font-size:14px;line-height:1.6;margin:0;padding:20px 24px;word-break:break-word}' +
  'img{max-width:100%;height:auto}table{max-width:100%}p{margin:0 0 12px}' +
  'blockquote{margin:12px 0;padding-left:12px;border-left:3px solid currentColor;opacity:.85}';

/**
 * Barra de rolagem do documento do iframe, que não herda as variáveis nem a camada base do app: a mesma barra de
 * globals.css (valores de --scrollbar-thumb escritos por extenso). Firefox lê scrollbar-color; Chromium e Safari leem
 * ::-webkit-scrollbar, só com ponteiro fino. Estilo inline, já permitido pela CSP (`style-src 'unsafe-inline'`).
 */
function scrollbarCss(thumb: string): string {
  return (
    `@supports not selector(::-webkit-scrollbar){html{scrollbar-width:thin;scrollbar-color:${thumb} transparent}}` +
    '@supports selector(::-webkit-scrollbar){@media (pointer:fine){' +
    '::-webkit-scrollbar{width:12px;height:12px}::-webkit-scrollbar-track{background:transparent}' +
    '::-webkit-scrollbar-track:vertical{margin-block:14px}::-webkit-scrollbar-track:horizontal{margin-inline:14px}' +
    `::-webkit-scrollbar-thumb{border:3.5px solid transparent;border-radius:999px;background:${thumb} padding-box}` +
    '::-webkit-scrollbar-button,::-webkit-scrollbar-corner{display:none;background:transparent}}}'
  );
}
const SCROLLBAR_LIGHT_CSS = scrollbarCss('rgb(65 81 125 / 0.45)');
const SCROLLBAR_DARK_CSS = scrollbarCss('rgb(158 178 232 / 0.4)');

/** CSS de cada aparência (design §12.4, emenda da auditoria G2–G4). */
export function mailLookCss(look: MailLook): string {
  if (look === 'dark') {
    // Escuro adaptado: fundo e texto do tema; cores próprias do e-mail neutralizadas para não sobrar texto preto em
    // fundo escuro; links na cor de destaque. As imagens continuam como vieram.
    return (
      ':root{color-scheme:dark}' +
      BASE_CSS +
      SCROLLBAR_DARK_CSS +
      'html,body{background:#16162A!important;color:#E7E8F2!important}' +
      'body *{color:inherit!important;background-color:transparent!important;background-image:none!important;border-color:#2E2E48!important}' +
      'a,a *{color:#C4B5FD!important}hr{border-color:#2E2E48!important}'
    );
  }
  if (look === 'light') return ':root{color-scheme:light}' + BASE_CSS + SCROLLBAR_LIGHT_CSS + 'body{background:#F5F6FB;color:#111439}a{color:#5B21B6}';
  return ':root{color-scheme:light}' + BASE_CSS + SCROLLBAR_LIGHT_CSS + 'body{background:#fff;color:#111439}';
}

/** `srcdoc` do iframe (design §12.4): CSP, `<base target="_blank">`, o CSS da aparência e o HTML já sem as tags ativas. */
export function buildMailSrcdoc(html: string, showImages: boolean, look: MailLook = 'light'): string {
  return (
    `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${mailCsp(showImages)}">` +
    `<base target="_blank"><style>${mailLookCss(look)}</style></head><body>` +
    stripActiveTags(html) +
    '</body></html>'
  );
}
