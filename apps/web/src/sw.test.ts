// Service worker (design §10.3, §10.4 e §12.1 da change add-push-notifications): carrega `public/sw.js` num `vm` com
// `self`, `clients` e `registration` falsos.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const SOURCE = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const ORIGIN = 'https://faculdoug.exemplo.org';

type Handler = (event: unknown) => void;

function load(windows: { url: string; navigable?: boolean }[] = []) {
  const handlers = new Map<string, Handler>();
  const shown: { title: string; options: Record<string, unknown> }[] = [];
  const posted: unknown[] = [];
  const opened: string[] = [];
  const fetches: { url: string; init: RequestInit }[] = [];
  const navigated: string[] = [];
  const clientWindows = windows.map((w) => {
    const client = { url: w.url, focus: vi.fn(() => Promise.resolve()), postMessage: (m: unknown) => posted.push(m), navigate: undefined as unknown };
    // `navigate` só resolve com a janela quando ela é controlada pelo service worker; senão, null.
    client.navigate = vi.fn((url: string) => {
      navigated.push(url);
      return Promise.resolve(w.navigable === false ? null : client);
    });
    return client;
  });
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: Handler) => handlers.set(type, fn),
    skipWaiting: vi.fn(() => Promise.resolve()),
    registration: {
      showNotification: (title: string, options: Record<string, unknown>) => {
        shown.push({ title, options });
        return Promise.resolve();
      },
    },
    clients: {
      claim: vi.fn(() => Promise.resolve()),
      matchAll: vi.fn(() => Promise.resolve(clientWindows)),
      openWindow: (url: string) => {
        opened.push(url);
        return Promise.resolve(null);
      },
    },
  };
  const fetch = (url: string, init: RequestInit) => {
    fetches.push({ url, init });
    return Promise.resolve(new Response(null, { status: 204 }));
  };
  runInNewContext(SOURCE, { self, URL, fetch });
  const fire = async (type: string, event: Record<string, unknown>) => {
    let wait: Promise<unknown> = Promise.resolve();
    handlers.get(type)!({ ...event, waitUntil: (p: Promise<unknown>) => (wait = p) });
    await wait;
  };
  return { handlers, shown, posted, opened, navigated, fetches, clientWindows, fire, self };
}

const pushEvent = (payload: unknown) => ({
  data: {
    json: () => {
      if (typeof payload === 'string') return JSON.parse(payload) as unknown;
      return payload;
    },
  },
});
const click = (data: unknown, action = '') => ({ action, notification: { data, close: vi.fn() } });

describe('sw.js', () => {
  it('não tem handler de fetch nem cache', () => {
    const { handlers } = load();
    expect([...handlers.keys()].sort()).toEqual(['activate', 'install', 'notificationclick', 'push']);
    expect(SOURCE).not.toMatch(/\bcaches\.|addEventListener\('fetch'|importScripts|^\s*import\s/m);
  });

  it('mostra o aviso com ícone, selo, ações e opções definidas', async () => {
    const { fire, shown } = load();
    await fire('push', pushEvent({
      title: 'Pessoa Fictícia',
      body: 'Mensagem nova no Chat.',
      tag: 'dm-x',
      url: '/app/caixa/chat?space=x',
      actions: [
        { action: 'abrir', title: 'Abrir conversa', url: '/app/caixa/chat?space=x' },
        { action: 'secundaria', title: 'Marcar como lida', post: '/api/chat/spaces/x/seen' },
        { action: 'terceira', title: 'Demais' },
      ],
      renotify: true,
    }));
    expect(shown).toHaveLength(1);
    expect(shown[0]!.title).toBe('Pessoa Fictícia');
    expect(shown[0]!.options).toEqual({
      body: 'Mensagem nova no Chat.',
      icon: '/icon-192.png',
      badge: '/badge-96.png',
      tag: 'dm-x',
      renotify: true,
      data: {
        url: '/app/caixa/chat?space=x',
        actions: [
          { action: 'abrir', url: '/app/caixa/chat?space=x', post: undefined },
          { action: 'secundaria', url: undefined, post: '/api/chat/spaces/x/seen' },
        ],
      },
      actions: [
        { action: 'abrir', title: 'Abrir conversa' },
        { action: 'secundaria', title: 'Marcar como lida' },
      ],
    });
  });

  it('corpo inválido ainda mostra "FaculDoug" com "Abra o app para ver."', async () => {
    const { fire, shown } = load();
    await fire('push', pushEvent('não é json {'));
    await fire('push', { data: null });
    expect(shown.map((s) => [s.title, s.options.body])).toEqual([
      ['FaculDoug', 'Abra o app para ver.'],
      ['FaculDoug', 'Abra o app para ver.'],
    ]);
  });

  it('toque sem janela aberta abre o destino', async () => {
    const { fire, opened } = load();
    await fire('notificationclick', click({ url: '/app/calendario?dia=2026-12-17', actions: [] }));
    expect(opened).toEqual(['/app/calendario?dia=2026-12-17']);
  });

  it('URL de fora vira /app', async () => {
    const { fire, opened } = load();
    for (const url of ['https://exemplo.org/', '//exemplo.org/app', '/\\exemplo.org', '/apple', 'javascript:alert(1)', '/api/session']) {
      await fire('notificationclick', click({ url, actions: [] }));
    }
    expect(opened).toEqual(['/app', '/app', '/app', '/app', '/app', '/app']);
  });

  it('com janela aberta, foca e pede a navegação', async () => {
    const { fire, posted, opened, clientWindows } = load([{ url: `${ORIGIN}/app` }]);
    await fire('notificationclick', click({ url: '/app', actions: [{ action: 'abrir', url: '/login?reauth=1' }] }, 'abrir'));
    expect(clientWindows[0]!.focus).toHaveBeenCalled();
    expect(posted).toEqual([{ type: 'faculdoug:navigate', url: '/login?reauth=1' }]);
    expect(opened).toEqual([]);
  });

  it('prefere a janela do app à da landing; só com landing ou /login, navega de verdade', async () => {
    const both = load([{ url: `${ORIGIN}/` }, { url: `${ORIGIN}/app/biblioteca` }]);
    await both.fire('notificationclick', click({ url: '/app/calendario', actions: [] }));
    expect(both.clientWindows[1]!.focus).toHaveBeenCalled();
    expect(both.posted).toEqual([{ type: 'faculdoug:navigate', url: '/app/calendario' }]);
    expect(both.navigated).toEqual([]);

    const landing = load([{ url: `${ORIGIN}/login` }]);
    await landing.fire('notificationclick', click({ url: '/app/calendario', actions: [] }));
    expect(landing.navigated).toEqual(['/app/calendario']);
    expect(landing.clientWindows[0]!.focus).toHaveBeenCalled();
    expect(landing.posted).toEqual([]);
    expect(landing.opened).toEqual([]);

    const uncontrolled = load([{ url: `${ORIGIN}/`, navigable: false }, { url: 'https://outra.exemplo.org/app' }]);
    await uncontrolled.fire('notificationclick', click({ url: '/app/push', actions: [] }));
    expect(uncontrolled.opened).toEqual(['/app/push']);
    expect(uncontrolled.posted).toEqual([]);
  });

  it('"Marcar como lida" posta com X-Faculdoug e não abre janela; post fora do formato vira toque comum', async () => {
    const { fire, fetches, opened } = load();
    const data = { url: '/app/caixa/chat?space=x', actions: [{ action: 'secundaria', post: '/api/chat/spaces/x/seen' }] };
    await fire('notificationclick', click(data, 'secundaria'));
    expect(fetches).toEqual([{ url: '/api/chat/spaces/x/seen', init: { method: 'POST', headers: { 'X-Faculdoug': '1' }, credentials: 'same-origin' } }]);
    expect(opened).toEqual([]);
    await fire('notificationclick', click({ url: '/app/caixa/chat', actions: [{ action: 'secundaria', post: '/api/session/logout' }] }, 'secundaria'));
    expect(fetches).toHaveLength(1);
    expect(opened).toEqual(['/app/caixa/chat']);
  });

  it('install pula a espera e activate assume os clientes', async () => {
    const { handlers, self } = load();
    handlers.get('install')!({});
    expect(self.skipWaiting).toHaveBeenCalled();
    let wait: Promise<unknown> = Promise.resolve();
    handlers.get('activate')!({ waitUntil: (p: Promise<unknown>) => (wait = p) });
    await wait;
    expect(self.clients.claim).toHaveBeenCalled();
  });
});
