// Push no navegador (design §10.2 da change add-push-notifications), com navegador e API falsos.
import { describe, expect, it, vi } from 'vitest';
import {
  deviceLabel,
  DEVICE_KEY,
  disableThisDevice,
  enableThisDevice,
  forgetThisDevice,
  OWNER_KEY,
  PUBLIC_KEY_KEY,
  pushPageState,
  pushSupport,
  resyncThisDevice,
  sha256Hex,
  type PushDeps,
  type SupportEnv,
} from './push';

const SUPPORTED: SupportEnv = { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0', platform: 'Win32', maxTouchPoints: 0, standalone: false, serviceWorker: true, pushManager: true, notification: true };
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';

describe('pushSupport', () => {
  it('iPhone fora da Tela de Início, sem PushManager: ios-install', () => {
    expect(pushSupport({ ...SUPPORTED, userAgent: IPHONE_UA, pushManager: false })).toBe('ios-install');
  });
  it('iPhone fora da Tela de Início, mesmo com PushManager: ios-install', () => {
    expect(pushSupport({ ...SUPPORTED, userAgent: IPHONE_UA })).toBe('ios-install');
  });
  it('iPadOS (MacIntel com toque) também', () => {
    expect(pushSupport({ ...SUPPORTED, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', platform: 'MacIntel', maxTouchPoints: 5, pushManager: false })).toBe('ios-install');
  });
  it('iPhone na Tela de Início com Push: supported', () => {
    expect(pushSupport({ ...SUPPORTED, userAgent: IPHONE_UA, standalone: true })).toBe('supported');
  });
  it('sem service worker, PushManager ou Notification: unsupported', () => {
    expect(pushSupport({ ...SUPPORTED, serviceWorker: false })).toBe('unsupported');
    expect(pushSupport({ ...SUPPORTED, notification: false })).toBe('unsupported');
    expect(pushSupport({ ...SUPPORTED, pushManager: false })).toBe('unsupported');
  });
  it('suportado', () => {
    expect(pushSupport(SUPPORTED)).toBe('supported');
  });
});

describe('deviceLabel', () => {
  it.each([
    [IPHONE_UA, 'iPhone'],
    ['Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) Safari/604.1', 'iPad'],
    ['Mozilla/5.0 (Linux; Android 14) Chrome/140.0 Mobile', 'Android'],
    ['Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36 Edg/140.0', 'Windows · Edge'],
    ['Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36 OPR/120.0', 'Windows · Opera'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Version/18.0 Safari/605.1.15', 'Mac · Safari'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0', 'Linux · Firefox'],
    ['Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36', 'Windows · Chrome'],
    ['curl/8', 'Navegador'],
  ])('%s', (ua, label) => {
    expect(deviceLabel(ua)).toBe(label);
  });
});

describe('pushPageState: server-off > suporte > denied > on > off', () => {
  const base = { config: { enabled: true }, support: 'supported' as const, permission: 'default' as NotificationPermission, browserDeviceId: null, devices: [] };
  it('na ordem', () => {
    expect(pushPageState({ ...base, config: { enabled: false }, support: 'ios-install', permission: 'denied' })).toBe('server-off');
    expect(pushPageState({ ...base, support: 'ios-install', permission: 'denied' })).toBe('ios-install');
    expect(pushPageState({ ...base, support: 'unsupported' })).toBe('unsupported');
    expect(pushPageState({ ...base, permission: 'denied', browserDeviceId: 'a', devices: [{ id: 'a' }] })).toBe('denied');
    expect(pushPageState({ ...base, permission: 'granted', browserDeviceId: 'a', devices: [{ id: 'a' }] })).toBe('on');
    expect(pushPageState({ ...base, permission: 'granted', browserDeviceId: 'a', devices: [{ id: 'b' }] })).toBe('off');
    expect(pushPageState(base)).toBe('off');
  });
});

/** Navegador e API falsos com uma inscrição de endpoint `endpoint`. */
function fakeBrowser(opts: { endpoint?: string | null; permission?: NotificationPermission; devices?: string[]; newEndpoint?: string } = {}) {
  const store = new Map<string, string>();
  let endpoint = opts.endpoint === undefined ? 'https://fcm.googleapis.com/fcm/send/abc' : opts.endpoint;
  const unsubscribed: string[] = [];
  const posted: { endpoint: string; label: string }[] = [];
  const removed: string[] = [];
  const makeSub = (ep: string) =>
    ({
      endpoint: ep,
      toJSON: () => ({ endpoint: ep, keys: { p256dh: 'p', auth: 'a' } }),
      unsubscribe: vi.fn(() => {
        unsubscribed.push(ep);
        endpoint = null;
        return Promise.resolve(true);
      }),
    }) as unknown as PushSubscription;
  const reg = {
    pushManager: {
      getSubscription: () => Promise.resolve(endpoint === null ? null : makeSub(endpoint)),
      subscribe: vi.fn(() => {
        endpoint = opts.newEndpoint ?? 'https://fcm.googleapis.com/fcm/send/novo';
        return Promise.resolve(makeSub(endpoint));
      }),
    },
  } as unknown as ServiceWorkerRegistration;
  const deps: PushDeps = {
    permission: () => opts.permission ?? 'granted',
    requestPermission: vi.fn(() => Promise.resolve(opts.permission ?? 'granted')),
    registration: () => Promise.resolve(reg),
    existingRegistration: () => Promise.resolve(reg),
    storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) },
    userAgent: SUPPORTED.userAgent,
    api: {
      subscribe: vi.fn(async (body: { endpoint: string; label: string }) => {
        posted.push({ endpoint: body.endpoint, label: body.label });
        return { id: await sha256Hex(body.endpoint) };
      }),
      remove: vi.fn((id: string) => {
        removed.push(id);
        return Promise.resolve();
      }),
      settings: vi.fn(async () => ({
        prefs: {} as never,
        devices: (opts.devices ?? []).map((id) => ({ id, label: 'N', createdAt: 1, lastSuccessAt: null })),
      })),
    },
  };
  return { deps, store, reg, unsubscribed, posted, removed, endpoint: () => endpoint };
}

describe('enableThisDevice e disableThisDevice', () => {
  it('pede permissão só no clique; negada, não inscreve', async () => {
    const b = fakeBrowser({ endpoint: null, permission: 'denied' });
    expect(await enableThisDevice('chave', '0000000000', b.deps)).toBe('denied');
    expect(b.posted).toEqual([]);
  });

  it('concedida: inscreve, manda o rótulo e grava dono (hash), chave e id', async () => {
    const b = fakeBrowser({ endpoint: null });
    expect(await enableThisDevice('AQAB', '0000000000', b.deps)).toBe('granted');
    expect(b.posted).toEqual([{ endpoint: 'https://fcm.googleapis.com/fcm/send/novo', label: 'Windows · Chrome' }]);
    expect(b.store.get(OWNER_KEY)).toBe(await sha256Hex('0000000000'));
    expect(b.store.get(OWNER_KEY)).not.toContain('0000000000');
    expect(b.store.get(PUBLIC_KEY_KEY)).toBe('AQAB');
    expect(b.store.get(DEVICE_KEY)).toBe(await sha256Hex('https://fcm.googleapis.com/fcm/send/novo'));
  });

  it('desativar apaga no servidor e no navegador e limpa as chaves; forget nunca lança', async () => {
    const b = fakeBrowser();
    b.store.set(OWNER_KEY, 'x');
    await disableThisDevice(b.deps);
    expect(b.removed).toEqual([await sha256Hex('https://fcm.googleapis.com/fcm/send/abc')]);
    expect(b.unsubscribed).toHaveLength(1);
    expect(b.store.size).toBe(0);
    const broken = fakeBrowser();
    broken.deps.existingRegistration = () => Promise.reject(new Error('sem sw'));
    await expect(forgetThisDevice(broken.deps)).resolves.toBeUndefined();
  });

  it('forget não prende a saída: com o servidor pendurado, volta no teto', async () => {
    const b = fakeBrowser();
    b.deps.api.remove = () => new Promise<void>(() => undefined);
    const start = Date.now();
    await forgetThisDevice(b.deps, 50);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});

describe('resyncThisDevice (§10.2)', () => {
  const MAT = '0000000000';
  async function owned(b: ReturnType<typeof fakeBrowser>, over: { owner?: string; key?: string; id?: string } = {}) {
    b.store.set(OWNER_KEY, over.owner ?? (await sha256Hex(MAT)));
    b.store.set(PUBLIC_KEY_KEY, over.key ?? 'chave');
    b.store.set(DEVICE_KEY, over.id ?? (await sha256Hex('https://fcm.googleapis.com/fcm/send/abc')));
  }

  it('sem inscrição no navegador: nada', async () => {
    expect(await resyncThisDevice('chave', MAT, fakeBrowser({ endpoint: null }).deps)).toBe('none');
  });

  it('outro dono no mesmo navegador: cancela a inscrição e limpa as três chaves', async () => {
    const b = fakeBrowser();
    await owned(b, { owner: await sha256Hex('0000000001') });
    expect(await resyncThisDevice('chave', MAT, b.deps)).toBe('other-owner');
    expect(b.unsubscribed).toHaveLength(1);
    expect(b.store.size).toBe(0);
    expect(b.posted).toEqual([]);
  });

  it('chave nova com permissão: cancela e inscreve de novo', async () => {
    const b = fakeBrowser();
    await owned(b, { key: 'velha' });
    expect(await resyncThisDevice('nova', MAT, b.deps)).toBe('resubscribed');
    expect(b.store.get(PUBLIC_KEY_KEY)).toBe('nova');
    expect(b.posted).toHaveLength(1);
  });

  it('chave nova sem permissão: só cancela', async () => {
    const b = fakeBrowser({ permission: 'default' });
    await owned(b, { key: 'velha' });
    expect(await resyncThisDevice('nova', MAT, b.deps)).toBe('unsubscribed');
    expect(b.posted).toEqual([]);
  });

  it('aparelho listado: reenvia as chaves', async () => {
    const b = fakeBrowser({ devices: [await sha256Hex('https://fcm.googleapis.com/fcm/send/abc')] });
    await owned(b);
    expect(await resyncThisDevice('chave', MAT, b.deps)).toBe('resent');
    expect(b.posted).toHaveLength(1);
  });

  it('o navegador trocou o endpoint: reenvia e grava o id novo', async () => {
    const b = fakeBrowser();
    await owned(b, { id: await sha256Hex('https://fcm.googleapis.com/fcm/send/antigo') });
    expect(await resyncThisDevice('chave', MAT, b.deps)).toBe('endpoint-changed');
    expect(b.store.get(DEVICE_KEY)).toBe(await sha256Hex('https://fcm.googleapis.com/fcm/send/abc'));
  });

  it('removido em outro aparelho: cancela, limpa e não reinscreve', async () => {
    const b = fakeBrowser({ devices: [] });
    await owned(b);
    expect(await resyncThisDevice('chave', MAT, b.deps)).toBe('removed-elsewhere');
    expect(b.unsubscribed).toHaveLength(1);
    expect(b.posted).toEqual([]);
    expect(b.store.size).toBe(0);
  });
});
