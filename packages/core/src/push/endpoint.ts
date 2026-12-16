// Lista fechada de serviços de push (design §5.2 da change add-push-notifications): o endpoint vem do
// navegador, e o servidor só faz POST para os serviços conhecidos (sem SSRF).

const MAX_ENDPOINT_LENGTH = 1024;
const EXACT_HOSTS = new Set(['fcm.googleapis.com', 'updates.push.services.mozilla.com']);
const HOST_SUFFIXES = ['.push.apple.com', '.notify.windows.com'];

/**
 * `true` só para URL de até 1024 caracteres, sem usuário, senha nem fragmento, e `https:` na porta 443 de
 * um dos serviços aceitos; ou na origem de teste (`http://127.0.0.1:<porta>`), quando passada.
 */
export function isAllowedPushEndpoint(url: string, testOrigin: string | null): boolean {
  if (url.length > MAX_ENDPOINT_LENGTH) return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.username || u.password || u.hash || url.includes('#')) return false;
  if (testOrigin !== null && u.origin === testOrigin) return true;
  if (u.protocol !== 'https:' || u.port !== '') return false;
  const host = u.hostname;
  return EXACT_HOSTS.has(host) || HOST_SUFFIXES.some((s) => host.endsWith(s) && host.length > s.length);
}
