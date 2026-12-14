# Design: porte da landing ScrollCraft v14

## 1. Contexto

A landing atual mora em `apps/web/src/routes/landing/` e é servida em `/` (dentro do `RootGate`) e em `/sobre` (`apps/web/src/router.tsx:20,28-45`). O login da landing é um modal (`LandingPage.tsx:81,484-489`) com o mesmo `LoginPanel` que `/login` usa em página cheia (`routes/login/LoginPage.tsx:3-5,20-24`).

A landing nova foi construída e aprovada pelo operador fora do repositório, em `C:\faculdoug-scrollcraft-test\app` (Vite 8, React 19, Tailwind 4, motion 15). A versão aprovada é a v14. As pastas `v2` a `v13` ao lado de `app` são cópias antigas e não fazem parte desta change.

Regra do projeto para design aprovado: o porte é cópia literal do que o operador viu, sem redesenho e sem "correção" de contraste. Este documento lista as únicas adaptações permitidas (§5, A1–A13). Qualquer outra mudança no código copiado é defeito, e o executor para com `PARKED_SPEC_DRIFT` se o porte exigir algo fora de §5.

## 2. Fonte aprovada

Pasta: `C:\faculdoug-scrollcraft-test\app`. O executor só lê essa pasta: não instala, não gera build, não edita. O `dist/` existente já é a v14 (gerado às 14:56:19 de 2026-12-14, depois da última alteração de `src/`, às 14:56:14) e é a referência visual (§12.4).

Arquivos portados, com SHA-256 do conteúdo em UTF-8 depois de trocar CRLF por LF. A task 0.3 confere estes valores antes de copiar; qualquer diferença é `PARKED_SPEC_DRIFT`.

| Arquivo da fonte (`src/`) | SHA-256 (LF) |
|---|---|
| `App.tsx` | `44d192aa373d50658b941979cb33a7d8f148dce33f230300f38cb4892309c96d` |
| `SemScenes.tsx` | `a4b39e0d72021c225b74cbd5df6724230ff53ac85b5003dd8ad7f8c6f61443ad` |
| `Backdrop.tsx` | `a014399be6eb815f43e610e1649be2b18d467e33070cb68636977b55cf5a9dcb` |
| `useScrollStory.ts` | `e90d0db46fb2621346f7fc5de5653d654bfece78f2280617f0cdda9f37b27300` |
| `bgState.ts` | `83c3d03371a744408a62f6e1d0df24186a088882bf2effc53e135b3f8e66f205` |
| `index.css` | `60eee3459ba9b79c3373eccc35db4ded3097786c1f00afa26b1227294095574b` |
| `scenes.css` | `67bc595f34d7e6b534f953857a6a70f1b2c27b0b1653d8a242f0cc9c3c25cce7` |
| `main.tsx` | `763fd555000c63ecef65c8c99e1a2aa4049e56cee509d6d4d5a650b292395380` |
| `engine/scrollcraft.js` | `4a419b3ede51f64790af7b56c0195ea01c98a84df8e0e768ebf343956b922f39` |
| `engine/scrollcraft.css` | `e19eb3aa73b0944626ca56e6e427c76f44753481e04d60f4bac20e8cf1d7758a` |
| `components/Fios.tsx` | `18bb2c36450b9c343da57e41db2bb4f0735f465648fc0a5eb64b48a1d0e4516c` |
| `components/reactbits/Aurora.jsx` | `6b79cc475738740d1dfb488a7791247b7fba4e9cd38f6547d3f5a4824454d309` |
| `components/reactbits/Aurora.css` | `a27157d447e395fed72a20a35149f0afb8addae074e0a20503bea2cc90f3e7fd` |
| `components/reactbits/Aurora.d.ts` | `e7faea628e9682c2ae6b8fda477bf6008bbe7cb0200b8f8786b8f90c82e93a74` |
| `components/reactbits/BlurText.tsx` | `b294f898d67f07e5a66aa84c9f63041f24044f0504a90b9948f37f6870218f30` |
| `components/reactbits/CountUp.tsx` | `96a003768ca2611d610b5dc830706c8a7715ce0713c3dbf07ad21ad328a7e296` |
| `components/reactbits/GlareHover.tsx` | `5952824e952c1b2ed3dbf88ef3fbde7d4ba04cfa7288dd5f59199a39064d38d8` |
| `components/reactbits/SpotlightCard.tsx` | `891c67d44a96710862d81d4a0951130de5ade8d07dc17a141b6d7b76c6b8555e` |
| `components/magicui/bento-grid.tsx` | `1f9558223ad8eeb7babc971fc57e06810016b793c3d78dc6d0ba261bc36c8bde` |
| `components/magicui/magic-card.tsx` | `e69b9a4efb2b2a8a15aa104737ad532d1fe34d39b81783e5c448a398c3734c8d` |
| `components/magicui/number-ticker.tsx` | `0f7dcbc6a1962615a877590304e846f33d390002a51f2226f544938577c220f4` |
| `components/aceternity/glowing-effect.tsx` | `662aca6de681e1717d850119dd4ae5d8ab1351345ef5c1967a89676ca2c3b31d` |
| `components/aceternity/text-generate-effect.tsx` | `67e4986e2e2faaa6e6a05f136ea714cd3f499084c042aaede26a656d591a5a2d` |
| `lib/utils.ts` | `e46429536f43f5910f5b2b0c50bb2769b510a4558bb4b5d20a3b0a9091dbf7c3` |

Não portados: `components/magicui/animated-grid-pattern.tsx` (nenhum arquivo importa), `index.html`, `public/*` (cópias dos ícones do app), `package.json`, `vite.config.ts`, `tsconfig.json`. `main.tsx` não vira arquivo: os imports dele vão para `LandingPage.tsx` (§5, A3).

## 3. Objetivos

- `/` (visitante) e `/sobre` mostram a v14, igual ao experimento nas três telas de referência: 1863×925 (tela do operador), 1440×900 e celular 390×844.
- Os dois "Entrar" levam a `/login`. O login continua funcionando como hoje.
- Nada da landing vale em `/app`, `/login`, `/termos` ou `/admin`, nem antes nem depois de visitar a landing sem recarregar.
- Nenhuma mudança na CSP, nenhuma requisição para outra origem, nenhuma dependência nova ou atualizada.
- A landing continua num chunk próprio, carregado por `React.lazy`.

Os não-objetivos estão em `proposal.md`.

## 4. Mapa de arquivos

Destino: `apps/web/src/routes/landing/`, com a mesma estrutura de pastas da fonte.

| Fonte (`src/`) | Destino (`apps/web/src/routes/landing/`) |
|---|---|
| `App.tsx` | `LandingPage.tsx` (export default `LandingPage`) |
| `SemScenes.tsx`, `Backdrop.tsx`, `useScrollStory.ts`, `bgState.ts` | mesmos nomes |
| `index.css` | `landing.css` |
| `scenes.css` | `scenes.css` |
| `engine/scrollcraft.js`, `engine/scrollcraft.css` | `engine/scrollcraft.js`, `engine/scrollcraft.css` |
| `components/**` (exceto `animated-grid-pattern.tsx`) | `components/**` |
| `lib/utils.ts` | `lib/utils.ts` |

O caminho `src/routes/landing/LandingPage.tsx` continua sendo a chave do chunk da landing em `check-chunks.mjs:8`. `lib/utils.ts` fica local porque o `@/lib/utils` do app exporta `cn` do pacote `cn` (`apps/web/src/lib/utils.ts:1`), e a landing usa `clsx` + `tailwind-merge`, já dependências do app.

Saem de `routes/landing/`: o `LandingPage.tsx` antigo, `CloudShader.tsx`, `DashboardPreview.tsx`, `demo-data.ts` e `useLandingStylesheet.ts`. Nenhum outro arquivo importa `CloudShader`, `DashboardPreview` ou `demo-data` (só `tokens.test.ts:181` lê `CloudShader.tsx`, ver §12.2).

Vão para `routes/login/` com `git mv`, sem mudar conteúdo: `LoginPanel.tsx` e `landing.css`, este renomeado para `login.css`. O `@source './'` de `login.css` passa a varrer `routes/login/`, onde estão `LoginPage.tsx` e `LoginPanel.tsx`, as duas únicas fontes das classes que a folha precisa. A regra `.landing-root` continua sendo o marcador da folha do login.

## 5. Adaptações permitidas (lista fechada)

Fora desta lista (A1–A13), o código copiado fica byte a byte igual à fonte, exceto quebra de linha (LF).

- **A1. Caminhos de import.** Todo import `@/…` da fonte vira caminho relativo dentro de `routes/landing/`. No app, `@/` aponta para `apps/web/src`, e `@/components/magicui/bento-grid` resolveria para o componente do app, que é outro arquivo.
- **A2. Raiz e montagem do motor.** O fragmento devolvido por `App` passa a ficar dentro de `<div ref={rootRef} data-landing>`, sem classe e sem estilo (um `div` sem `overflow`, `position`, `transform` ou `contain` não afeta o `position: sticky` do palco). `window.ScrollCraft.mount(document.body)` vira `window.ScrollCraft.mount(rootRef.current)`. No app, o `body` contém a raiz do React inteira.
- **A3. Imports de `main.tsx`.** `LandingPage.tsx` importa, nesta ordem, `./engine/scrollcraft.css` e `./landing.css`. Syne e JetBrains Mono entram por `@import '@fontsource-variable/syne';` e `@import '@fontsource-variable/jetbrains-mono';` no topo de `landing.css`, como no `landing.css` atual (`:6-9`). Geist já é carregada por `apps/web/src/main.tsx:1`. O `createRoot` e a ausência de `StrictMode` da fonte não se aplicam: o app monta em `StrictMode` (`main.tsx:13`), e o motor já é feito para montar de novo (`scrollcraft.js` guarda o texto dividido em `el.__scSplit` e `destroy()` é idempotente).
- **A4. CTAs.** Os dois "Entrar" (`App.tsx:178`, `href="#entrar"`, e `App.tsx:428`, `href="#topo"`) viram `<Link to="/login">` do `react-router`, com a mesma `className`, o mesmo conteúdo e sem o `onClick={go(…)}`. Cada um ganha `data-open-login`, com valor `hero` e `close`. O texto continua "Entrar" com a seta `ArrowRight`. As paradas do trilho continuam âncoras com `go()`.
- **A5. Escopo dos seletores globais** em `landing.css` e `engine/scrollcraft.css`:
  - `:root` e `html` viram `html.sc-landing`, também dentro de `@media` (inclusive a regra de uma linha `@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }` de `scrollcraft.css:98`);
  - `body`, `*`, `*::before`, `*::after`, seletores de tipo (`img`, `video`, `canvas`, `svg`, `button`, `input`, `select`, `textarea`, `main`) e pseudos sem classe (`::selection`, `:focus-visible`, `:where(a)`, `:where(table, …)`) ganham o prefixo `:where(html.sc-landing) `, que não muda a especificidade;
  - seletores de classe, de id e de atributo `[data-sc-*]` não mudam; seletor de tipo com atributo ou classe (`video[data-sc-scrub]`, `video[data-sc-scrub].sc-has-clip`, `scrollcraft.css:191,350`) ganha o prefixo `:where(html.sc-landing) ` como os demais seletores de tipo;
  - `@custom-variant dark (&:is(.dark *));` vira `@custom-variant dark (&:is(.sc-dark *));`. Nenhum elemento recebe `sc-dark`: a v14 foi aprovada sem `.dark` no documento, e o app põe `.dark` no `<html>` quando o tema é escuro;
  - `@import 'tailwindcss';` vira `@import 'tailwindcss/theme.css' layer(theme);`, `@import 'tailwindcss/preflight.css' layer(base);`, `@import 'tailwindcss/utilities.css' layer(utilities) source(none);` e `@source './';`. Mesmo Tailwind 4.3.5, mesma saída para as classes da landing, sem varrer o repositório inteiro.
  - `landing.css` precisa ter ao menos uma regra de nível superior, fora de `@layer` e de `@media`, cujo seletor seja exatamente `html.sc-landing`: é o marcador da folha (A6). A regra que vem de `html { background: #040B24 }` (`index.css:108`) cumpre isso.
  - `scenes.css` e `Aurora.css` só têm seletores de classe e não mudam.
- **A6. Folha e classe só na rota.** `LandingPage` chama `useRouteStylesheet('html.sc-landing')` (§7) e, num `useLayoutEffect`, põe a classe `sc-landing` em `document.documentElement` e a tira na limpeza.
- **A7. Limpeza de `--sz`.** A limpeza do efeito de `useScrollStory.ts` passa a remover `--sz` de `document.documentElement` (`removeProperty('--sz')`), gravado em `useScrollStory.ts:219`.
- **A8. Contexto WebGL.** Na limpeza de `Fios.tsx`, depois do que já existe (`:283-290`): `if (!canvas.isConnected) gl.getExtension('WEBGL_lose_context')?.loseContext();`, a mesma regra de `Aurora.jsx:475`. Com o canvas ainda conectado (a remontagem do `StrictMode` em desenvolvimento) o contexto fica; na saída da rota o canvas já saiu do DOM e o contexto é liberado.
- **A9. Aviso de licença.** Primeira linha dos arquivos derivados do React Bits (`Fios.tsx`, `Aurora.jsx`, `Aurora.css`, `Aurora.d.ts`, `BlurText.tsx`, `CountUp.tsx`, `GlareHover.tsx`, `SpotlightCard.tsx`): o comentário com o aviso exato de `tokens.test.ts:131-132`. Em `.tsx`, `.jsx`, `.ts` e `.d.ts` como `// …`; em `Aurora.css` como `/* … */`. Primeira linha de `engine/scrollcraft.js`: `/* Derivado de scroll-craft (https://github.com/nateherkai/scroll-craft), Copyright (c) 2026 Nate Herk, MIT; ver docs/designs/LICENSE-scrollcraft.md */`, e `docs/designs/LICENSE-scrollcraft.md` recebe o texto MIT de `C:\Users\dougx\scrollcraft-src\LICENSE`. Nos arquivos que já começam com `'use client'`/`"use client"`, o aviso entra antes dele.
- **A10. `transition-all`.** Em `components/magicui/bento-grid.tsx`, `:56` e `:57` trocam `transition-all` por `transition-transform`, e `:65` troca por `transition-colors`. Os três elementos só animam `transform` (translate e scale) e cor de fundo, então o resultado visível é o mesmo. A guarda de `tokens.test.ts:168-177` proíbe `transition-all` em `apps/web/src`.
- **A11. Ajustes só de tipo.** Onde `pnpm typecheck` acusar erro no código copiado por causa das opções do app (`noUncheckedIndexedAccess`, TypeScript 5.9 em vez de 7, tipos do motion 12), o executor pode acrescentar anotação de tipo, `!` ou `as`. Nada que mude o JavaScript gerado. Se o erro só sair mudando comportamento, `PARKED_SPEC_DRIFT`.
- **A12. Atributos para teste.** Além de `data-landing` (A2) e `data-open-login` (A4), nenhum outro atributo novo. Os testes usam ids, classes e textos que já existem na fonte.
- **A13. Nome e lint.** `export default function App()` vira `export default function LandingPage()`. Nos arquivos lintados (abaixo), onde uma regra do ESLint acusar código copiado: correção que não muda o JavaScript gerado nem o comportamento (anotação de tipo, `void` antes de uma promise descartada) é permitida; se a correção mudaria comportamento, entra `// eslint-disable-next-line <regra> -- código aprovado da landing v14` só naquela linha.

Arquivos `.js` e `.jsx` ficam em JavaScript. O app não liga `allowJs`. `Aurora.jsx` é tipado pelo `Aurora.d.ts` copiado, e `scrollcraft.js` é import de efeito colateral, que o TypeScript 5.9 não resolve por padrão. O tipo de `window.ScrollCraft` vem do `declare global` copiado de `App.tsx:18-22`.

`eslint.config.js` ganha `'apps/web/src/routes/landing/components/**'` em `ignores`, como já faz com `apps/web/src/components/magicui/**`. Arquivos `.jsx` já não casam com nenhuma configuração do ESLint. Os demais arquivos da landing (`LandingPage.tsx`, `SemScenes.tsx`, `Backdrop.tsx`, `useScrollStory.ts`, `bgState.ts`, `lib/utils.ts`) passam pelo lint. O tratamento de achados do lint nesses arquivos é o da A13.

## 6. Rota e login

Decisão: as rotas não mudam (`/` com `RootGate`, `/sobre` sem gate). Os dois "Entrar" levam a `/login` por navegação do cliente.

- Na v14, os dois "Entrar" eram âncoras internas porque o experimento não tinha login. Os dois dizem "Entrar", então o destino natural é o login.
- `/login` já mostra o mesmo `LoginPanel` do modal (`LoginPage.tsx:20-24`), com o mesmo formulário, o mesmo `data-login-panel`, os mesmos ids (`#login-matricula`, `#login-form`) e o mesmo fluxo de termos (409). Os testes de `/login` já existem (`login.spec.ts:135-231`).
- Sessão expirada, reauth e saída já levam a `/login`, e nenhum caminho do app depende do modal (proposal, Evidence).
- O botão de fechar do painel em `/login` volta para `/` (`LoginPage.tsx:23`), ou seja, para a landing.

Alternativa descartada: manter o modal dentro da landing nova. Exigiria pôr `LoginBackdrop`, `LoginPanel` e a folha do login dentro do chunk e do DOM da landing, com duas folhas globais ligadas ao mesmo tempo, e acrescentaria à v14 um elemento que o operador não viu.

O modo modal de `LoginBackdrop` (`page = false`) fica sem uso. Ele continua no arquivo porque esta change não mexe no `LoginPanel`.

## 7. CSS e isolamento

O problema tem três frentes:

1. **Folha da landing ligada fora da rota.** O CSS de um chunk lazy, uma vez carregado, fica no documento até o reload. Os utilitários da landing têm a escala padrão do Tailwind (`text-2xl` = 24 px) e o app usa outra (`text-2xl` = 32 px). Os seletores globais (A5) mexeriam em `html`, `body` e em todo elemento.
2. **CSS do app valendo dentro da landing.** O `globals.css` do app gera utilitários para toda classe que acha em `apps/web/src`, inclusive em `routes/landing`, com a escala, o tema e a variante `dark` do app.
3. **Tema escuro do app.** O app põe `.dark` no `<html>` quando o tema é escuro. A v14 usa `dark:` em `magic-card.tsx:190` e `number-ticker.tsx:66` e nunca foi vista com `.dark`.

Decisões:

- **D-CSS1. Folha só na rota.** `useLandingStylesheet` vira `apps/web/src/lib/route-stylesheet.ts`:
  - `setMarkedSheetsDisabled(sheets, marker, disabled)`, função pura: percorre as folhas, ignora as que lançam ao ler `cssRules`, e muda `disabled` só das que têm uma regra de nível superior com `'selectorText' in rule && rule.selectorText === marker`. Usa duck typing, sem `instanceof CSSStyleRule` nem `ownerNode`, porque o Vitest do repositório roda em Node, sem DOM (`vitest.config.ts` não define `environment`);
  - `useRouteStylesheet(marker)`: o mesmo `useLayoutEffect` de hoje, com contador por marcador.

  O login chama `useRouteStylesheet('.landing-root')`; a landing, `useRouteStylesheet('html.sc-landing')`. O comportamento do login não muda.
- **D-CSS2. Seletores globais com escopo** (A5): mesmo com a folha ligada, as regras de `html`, `body` e de tipo só valem com `html.sc-landing`, que a landing põe e tira (A6). `:root` e `html` viram `html.sc-landing` (0,1,1), que vence `.dark` e `:root` do app nas variáveis de mesmo nome (`--glass-bg`, `--glass-card-shadow` e outras de `tokens.css:18,50`). O resto usa `:where(html.sc-landing)`, que mantém a especificidade da fonte e não altera a cascata interna da v14.
- **D-CSS3. Preflight próprio.** A v14 foi aprovada com o preflight do Tailwind e sem a base do app (o `* { border-color }` do shadcn, por exemplo). `landing.css` inclui `tailwindcss/preflight.css` na camada `base`. Como vem depois da folha do app na mesma camada, vence as regras de mesma especificidade. A folha só fica ligada na landing (D-CSS1), então o reset não chega a `/app`. O `landing.css` atual evitava o preflight porque, quando foi escrito, a folha ficava ligada depois da visita.
- **D-CSS4. App sem as classes da landing.** `globals.css` ganha `@source not '../routes/landing';`. O app deixa de gerar `dark:text-white` e afins a partir dos arquivos da landing. Essas regras valeriam com `.dark` no `<html>`. A folha da landing gera todos os utilitários de que precisa (`@source './'`).
- **D-CSS5. Variante `dark` morta na landing** (A5): o tema do app não muda a landing.

Resíduo aceito: regras base do app que a v14 não sobrescreve continuam valendo na landing, como `touch-action: manipulation` e `color-scheme` (`light` ou `dark`, conforme o tema) em `html` (`globals.css:161-168`) e a barra de rolagem fina. A fonte não declara `color-scheme`; o teste de independência do tema mede só as cores listadas em §12.1. São regras de uso do app inteiro, e a conferência visual da task 5.2 decide se alguma aparece. Se aparecer, `PARKED_SPEC_DRIFT` com o screenshot, sem corrigir por conta própria.

Resíduo aceito: na primeira carga do chunk da landing numa sessão, a folha entra ligada no instante em que o chunk chega, antes do `useLayoutEffect`. Se a navegação para `/` mantiver a tela anterior visível enquanto o chunk carrega (por exemplo, o botão de fechar de `/login`), o preflight e as variáveis de tema da landing podem valer nessa tela por um quadro. É o mesmo comportamento da folha do login hoje, só na primeira carga, e some quando a landing monta. Não há mitigação nesta change.

Fluxo:

1. O visitante abre `/`. O chunk carrega e o CSS da landing entra ligado.
2. O `useLayoutEffect` da landing liga a folha marcada e põe `sc-landing` no `<html>`.
3. Depois, num `useEffect`, o motor monta, já com o layout final.
4. O visitante clica "Entrar", e a rota troca para `/login` sem reload.
5. A limpeza da landing roda: `ScrollCraft.destroy()`, os listeners e os contextos WebGL saem, `--sz` e `sc-landing` saem do `<html>` e a folha marcada é desligada.
6. `/login` liga a própria folha.
7. Depois do login, `/app` fica sem nenhuma das duas.

## 8. Dependências

Decisão: nenhuma dependência nova e nenhuma atualização. O código se adapta às versões do app.

| Pacote | Experimento | App | Decisão |
|---|---|---|---|
| `motion` | 15.0.2 | 12.43.0 | Manter 12. Os símbolos usados existem na 12; a task 2.1 confirma com `pnpm typecheck` e `pnpm build`. |
| `vite` / `@vitejs/plugin-react` | 8.4.3 / 6.3.1 | ^7.3.8 / ^5.2.0 | Manter. O experimento não usa recurso exclusivo do Vite 8 nem configuração de rolldown (`vite.config.ts:6-11`). |
| `lucide-react` | 1.91.0 | 1.81.0 | Manter. Se algum ícone usado não existir na 1.81, `PARKED_SPEC_DRIFT`. |
| `typescript` | 7.0.2 | ~5.9.3 | Manter, com ajustes só de tipo (A11). |
| `tailwindcss`, `@tailwindcss/vite` | 4.3.5 | ^4.3.5 | Igual. |
| `clsx`, `tailwind-merge`, `react`, fontes Fontsource | — | já no app | Igual. |

Atualizar o motion para a 15 só seria indispensável se a landing usasse API inexistente na 12, e nenhuma é usada. Isso evita mexer na animação de todo o `/app`.

## 9. Segurança e superfície pública

A CSP não muda (`public-headers.ts:20-39`). Conferência item a item:

- **Scripts:** um módulo de mesma origem e nada inline. O motor é JavaScript empacotado no chunk. Sem `eval`, `new Function`, `dangerouslySetInnerHTML` ou `<style>` injetado.
- **Estilos:** os `style={…}` do React, os `el.style` do motor e do `useScrollStory` e os estilos do motion são escritos pelo CSSOM, e a CSP já permite `'unsafe-inline'` em `style-src`.
- **Imagens:** os SVG em `data:` de `SpotlightCard.tsx:60` e `scrollcraft.css:383` passam por `img-src data:`.
- **Fontes:** os arquivos de Fontsource são empacotados pelo Vite na mesma origem (`font-src 'self'`). O teste `fonts.test.ts:18-22` já recusa fonte remota em `apps/web/src`.
- **WebGL:** canvases `webgl2` criados na página, sem worker (`worker-src 'none'`), como o `CloudShader` de hoje.
- **Rede:** nenhum `fetch` em uso. O `fetch(src)` de `scrollcraft.js:660` só roda para clipes de vídeo (`data-sc-scrub`), que a página não tem. Nenhum CDN, analytics ou fonte externa.
- **Link externo:** só `https://github.com/doglaS2` no rodapé, com `target="_blank" rel="noopener noreferrer"`, o que a política `Referrer-Policy: same-origin` já cobre. É navegação, não requisição da página.
- **Flags de teste:** `?bg=off`, `?bg=full` e `?fps` (`Backdrop.tsx:19-21`) ficam como na fonte. Só mudam o fundo e mostram um contador de fps; não leem nem escrevem dado.

`public-surface.spec.ts:61-67` abre `/sobre`, espera `[data-landing]` e as fontes, e falha em qualquer violação de CSP pelo `afterEach` global. O teste anterior do mesmo arquivo deixa o viewport em 390×844 (`:53`), onde o `Backdrop` não cria WebGL. Por isso o teste da landing ganha `await viewport(1440, 900);` no início, e passa a cobrir a landing nova com o fundo WebGL ligado. Os testes desktop de `landing.spec.ts` também cobrem a CSP pelo `afterEach` global.

## 10. Chunks

- `router.tsx` não muda: `lazy(() => import('@/routes/landing/LandingPage'))`. A chave `src/routes/landing/LandingPage.tsx` continua (`check-chunks.mjs:8`).
- `check-chunks.mjs`:
  - `FORBIDDEN` passa a `/gsap|lenis|@paper-design|scrollcraft/i`, para que o motor nunca caia num chunk alcançável por `/app/*`;
  - novo problema quando `manifest[LANDING_SRC].css` não tem exatamente um arquivo. O desligamento da folha (D-CSS1) acha uma folha só pelo marcador, e o CSS da landing precisa sair num arquivo só.
- `check-chunks.test.ts` ganha um caso para cada regra nova, e o manifest falso de `base()` ganha `css: ['assets/LandingPage-c.css']` na landing.
- O script continua fora do CI. As tasks rodam `pnpm --filter @faculdoug/web check:chunks` depois do build.

## 11. Ciclo de vida na saída da rota

Ao sair da landing pelo cliente:

- `destroy()` do motor tira os listeners, o rAF e os observers e remove `sc-ready` do `<html>` (`scrollcraft.js:1241-1271`);
- `Backdrop` tira o listener de rolagem (`Backdrop.tsx:48`);
- `useScrollStory` desliga o `ResizeObserver` (`:557`) e passa a remover `--sz` (A7);
- Fios e Aurora tiram os listeners de ponteiro e liberam o contexto WebGL (A8 e `Aurora.jsx:475`);
- `glowing-effect` e `magic-card` tiram os próprios listeners;
- a classe `sc-landing` sai e a folha marcada é desligada (A6).

As classes e os spans que o motor põe nos elementos somem junto com o DOM da landing.

Em desenvolvimento, o `StrictMode` monta, desmonta e monta de novo. O motor não divide o texto duas vezes (`el.__scSplit`), e Fios e Aurora mantêm o contexto porque o canvas continua conectado (A8).

Estado de módulo que fica entre visitas, igual à fonte: `window.ScrollCraft`, o `reduce` lido uma vez pelo motor e as flags de URL lidas quando o módulo é importado. Isso só importa para quem troca `?bg` sem recarregar, caso que a fonte também não trata.

## 12. Testes

Comando focado: `pnpm exec vitest run <arquivos>`. E2E: `FACULDOUG_PHASE=lp1 pnpm e2e <specs>`, só os afetados, com agent-browser no WSL. Playwright é proibido.

### 12.1 E2E que mudam

**`landing.spec.ts`** é reescrito. Mantém o helper `openLanding` (sai pela API, abre, espera `[data-landing]`) e cobre:

- visitante em `/` vê `h1` com "O semestre numa tela só" e fica em `/`;
- autenticado em `/` vai para `/app`;
- `/sobre` mostra a landing com e sem sessão;
- as seções `#abertura`, `#inicio`, `#grade`, `#travessia`, `#calendario` e `#entrar` existem, nessa ordem;
- em 1440×900, `nav.divider` tem 6 `a.rail__stop`, cada um com `aria-label` começando por "Ir para "; o clique na 4ª parada é disparado pelo DOM (`evalJs` com `document.querySelectorAll('nav.divider a.rail__stop')[3].click()`, como `login.spec.ts:75`), porque o trilho mostra só a parada atual (`.rail` com `height: 68vh; overflow: clip` e paradas a `64vh`, `index.css:166,184`); depois o teste espera `scrollY` ficar igual em duas leituras com 300 ms de intervalo (a rolagem é suave) e confere que o topo de `#travessia` está a até 2 px do topo da tela;
- os dois `[data-open-login]` têm texto "Entrar" e `href="/login"`; clicar no `close` leva a `/login` com `#login-matricula`;
- `.signature__name` tem o texto "FaculDoug" e a fonte computada começa por `"Syne Variable"`; `[data-landing] img` conta 0;
- `.foot a` tem `href="https://github.com/doglaS2"`, `target="_blank"`, `rel="noopener noreferrer"` e texto "Douglas Siqueira", e `.foot` diz "Projeto independente de Douglas Siqueira";
- desktop 1440×900: 3 `canvas` em `[data-landing]`; com `?bg=off`, 0; com `?bg=full`, 3; com `?fps`, `.fps` existe e o texto dele é "medindo" ou contém "fps"; em 390×844, 0 `canvas` e `.mrail` visível;
- origem: depois de rolar até o fim, toda entrada de `performance.getEntriesByType('resource')` tem `new URL(name).origin === location.origin`, e toda entrada cujo caminho começa com `/api/` é `/api/session`;
- com `reducedMotion()` em 390×844, todo `[data-sc-cue]` e todo `[data-sc-reveal]` tem `opacity` computada `1` depois de rolar até o fim (`index.css:393` da fonte, só no celular); com `reducedMotion()` em 1440×900, rolando de uma altura de tela por vez, todo `[data-sc-cue]` tem `style.transform` vazio ou `none` depois de cada passo. No desktop a fonte mantém os atos pinados e as frases de duas fases somem quando o ato passa: o motor zera só o deslocamento (`scrollcraft.js:955-962`), não a opacidade;
- isolamento:
  - na landing, exatamente uma folha ligada tem a regra `html.sc-landing` e o `<html>` tem a classe `sc-landing`;
  - depois do "Entrar" e do login pela página (navegação sem reload), nenhuma folha ligada tem regra cujo seletor contenha `sc-landing`, o `<html>` não tem `sc-landing` nem `sc-ready`, `--sz` está vazio e `window.ScrollCraft.instances.length` é 0;
  - em `/app/cadeiras/m101`, o `h2` de `[data-section="tarefas"]` tem `font-size` 16 px, a mesma conferência de `login.spec.ts:67-82`;
- independência do tema: com `theme('light')` e com `theme('dark')`, são iguais o `background-color` de `.side.com` e de `.side.sem` no ato 1, o `color` de `.hero-h1` e o `color` do primeiro `.num` visível;
- screenshots `landing-1863`, `landing-1440` e `landing-390` no topo e em cada ato, com `?bg=off` para o quadro sair estável, mais o axe com `skipContrast` em 1440 e em 390;
- a rolagem até o fim não deixa espaço em branco depois do rodapé (folga de 2 px, como `landing.spec.ts:112-133`), sem gravar vídeo.

**`login.spec.ts`**: os casos do modal (`:8-132`) passam a abrir `/login`.

- `:18-31`, `:33-43`, `:45-52` e `:106-132` continuam com a mesma verificação, mas em `[data-login-page] [data-login-panel]`. O caminho esperado depois do erro passa de `/` a `/login`.
- `:54-65` vira "o botão de fechar em `/login` volta para a landing" (`#close-login-modal` leva a `/` com `[data-landing]`).
- `:67-82` passa a logar por `/login` e mantém as duas conferências: `font-size` 16 px e nenhuma folha `.landing-root` ligada.
- `:84-102` (screenshots do modal) sai, porque `:213-231` já cobre `/login` nos dois temas e nas duas larguras.
- O helper `openModalLoggedOut` sai.

**`journey.spec.ts:48-64`**: continua abrindo `/`, rolando e clicando `[data-open-login]`, agora o do hero (`[data-open-login="hero"]`), e espera `#login-matricula` em `/login`. `maxScroll > 900` continua valendo. O axe das rotas públicas (`:203-224`) não muda.

**`public-surface.spec.ts`:** só `await viewport(1440, 900);` no início do teste da landing (§9).

**Sem mudança:** `smoke.spec.ts`, `theme.spec.ts`. Os demais specs logam pela API. `ab.ts` não muda; `scrollSection` continua sem uso, fora do escopo.

### 12.2 Unitários

- `apps/web/src/lib/route-stylesheet.test.ts` (novo), com folhas falsas:
  - desliga só as folhas com o marcador;
  - ignora folha cujo `cssRules` lança;
  - não confunde `.landing-root` com `html.sc-landing`.
- `apps/web/scripts/check-chunks.test.ts`: casos de `scrollcraft` alcançável e de CSS da landing com 0 ou 2 arquivos.
- `apps/web/src/styles/tokens.test.ts:179-189`: o teste do shader lê `components/app/CloudBackdrop.tsx`, `routes/landing/components/Fios.tsx` e `routes/landing/components/reactbits/Aurora.jsx`, com as mesmas expectativas (sem roxo legado e com `WEBGL_lose_context`). O título passa a citar Fios e Aurora no lugar de CloudShader.
- A guarda de `transition-all` (`:168-177`) não muda e passa a cobrir os arquivos novos. A guarda de licença (`:123-150`) só olha arquivos com filtro de deslocamento, e nenhum arquivo da fonte tem; os avisos da A9 são conferidos pela Verify da task 2.1 (`head -n1` de cada arquivo).

### 12.3 Execução

- Antes de cada `pnpm e2e`, rodar `netstat -ano | findstr ":4317 :4400"`. Com linha `LISTENING`, não encerrar nada, esperar 5 minutos e conferir de novo, por até 2 horas.
- Nunca rodar dois E2E ao mesmo tempo.
- Toda execução do agent-browser ocupa uma vaga em `C:\faculdoug-browser-slots` (`mkdir slot1` ou `slot2`, com `owner.txt`), espera se as duas existirem e apaga a própria vaga ao terminar. Nunca mais de 2 navegadores, sempre headless.

### 12.4 Conferência com a fonte (uma vez, fora da suíte)

O experimento é servido com `npx vite preview --host 127.0.0.1 --port 4620 --strictPort` a partir de `C:\faculdoug-scrollcraft-test\app`. O preview só lê o `dist/` que já existe. Contra o build do porte em `/sobre`:

1. **Texto:** o `textContent` de `main#topo`, com espaços colapsados, é igual nos dois. A divisão de texto do motor não muda o `textContent`.
2. **Imagem:** screenshots com `?bg=off` em 1863×925, 1440×900 e 390×844, no topo e em cada ato (desktop: posição de rolagem = `offsetTop` da seção + (`offsetHeight` da seção − `innerHeight`) / 2, que dá progresso 0,5 do ato no motor (`scrollcraft.js:857-859`); 390×844, onde os atos não são pinados (`index.css:391-392`): `offsetTop` da seção), salvas em `.e2e-screenshots/lp1/fonte/` e `.e2e-screenshots/lp1/porte/` (fora do git). Método igual nos dois lados: `prefers-reduced-motion` não é ligado; a rolagem é `window.scrollTo({ top: y, behavior: 'instant' })`; depois o executor espera `scrollY` e o `--sc-p` da seção ficarem iguais em duas leituras com 500 ms de intervalo e mais 3 s para as animações por tempo (BlurText, CountUp, NumberTicker) terminarem, e só então tira o screenshot. O executor compara par a par e lista no PR qualquer diferença visível; se houver no WSL uma ferramenta de diferença de pixel (por exemplo `compare -metric AE` do ImageMagick), o número de pixels diferentes de cada par também vai para o PR. Diferença é defeito do porte, e A1–A13 não autorizam nenhuma. O operador confere os pares antes do merge.

## 13. Acessibilidade e movimento reduzido

- A v14 já trata `prefers-reduced-motion`:
  - o `useScrollStory` vai direto aos estados finais (`useScrollStory.ts:86`);
  - o motor lê `prefers-reduced-motion` uma vez (`scrollcraft.js:142`) e tem seu bloco `@media` (`scrollcraft.css:387`);
  - o CSS da página e das cenas tem seus blocos `@media` (`index.css:349`, `scenes.css:182`);
  - Fios e Aurora desenham sem animar (`Fios.tsx:179`, `Aurora.jsx:294`);
  - `BlurText` usa `MotionConfig reducedMotion="user"`.

  O porte não acrescenta nada; o E2E confere o conteúdo visível (§12.1).
- O trilho é `nav aria-label="Progresso da página"`, cada parada tem `aria-label="Ir para …"` e o puck é `aria-hidden`. A barra do celular é `aria-hidden`.
- O axe roda com `skipContrast`, a exceção de projeto já documentada em `docs/design-system.md` §9. Se aparecer violação `serious` ou `critical` de outra regra, o executor pode corrigir só com atributo ARIA, sem mudança visível. Se a correção exigir mudança visível, `PARKED_SPEC_DRIFT`: a troca entre visual aprovado e acessibilidade é decisão do operador.

## 14. Dados das cenas

Tudo o que as cenas mostram é fictício e já vem marcado na fonte ("Ilustração com dados fictícios", `App.tsx:248,313,412`; comentário em `SemScenes.tsx:9`):

- cadeiras APS, POO, PI IV, Cálculo e Banco de Dados;
- códigos ES0101 a ES0403;
- notas, frequências 94/90/83 % e horas 210 de 240;
- cardápio do RU e resultados do Pergamum.

Não há nome de aluno, matrícula, e-mail ou dado do banco local. O único nome real é o do autor, no rodapé, a pedido dele. A landing não lê a API nem o banco, e `demo-data.ts` sai com a landing antiga (os dados da v14 vivem no próprio JSX, como na fonte).

## 15. Perguntas ao operador

Nenhuma bloqueia a aprovação. Uma resposta "sim" muda a spec, e uma spec mudada precisa de aprovação nova.

1. **Aviso "não oficial".** A landing antiga diz "Projeto independente de um aluno. Não é um sistema oficial da Unipampa." (`LandingPage.tsx:477-478`), e a v14 não diz. Padrão desta spec: cópia literal, sem o aviso. Se o operador quiser, a frase entra no rodapé `.foot` como um segundo `<p>`, com uma emenda.
2. **"Entrar" do hero.** Padrão desta spec: os dois "Entrar" levam a `/login` (§6). Na v14, o do hero rolava até o fecho. Se o operador preferir a rolagem, só o `close` vira link.

## 16. Rollout, rollback e riscos

- **Rollout:** PR para `dev`, release `dev → main` por PR, deploy automático da `main` na VPS. Sem migração, sem variável nova, sem passo na VPS.
- **Rollback:** reverter o merge. Nenhum dado depende da landing.
- **Risco:** o tema do app muda a landing por alguma variável não prevista em D-CSS2. Mitigação: o teste de independência do tema (§12.1).
- **Risco:** o CSS da landing sai em mais de um arquivo e o desligamento perde uma parte. Mitigação: regra nova do `check:chunks` (§10).
- **Risco:** fundo WebGL pesado em máquina fraca. A guarda de fps da fonte congela o fundo (`Backdrop.tsx:51-73`). No WSL o Chrome headless desenha WebGL na CPU, então os screenshots usam `?bg=off`.
- **Risco:** ícone ou API ausente nas versões do app. Mitigação: `typecheck` e `build` na task 2.1, e `PARKED_SPEC_DRIFT` em vez de atualizar.
