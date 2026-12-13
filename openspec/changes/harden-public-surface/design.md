# Design: harden-public-surface

## 1. Contexto

Base: `origin/dev` em `6a6de33` (fase M, multi-curso e a spec aprovada `add-chat-mail-attachments` já mergeadas; o código dos anexos ainda não). Os números de linha valem para esse commit e servem para localizar o trecho; se uma linha andou, o executor localiza pelo conteúdo citado. Se o conteúdo citado não existir, ele para (`PARKED_SPEC_DRIFT`).

`apps/server/src/app.ts` hoje:

```ts
export function createApp(server: ServerContext): Hono {
  const app = new Hono();
  app.use('*', accessLog(server.logger));                 // :17
  app.use('*', securityMiddleware(server.config));        // :18
  app.route('/', healthRoutes);                           // :20
  app.route('/', sessionRoutes(server));                  // :21
  app.route('/', termsRoutes(server));                    // :22
  app.route('/', googleCallbackRoute(server));            // :23
  app.route('/', adminRoutes(server));                    // :24
  app.all('/api/*', studentDispatch(server));             // :25
  app.use('*', serveStatic({ root: server.config.webDist }));                                       // :28
  app.get('*', (c) => c.html(readFileSync(join(server.config.webDist, 'index.html'), 'utf8')));   // :29
  app.onError(/* log + c.json({ error: 'internal' }, 500) */);                                     // :31-34
  return app;
}
```

Nenhum cabeçalho de segurança existe. O E2E sobe o servidor com `FACULDOUG_PUBLIC_ORIGIN=https://faculdoug.exemplo.ts.net` (`apps/web/e2e/support/global-setup.ts:46,144`) e o navegador acessa `http://127.0.0.1:4317`.

## 2. Superfícies do servidor e o que cada uma recebe

| Superfície | Quem responde | Resposta | CSP | Teste que prova |
|---|---|---|---|---|
| `GET /` (landing) | `appPageHandler` | HTML 200 | página do app | `app.test.ts` (§8.2 C), `public-surface.spec.ts` (§8.4) |
| `GET /index.html` | `appPageHandler` | HTML 200 | página do app | `app.test.ts` (§8.2 C) |
| `GET /login`, `GET /admin`, `GET /app/*` e todo outro GET fora de `/api` sem arquivo | fallback `appPageHandler` (rotas da SPA, `apps/web/src/router.tsx:47,63,71`) | HTML 200 | página do app | `app.test.ts` (§8.2 C) |
| Arquivos de `webDist` (`/assets/*`, `/robots.txt`, `/og-image.png`, ícones, manifest) | `serveStatic` | 200 | `DEFAULT_CSP` | `public-surface.spec.ts` (§8.4 passos 2 e 3) |
| `GET /api/health` e rotas JSON globais | `healthRoutes`, `sessionRoutes`, `termsRoutes`, `adminRoutes` | JSON | `DEFAULT_CSP` | `app.test.ts` (§8.2 A, F, G) |
| Login, logout do aluno | `POST /api/session` 200 com `Set-Cookie`, `POST /api/session/logout` 204 (`routes/session.ts:91,221-232`) | JSON / vazio | `DEFAULT_CSP` | `app.test.ts` (§8.2 G) |
| Login do admin com TOTP | `POST /api/admin/session` (`routes/admin.ts:47-84`) | JSON 400/401/429 ou 204 | `DEFAULT_CSP` | `app.test.ts` (§8.2 F) |
| Callback do Google Web | `GET /api/google/callback` (`routes/google-callback.ts:12-27`) | 302 `Location: /app/configuracoes?google=…` | `DEFAULT_CSP` | `app.test.ts` (§8.2 D) |
| Rotas de aluno | `studentDispatch` (`dispatch.ts:36-51`) | JSON 200, 401, 403, 404 | `DEFAULT_CSP` | `app.test.ts` (§8.2 E: 401 e 404; G: 200 do login) |
| Recusa do `securityMiddleware` | `security.ts:32-39` | JSON 403 | `DEFAULT_CSP` | `app.test.ts` (§8.2 B) |
| Rota inexistente fora de `/api` (método diferente de `GET`) | nenhuma rota casa; 404 padrão do Hono | texto 404 | `DEFAULT_CSP` | `app.test.ts` (§8.2 K) |
| Erro não tratado | `onError` (`app.ts:31-34`) | JSON 500 | `DEFAULT_CSP` | `public-headers.test.ts` (§8.1, app mínimo com rota que lança) |

## 3. Decisões

### 3.1 `secureHeaders` do Hono para os cabeçalhos fixos

Usar `secureHeaders` de `hono/secure-headers` (hono 4.13.22, já instalado). Ele aplica os cabeçalhos depois de `next()` (`secure-headers.js:101-102`), então cobre o 403 do `securityMiddleware`, as respostas do `studentDispatch`, o 302 do callback, o `serveStatic` e o 500 do `onError` (o `compose` do Hono chama o `onError` dentro da camada que lançou e devolve o controle aos middlewares de fora).

Alternativa descartada: um middleware próprio com a lista inteira. Mais código, mesma saída.

### 3.2 CSP da página do app por hash, calculado pelo servidor

A CSP da página do app libera os scripts inline por `'sha256-…'`. O servidor calcula os hashes sobre o `index.html` que ele mesmo serve, na mesma requisição, depois de converter CRLF e CR em LF, que é o que o parser HTML faz antes de o navegador calcular o hash. Assim o hash bate mesmo com checkout em CRLF (clones no Windows) ou se o build mudar espaços.

Alternativas descartadas:

- Hash fixo no código ou no `vite.config.ts`: quebra em silêncio quando alguém edita o script.
- Nonce por requisição: fora do escopo (decisão do usuário) e não ganha nada sobre o hash, porque os scripts são fixos.
- Mover os scripts para arquivo externo: o script de tema precisa rodar antes da primeira pintura, e `theme.spec.ts` exige `head script[data-theme-first-paint]:not([src])`.

### 3.3 Toda resposta de `index.html` passa por um único handler

`/`, `/index.html` e o fallback da SPA usam o mesmo handler, que lê o arquivo, injeta as tags de origem e põe a CSP da página. Por isso `GET /` e `GET /index.html` são registrados antes do `serveStatic`, que serviria `index.html` sozinho nesses dois caminhos (`@hono/node-server` 2.1.11, `dist/serve-static.mjs:89-92`).

### 3.4 HSTS só no host público

`Strict-Transport-Security: max-age=31536000` só sai quando `config.publicOrigin !== null` e o `Host` da requisição é igual a `new URL(config.publicOrigin).host`. É a mesma regra do `Secure` do cookie (`apps/server/src/cookies.ts:14`). Sem `FACULDOUG_PUBLIC_ORIGIN` (`config.publicOrigin === null`, `config.ts:84`), o cabeçalho nunca sai, qualquer que seja o `Host`. Sem `includeSubDomains` e sem `preload`: o host de hoje é um subdomínio de `ts.net`, que não é nosso, e o host do campus ainda não existe. Nada no código compara o host com `ts.net`: o host vem só da variável, então a troca para o host do campus é só trocar `/etc/faculdoug/env`. O `strictTransportSecurity` do `secureHeaders` fica desligado.

### 3.5 Tags de origem injetadas pelo servidor

Open Graph exige URL absoluta em `og:image` e `og:url`, e o `index.html` é o mesmo em toda instalação. As tags com URL ficam fora do arquivo e o servidor as insere antes de `</head>` quando `config.publicOrigin !== null`. As tags sem URL ficam fixas no `index.html`.

### 3.6 `robots.txt` como arquivo estático

`apps/web/public/robots.txt` vai para a raiz do `dist` pelo Vite e é servido pelo `serveStatic` como `text/plain`. Não é controle de acesso: só evita indexar as telas de login, admin e do app.

### 3.7 Imagem de prévia gerada de um template versionado

`og-image.png` é um PNG 1200×630 commitado em `apps/web/public/`. O template `docs/designs/og-image/og-image.html` fica versionado para regenerar a imagem, renderizada uma vez com o agent-browser. Sem script de build.

### 3.8 Detecção de violação de CSP na suíte E2E inteira pelo console do agent-browser

`agent-browser console` devolve as mensagens do console da sessão, inclusive as violações de CSP do carregamento da página, as de iframes `srcdoc` e `blob:`, e acumula entre navegações até `console --clear` (experimento de 2026-12-11 no agent-browser 0.14.0). Um ouvinte de `securitypolicyviolation` instalado por `evalJs` não serve: ele só existe depois do carregamento e some a cada navegação completa, e não vê o que acontece dentro do iframe.

Por isso `watchCsp()` limpa o console e `cspViolations()` lê o console e filtra as violações. O `beforeEach` global de `apps/web/e2e/support/fixture.ts` chama `watchCsp()` no fim, e um `afterEach` global novo no mesmo arquivo exige `cspViolations()` igual a `[]`. Todo spec do E2E carrega `fixture.ts` (`vitest.e2e.config.ts:11`).

Uma única violação é esperada e fica fora do filtro: a CSP do `srcdoc` do leitor de e-mail bloqueia imagem remota antes de "Mostrar imagens" (`mail-html.ts:34-36`), e a mensagem 1 do mock tem `<img src="https://exemplo.org/pixel.png">` (`packages/mock-unipampa/src/gmail-data.ts:46-49`). Ela é reconhecida pelo texto exato da diretiva do `srcdoc`, `img-src data: cid:`, que a CSP da página nunca tem.

### 3.9 `axe()` da mesma origem

`axe()` injeta `<script src="${MOCK_URL}/__axe.js">` (`ab.ts:191`), de outra origem, que `script-src 'self'` bloqueia. O `global-setup.ts` passa a servir uma cópia do `dist` com `__axe.js` dentro, e o `axe()` carrega de `${APP_URL}/__axe.js`. A CSP de produção não muda por causa do teste.

## 4. Módulo `apps/server/src/public-headers.ts` (novo)

Exporta exatamente:

```ts
import type { Context, MiddlewareHandler } from 'hono';
import type { Config } from './config';

/** Hashes CSP dos <script> inline (sem atributo src) do HTML, na ordem em que aparecem. */
export function inlineScriptHashes(html: string): string[];

/** CSP da página do app para este HTML. */
export function appPageCsp(html: string): string;

/** HTML com as tags de origem antes de </head>; sem publicOrigin, devolve o HTML igual. */
export function injectOriginTags(html: string, publicOrigin: string | null): string;

/** CSP das respostas que não são a página do app. */
export const DEFAULT_CSP = "default-src 'none'; frame-ancestors 'none'";

/** Middlewares globais: secureHeaders + transporte (CSP padrão e HSTS). */
export function publicHeaders(config: Pick<Config, 'publicOrigin'>): MiddlewareHandler[];

/** Handler que serve index.html com as tags de origem e a CSP da página. */
export function appPageHandler(config: Pick<Config, 'webDist' | 'publicOrigin'>): (c: Context) => Response;
```

### 4.1 `inlineScriptHashes`

- Regex: `/<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi`.
- Para cada casamento, o conteúdo é o grupo 1, do caractere depois de `>` até o caractere antes de `</script>`, com quebras de linha e espaços, e uma única transformação: `content.replace(/\r\n?/g, '\n')`.
- Hash: `` `'sha256-${createHash('sha256').update(content, 'utf8').digest('base64')}'` `` (`node:crypto`).
- Script vazio também gera hash. HTML sem script inline devolve `[]`.

### 4.2 `appPageCsp`: valor final e justificativa de cada fonte

Devolve exatamente esta string, com `<hashes>` sendo `inlineScriptHashes(html).join(' ')` precedido de um espaço quando a lista não está vazia:

```
default-src 'self'; script-src 'self'<hashes>; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: cid: https:; media-src blob:; font-src 'self' data:; connect-src 'self'; frame-src blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; manifest-src 'self'; worker-src 'none'
```

Sem script inline: `script-src 'self';`. Com dois: `script-src 'self' 'sha256-A' 'sha256-B';`.

Um documento `srcdoc` e um documento `blob:` herdam a CSP da página que os cria, e a CSP própria do `srcdoc` (no `<meta>`) se soma a ela. Por isso a CSP da página precisa liberar tudo o que o leitor de e-mail e as prévias de anexo carregam.

| Diretiva | Fonte | Por quê | Evidência |
|---|---|---|---|
| `default-src` | `'self'` | Base para o que não tem diretiva própria (documento raiz). | `apps/web/index.html:1-29` |
| `script-src` | `'self'` | Bundle do Vite (`<script type="module" crossorigin src="/assets/…">`) e o `__axe.js` do E2E, ambos na mesma origem. | `apps/web/index.html:27`; §3.9 |
| `script-src` | um `'sha256-…'` por script inline | Script do tema antes da primeira pintura e `data-theme-first-paint`. Sem `'unsafe-inline'` e sem `'unsafe-eval'`. | `apps/web/index.html:10-23` |
| `style-src` | `'self'` | CSS do bundle, que o Vite liga como `<link rel="stylesheet">` da mesma origem a partir dos imports de `main.tsx`. | `apps/web/src/main.tsx:1-3` |
| `style-src` | `'unsafe-inline'` | `<style>` do sonner, `<style>` do `react-style-singleton` (diálogos do Radix), atributos `style=` do React e `<style>` do `srcdoc` do e-mail. Fora do escopo removê-lo. | `AppShell.tsx:990` (`<Toaster />`); `apps/web/src/lib/mail-html.ts:67` |
| `img-src` | `'self'` | Ícones e imagens do bundle. | `apps/web/index.html:7-8` |
| `img-src` | `data:` | Filtros SVG `data:`; avatares do Chat em `data:`; imagens `cid:` trocadas por `data:` no `srcdoc`. | `apps/web/src/components/app/LiquidGlassFilters.tsx:11`; `ChatTab.tsx:27`; `packages/core/src/google/chat.ts:237`; `add-chat-mail-attachments/design.md:705` |
| `img-src` | `blob:` | Prévia de imagem de anexo por object URL. | `add-chat-mail-attachments/design.md:672,760` |
| `img-src` | `cid:` | O `srcdoc` do e-mail sai primeiro com `cid:` intacta e mantém a `cid:` quando a imagem falha. Sem `cid:` na página, isso gera violação herdada (verificado). O navegador não carrega nada de `cid:`. | `add-chat-mail-attachments/design.md:705`; `mail-html.ts:35` |
| `img-src` | `https:` | Imagens remotas do e-mail depois de "Mostrar imagens". | `mail-html.ts:33-35` |
| `media-src` | `blob:` | Prévia de áudio e vídeo de anexo (`<audio>`/`<video>` com object URL). Nenhuma mídia da mesma origem é usada (`Iphone`/`Safari` de `magicui` não são montados). | `add-chat-mail-attachments/design.md:673-674` |
| `font-src` | `'self'` | Fontes `@fontsource` do bundle. | `apps/web/src/main.tsx:1-3`; `routes/landing/landing.css:6-9` |
| `font-src` | `data:` | O `srcdoc` do e-mail permite fontes `data:`. | `mail-html.ts:35` |
| `connect-src` | `'self'` | Todo `fetch` e XHR do navegador é caminho relativo `/api/…`, inclusive envio ao Moodle e transferência de anexos. Nenhum `fetch` para origem externa (prova: §8.6). | `apps/web/src/lib/api.ts:58,157,219`; `add-chat-mail-attachments/design.md:520-540` |
| `frame-src` | `blob:` | Prévia de PDF em `<iframe src={blobUrl}>`. O iframe `srcdoc` do e-mail não é checado por `frame-src` (verificado). | `add-chat-mail-attachments/design.md:675`; `MailReader.tsx:144-152` |
| `object-src` | `'none'` | Nenhum `<object>`/`<embed>`: o PDF dos anexos é `<iframe src={blobUrl}>` e o único iframe atual é o do leitor. O PDF em iframe `blob:` renderiza no Chrome com `object-src 'none'` (verificado com interface); Safari e Firefox são conferidos à mão (task 7.2). | `add-chat-mail-attachments/design.md:675`; `apps/web/src/routes/app/MailReader.tsx:144` |
| `base-uri` | `'self'` | O `<base target="_blank">` do `srcdoc` não tem `href`. | `mail-html.ts:67` |
| `form-action` | `'self'` | Nenhum formulário nativo é enviado; login, admin, TOTP e envio ao Moodle são `fetch`/XHR. A ida ao Google é `window.location.assign`, que a CSP não restringe. | `GoogleSection.tsx:84-87`; `lib/admin-api.ts:27` |
| `frame-ancestors` | `'none'` | Ninguém enquadra o app; o único iframe do código é o do próprio app (`MailReader.tsx:144`). | `git grep -n "<iframe" -- apps/web/src` |
| `manifest-src` | `'self'` | `/manifest.webmanifest`. | `apps/web/index.html:9` |
| `worker-src` | `'none'` | Nenhum Worker ou service worker; o gravador usa `MediaRecorder` sem Worker. O leitor de PDF do Chrome é extensão do navegador e não depende da CSP da página. | `add-chat-mail-attachments/design.md:608-651` |

Não entra `upgrade-insecure-requests`: no acesso local por `http://127.0.0.1` ele reescreveria os pedidos para https e quebraria o app.

### 4.3 `injectOriginTags`

Com `publicOrigin === null`, devolve `html` sem mudança. Senão, substitui a primeira ocorrência de `</head>` por:

```
    <meta property="og:url" content="<publicOrigin>/" />
    <meta property="og:image" content="<publicOrigin>/og-image.png" />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="FaculDoug: GURI e Moodle num só lugar" />
    <meta name="twitter:image" content="<publicOrigin>/og-image.png" />
  </head>
```

`<publicOrigin>` é `config.publicOrigin`, já validado como `https://host` e normalizado sem barra final (`config.ts:71-89`), então não precisa de escape.

### 4.4 `publicHeaders`: valores finais

Devolve `[secureHeaders(SECURE_HEADERS_OPTIONS), transportHeaders(config)]`, com:

```ts
const SECURE_HEADERS_OPTIONS = {
  xFrameOptions: 'DENY',
  referrerPolicy: 'same-origin',
  strictTransportSecurity: false,
  permissionsPolicy: { camera: false, microphone: ['self'], geolocation: false },
};
```

Sem `as const`: o tipo `PermissionsPolicyOptions` do hono pede array mutável (`secure-headers.d.ts:49-50`). Os demais campos ficam no padrão do hono 4.13.22 (`secure-headers.js:3-33`). Saída verificada em 2026-12-11 num app Hono mínimo com estas opções, em 200, 404 e no 500 do `onError`. Toda resposta sai com:

| Cabeçalho | Valor | Justificativa |
|---|---|---|
| `X-Frame-Options` | `DENY` | O app nunca é enquadrado (o padrão do hono é `SAMEORIGIN`). |
| `X-Content-Type-Options` | `nosniff` | — |
| `Referrer-Policy` | `same-origin` | Links para Moodle, GURI e Google saem sem referrer, e o OAuth usa `redirect_uri`. Não é `no-referrer`: pela Fetch Standard ("append a request `Origin` header"), um POST same-origin com `no-referrer` pode sair com `Origin: null`, e o `securityMiddleware` recusa mutação sem `Origin` permitido (`security.ts:39`), o que quebraria login, notas e envio ao Moodle no navegador que seguir a regra. Com `same-origin`, o `Origin` real sai em toda requisição da própria origem. Verificado no Chrome em 2026-12-11: `fetch` e XHR `POST` e `DELETE` same-origin saem com o `Origin` real sob `same-origin`. |
| `Cross-Origin-Opener-Policy` | `same-origin` | A ida ao Google é navegação de topo; `window.open` usa `noopener` (`useOpenNotification.ts:16`). |
| `Cross-Origin-Resource-Policy` | `same-origin` | Nenhum recurso do app é embutido por outra origem. |
| `Origin-Agent-Cluster` | `?1` | Padrão do hono. |
| `Permissions-Policy` | `camera=(), microphone=(self), geolocation=()` | O gravador dos anexos usa `getUserMedia({ audio: true })` (`add-chat-mail-attachments/design.md:651`; `specs/google-chat-attachments/spec.md:157-175`); `microphone=()` o quebraria. Câmera e localização: nenhum uso (grep de `video: true`, `camera` e `geolocation` na change de anexos e em `apps/web/src`: zero). |
| `X-DNS-Prefetch-Control` | `off` | Padrão do hono. |
| `X-Download-Options` | `noopen` | Padrão do hono. |
| `X-Permitted-Cross-Domain-Policies` | `none` | Padrão do hono. |
| `X-XSS-Protection` | `0` | Padrão do hono. |
| `Content-Security-Policy` | página do app: §4.2; demais: `default-src 'none'; frame-ancestors 'none'` | — |
| `Strict-Transport-Security` | `max-age=31536000`, só com `Host` igual ao host de `FACULDOUG_PUBLIC_ORIGIN` | §3.4 |

`transportHeaders(config)` é um `MiddlewareHandler` que, depois de `await next()`:

1. se `c.res.headers` não tem `content-security-policy`, põe `DEFAULT_CSP`;
2. se `config.publicOrigin !== null` e `c.req.header('host') === new URL(config.publicOrigin).host`, põe `strict-transport-security: max-age=31536000`.

### 4.5 `appPageHandler`

```ts
(c) => {
  const html = injectOriginTags(readFileSync(join(config.webDist, 'index.html'), 'utf8'), config.publicOrigin);
  return c.html(html, 200, { 'content-security-policy': appPageCsp(html) });
}
```

O arquivo continua sendo lido a cada requisição, como em `app.ts:29`.

## 5. Mudanças em `apps/server/src/app.ts`

1. Antes de `app.use('*', accessLog(server.logger));` entra `app.use('*', ...publicHeaders(server.config));`.
2. As linhas `:28-29` passam a ser:

```ts
const appPage = appPageHandler(server.config);
app.get('/', appPage);
app.get('/index.html', appPage);
app.use('*', serveStatic({ root: server.config.webDist }));
app.get('*', appPage);
```

3. Saem os imports `readFileSync` e `join`, que ficam sem uso; entra `import { appPageHandler, publicHeaders } from './public-headers';`.

Nenhuma outra linha de `createApp` muda: a ordem das rotas globais, o `app.all('/api/*', …)` e o `onError` ficam iguais. `security.ts` não muda.

## 6. Página e arquivos públicos

### 6.1 `apps/web/index.html`

Logo depois de `<title>FaculDoug</title>` entram estas 7 linhas, nesta ordem, com 4 espaços de recuo:

```html
    <meta name="description" content="GURI e Moodle reunidos em um só sistema. Acompanhe prazos, frequência, horas complementares e o calendário de entregas sem trocar de aba." />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="FaculDoug" />
    <meta property="og:locale" content="pt_BR" />
    <meta property="og:title" content="FaculDoug" />
    <meta property="og:description" content="GURI e Moodle reunidos em um só sistema. Acompanhe prazos, frequência, horas complementares e o calendário de entregas sem trocar de aba." />
    <meta name="twitter:card" content="summary_large_image" />
```

As quatro tags `og:image:*` não ficam no arquivo: o servidor as injeta logo depois de `og:image` (§4.3), porque o Open Graph lê as propriedades estruturadas depois da raiz `og:image`.

O texto da descrição é o subtítulo da landing (`LandingPage.tsx:241-244`). Os dois scripts inline não mudam.

### 6.2 `apps/web/public/robots.txt` (novo)

Conteúdo exato, gravado com `\n` (LF) no fim de cada linha. O `Allow` existe porque `Disallow: /app` bloqueia por prefixo também `/apple-touch-icon.png`, o ícone que as prévias de link usam. Os testes de §8.3 e §8.4 comparam depois de `replace(/\r\n/g, '\n')`, para não depender do `core.autocrlf` do clone:

```
User-agent: *
Allow: /apple-touch-icon.png
Disallow: /app
Disallow: /api
Disallow: /admin
Disallow: /login
```

### 6.3 `docs/designs/og-image/og-image.html` (novo) e `apps/web/public/og-image.png` (novo)

O template é um HTML autocontido, sem rede, com `<body>` de 1200×630 px, `margin: 0` e `overflow: hidden`:

- fundo `#0131CD` no corpo inteiro;
- `FACULDOUG` em `#FFFFFF`, peso 700, 168 px, `letter-spacing: -0.02em`, centrada na horizontal, com a linha de base a 330 px do topo;
- abaixo, `GURI e Moodle num só lugar` em `#B9FC01`, peso 600, 52 px, centrada, com a linha de base 80 px abaixo da anterior;
- no rodapé, com a linha de base a 48 px da borda de baixo, `Não é um sistema oficial da Unipampa.` em `#FFFFFF` com opacidade 0.8, peso 400, 24 px, centrada;
- `font-family: 'Geist Variable', ui-sans-serif, system-ui, sans-serif`, carregada por `@font-face { font-family: 'Geist Variable'; src: url('../../../apps/web/node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2') format('woff2'); font-weight: 100 900; }`.

Contraste: branco sobre `#0131CD` dá 9.04:1 (`tokens.test.ts`); `#B9FC01` sobre `#0131CD` fica acima de 7:1.

Para gerar o PNG, com o `pnpm install` feito no clone, rode no WSL (distro Ubuntu). O clone é `C:\faculdoug-harden`:

```bash
R="$(wslpath -a 'C:\faculdoug-harden')"
agent-browser --session og-image set viewport 1200 630
agent-browser --session og-image open "file://$R/docs/designs/og-image/og-image.html"
agent-browser --session og-image eval "document.fonts.ready.then(() => [...document.fonts].some(f => f.family.includes('Geist') && f.status === 'loaded'))"
agent-browser --session og-image screenshot "$R/apps/web/public/og-image.png"
agent-browser --session og-image close
```

O `eval` precisa imprimir `true` (a Geist carregou por `file://`, verificado em 2026-12-11). Se imprimir `false`, parar e reportar: não gerar a imagem com a fonte de reserva. O screenshot sai com 1200×630 (verificado).

## 7. Documentação

### 7.1 `docs/guia-de-configuracao.md`

Dentro de `## Rodar numa VPS (opcional)`, entra a seção abaixo imediatamente antes de `### Atualização automática`, que continua a última `###` da seção (`scripts/guia.test.ts:64-67`). O texto é exato, incluindo os blocos de código:

````markdown
### Proteger a VM

Faça isto uma vez, logo depois do passo a passo. Os passos valem para qualquer VM Ubuntu que rode o faculdoug: a VPS
publicada pelo `tailscale serve` e uma VM com endereço público próprio. Deixe uma sessão SSH aberta na VM do começo ao
fim e só feche depois de terminar o passo 2.

1. **SSH só com chave.**

   Na VM, `id -u` precisa imprimir um número diferente de `0`. Se imprimir `0`, pare: crie antes um usuário com `sudo`
   e a sua chave SSH, e entre com ele.

   No seu computador, numa segunda janela, confirme que você entra só com a chave:

   ```bash
   ssh -o PasswordAuthentication=no -o KbdInteractiveAuthentication=no <usuário>@<endereço da VM> 'echo chave-ok'
   ```

   A saída precisa ser `chave-ok`. Se pedir senha ou falhar, pare aqui. Depois, na VM:

   ```bash
   printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin no\n' | sudo tee /etc/ssh/sshd_config.d/10-faculdoug.conf > /dev/null
   sudo sshd -t && sudo systemctl restart ssh
   sudo sshd -T | grep -Ei '^(passwordauthentication|kbdinteractiveauthentication|permitrootlogin) '
   ```

   O último comando precisa imprimir estas três linhas, em qualquer ordem: `permitrootlogin no`,
   `passwordauthentication no` e `kbdinteractiveauthentication no`. Sem fechar a sessão aberta, repita no seu computador
   o comando do `chave-ok`: a saída precisa continuar `chave-ok`. Por fim, no seu computador,
   `ssh -o PubkeyAuthentication=no -o PreferredAuthentications=password,keyboard-interactive <usuário>@<endereço da VM> true`
   precisa terminar com `Permission denied (publickey).`

   Se o `chave-ok` falhar depois do restart, desfaça na sessão que ficou aberta:
   `sudo rm /etc/ssh/sshd_config.d/10-faculdoug.conf && sudo systemctl restart ssh`.

2. **Firewall da VM.** No firewall do provedor vale a mesma regra: só o SSH, e a porta 443 só na VM que publica o app
   direto, sem Tailscale. Na VM, libere o SSH antes de ligar o `ufw`:

   ```bash
   sudo ufw allow OpenSSH
   ```

   Na VPS do passo a passo, o `tailscaled` roda em modo userspace (passo 3) e o `tailscale serve` entrega as
   requisições ao app por `127.0.0.1`: nenhuma outra regra é necessária. Se a VM publica o app direto na porta 443,
   rode também `sudo ufw allow 443/tcp`. Depois:

   ```bash
   sudo ufw default deny incoming
   sudo ufw default allow outgoing
   sudo ufw enable
   ```

   O `ufw enable` avisa que pode afetar conexões SSH: responda `y`. Confira com `sudo ufw status verbose`: a saída
   precisa ter `Status: active`, uma linha que começa com `Default: deny (incoming), allow (outgoing)` e uma linha
   `22/tcp (OpenSSH)` com `ALLOW IN`. No seu computador, o comando do `chave-ok` precisa continuar imprimindo `chave-ok`,
   e o endereço do app precisa abrir no navegador. Se algum dos dois falhar, desfaça na sessão aberta com
   `sudo ufw disable`.

3. **Atualizações de segurança automáticas.** Confira com `apt-config dump APT::Periodic::Unattended-Upgrade`: a saída
   precisa ser `APT::Periodic::Unattended-Upgrade "1";`. Se não for:

   ```bash
   sudo apt-get install -y unattended-upgrades
   echo 'unattended-upgrades unattended-upgrades/enable_auto_updates boolean true' | sudo debconf-set-selections
   sudo dpkg-reconfigure -f noninteractive unattended-upgrades
   ```

   e confira de novo. `systemctl is-enabled apt-daily-upgrade.timer` precisa imprimir `enabled`.

4. **Só HTTPS.** O app escuta só em `127.0.0.1`: `sudo ss -ltnH 'sport = :4317'` precisa imprimir ao menos uma linha, e
   todas com `127.0.0.1:4317` como endereço local. Não abra a porta 4317 nem a 80 no firewall e não use `tailscale funnel`: na
   VPS, a saída de `sudo tailscale serve status` não pode conter `Funnel on`. Confira o HSTS do host público gravado
   em `/etc/faculdoug/env`, direto no app (na VPS, com o Tailscale em modo userspace, a própria VM não alcança o
   endereço `.ts.net`):

   ```bash
   ORIGIN="$(sudo sed -n 's/^FACULDOUG_PUBLIC_ORIGIN=//p' /etc/faculdoug/env)"
   H="${ORIGIN#https://}"; H="${H%/}"
   curl -sI -H "Host: $H" http://127.0.0.1:4317/app | grep -i '^strict-transport-security'
   ```

   A saída precisa ser `strict-transport-security: max-age=31536000`. Depois, de um aparelho que abre o app, abra o
   endereço público no navegador: ele precisa abrir só por `https://`.

5. **Chave mestra fora da VM.** Guarde a cópia de `/etc/faculdoug/master.key` num gerenciador de senhas, como diz a
   seção "Chave mestra". Nunca no repositório, em e-mail ou em print. Para conferir a cópia sem mostrar a chave na tela,
   rode na VM `sudo sha256sum /etc/faculdoug/master.key` e depois
   `read -rs K && printf '%s\n' "$K" | sha256sum && unset K`, colando a cópia guardada quando o terminal parar. Os dois
   hashes precisam ser iguais.
````

### 7.2 `scripts/guia.test.ts`

Novo `describe('Guia: proteger a VM', …)`, com o mesmo recorte da seção da VPS dos testes existentes (`readme.slice(start, readme.indexOf('\n## ', start + 1))`, `guia.test.ts:28-29`):

- a seção contém `\n### Proteger a VM\n`, e o índice dele é menor que o de `\n### Atualização automática\n`;
- `flat()` (`guia.test.ts:12`) do trecho entre `### Proteger a VM` e `### Atualização automática` contém, cada um: `PasswordAuthentication no`, `PermitRootLogin no`, `echo chave-ok`, `Permission denied (publickey).`, `sudo rm /etc/ssh/sshd_config.d/10-faculdoug.conf && sudo systemctl restart ssh`, `sudo ufw allow OpenSSH`, `sudo ufw disable`, `apt-config dump APT::Periodic::Unattended-Upgrade`, `APT::Periodic::Unattended-Upgrade "1";`, `/etc/faculdoug/env`, `strict-transport-security: max-age=31536000` e `` não use `tailscale funnel` ``;
- no mesmo trecho, `sudo ufw allow OpenSSH` aparece antes de `sudo ufw enable`.

Os testes existentes continuam passando sem mudança, incluindo hosts `.ts.net` só `faculdoug.exemplo.ts.net` e IPs só `127.0.0.1` (`guia.test.ts:52-55`): o texto de §7.1 não tem host nem IP.

### 7.3 `docs/arquitetura.md` §5.3

Depois do item "Falha em qualquer checagem devolve `403 { error: 'forbidden' }`." (`docs/arquitetura.md:199`) entram estes itens:

```markdown
- Toda resposta sai com os cabeçalhos de `public-headers.ts`: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, COOP e CORP `same-origin` e `Permissions-Policy: camera=(), microphone=(self), geolocation=()` (o microfone é do gravador de áudio).
- A página do app (`/`, `/index.html` e o fallback da SPA) tem CSP própria. Os scripts inline do tema entram por hash SHA-256, calculado sobre o `index.html` servido; `blob:` (prévias de anexo e PDF) e `cid:` (imagens embutidas do e-mail) estão liberados só onde a página precisa. As outras respostas usam `default-src 'none'; frame-ancestors 'none'`.
- `Strict-Transport-Security: max-age=31536000` só sai quando o `Host` é o de `FACULDOUG_PUBLIC_ORIGIN`; sem a variável, nunca sai.
- Com `FACULDOUG_PUBLIC_ORIGIN`, o servidor injeta `og:url`, `og:image` e `twitter:image` absolutos e as tags `og:image:*` no `index.html`.
```

## 8. Testes

### 8.1 `apps/server/src/public-headers.test.ts` (novo)

Constante literal no teste:

```ts
const FIXED = {
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'origin-agent-cluster': '?1',
  'permissions-policy': 'camera=(), microphone=(self), geolocation=()',
  'x-dns-prefetch-control': 'off',
  'x-download-options': 'noopen',
  'x-permitted-cross-domain-policies': 'none',
  'x-xss-protection': '0',
};
```

- `inlineScriptHashes`:
  - HTML com `<script>a()</script>`, `<script data-x>\n  b();\n</script>` e `<script type="module" src="/x.js"></script>` devolve dois hashes, iguais a `"'sha256-" + createHash('sha256').update(conteúdo, 'utf8').digest('base64') + "'"` para `a()` e `\n  b();\n`, nessa ordem;
  - conteúdo com `ã` usa os bytes UTF-8;
  - `<script>\r\n  c();\r\n</script>` gera o mesmo hash que `<script>\n  c();\n</script>`;
  - HTML sem script inline devolve `[]`.
- `appPageCsp`: para o HTML `<head><script>a()</script><script data-x>\n  b();\n</script></head>`, igual à string de §4.2 com os dois hashes. Os dois valores base64 são calculados uma vez com `node -e "const c=require('crypto');for (const s of ['a()','\n  b();\n']) console.log(c.createHash('sha256').update(s,'utf8').digest('base64'))"` e colados por extenso na string esperada do teste. Sem script inline, igual à string de §4.2 com `script-src 'self';`.
- `injectOriginTags`: com `https://faculdoug.exemplo.ts.net`, o resultado contém as sete linhas de §4.3 antes de `</head>`, nessa ordem e cada uma uma vez; com `null`, devolve o mesmo texto.
- `publicHeaders` num app Hono mínimo (`new Hono()`, `app.use('*', ...publicHeaders(cfg))`, rota `/ok` com `c.text('ok')`, rota `/pagina` com `c.html('<p>', 200, { 'content-security-policy': "default-src 'self'" })`, rota `/erro` que lança `new Error('x')`, e `app.onError((_e, c) => c.json({ error: 'internal' }, 500))`):
  - `/ok` e `/erro` (status 500) têm cada par de `FIXED` com o valor exato e `content-security-policy` igual a `DEFAULT_CSP`;
  - `/pagina` mantém `default-src 'self'`;
  - com `publicOrigin: 'https://faculdoug.exemplo.ts.net'`: `Host: faculdoug.exemplo.ts.net` tem `strict-transport-security` igual a `max-age=31536000`; `Host: 127.0.0.1:4317` não tem;
  - com `publicOrigin: 'https://faculdoug.exemplo.org'` (host fora de `ts.net`): `Host: faculdoug.exemplo.org` tem `max-age=31536000`; `Host: faculdoug.exemplo.ts.net` não tem;
  - com `publicOrigin: null`: nem `Host: faculdoug.exemplo.ts.net` nem `Host: 127.0.0.1:4317` têm `strict-transport-security`.

### 8.2 `apps/server/src/app.test.ts`

Novo `describe('cabeçalhos públicos (change harden-public-surface)', …)` no fim do arquivo, com o `req`, `API`, `MUT`, `login` e `restart` existentes (`app.test.ts:35-36,75-87`), `DEFAULT_CSP` e `appPageCsp` importados de `./public-headers`, e uma constante `FIXED` igual à de §8.1 escrita por extenso. "Tem os cabeçalhos" quer dizer: cada par de `FIXED` com o valor exato.

- A. `GET /api/health` com `API`: 200, tem os cabeçalhos, `content-security-policy` igual a `DEFAULT_CSP`, sem `strict-transport-security`.
- B. `GET /api/health` com `{ 'X-Faculdoug': '1', Host: 'evil:4317' }`: 403, tem os cabeçalhos e `DEFAULT_CSP`.
- C. `GET /`, `/index.html`, `/login`, `/admin` e `/app/qualquer` com `API`: 200, tem os cabeçalhos, `content-security-policy` igual a `appPageCsp(<corpo da resposta>)`.
- D. `GET /api/google/callback?code=x&state=y` com `{ Host: '127.0.0.1:4317', cookie: 'faculdoug_session=invalido' }`: 302, `location` igual a `/app/configuracoes?google=erro`, tem os cabeçalhos e `DEFAULT_CSP`.
- E. `GET /api/notes` com `{ ...API, cookie: 'faculdoug_session=invalido' }`: 401, tem os cabeçalhos e `DEFAULT_CSP`. `GET /api/inexistente` com `API` (aluno do pote de cookie, autenticado): 404 do app do aluno, tem os cabeçalhos e `DEFAULT_CSP`.
- F. `POST /api/admin/session` com `MUT` e corpo `{}`: 400, tem os cabeçalhos e `DEFAULT_CSP`.
- G. `login()`: 200, tem os cabeçalhos, `DEFAULT_CSP` e um `set-cookie` que começa com `faculdoug_session=`. Depois, `POST /api/session/logout` com `MUT`: 204, tem os cabeçalhos e `DEFAULT_CSP`.
- H. `GET /index.html` não vem do `serveStatic`: o corpo é o mesmo de `GET /` (com `restart({ publicOrigin: 'https://faculdoug.exemplo.ts.net' })`, os dois contêm `og:image`).
- I. Com `restart({ publicOrigin: 'https://faculdoug.exemplo.ts.net' })`:
  - `GET /api/health` com `{ 'X-Faculdoug': '1', Host: 'faculdoug.exemplo.ts.net' }`: `strict-transport-security` igual a `max-age=31536000`;
  - a mesma requisição com `Host: 127.0.0.1:4317`: sem `strict-transport-security`;
  - `GET /` com `Host: faculdoug.exemplo.ts.net`: `strict-transport-security` igual a `max-age=31536000` e corpo contém `<meta property="og:image" content="https://faculdoug.exemplo.ts.net/og-image.png" />`.
- J. Sem `publicOrigin` (o `build()` padrão): `GET /api/health` com `{ 'X-Faculdoug': '1', Host: 'faculdoug.exemplo.ts.net' }` dá 403 sem `strict-transport-security`; com `API`, 200 sem `strict-transport-security`.
- K. `POST /nao-existe` com `MUT`: 404 (nenhuma rota casa: fora de `/api`, sem arquivo no `webDist` e o fallback da SPA é só `GET`), tem os cabeçalhos e `content-security-policy` igual a `DEFAULT_CSP`.

O teste "serve a fixture blank em / e /app/qualquer" (`app.test.ts:225-236`) continua igual, porque roda com `publicOrigin: null` e a fixture `blank` não tem script inline. A varredura "nenhum header CORS" (`app.test.ts:139-151`) continua igual: nenhum cabeçalho novo começa com `access-control-`.

### 8.3 `apps/web/src/app-icon.test.ts`

Novo `describe('prévia de link e robots', …)`:

- `index.html` contém cada uma das 7 linhas de §6.1, sem o recuo;
- `index.html` não contém `og:image`, `og:url` nem `twitter:image`, que só o servidor põe;
- `readFileSync(public/robots.txt, 'utf8').replace(/\r\n/g, '\n')` é igual ao conteúdo de §6.2, escrito no teste como a string literal `'User-agent: *\nAllow: /apple-touch-icon.png\nDisallow: /app\nDisallow: /api\nDisallow: /admin\nDisallow: /login\n'`;
- `public/og-image.png` existe, começa com a assinatura PNG (`89 50 4E 47 0D 0A 1A 0A`) e tem, no IHDR, largura 1200 (bytes 16-19, big-endian) e altura 630 (bytes 20-23).

### 8.4 `apps/web/e2e/public-surface.spec.ts` (novo)

Contra o app do E2E (dist real, `FACULDOUG_PUBLIC_ORIGIN=https://faculdoug.exemplo.ts.net`, acesso por `127.0.0.1`). Imports: `APP_URL`, `open`, `reload`, `wait`, `click`, `evalJs`, `viewport`, `watchCsp`, `cspViolations` de `./support/ab`; `appPageCsp`, `inlineScriptHashes`, `DEFAULT_CSP` de `../../server/src/public-headers`. Um `sleep` local: `const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));`.

O viewport do navegador continua o mesmo entre passos e entre `it`: todo passo que espera elemento que só existe no desktop (`[data-shell-sidebar]` é `hidden lg:flex`, `apps/web/src/components/app/AppShell.tsx:281`) chama `viewport(1440, 900)` antes do `open`, como os passos 5 e 7.

O spec tem quatro `it`, nesta ordem: o primeiro com os passos 1 a 4, o segundo com o passo 5, o terceiro com o passo 6 e o quarto com o passo 7. Só o quarto lê `cspViolations()`; no segundo e no terceiro, quem confere a ausência de violação é o `afterEach` global.

1. `fetch(`${APP_URL}/`)`, direto do Node: 200; `inlineScriptHashes(corpo)` tem 2 itens; `content-security-policy` igual a `appPageCsp(corpo)`; `x-frame-options` é `DENY`; `permissions-policy` é `camera=(), microphone=(self), geolocation=()`; sem `strict-transport-security`; o corpo contém `<meta property="og:image" content="https://faculdoug.exemplo.ts.net/og-image.png" />`.
2. `fetch(`${APP_URL}/robots.txt`)`: 200, `content-type` começa com `text/plain`, `(await res.text()).replace(/\r\n/g, '\n')` igual à string literal `'User-agent: *\nAllow: /apple-touch-icon.png\nDisallow: /app\nDisallow: /api\nDisallow: /admin\nDisallow: /login\n'` (§6.2), `content-security-policy` igual a `DEFAULT_CSP`.
3. `fetch(`${APP_URL}/og-image.png`)`: 200, `content-type` `image/png`.
4. `fetch(`${APP_URL}/api/health`, { headers: { 'X-Faculdoug': '1' } })`: `content-security-policy` igual a `DEFAULT_CSP`.
5. No navegador, com a sessão de aluno da fixture: `viewport(1440, 900)`, `open('/app')`, `wait('[data-shell-sidebar]')`: `evalJs('typeof window.__themeAtFirstPaint')` é `'string'` (o script inline rodou). Depois `viewport(390, 844)`, `reload()`, `wait('[data-shell-bottom-nav]')`, `click('[data-shell-bottom-nav] button[data-bottom-item]')`, `wait('[role="dialog"] [data-more-item="horas"]')`, `sleep(500)` (diálogo do Radix com `<style>` inserido). A ausência de violação é conferida pelo `afterEach` global (§8.5).
6. `open('/sobre')`, `wait('[data-landing]')`, `evalJs('document.fonts.ready.then(() => true)')`, `sleep(1000)` (landing com fontes, WebGL e animações sob a CSP; o `afterEach` global confere). `/sobre` e não `/`, porque com a sessão da fixture o `RootGate` manda `/` para `/app` (`apps/web/src/components/app/RequireSession.tsx:15-18`; `apps/web/e2e/landing.spec.ts:26-37`); a página e a CSP são as mesmas.
7. O detector funciona: `viewport(1440, 900)`, `open('/app')`, `wait('[data-shell-sidebar]')`, `evalJs("(() => { const i = new Image(); i.src = 'http://exemplo.invalid/pixel.png'; document.body.append(i); return true; })()")`, `sleep(500)`: `cspViolations()` tem exatamente 1 item, que contém `img-src`. Depois `watchCsp()`, para o `afterEach` global passar.

### 8.5 Infraestrutura do E2E

**`apps/web/e2e/support/ab.ts`**, depois de `viewport` (`ab.ts:108`):

```ts
/** Violação esperada: a CSP do srcdoc do leitor de e-mail bloqueia imagem remota antes de "Mostrar imagens". */
export const MAIL_SRCDOC_IMAGE_BLOCK = 'violates the following Content Security Policy directive: "img-src data: cid:".';
/** Limpa o console da sessão; as violações de CSP contam a partir daqui. */
export const watchCsp = () => ab(['console', '--clear']);
/** Violações de CSP no console da sessão desde o último watchCsp(), sem a violação esperada do leitor de e-mail. */
export async function cspViolations(): Promise<string[]> {
  const { messages } = await data<{ messages: { text: string; type: string }[] }>(['console']);
  return messages.map((m) => m.text).filter((t) => t.includes('Content Security Policy') && !t.includes(MAIL_SRCDOC_IMAGE_BLOCK));
}
```

(`ab(['console', '--clear'])` devolve `{ cleared: true }` e `ab(['console'])` devolve `{ messages: [...] }`, verificado no agent-browser 0.14.0.)

Em `axe()` (`ab.ts:191`): `s.src = '${APP_URL}/__axe.js'` no lugar de `'${MOCK_URL}/__axe.js'`. A rota `/__axe.js` do mock continua, sem uso pelo `axe()`.

**`apps/web/e2e/support/fixture.ts`**:

- import de `watchCsp` e `cspViolations` de `./ab`, e `afterEach` de `vitest` junto dos imports existentes de `vitest`;
- última linha do `beforeEach` (`fixture.ts:214-233`): `await watchCsp();` entra depois do `await waitSyncIdle();` que fecha o `beforeEach` (`fixture.ts:232`, a linha seguinte ao `if` de `lastFixture.loginStatus`), não o de `syncNow` (`fixture.ts:110`);
- novo bloco entre o `beforeEach` e o `afterAll`:

```ts
// Toda a suíte falha em qualquer violação de CSP (change harden-public-surface, design §3.8).
afterEach(async () => {
  expect(await cspViolations()).toEqual([]);
});
```

**`apps/web/e2e/support/global-setup.ts`**:

- logo depois de `const webDist = webDistForE2E();` (`global-setup.ts:103`): `const servedDist = mkdtempSync(join(tmpdir(), 'faculdoug-e2e-web-'));`, `cpSync(webDist, servedDist, { recursive: true });` e `copyFileSync(createRequire(join(REPO_ROOT, 'package.json')).resolve('axe-core/axe.min.js'), join(servedDist, '__axe.js'));` (`axe-core` é dependência de desenvolvimento da raiz, `package.json:26`);
- `FACULDOUG_WEB_DIST: servedDist` no lugar de `FACULDOUG_WEB_DIST: webDist` (`global-setup.ts:137`);
- no `teardown` (`global-setup.ts:105-111`), `rmSync(servedDist, { recursive: true, force: true });`;
- imports novos: `cpSync` e `copyFileSync` de `node:fs` e `createRequire` de `node:module`.

### 8.6 Prova de que o navegador não faz `fetch` para fora

O executor roda, na raiz do clone, e cola a saída no PR:

```bash
git grep -nE "([^A-Za-z_]|^)fetch\(|XMLHttpRequest|EventSource|WebSocket|sendBeacon" -- apps/web/src ':!*.test.ts' ':!*.test.tsx'
```

Critério: toda ocorrência é comentário, chamada com caminho relativo (`/api/…`) ou a função `request` de `apps/web/src/lib/api.ts`, que só é chamada com caminho relativo. Na base `6a6de33` a saída tem 4 linhas: `api.ts:58` (`fetch(path` do `request`), `api.ts:157` (`fetch(\`/api/mail/…\``), `api.ts:206` (comentário) e `api.ts:219` (`new XMLHttpRequest()` do envio ao Moodle, que abre `/api/assignments/…`). Com os anexos na branch, as linhas novas deles também são caminhos `/api/…` (`add-chat-mail-attachments/design.md:520-540`). Uma ocorrência com URL absoluta de outra origem é drift: parar e reportar, sem acrescentar a origem a `connect-src`.

## 9. Compatibilidade com `add-chat-mail-attachments` e ordem de merge

- A CSP e a `Permissions-Policy` desta change já cobrem os anexos (§4.2, §4.4), entrem eles antes ou depois.
- Os anexos não tocam `app.ts`, `index.html`, `mail-html.ts`, `ab.ts`, `fixture.ts` nem `global-setup.ts` (`add-chat-mail-attachments/design.md:843`; `tasks.md:61-114`). Os dois editam `apps/server/src/app.test.ts` (os anexos mexem em `app.test.ts:398-411`, `add-chat-mail-attachments/design.md:794`) e `docs/arquitetura.md` (os anexos em §5.6, `add-chat-mail-attachments/design.md:816`; esta change em §5.3), então o merge da segunda change pode ter conflito nesses arquivos. A regra das tasks 7.1 e 7.2 vale para os dois lados: conflito só em `apps/server/src/app.test.ts`, resolvido mantendo os blocos inteiros dos dois lados; conflito em qualquer outro arquivo, inclusive `docs/arquitetura.md`, para e é reportado. Esta change não toca `mail.spec.ts`, `chat.spec.ts` nem `mail-send.spec.ts`.
- O gravador não tem E2E (`add-chat-mail-attachments/design.md:812`); o microfone sob `microphone=(self)` é conferido na verificação manual da task 9.3 dos anexos.
- Ordem: quem entra por último na `dev` roda o E2E completo com as duas changes. A task 7.1 faz isso pelo lado desta change, quando os anexos entram antes. A task 7.2 faz isso pelo lado dos anexos, quando esta change entra antes: a spec dos anexos está aprovada e não muda, então é o operador quem manda o executor deles trazer a `dev` e rodar o E2E completo antes do PR.

## 10. Falhas, rollback e observabilidade

- Uma CSP que bloqueie algo só aparece no navegador. O `afterEach` global (§8.5) faz cada spec do E2E completo falhar em qualquer violação. No deploy, o operador abre `/app` e o console do navegador não pode mostrar "Content Security Policy".
- Violação no E2E: o executor para e devolve (`PARKED_SPEC_DRIFT`) com o texto da violação, o spec e o teste. Ele nunca afrouxa a CSP, nunca acrescenta exceção ao filtro de `cspViolations` e nunca desliga o `afterEach`.
- Rollback: reverter o merge na `main`. Nada fica gravado em disco nem no banco.
- HSTS fica em cache no navegador por 1 ano no host público. Se for preciso servir http nesse host, o operador primeiro publica `max-age=0`. Isso fica registrado aqui e não vira código.

## 11. Riscos

| Risco | Mitigação |
|---|---|
| Biblioteca insere `<script>` inline em tempo de execução e a CSP bloqueia | `script-src` sem `'unsafe-inline'`; o `afterEach` global pega no E2E completo. |
| Violação durante o carregamento, antes de qualquer `evalJs` | O console do agent-browser registra violações do carregamento (§3.8). |
| Uma violação esperada nova (outro bloqueio do `srcdoc`) | Só a diretiva `img-src data: cid:` do `srcdoc` é ignorada; qualquer outra para o executor. |
| Arquivo `index.html` editado sem reiniciar | O hash é calculado a cada requisição sobre o arquivo lido. |
| Bloquear a própria entrada SSH | Passo 1 e 2 de §7.1: teste em segunda sessão antes e depois, sessão aberta até o fim, comando de rollback literal. |
| HSTS no host errado depois da troca para o campus | O host vem só de `FACULDOUG_PUBLIC_ORIGIN`; teste com host fora de `ts.net` (§8.1). |
