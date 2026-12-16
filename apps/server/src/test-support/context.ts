// Helper dos testes de servidor (design §16.1 da change add-multi-user-sessions): um `ServerContext` sobre um `dataDir`
// temporário, com um aluno principal de termos aceitos, e o app raiz com um pote de um cookie.
import { randomBytes } from 'node:crypto';
import { HttpTransportError, PergamumAccountClient, TERMS_VERSION } from '@faculdoug/core';
import type { Logger } from 'pino';
import { createApp } from '../app';
import type { AppContext } from '../context';
import { STUDENT_COOKIE } from '../cookies';
import { STUDENT_SESSION_TTL } from '../dispatch';
import { createAppSession } from '../registry/app-sessions';
import { acceptTerms, findUserByMatricula, insertUser } from '../registry/users';
import { createLogger } from '../security';
import { closeServerContext, createServerContext, type ServerContext, type ServerContextOptions } from '../server-context';

export interface TestServerOptions extends Omit<ServerContextOptions, 'masterKey' | 'startSchedulers' | 'logger'> {
  logger?: Logger;
  masterKey?: Buffer; // padrão: randomBytes(32)
}

export interface TestApp {
  server: ServerContext;
  /** Contexto do aluno principal, aberto e com termos aceitos. */
  ctx: AppContext;
  /** `app.request` do app raiz com um pote de um cookie: envia o cookie atual e guarda o `Set-Cookie` de cada resposta. */
  app: { request(input: string, init?: RequestInit): Promise<Response> };
  cookie(): string | null;
  setCookie(value: string | null): void;
  /** Cria outro aluno com termos aceitos e devolve o contexto e um cookie válido, sem contatar a Unipampa. */
  addStudent(matricula: string): Promise<{ ctx: AppContext; cookie: string }>;
  masterKey: Buffer;
  close(): Promise<void>;
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

/**
 * Meu Pergamum sem rede: o padrão dos testes de servidor. A configuração de teste aponta o Pergamum para o endereço
 * real, e nenhum teste pode logar lá (add-push-notifications §16.4). Quem quer o Pergamum passa o cliente do mock.
 */
export function offlinePergamumAccount(): PergamumAccountClient {
  return new PergamumAccountClient({
    http: {
      send: () => Promise.reject(new HttpTransportError('network', 'Meu Pergamum desligado nos testes')),
      clearCookies: () => Promise.resolve(),
      exportCookies: () => Promise.resolve('[]'),
      importCookies: () => Promise.resolve(),
    },
    baseUrl: 'http://127.0.0.1:9/',
  });
}

/** Conta com termos aceitos (reaproveita a linha da matrícula, se houver), contexto aberto e um token de sessão novo. */
async function studentWithSession(server: ServerContext, matricula: string): Promise<{ ctx: AppContext; cookie: string }> {
  let user = await findUserByMatricula(server.registry, matricula);
  if (user === null) {
    await insertUser(server.registry, { id: randomBytes(16).toString('hex'), matricula, now: nowSeconds() });
    user = (await findUserByMatricula(server.registry, matricula))!;
  }
  await acceptTerms(server.registry, user.id, TERMS_VERSION, nowSeconds());
  const ctx = await server.students.get(user.id);
  const cookie = await createAppSession(server.registry, { userId: user.id }, nowSeconds(), STUDENT_SESSION_TTL);
  return { ctx, cookie };
}

/** Valor de `faculdoug_session` num `Set-Cookie`: `null` para expirar (`Max-Age=0`), `undefined` sem esse cookie. */
function sessionFromSetCookie(res: Response): string | null | undefined {
  for (const line of res.headers.getSetCookie()) {
    const [pair = '', ...attrs] = line.split(';').map((p) => p.trim());
    const eq = pair.indexOf('=');
    if (pair.slice(0, eq) !== STUDENT_COOKIE) continue;
    if (attrs.some((a) => a.toLowerCase() === 'max-age=0')) return null;
    return pair.slice(eq + 1);
  }
  return undefined;
}

export async function createTestApp(opts: TestServerOptions & { matricula?: string }): Promise<TestApp> {
  const { matricula = '0000000000', masterKey = randomBytes(32), logger = createLogger({ write: () => undefined }), ...rest } = opts;
  const server = await createServerContext({ createPergamumAccountClient: offlinePergamumAccount, ...rest, logger, masterKey, startSchedulers: false });
  const main = await studentWithSession(server, matricula);
  const root = createApp(server);
  let jar: string | null = main.cookie;

  const request = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const headers = new Headers(init.headers);
    // Um cookie explícito no teste vence o pote, e a resposta dele não muda o pote.
    const useJar = !headers.has('cookie');
    if (useJar && jar !== null) headers.set('cookie', `${STUDENT_COOKIE}=${jar}`);
    const res = await root.request(input, { ...init, headers });
    if (useJar) {
      const next = sessionFromSetCookie(res);
      if (next !== undefined) jar = next;
    }
    return res;
  };

  return {
    server,
    ctx: main.ctx,
    app: { request },
    cookie: () => jar,
    setCookie: (value) => {
      jar = value;
    },
    addStudent: (m) => studentWithSession(server, m),
    masterKey,
    close: () => closeServerContext(server),
  };
}
