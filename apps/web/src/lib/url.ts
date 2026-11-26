/** Devolve a URL só se o esquema for http(s); qualquer outro (javascript:, data:, relativo…) vira `null`. */
export function safeHttpUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

/** Caminho interno do app (começa com uma única `/`). */
export const isInternalPath = (url: string | null | undefined): url is string =>
  typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/\\');
