// `pnpm smoke:live` (modo Fase 0): só auditoria, manual. Lê a credencial do chaveiro, faz login
// no Moodle e no GURI (somente leitura) e imprime apenas `moodle.login` e `guri.login`.
import { fileURLToPath } from 'node:url';
import { GuriClient, MoodleClient, type HttpClient } from '@faculdoug/core';
import { loadConfig, userAgent } from '../src/config';
import { CredentialStore, type Credential } from '../src/credentials';
import { formatSmokeLine, type SmokeKey, type SmokeValue } from './smoke-output';

export const NO_CREDENTIAL_MESSAGE = 'Sem credencial no chaveiro. Faça login no app primeiro.';

export interface SmokeOptions {
  credential: Credential | null;
  moodleBaseUrl: string;
  guriBaseUrl: string;
  print?: (line: string) => void;
  http?: { moodle?: HttpClient; guri?: HttpClient };
}

/** Devolve o código de saída: 0 se as asserções da fase passarem, 1 se alguma falhar, 2 sem credencial. */
export async function runSmoke(opts: SmokeOptions): Promise<number> {
  const print = opts.print ?? ((line: string) => console.log(line));
  if (!opts.credential) {
    print(NO_CREDENTIAL_MESSAGE);
    return 2;
  }
  const { username, password } = opts.credential;
  const emit = (key: SmokeKey, value: SmokeValue) => print(formatSmokeLine(key, value));

  const moodle = new MoodleClient({ baseUrl: opts.moodleBaseUrl, userAgent: userAgent(), http: opts.http?.moodle });
  const guri = new GuriClient({ baseUrl: opts.guriBaseUrl, userAgent: userAgent(), http: opts.http?.guri });

  const moodleOk = await moodle.login(username, password).then(
    () => true,
    () => false,
  );
  emit('moodle.login', moodleOk ? 'ok' : 'fail');

  const guriOk = await guri.login(username, password).then(
    () => true,
    () => false,
  );
  emit('guri.login', guriOk ? 'ok' : 'fail');

  return moodleOk && guriOk ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const config = loadConfig();
  const store = new CredentialStore('keyring');
  const credential = store.keyring === 'available' ? store.load() : null;
  process.exit(await runSmoke({ credential, moodleBaseUrl: config.moodleBaseUrl, guriBaseUrl: config.guriBaseUrl }));
}
