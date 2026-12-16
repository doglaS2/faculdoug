// Service worker do FaculDoug (design §10.3 e §10.4 da change add-push-notifications). Só mostra os avisos push e
// trata o toque: nenhum handler de fetch, nenhum cache, nenhum import.
'use strict';

const ICON = '/icon-192.png';
const BADGE = '/badge-96.png';
const SEEN = /^\/api\/chat\/spaces\/[A-Za-z0-9_-]+\/seen$/;

/** Caminho da própria origem que começa com /app ou /login; qualquer outro valor vira /app. */
function safeUrl(url) {
  if (typeof url !== 'string' || !url.startsWith('/')) return '/app';
  let parsed;
  try {
    parsed = new URL(url, self.location.origin);
  } catch {
    return '/app';
  }
  if (parsed.origin !== self.location.origin) return '/app';
  const path = parsed.pathname;
  const allowed = ['/app', '/login'].some((root) => path === root || path.startsWith(`${root}/`));
  return allowed ? `${path}${parsed.search}${parsed.hash}` : '/app';
}

function readPayload(event) {
  try {
    const data = event.data ? event.data.json() : null;
    return data && typeof data.title === 'string' && typeof data.body === 'string' ? data : null;
  } catch {
    return null;
  }
}

self.addEventListener('install', () => {
  void self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  const data = readPayload(event);
  // O Safari exige uma notificação por push: sem dados válidos, o aviso genérico.
  if (data === null) {
    event.waitUntil(self.registration.showNotification('FaculDoug', { body: 'Abra o app para ver.', icon: ICON, badge: BADGE, data: { url: '/app', actions: [] } }));
    return;
  }
  const actions = (Array.isArray(data.actions) ? data.actions : [])
    .filter((a) => a && typeof a.action === 'string' && typeof a.title === 'string')
    .slice(0, 2);
  const options = {
    body: data.body,
    icon: ICON,
    badge: BADGE,
    data: { url: safeUrl(data.url), actions: actions.map(({ action, url, post }) => ({ action, url, post })) },
    actions: actions.map(({ action, title }) => ({ action, title })),
  };
  if (typeof data.tag === 'string') options.tag = data.tag;
  if (data.silent === true) options.silent = true;
  if (data.renotify === true) options.renotify = true;
  if (data.requireInteraction === true) options.requireInteraction = true;
  event.waitUntil(self.registration.showNotification(data.title, options));
});

function pathOf(client) {
  try {
    const u = new URL(client.url);
    return u.origin === self.location.origin ? u.pathname : null;
  } catch {
    return null;
  }
}

// Janela do app (/app) recebe a navegação por mensagem, sem recarregar. Outra janela da origem (landing, /login) não
// escuta a mensagem: navega de verdade. Sem janela da origem, abre uma nova.
async function focusOrOpen(url) {
  const windows = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter((w) => pathOf(w) !== null);
  const app = windows.find((w) => /^\/app(?:\/|$)/.test(pathOf(w)));
  if (app) {
    await app.focus();
    app.postMessage({ type: 'faculdoug:navigate', url });
    return;
  }
  const other = windows[0];
  if (other && typeof other.navigate === 'function') {
    try {
      const moved = await other.navigate(url);
      if (moved) {
        await moved.focus();
        return;
      }
    } catch {
      // janela não controlada pelo service worker: cai no openWindow
    }
  }
  await self.clients.openWindow(url);
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const actions = Array.isArray(data.actions) ? data.actions : [];
  const chosen = event.action ? actions.find((a) => a && a.action === event.action) : undefined;
  // "Marcar como lida": só o POST de conversa vista, sem abrir janela.
  if (chosen && typeof chosen.post === 'string' && SEEN.test(chosen.post)) {
    event.waitUntil(fetch(chosen.post, { method: 'POST', headers: { 'X-Faculdoug': '1' }, credentials: 'same-origin' }).catch(() => undefined));
    return;
  }
  event.waitUntil(focusOrOpen(safeUrl(chosen && chosen.url ? chosen.url : data.url)));
});
