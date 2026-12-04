// Proxy só do Moodle (design §4 da change add-vps-hosting). Usa o `fetch` e o `ProxyAgent` do mesmo pacote `undici`:
// o `fetch` global do Node vem de outra cópia do undici, que não aceita um `dispatcher` desta.
import { fetch as undiciFetch, ProxyAgent } from 'undici';

/**
 * `fetch` que envia tudo pelo proxy HTTP `proxyUrl` (com `CONNECT`). Cria um único `ProxyAgent`, reusado por todas as
 * chamadas da função devolvida.
 *
 * O `fetch` do undici não reconhece o `FormData` global do Node (é de outra cópia do undici), e o upload de entrega
 * usa o global. Por isso esse corpo é serializado por uma `Response` global, e seguem os bytes com o `content-type`
 * dela, que traz o boundary. Os outros tipos de corpo passam direto.
 */
export function proxiedFetch(proxyUrl: string): typeof globalThis.fetch {
  const dispatcher = new ProxyAgent(proxyUrl);
  return async (input: string | URL | Request, init?: RequestInit) => {
    let body = init?.body;
    let headers = init?.headers;
    if (body instanceof globalThis.FormData) {
      const encoded = new Response(body);
      const merged = new Headers(headers);
      merged.set('content-type', encoded.headers.get('content-type') ?? '');
      headers = merged;
      body = new Uint8Array(await encoded.arrayBuffer());
    }
    const options = { ...init, body, headers, dispatcher } as unknown as Parameters<typeof undiciFetch>[1];
    return undiciFetch(input as Parameters<typeof undiciFetch>[0], options);
  };
}
