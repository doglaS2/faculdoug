// Push no navegador (design §10.2 da change add-push-notifications): suporte, estado da página, ativação, desativação,
// ressincronização do aparelho e rótulo. A permissão só é pedida no clique de "Ativar neste aparelho".
import type { PushConfigResponse, PushDevice } from '@faculdoug/core';
import { deletePushDevice, subscribePush, getPushSettings } from './api';

export type PushSupport = 'supported' | 'ios-install' | 'unsupported';
export type PushPageState = 'server-off' | 'ios-install' | 'unsupported' | 'denied' | 'on' | 'off';

/** Chaves do `localStorage`: dono (SHA-256 hex da matrícula), chave pública e id do aparelho. */
export const OWNER_KEY = 'faculdoug.push.owner';
export const PUBLIC_KEY_KEY = 'faculdoug.push.key';
export const DEVICE_KEY = 'faculdoug.push.id';

export interface SupportEnv {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  /** `navigator.standalone === true` ou `matchMedia('(display-mode: standalone)')`. */
  standalone: boolean;
  serviceWorker: boolean;
  pushManager: boolean;
  notification: boolean;
}

export function browserSupportEnv(): SupportEnv {
  const nav = navigator as Navigator & { standalone?: boolean };
  return {
    userAgent: nav.userAgent,
    platform: nav.platform,
    maxTouchPoints: nav.maxTouchPoints ?? 0,
    standalone: nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true,
    serviceWorker: 'serviceWorker' in nav,
    pushManager: 'PushManager' in window,
    notification: 'Notification' in window,
  };
}

function isAppleMobile(env: Pick<SupportEnv, 'userAgent' | 'platform' | 'maxTouchPoints'>): boolean {
  return /iPhone|iPad|iPod/.test(env.userAgent) || (env.platform === 'MacIntel' && env.maxTouchPoints > 1);
}

/** iPhone e iPad só recebem push com o app aberto pela Tela de Início: fora dela, sempre os passos de instalação. */
export function pushSupport(env: SupportEnv = browserSupportEnv()): PushSupport {
  if (isAppleMobile(env) && !env.standalone) return 'ios-install';
  if (!env.serviceWorker || !env.pushManager || !env.notification) return 'unsupported';
  return 'supported';
}

/** server-off > suporte > denied > on (há inscrição no navegador e o id dela está em `devices`) > off. */
export function pushPageState(input: {
  config: Pick<PushConfigResponse, 'enabled'>;
  support: PushSupport;
  permission: NotificationPermission;
  browserDeviceId: string | null;
  devices: Pick<PushDevice, 'id'>[];
}): PushPageState {
  if (!input.config.enabled) return 'server-off';
  if (input.support !== 'supported') return input.support;
  if (input.permission === 'denied') return 'denied';
  if (input.browserDeviceId !== null && input.devices.some((d) => d.id === input.browserDeviceId)) return 'on';
  return 'off';
}

/** `iPhone`, `iPad`, `Android` ou `<Windows|Mac|Linux> · <Chrome|Edge|Firefox|Safari|Opera>`; senão `Navegador`. */
export function deviceLabel(ua: string): string {
  if (/iPhone|iPod/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  const os = /Windows/.test(ua) ? 'Windows' : /Macintosh|Mac OS X/.test(ua) ? 'Mac' : /Linux|X11|CrOS/.test(ua) ? 'Linux' : null;
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : null;
  return os && browser ? `${os} · ${browser}` : 'Navegador';
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function base64UrlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** O que `lib/push.ts` usa do navegador e da API, trocável nos testes. */
export interface PushDeps {
  permission(): NotificationPermission;
  requestPermission(): Promise<NotificationPermission>;
  /** Registra `/sw.js` com `scope: '/'` e espera o `ready`. */
  registration(): Promise<ServiceWorkerRegistration>;
  /** Registro existente, sem registrar. */
  existingRegistration(): Promise<ServiceWorkerRegistration | undefined>;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  userAgent: string;
  api: {
    subscribe: typeof subscribePush;
    remove: typeof deletePushDevice;
    settings: typeof getPushSettings;
  };
}

export function browserPushDeps(): PushDeps {
  return {
    permission: () => Notification.permission,
    requestPermission: () => Notification.requestPermission(),
    registration: async () => {
      await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      return navigator.serviceWorker.ready;
    },
    existingRegistration: () => (('serviceWorker' in navigator) ? navigator.serviceWorker.getRegistration('/') : Promise.resolve(undefined)),
    storage: localStorage,
    userAgent: navigator.userAgent,
    api: { subscribe: subscribePush, remove: deletePushDevice, settings: getPushSettings },
  };
}

function clearDevice(storage: PushDeps['storage']): void {
  for (const key of [OWNER_KEY, PUBLIC_KEY_KEY, DEVICE_KEY]) storage.removeItem(key);
}

async function sendSubscription(sub: PushSubscription, deps: PushDeps): Promise<string> {
  const json = sub.toJSON();
  const { id } = await deps.api.subscribe({
    endpoint: sub.endpoint,
    keys: { p256dh: json.keys?.p256dh ?? '', auth: json.keys?.auth ?? '' },
    label: deviceLabel(deps.userAgent),
  });
  return id;
}

async function subscribeAndStore(reg: ServiceWorkerRegistration, publicKey: string, matricula: string, deps: PushDeps): Promise<string> {
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(publicKey) });
  const id = await sendSubscription(sub, deps);
  deps.storage.setItem(OWNER_KEY, await sha256Hex(matricula));
  deps.storage.setItem(PUBLIC_KEY_KEY, publicKey);
  deps.storage.setItem(DEVICE_KEY, id);
  return id;
}

/** Só no clique: pede a permissão e, concedida, inscreve este navegador. Devolve a permissão final. */
export async function enableThisDevice(publicKey: string, matricula: string, deps: PushDeps = browserPushDeps()): Promise<NotificationPermission> {
  const permission = await deps.requestPermission();
  if (permission !== 'granted') return permission;
  await subscribeAndStore(await deps.registration(), publicKey, matricula, deps);
  return permission;
}

/** Id (SHA-256 hex do endpoint) da inscrição deste navegador, ou `null`. */
export async function browserDeviceId(deps: PushDeps = browserPushDeps()): Promise<string | null> {
  const sub = await (await deps.existingRegistration())?.pushManager.getSubscription();
  return sub ? sha256Hex(sub.endpoint) : null;
}

/** Remove a inscrição deste navegador no servidor e no navegador, e limpa as chaves. */
export async function disableThisDevice(deps: PushDeps = browserPushDeps()): Promise<void> {
  const sub = await (await deps.existingRegistration())?.pushManager.getSubscription();
  if (sub) {
    await deps.api.remove(await sha256Hex(sub.endpoint)).catch(() => undefined);
    await sub.unsubscribe();
  }
  clearDevice(deps.storage);
}

/** Teto de espera do `forgetThisDevice`: a saída nunca fica presa ao push. */
export const FORGET_TIMEOUT_MS = 3000;

/** Antes de "Sair", "Sair de todos os aparelhos" e da exclusão: igual a `disableThisDevice`, sem lançar erro e com teto de 3 s. */
export async function forgetThisDevice(deps?: PushDeps, timeoutMs = FORGET_TIMEOUT_MS): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      disableThisDevice(deps ?? browserPushDeps()),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } catch {
    // a saída nunca é bloqueada pelo push
  } finally {
    clearTimeout(timer);
  }
}

export type ResyncOutcome = 'none' | 'other-owner' | 'unsubscribed' | 'resubscribed' | 'resent' | 'endpoint-changed' | 'removed-elsewhere';

/**
 * Uma vez por carga de `/app`, com uma inscrição no navegador (§10.2): dono diferente, chave nova, aparelho listado,
 * endpoint trocado ou aparelho removido em outro lugar.
 */
export async function resyncThisDevice(publicKey: string, matricula: string, deps: PushDeps = browserPushDeps()): Promise<ResyncOutcome> {
  const reg = await deps.existingRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!reg || !sub) return 'none';
  const owner = deps.storage.getItem(OWNER_KEY);
  if (owner !== null && owner !== (await sha256Hex(matricula))) {
    await sub.unsubscribe();
    clearDevice(deps.storage);
    return 'other-owner';
  }
  if (deps.storage.getItem(PUBLIC_KEY_KEY) !== publicKey) {
    await sub.unsubscribe();
    clearDevice(deps.storage);
    if (deps.permission() !== 'granted') return 'unsubscribed';
    await subscribeAndStore(reg, publicKey, matricula, deps);
    return 'resubscribed';
  }
  const id = await sha256Hex(sub.endpoint);
  const stored = deps.storage.getItem(DEVICE_KEY);
  const { devices } = await deps.api.settings();
  if (devices.some((d) => d.id === id)) {
    await sendSubscription(sub, deps);
    return 'resent';
  }
  if (id !== stored) {
    deps.storage.setItem(DEVICE_KEY, await sendSubscription(sub, deps));
    return 'endpoint-changed';
  }
  await sub.unsubscribe();
  clearDevice(deps.storage);
  return 'removed-elsewhere';
}
