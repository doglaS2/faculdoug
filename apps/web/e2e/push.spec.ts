// Avisos no celular (design §12.3 da change add-push-notifications, jornadas 1 a 8, e a jornada 9 de §16.7). O Chromium do
// agent-browser não fala com o FCM: antes de cada ativação, o spec troca a permissão, o service worker e o PushManager
// por substitutos com uma inscrição de endpoint `http://127.0.0.1:4400/push/e2e-<n>` e chaves P-256 reais geradas no
// navegador. Tudo contra o mock.
import { afterAll, describe, expect, it } from 'vitest';
import { axe, click, count, evalJs, MOCK_URL, open, reload, text, theme, viewport, wait } from './support/ab';
import { mockScenario, syncNow } from './support/fixture';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until(what: string, check: () => Promise<boolean>, timeoutMs = 20000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) return;
    await sleep(250);
  }
  throw new Error(`${what} não aconteceu em ${timeoutMs / 1000} s`);
}

/** Substitutos da permissão, do service worker e do PushManager; a inscrição fica no sessionStorage da aba. */
const stubPush = (n: number, opts: { permission?: 'granted' | 'denied' | 'default'; noPushManager?: boolean } = {}) =>
  evalJs<boolean>(`(async () => {
    const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
    const KEY = '__e2ePushSub';
    const PERM = '__e2ePushPerm';
    if (${JSON.stringify(opts.permission ?? null)} !== null) sessionStorage.setItem(PERM, ${JSON.stringify(opts.permission ?? '')});
    const make = (s) => ({
      endpoint: s.endpoint,
      toJSON: () => ({ endpoint: s.endpoint, keys: s.keys }),
      unsubscribe: async () => { sessionStorage.removeItem(KEY); return true; },
    });
    const pushManager = {
      getSubscription: async () => { const s = JSON.parse(sessionStorage.getItem(KEY) || 'null'); return s ? make(s) : null; },
      subscribe: async () => {
        const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
        const raw = await crypto.subtle.exportKey('raw', kp.publicKey);
        const s = { endpoint: '${MOCK_URL}/push/e2e-${n}', keys: { p256dh: b64(raw), auth: b64(crypto.getRandomValues(new Uint8Array(16))) } };
        sessionStorage.setItem(KEY, JSON.stringify(s));
        return make(s);
      },
    };
    const reg = { pushManager };
    Object.defineProperty(Notification, 'permission', { configurable: true, get: () => sessionStorage.getItem(PERM) || 'default' });
    Notification.requestPermission = async () => { sessionStorage.setItem(PERM, 'granted'); return 'granted'; };
    ServiceWorkerContainer.prototype.register = async () => reg;
    ServiceWorkerContainer.prototype.getRegistration = async () => reg;
    Object.defineProperty(ServiceWorkerContainer.prototype, 'ready', { configurable: true, get: () => Promise.resolve(reg) });
    ${opts.noPushManager ? "delete window.PushManager; Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1' });" : ''}
    return true;
  })()`);

/** Escolhe a opção pelo texto no menu aberto do GlassSelect. */
const pickOption = (label: string) =>
  evalJs<boolean>(`(() => { const o = [...document.querySelectorAll('.glass-select-menu.open [role="option"]')].find((el) => el.textContent.trim() === ${JSON.stringify(label)}); o?.click(); return !!o; })()`);

const pushReceived = async () => (await (await fetch(`${MOCK_URL}/__push`)).json()) as { id: string; ttl: string | null; urgency: string | null }[];
const clearPushReceived = () => fetch(`${MOCK_URL}/__push`, { method: 'DELETE' });

async function openPushPage(): Promise<void> {
  await open('/app/push');
  await wait('[data-push-page] [data-push-section="device"]');
}

/**
 * Remonta a página sem recarregar (navegação da SPA), para ela ler os substitutos: a permissão e o id do aparelho são
 * lidos na montagem, e recarregar descartaria os substitutos.
 */
async function remountPushPage(): Promise<void> {
  await evalJs("(() => { history.pushState({}, '', '/app'); dispatchEvent(new PopStateEvent('popstate')); return true; })()");
  await wait('[data-rail-item="/app/push"]');
  await click('[data-rail-item="/app/push"]');
  await wait('[data-push-page] [data-push-section="device"]');
}

/**
 * Ativa este aparelho com a inscrição `e2e-<n>`. O beforeEach da fixture apaga todas as contas antes de cada teste, e
 * a inscrição vai junto: todo teste que precisa do aparelho ativo ativa o seu, sem depender do teste anterior.
 */
async function enableDevice(n: number): Promise<void> {
  await openPushPage();
  // Inscrição e permissão do teste anterior ficam no sessionStorage da aba.
  await evalJs('sessionStorage.clear()');
  await stubPush(n);
  await remountPushPage();
  await wait('[data-push-enable]');
  await click('[data-push-enable]');
  await wait('[data-push-device-switch]');
  await until('aparelho na lista', async () => (await count('[data-push-device]')) === 1);
}

describe('Avisos no celular (/app/push)', () => {
  afterAll(async () => {
    await mockScenario('default');
    await clearPushReceived();
  });

  it('1. menu: "Avisos no celular" logo abaixo de Configurações, no trilho e no "Mais"', async () => {
    await viewport(1440, 900);
    await theme('light');
    await open('/app');
    await wait('[data-rail-item="/app/push"]');
    const rail = await evalJs<string[]>("[...document.querySelectorAll('[data-rail-item]')].map((el) => el.getAttribute('data-rail-item'))");
    expect(rail.indexOf('/app/push')).toBe(rail.indexOf('/app/configuracoes') + 1);
    await click('[data-rail-item="/app/push"]');
    await wait('[data-push-page]');
    expect(await evalJs<string>('location.pathname')).toBe('/app/push');

    await viewport(390, 844);
    await open('/app');
    await wait('[data-shell-bottom-nav]');
    await click('[data-shell-bottom-nav] button[data-bottom-item]');
    await wait('[role="dialog"] [data-more-item="push"]');
    const more = await evalJs<string[]>("[...document.querySelectorAll('[role=\"dialog\"] [data-more-item]')].map((el) => el.getAttribute('data-more-item'))");
    expect(more.indexOf('push')).toBe(more.indexOf('configuracoes') + 1);
  });

  it('2. ativar: o aparelho aparece como "este aparelho"', async () => {
    await viewport(1440, 900);
    await enableDevice(1);
    expect(await text('[data-push-device]')).toContain('este aparelho');
  });

  it('3. enviar teste: o mock recebe um push com TTL 60 e Urgency high', async () => {
    await viewport(1440, 900);
    await enableDevice(1);
    await clearPushReceived();
    await click('[data-push-test]');
    await wait('[data-push-test-result]');
    await until('push no mock', async () => (await pushReceived()).length === 1);
    const [push] = await pushReceived();
    expect(push).toMatchObject({ id: 'e2e-1', ttl: '60', urgency: 'high' });
  });

  it('4. preferências persistem; silêncio desligado por padrão, depois 23:00–06:00', async () => {
    // Layout: o trecho do Chat fica no cartão do Chat, com a largura das outras linhas, e os menus fechados de horário
    // não esticam a rolagem além do conteúdo.
    const layout = await evalJs<{ grouped: boolean; sameWidth: boolean; extra: number }>(`(() => {
      const excerpt = document.querySelector('[data-push-type="chat_excerpt"]');
      const group = excerpt.closest('[data-push-group="chat"]');
      const grade = document.querySelector('[data-push-type="grade"]');
      const main = document.querySelector('[data-push-page]').getBoundingClientRect();
      return {
        grouped: !!group && !!group.querySelector('[data-push-type="chat_dm"]'),
        sameWidth: Math.abs(group.getBoundingClientRect().width - grade.getBoundingClientRect().width) < 1,
        extra: document.documentElement.scrollHeight - (main.bottom + scrollY),
      };
    })()`);
    expect(layout.grouped).toBe(true);
    expect(layout.sameWidth).toBe(true);
    expect(layout.extra).toBeLessThan(120);
    await click('[data-push-type-switch="grade"]');
    await sleep(500);
    await reload();
    await wait('[data-push-type-switch="grade"]');
    expect(await evalJs<string>("document.querySelector('[data-push-type-switch=\"grade\"]').getAttribute('aria-checked')")).toBe('false');
    expect(await evalJs<string>("document.querySelector('[data-push-quiet-switch]').getAttribute('aria-checked')")).toBe('false');
    await click('[data-push-quiet-switch]');
    await sleep(300);
    await click('[data-push-quiet-start]');
    await pickOption('23:00');
    await sleep(300);
    await click('[data-push-quiet-end]');
    await pickOption('06:00');
    await sleep(500);
    await reload();
    await wait('[data-push-quiet-start]');
    expect(await text('[data-push-quiet-start]')).toBe('23:00');
    expect(await text('[data-push-quiet-end]')).toBe('06:00');
  });

  it('5. inscrição morta: com push-gone, "Enviar teste" tira o aparelho da lista', async () => {
    await enableDevice(4);
    await wait('[data-push-test]');
    await mockScenario('push-gone');
    await click('[data-push-test]');
    await until('aparelho removido', async () => {
      await remountPushPage();
      return (await count('[data-push-device]')) === 0;
    });
    await mockScenario('default');
  });

  it('6. estados: bloqueado e iPhone fora da Tela de Início', async () => {
    await openPushPage();
    await stubPush(2, { permission: 'denied' });
    await remountPushPage();
    await until('texto de bloqueio', async () => (await text('[data-push-section="device"]')).includes('bloqueadas'));

    await evalJs('sessionStorage.clear()');
    await openPushPage();
    await stubPush(3, { noPushManager: true });
    await remountPushPage();
    await until('passos da Tela de Início', async () => (await text('[data-push-section="device"]')).includes('Tela de Início'));
    expect(await count('[data-push-ios-install] li')).toBe(4);
    expect(await text('[data-push-ios-install]')).toContain('Adicionar à Tela de Início');
    await evalJs('sessionStorage.clear()');
  });

  it('7. ?dia= seleciona o dia no calendário; #google rola até a Conta Google', async () => {
    await viewport(1440, 900);
    // O dia de hoje em São Paulo, o fuso do app.
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    await open(`/app/calendario?dia=${day}`);
    await wait(`[data-calendar-day="${day}"]`);
    expect(await evalJs<string>(`document.querySelector('[data-calendar-day="${day}"]').getAttribute('aria-pressed')`)).toBe('true');
    await open('/app/configuracoes#google');
    await wait('#google');
    await until('Conta Google visível', async () =>
      evalJs<boolean>("(() => { const r = document.getElementById('google').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; })()"),
    );
  });

  it('8. axe nos temas claro e escuro', async () => {
    await viewport(1440, 900);
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await openPushPage();
      await axe({ include: '[data-push-page]' });
    }
    await theme('light');
  });

  it('9. ?emprestimos=renovar abre o diálogo e a confirmação renova no mock', async () => {
    await viewport(1440, 900);
    await syncNow();
    const renewals = async () =>
      ((await (await fetch(`${MOCK_URL}/__state`)).json()) as { pergamumRequests: { method: string; path: string }[] }).pergamumRequests.filter(
        (r) => r.method === 'POST' && r.path === '/pergamum/api/emprestimo/renovacao',
      ).length;
    const before = await renewals();
    await open('/app/biblioteca?emprestimos=renovar');
    await wait('[data-loans-section]');
    await wait('[data-loans-confirm]');
    expect(await renewals()).toBe(before);
    await click('[data-loans-confirm]');
    await wait('[data-loans-result]');
    expect(await renewals()).toBe(before + 1);
    expect(await text('[data-loans-result]')).toContain('Renovado até');
  });
});
