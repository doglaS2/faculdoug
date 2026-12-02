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

/** `srcdoc` do iframe, exatamente como design §12.4, com o HTML já sem as tags ativas. */
export function buildMailSrcdoc(html: string, showImages: boolean): string {
  return (
    `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${mailCsp(showImages)}">` +
    '<base target="_blank"><style>body{font-family:system-ui,sans-serif;color:#111439;background:#fff;margin:16px;word-break:break-word}</style></head><body>' +
    stripActiveTags(html) +
    '</body></html>'
  );
}
