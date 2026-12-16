// Chave VAPID do servidor (design §4.2 da change add-push-notifications): PEM EC P-256 gerado na VPS com `openssl`,
// lido uma vez na subida. Erro de leitura ou de formato derruba a subida com mensagem fixa, sem o caminho e sem o conteúdo.
import { createPrivateKey } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { vapidKeysFromJwk, type VapidJwk, type VapidKeys } from '@faculdoug/core';

export const VAPID_KEY_ERROR = 'chave VAPID inválida em FACULDOUG_VAPID_KEY_FILE';

/** JWK da chave privada P-256 do arquivo. */
export function loadVapidJwk(file: string): VapidJwk {
  try {
    const key = createPrivateKey(readFileSync(file));
    if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1')
      throw new Error('curva');
    return key.export({ format: 'jwk' });
  } catch {
    throw new Error(VAPID_KEY_ERROR);
  }
}

/** Chaves prontas para assinar: a privada importada no WebCrypto e a pública derivada dela. */
export async function loadVapidKey(file: string): Promise<VapidKeys> {
  try {
    return await vapidKeysFromJwk(loadVapidJwk(file));
  } catch {
    throw new Error(VAPID_KEY_ERROR);
  }
}
