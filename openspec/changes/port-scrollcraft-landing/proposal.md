## Why

A landing de hoje (`apps/web/src/routes/landing/LandingPage.tsx`, portada de `docs/designs/landing/landingpage.html`) é um hero com wordmark, uma prévia do painel, uma seção de código aberto e um modal de login. O operador montou fora do repositório uma landing nova contada pela rolagem, o experimento ScrollCraft em `C:\faculdoug-scrollcraft-test\app`, e aprovou a versão v14 depois de 14 iterações. Esta change porta essa versão para `/` e `/sobre`, como cópia literal do que foi aprovado, e mantém o login funcionando.

O experimento foi feito para rodar sozinho numa página: folhas de estilo globais (`index.css`, `engine/scrollcraft.css`, preflight do Tailwind), motor montado em `document.body`, imports `@/` que no app apontam para outra pasta, Vite 8 e motion 15. Portar sem regra vazaria estilo para `/app`, `/login`, `/termos` e `/admin`. Esta proposta fixa as adaptações permitidas e mais nenhuma.

## What Changes

- `/` (visitante) e `/sobre` passam a mostrar a landing v14: no desktop, palco dividido e pinado com o lado escuro "Sem" e o lado claro "Com o faculdoug", 6 atos, trilho em senoide com uma parada clicável por ato e fundo WebGL (Aurora e "Fios") que congela durante a rolagem e tem guarda de fps. No celular (até 860 px), fluxo de cortina com barra de progresso no topo e fundo em CSS. Com movimento reduzido, o celular fica em fluxo plano com tudo visível e o desktop mantém os atos pinados, com as frases só aparecendo e sumindo, sem deslocamento.
- Os dois botões "Entrar" da landing levam a `/login`, que já existe e usa o mesmo `LoginPanel` do modal atual. O modal de login dentro da landing deixa de existir.
- Saem `LandingPage.tsx` antigo, `CloudShader.tsx`, `DashboardPreview.tsx` e `demo-data.ts`. `LoginPanel.tsx`, `useLandingStylesheet.ts` e o antigo `landing.css` (renomeado para `login.css`) vão para `apps/web/src/routes/login/`, sem mudança de conteúdo.
- O código do experimento entra em `apps/web/src/routes/landing/` com as adaptações listadas em `design.md` §5: caminho de import, montagem do motor no elemento raiz da landing, escopo `html.sc-landing` nos seletores globais, folha desligada fora da rota, liberação de contexto WebGL, aviso de licença e troca de `transition-all` por transição explícita.
- `globals.css` deixa de gerar utilitários a partir de `routes/landing` (`@source not`).
- O hook de folha por rota vira um utilitário com marcador (`useRouteStylesheet`), usado pelo login (`.landing-root`) e pela landing (`html.sc-landing`).
- `check:chunks` passa a recusar `scrollcraft` em chunk alcançável por `/app/*` e a exigir um único CSS no chunk da landing.
- E2E: `landing.spec.ts` é reescrito; `login.spec.ts` troca o modal pela página `/login`; `journey.spec.ts` segue pelo CTA até `/login`. `public-surface.spec.ts` ganha só `viewport(1440, 900)` no teste da landing, para cobrir o fundo WebGL sob a CSP. `tokens.test.ts` passa a conferir os shaders novos.
- `docs/design-system.md` e `docs/arquitetura.md` descrevem a landing nova.

## Non-Goals

- Redesenhar, "corrigir" contraste ou ajustar o visual da v14. Divergência visual entre o porte e o experimento é defeito do porte.
- Mudar a CSP, os cabeçalhos, `robots.txt`, as meta tags e o `og-image` de `apps/web/index.html`.
- Mudar o comportamento do `LoginPanel`, de `/login`, do `RootGate` ou do `RootRedirect`.
- Subir `motion`, `vite`, `lucide-react` ou qualquer dependência, e adicionar dependência nova.
- Trocar o tema claro/escuro do app na landing. A landing nova não tem botão de tema e não muda com o tema escolhido.
- Manter a seção de código aberto (comando `git clone`), o aviso "Não é um sistema oficial da Unipampa" e o link "Desenvolvido por faculdoug" da landing antiga: a v14 não tem esses elementos (ver `design.md` §15, pergunta 1).
- Limpar regras do antigo `landing.css` que só a landing antiga usava.

## Evidence And Scope

| Evidence | Status | Implication |
|---|---|---|
| `apps/web/src/router.tsx:20,28-45` | VERIFIED | `/` é `RootGate` + `LandingPage` lazy; `/sobre` é `LandingPage` lazy sem gate. A troca é só do módulo. |
| `apps/web/src/routes/login/LoginPage.tsx:3-5,16,20-24` | VERIFIED | `/login` importa `LoginPanel`, `LoginBackdrop`, `useLandingStylesheet` e `landing.css` de `routes/landing`; mover exige atualizar só estes imports. |
| `apps/web/src/components/app/RequireSession.tsx:9,15-27`; `ShellBanners.tsx:49,65`; `SettingsPage.tsx:46,59,72`; `TermsPage.tsx:43,93` | VERIFIED | Sessão ausente, reauth e saída já mandam para `/login`; os termos voltam para `/`. Nenhum desses depende do modal. |
| `apps/web/src/routes/landing/LandingPage.tsx:81,247,456,484-489` | VERIFIED | Hoje o login da landing é um modal (`loginOpen`) aberto por `[data-open-login]` e pelo "Entrar" do rodapé. |
| `apps/web/src/routes/landing/useLandingStylesheet.ts:8-33` | VERIFIED | A folha da landing é desligada (`sheet.disabled`) quando nenhuma tela que a usa está montada, achada pela regra `.landing-root`. Mesmo padrão serve à landing nova. |
| `apps/web/src/routes/landing/landing.css:6-13` | VERIFIED | Fontes por `@import` de Fontsource; Tailwind sem preflight, `source(none)` + `@source './'`. |
| `apps/web/scripts/check-chunks.mjs:8-9,25-42`; `check-chunks.test.ts:5-40` | VERIFIED | O chunk da landing é achado pela chave `src/routes/landing/LandingPage.tsx`; exige `isDynamicEntry` e que não seja alcançável da entrada. Não roda no CI (`.github/workflows/checks.yml:21-27`); o teste unitário roda. |
| `apps/server/src/public-headers.ts:20-39` | VERIFIED | CSP da página: `script-src 'self'` + hashes, `style-src 'self' 'unsafe-inline'`, `img-src 'self' data: blob: cid: https:`, `font-src 'self' data:`, `connect-src 'self'`, `worker-src 'none'`. |
| `apps/web/e2e/support/fixture.ts:214-239` | VERIFIED | Todo E2E falha em violação de CSP (`watchCsp` + `afterEach`). |
| `apps/web/e2e/landing.spec.ts:10-133`; `login.spec.ts:8-132,135-231`; `journey.spec.ts:48-64,203-224`; `public-surface.spec.ts:61-67` | VERIFIED | Os specs que dependem da landing. Os demais logam pela API (`fixture.ts:62-74`). |
| `apps/web/src/styles/tokens.test.ts:123-150,168-189` | VERIFIED | Guardas: aviso de licença React Bits na 1ª linha dos arquivos com filtro de deslocamento; proibido `transition-all`/`transition: all` em `apps/web/src`; `CloudShader.tsx` lido pelo teste de shader. |
| `C:\faculdoug-scrollcraft-test\app\src\App.tsx:3,104-105,178,428,449` | VERIFIED | Motor importado por efeito colateral e montado em `document.body`; "Entrar" do hero é `href="#entrar"`, o do fecho é `href="#topo"`; rodapé com link para `https://github.com/doglaS2`. |
| `C:\faculdoug-scrollcraft-test\app\src\index.css:11,13,70-113,387-393`; `engine/scrollcraft.css:18,96-132,267,387` | VERIFIED | `@import 'tailwindcss'` com preflight, variante `dark` em `.dark *`, regras em `:root`, `html`, `body`, `*`, `img`, `button`, `main`, `::selection`, `:focus-visible`. Vazam se a folha ficar ligada. |
| `C:\faculdoug-scrollcraft-test\app\package.json:12-31` | VERIFIED | motion 15.0.2, vite 8.4.3, lucide-react 1.91.0. O app tem motion 12.43.0, vite ^7.3.8, lucide-react 1.81.0 (`pnpm-lock.yaml`). As fontes (Geist, Syne, JetBrains Mono) e `clsx`/`tailwind-merge` já são dependências do app. |
| Símbolos de motion usados pelo experimento (`animate`, `motion`, `stagger`, `useAnimate`, `useMotionTemplate`, `useMotionValue`, `useSpring`, `useInView`, `cubicBezier`, `MotionConfig`) | INFERRED | Existem em motion 12; a task 2.1 confirma por `pnpm typecheck` e `pnpm build`. |
| `C:\faculdoug-scrollcraft-test\app\src\components\reactbits\Aurora.jsx:475`; `components/Fios.tsx:283-290` | VERIFIED | Aurora libera o contexto WebGL só com o canvas desconectado; Fios não libera. |
| `C:\faculdoug-scrollcraft-test\app\src\useScrollStory.ts:215-219` | VERIFIED | `--sz` é gravado em `document.documentElement` e não é removido na desmontagem. |
| `C:\faculdoug-scrollcraft-test\app\src\components\magicui\bento-grid.tsx:56,57,65` | VERIFIED | Três `transition-all`, que a guarda de `tokens.test.ts:168-177` recusa. |
| `C:\faculdoug-scrollcraft-test\app\dist\index.html` (gerado 14:56:19) e `src/` (última alteração 14:56:14), 2026-12-14 | VERIFIED | O `dist` do experimento é a v14 e serve de referência visual sem rebuild. |

## Impact

- Affected capabilities: `landing-page` (nova).
- Affected code: `apps/web/src/routes/landing/**` (substituído), `apps/web/src/routes/login/{LoginPage.tsx,LoginPanel.tsx,login.css}` (movidos de `routes/landing`), `apps/web/src/lib/route-stylesheet.ts` e `.test.ts` (novos, substituem `useLandingStylesheet.ts`), `apps/web/src/styles/globals.css` (uma linha `@source not`), `apps/web/src/styles/tokens.test.ts`, `apps/web/scripts/check-chunks.mjs` e `.test.ts`, `apps/web/e2e/landing.spec.ts`, `login.spec.ts`, `journey.spec.ts`, `public-surface.spec.ts` (uma linha), `eslint.config.js` (uma pasta em `ignores`), `docs/designs/LICENSE-scrollcraft.md` (novo), `docs/design-system.md`, `docs/arquitetura.md`.
- Database/access-policy impact: nenhum.
- Operational impact: nenhum além do deploy automático da `main` depois da release `dev → main`. Rollback é reverter o merge.
