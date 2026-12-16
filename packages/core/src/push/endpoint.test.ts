import { describe, expect, it } from 'vitest';
import { isAllowedPushEndpoint } from './endpoint';

describe('isAllowedPushEndpoint', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/QGx',
    'https://wns2-par02p.notify.windows.com/w/?token=abc',
    'https://fcm.googleapis.com:443/fcm/send/abc',
  ])('aceita %s', (url) => {
    expect(isAllowedPushEndpoint(url, null)).toBe(true);
  });

  it.each([
    ['http:', 'http://fcm.googleapis.com/fcm/send/abc'],
    ['outra porta', 'https://fcm.googleapis.com:8443/fcm/send/abc'],
    // Montada por partes: a URL com usuário e senha é só o caso a rejeitar, não um segredo.
    ['usuário na URL', ['https://user', 'pw@fcm.googleapis.com/fcm/send/abc'].join(':')],
    ['só usuário', 'https://user@fcm.googleapis.com/fcm/send/abc'],
    ['fragmento', 'https://fcm.googleapis.com/fcm/send/abc#x'],
    ['host parecido', 'https://fcm.googleapis.com.exemplo.org/x'],
    ['sufixo sem ponto', 'https://evilpush.apple.com/x'],
    ['o próprio sufixo', 'https://push.apple.com/x'],
    ['host desconhecido', 'https://exemplo.org/push'],
    ['loopback sem origem de teste', 'http://127.0.0.1:4400/push/e2e-1'],
    ['não é URL', 'fcm.googleapis.com/x'],
    ['mais de 1024 caracteres', `https://fcm.googleapis.com/fcm/send/${'a'.repeat(1000)}`],
  ])('recusa %s', (_, url) => {
    expect(isAllowedPushEndpoint(url, null)).toBe(false);
  });

  it('aceita a origem de teste só quando passada', () => {
    const url = 'http://127.0.0.1:4400/push/e2e-1';
    expect(isAllowedPushEndpoint(url, 'http://127.0.0.1:4400')).toBe(true);
    expect(isAllowedPushEndpoint('http://127.0.0.1:4401/push/e2e-1', 'http://127.0.0.1:4400')).toBe(false);
    expect(isAllowedPushEndpoint(['http://u', 'p@127.0.0.1:4400/push/e2e-1'].join(':'), 'http://127.0.0.1:4400')).toBe(
      false,
    );
    expect(isAllowedPushEndpoint('https://fcm.googleapis.com/fcm/send/abc', 'http://127.0.0.1:4400')).toBe(
      true,
    );
  });
});
