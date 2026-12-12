## Why

O FaculDoug está em produção com várias contas de aluno (fase M, `add-multi-user-sessions`, release #67) e com multi-curso (release #71). Os testes com alunos são em 2026-12-12 e 2026-12-13, e a preparação da VM do campus começa em 2026-12-14. Esta change precisa estar na `main` antes da VM do campus.

Hoje o servidor não emite nenhum cabeçalho de segurança HTTP: não há CSP, proteção contra iframe, `Permissions-Policy` nem HSTS (`apps/server/src/app.ts:15-36`; em `apps/server/src/` o único cabeçalho além de `set-cookie` é o `nosniff` do download de anexo, `routes/mail.ts:123-124`). O link do app circula em grupos de WhatsApp e não tem prévia (`apps/web/index.html:3-24` só tem `<title>`). Não há `robots.txt` (`apps/web/public/` só tem ícones e o manifest). O guia da VPS só diz "libere **só o SSH**" (`docs/guia-de-configuracao.md:141`) e não ensina a fechar login por senha, ligar o firewall da VM nem conferir as atualizações automáticas.

## What Changes

- Toda resposta do servidor ganha `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, COOP e CORP `same-origin`, `Permissions-Policy: camera=(), microphone=(self), geolocation=()` e uma CSP. O microfone fica liberado só na própria origem porque o gravador de áudio da change aprovada `add-chat-mail-attachments` usa `getUserMedia({ audio: true })`.
- A página do app (`/`, `/index.html` e o fallback da SPA, que cobre `/login`, `/admin` e `/app/*`) recebe uma CSP própria. Os dois scripts inline do tema entram por hash SHA-256, calculado pelo servidor sobre o HTML servido. A CSP já libera o que os anexos usam: `blob:` em `img-src`, `media-src` e `frame-src` (prévias e PDF em iframe) e `cid:` em `img-src` (imagens embutidas do leitor de e-mail antes da troca por `data:`).
- As demais respostas (API, 302 do callback do Google, 401, 403, 404, 500 e arquivos estáticos) levam `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`.
- `Strict-Transport-Security: max-age=31536000` sai só quando o `Host` da requisição é o host de `FACULDOUG_PUBLIC_ORIGIN`. Sem a variável, nunca sai.
- `index.html` ganha `meta description`, Open Graph e `twitter:card`. Com `FACULDOUG_PUBLIC_ORIGIN`, o servidor injeta `og:url`, `og:image` e `twitter:image` absolutos. Entra `og-image.png` (1200×630, paleta `#0131CD`, `#FFFFFF`, `#B9FC01`) com o template versionado em `docs/designs/og-image/`.
- `apps/web/public/robots.txt` bloqueia `/app`, `/api`, `/admin` e `/login` e libera `/apple-touch-icon.png`, que o prefixo `/app` bloquearia.
- O E2E inteiro passa a falhar em qualquer violação de CSP: `watchCsp`/`cspViolations` em `apps/web/e2e/support/ab.ts`, chamados por um `afterEach` global em `apps/web/e2e/support/fixture.ts`. O `axe()` passa a carregar da mesma origem.
- O guia ganha `### Proteger a VM` (SSH só com chave, `ufw`, atualizações automáticas, só HTTPS, cópia da chave mestra), com verificação literal e rollback em cada passo de risco, válido para a VPS atual e para a VM do campus. `docs/arquitetura.md` §5.3 descreve os cabeçalhos.

## Non-Goals

- Caddy, a VM do campus em si, porta 443 pública e certificado próprio (change própria).
- Nonce de CSP, `report-uri`/`report-to` e remover `'unsafe-inline'` de `style-src` (o sonner e o `react-style-singleton` do Radix inserem `<style>` em tempo de execução).
- Fazer a prévia aparecer hoje no WhatsApp: na VPS o app só é acessível pela rede Tailscale (`docs/guia-de-configuracao.md:136-137`), então robôs de fora não alcançam `og:image`. As tags e a imagem ficam prontas para o host público do campus.
- `theme-color`, sitemap, URL canônica, dados estruturados, `llms.txt` e Search Console.
- `Cache-Control` das páginas e dos arquivos estáticos.
- Endurecimento extra da unidade systemd (`SystemCallFilter`, `CapabilityBoundingSet` e afins).
- Implementar os anexos. Esta change só deixa a CSP e a `Permissions-Policy` prontas para eles.

## Evidence And Scope

| Evidence | Status | Implication |
|---|---|---|
| `apps/server/src/app.ts:17-18,20-25,28-29,31-34` | VERIFIED | Ordem `accessLog`, `securityMiddleware`, rotas globais (health, session, terms, callback do Google, admin), `app.all('/api/*', studentDispatch)`, `serveStatic`, fallback `c.html(readFileSync(index.html))`, `onError` JSON 500. Config em `server.config`. Sem `notFound`. |
| `apps/server/src/security.ts:28-43` | VERIFIED | 403 `{error:'forbidden'}` para Host fora da lista, falta de `X-Faculdoug` em `/api/*` (exceto `GET /api/google/callback`, `:37`) e Origin estranho em mutação. |
| `apps/server/src/routes/google-callback.ts:12-27` | VERIFIED | Callback do Google responde 302 com `Location` relativo `/app/configuracoes?google=…`. |
| `apps/web/src/components/app/settings/GoogleSection.tsx:84-87`; `apps/server/src/routes/google.ts:10-13` | VERIFIED | Ida ao Google é `window.location.assign(authUrl)` depois de `POST /api/google/connect`: navegação de topo, sem formulário. CSP não restringe navegação. |
| `apps/server/src/routes/admin.ts:47-49,72-84` | VERIFIED | Login do admin com TOTP é `POST /api/admin/session` JSON same-origin. |
| `apps/server/src/routes/assignments.ts:75-93`; `apps/web/src/lib/api.ts:219-221` | VERIFIED | Envio ao Moodle: XHR do navegador para `/api/assignments/:cmid/submission`; o servidor fala com o Moodle. |
| `apps/web/src/lib/api.ts:58,157,219` | VERIFIED | `fetch` e XHR do navegador só com caminho relativo. Nenhum `EventSource`, `WebSocket`, `sendBeacon` ou `<form action>` em `apps/web/src`. `connect-src 'self'` basta. |
| `apps/server/src/cookies.ts:14`; `apps/server/src/security.ts:10-14` | VERIFIED | `Secure` do cookie usa a mesma regra de host público; o host público só passa pelo `securityMiddleware` porque está em `allowedHosts`. |
| `apps/server/src/config.ts:61,71-89` | VERIFIED | `FACULDOUG_PUBLIC_ORIGIN` ausente ou vazia dá `null`; presente, só `https://host` sem caminho, normalizada sem barra final. |
| hono 4.13.22 `dist/middleware/secure-headers/secure-headers.js:3-33,96,101-102,138-150` | VERIFIED | `secureHeaders` aplica depois de `next()`; `X-Frame-Options` padrão é `SAMEORIGIN` (precisa de `'DENY'`); `permissionsPolicy` `false` vira `()` e `['self']` vira `(self)`. |
| `apps/web/index.html:10-23` | VERIFIED | Dois scripts inline; `theme.spec.ts` depende de `window.__themeAtFirstPaint`. O `dist/index.html` do build mantém os dois inline e um `<script type="module" crossorigin src>`. |
| `apps/web/src/lib/mail-html.ts:5,34-36,64-70`; `MailReader.tsx:144-152` | VERIFIED | Leitor de e-mail em `iframe srcdoc` com sandbox sem scripts e CSP própria em `<meta>`: `img-src data: cid:` e `https:` depois de "Mostrar imagens", `style-src 'unsafe-inline'`, `font-src data:`. |
| `add-chat-mail-attachments/design.md:672-675,679,760` | VERIFIED | Prévias: `<img>`, `<audio controls src={blobUrl}>`, `<video controls src={blobUrl}>`, `<iframe src={blobUrl}>` para PDF, todos de `blob:`. |
| `add-chat-mail-attachments/design.md:651`; `specs/google-chat-attachments/spec.md:157-175` | VERIFIED | Gravador com `getUserMedia({ audio: true })` e `MediaRecorder`; nenhuma câmera, nenhum Worker. |
| `add-chat-mail-attachments/design.md:705` | VERIFIED | Imagens `cid:` viram `data:` no `srcdoc`, mas o `srcdoc` sai primeiro sem a troca, e uma falha deixa a `cid:` como está. |
| `add-chat-mail-attachments/design.md:794,816,843`, `tasks.md:61-122` | VERIFIED | Os anexos não tocam `app.ts`, `index.html`, `mail-html.ts`, `ab.ts`, `global-setup.ts` nem `fixture.ts`; tocam `mail.spec.ts`, `chat.spec.ts`, `mail-send.spec.ts`, `app.test.ts` (`:398-411`) e `docs/arquitetura.md` (§5.6), que esta change também edita (§5.3). |
| Experimento no agent-browser 0.14.0, Chrome do WSL, 2026-12-11 | VERIFIED | `frame-src 'none'` bloqueia iframe `blob:` e não bloqueia `srcdoc`; `img`/`audio` `blob:` passam com `blob:`; `cid:` dentro do `srcdoc` viola a CSP herdada da página sem `cid:`; o PDF em iframe `blob:` renderiza no Chrome com interface (`--headed`) com `object-src 'none'`, sem violação; `agent-browser console` registra violações da página, do `srcdoc` e do iframe `blob:`, inclusive as do carregamento, e acumula entre navegações até `console --clear`. A landing e `/login` do build sob a CSP final não geraram violação. |
| `packages/mock-unipampa/src/gmail-data.ts:46-49` | VERIFIED | A mensagem 1 do mock tem `<img src="https://exemplo.org/pixel.png">`, que a CSP do `srcdoc` bloqueia de propósito antes de "Mostrar imagens". |
| `apps/web/e2e/support/ab.ts:86,92,105,114,189-197`; `fixture.ts:214-237`; `vitest.e2e.config.ts:10-12` | VERIFIED | Helpers do agent-browser; `axe()` injeta script de `MOCK_URL` (outra origem); `fixture.ts` é o `setupFiles` de toda a suíte; fase padrão `5`. |
| `apps/web/e2e/chat.spec.ts:94` | VERIFIED | `expect(mine[0]!.align).toBe('flex-end')`; falha conhecida no HeadlessChrome 160 do agent-browser (`flow-end`). |
| `docs/guia-de-configuracao.md:127-275`; `scripts/guia.test.ts:27-67` | VERIFIED | Seção da VPS; `### Atualização automática` é a última `###` (`:64-67`); hosts só `faculdoug.exemplo.ts.net` e IPs só `127.0.0.1` (`:52-55`). |
| `docs/arquitetura.md:191-201` | VERIFIED | §5.3 com o item do 403 em `:199`. |

## Impact

- Affected capabilities: `public-surface` (nova), `server-operations` (requirement novo).
- Affected code: `apps/server/src/public-headers.ts` (novo) e `public-headers.test.ts` (novo), `apps/server/src/app.ts`, `apps/server/src/app.test.ts`, `apps/web/index.html`, `apps/web/public/robots.txt` (novo), `apps/web/public/og-image.png` (novo), `apps/web/src/app-icon.test.ts`, `apps/web/e2e/public-surface.spec.ts` (novo), `apps/web/e2e/support/ab.ts`, `apps/web/e2e/support/fixture.ts`, `apps/web/e2e/support/global-setup.ts`, `docs/designs/og-image/og-image.html` (novo), `docs/guia-de-configuracao.md`, `scripts/guia.test.ts`, `docs/arquitetura.md`.
- Database/access-policy impact: nenhum.
- Operational impact: deploy automático da `main` (timer `faculdoug-deploy`). Depois do deploy, o operador confere os cabeçalhos com o host de `FACULDOUG_PUBLIC_ORIGIN` e executa `### Proteger a VM` na VPS. Os mesmos passos valem para a VM do campus.
