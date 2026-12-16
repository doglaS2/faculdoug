import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Context, MiddlewareHandler } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import type { Config } from './config';

/** Hashes CSP dos <script> inline (sem atributo src) do HTML, na ordem em que aparecem. */
export function inlineScriptHashes(html: string): string[] {
  const hashes: string[] = [];
  for (const match of html.matchAll(/<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi)) {
    // O parser HTML troca CRLF e CR por LF antes de o navegador calcular o hash.
    const content = (match[1] ?? '').replace(/\r\n?/g, '\n');
    hashes.push(`'sha256-${createHash('sha256').update(content, 'utf8').digest('base64')}'`);
  }
  return hashes;
}

/** CSP da página do app para este HTML (design §4.2 da change harden-public-surface). */
export function appPageCsp(html: string): string {
  const hashes = inlineScriptHashes(html);
  const scriptSrc = hashes.length > 0 ? `'self' ${hashes.join(' ')}` : `'self'`;
  return [
    `default-src 'self'`,
    `script-src ${scriptSrc}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data: blob: cid: https:`,
    `media-src blob:`,
    `font-src 'self' data:`,
    `connect-src 'self'`,
    `frame-src blob:`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
    `manifest-src 'self'`,
    `worker-src 'self'`,
  ].join('; ');
}

/** HTML com as tags de origem antes de </head>; sem publicOrigin, devolve o HTML igual. */
export function injectOriginTags(html: string, publicOrigin: string | null): string {
  if (publicOrigin === null) return html;
  // publicOrigin já vem validada como https://host, sem barra final (config.ts), então não precisa de escape.
  const tags = [
    `    <meta property="og:url" content="${publicOrigin}/" />`,
    `    <meta property="og:image" content="${publicOrigin}/og-image.png" />`,
    `    <meta property="og:image:type" content="image/png" />`,
    `    <meta property="og:image:width" content="1200" />`,
    `    <meta property="og:image:height" content="630" />`,
    `    <meta property="og:image:alt" content="FaculDoug: GURI e Moodle num só lugar" />`,
    `    <meta name="twitter:image" content="${publicOrigin}/og-image.png" />`,
    `  </head>`,
  ].join('\n');
  // Função como substituto: o texto entra literal, sem interpretar padrões como `$&`.
  return html.replace('</head>', () => tags);
}

/** CSP das respostas que não são a página do app. */
export const DEFAULT_CSP = "default-src 'none'; frame-ancestors 'none'";

const SECURE_HEADERS_OPTIONS = {
  xFrameOptions: 'DENY',
  referrerPolicy: 'same-origin',
  strictTransportSecurity: false,
  permissionsPolicy: { camera: false, microphone: ['self'], geolocation: false },
};

/** CSP padrão em quem não pôs a própria e HSTS só no host de FACULDOUG_PUBLIC_ORIGIN. */
function transportHeaders(config: Pick<Config, 'publicOrigin'>): MiddlewareHandler {
  const publicHost = config.publicOrigin === null ? null : new URL(config.publicOrigin).host;
  return async (c, next) => {
    await next();
    if (!c.res.headers.has('content-security-policy')) c.res.headers.set('content-security-policy', DEFAULT_CSP);
    if (publicHost !== null && c.req.header('host') === publicHost) {
      c.res.headers.set('strict-transport-security', 'max-age=31536000');
    }
  };
}

/** Middlewares globais: secureHeaders + transporte (CSP padrão e HSTS). */
export function publicHeaders(config: Pick<Config, 'publicOrigin'>): MiddlewareHandler[] {
  return [secureHeaders(SECURE_HEADERS_OPTIONS), transportHeaders(config)];
}

/** Handler que serve index.html com as tags de origem e a CSP da página. */
export function appPageHandler(config: Pick<Config, 'webDist' | 'publicOrigin'>): (c: Context) => Response {
  return (c) => {
    const html = injectOriginTags(readFileSync(join(config.webDist, 'index.html'), 'utf8'), config.publicOrigin);
    return c.html(html, 200, { 'content-security-policy': appPageCsp(html) });
  };
}

/** CSP do service worker (design §4.3 da change add-push-notifications): só "Marcar como lida" e o ícone e o selo. */
export const SERVICE_WORKER_CSP = "default-src 'none'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'";

/** `GET /sw.js` antes do `serveStatic`, com os quatro cabeçalhos de §4.3; ausente no build, 404 (nunca a SPA). */
export function serviceWorkerHandler(config: Pick<Config, 'webDist'>): (c: Context) => Response {
  return (c) => {
    let source: string;
    try {
      source = readFileSync(join(config.webDist, 'sw.js'), 'utf8');
    } catch {
      return c.text('Not Found', 404);
    }
    return c.body(source, 200, {
      'content-type': 'text/javascript; charset=utf-8',
      'cache-control': 'no-cache',
      'service-worker-allowed': '/',
      'content-security-policy': SERVICE_WORKER_CSP,
    });
  };
}
