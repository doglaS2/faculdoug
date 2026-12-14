## Fingerprint desta change

O fingerprint aprovado é calculado assim, e o executor o confere na task 0.2 antes de qualquer código:

1. Para cada arquivo sob `openspec/changes/port-scrollcraft-landing/`, ler o conteúdo como UTF-8 e converter CRLF em LF.
2. Só no `tasks.md`, antes do hash, trocar cada ocorrência da regex multiline `^(\s*[-*] )\[[xX]\]` por `$1[ ]`.
3. Calcular o SHA-256 do conteúdo resultante (bytes UTF-8), em hex minúsculo.
4. Cada linha do manifest é `<hash hex minúsculo><dois espaços><path relativo à pasta da change, com />`.
5. Ordenar as linhas por path (ordem de código de caractere) e pôr `\n` depois de cada linha, inclusive a última.
6. Fingerprint = `sha256:` + SHA-256 em hex minúsculo dos bytes UTF-8 do manifest.

Comando que faz exatamente isso, no Git Bash, na raiz do repositório:

```
node -e "const fs=require('fs'),p=require('path'),c=require('crypto');const root='openspec/changes/port-scrollcraft-landing';const walk=d=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(p.join(d,e.name)):[p.join(d,e.name)]);const lines=walk(root).map(f=>{const rel=p.relative(root,f).split(p.sep).join('/');let t=fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n');if(rel==='tasks.md')t=t.replace(/^(\s*[-*] )\[[xX]\]/gm,(m,a)=>a+'[ ]');return c.createHash('sha256').update(t,'utf8').digest('hex')+'  '+rel;}).sort((a,b)=>{const x=a.slice(66),y=b.slice(66);return x<y?-1:x>y?1:0;});console.log('sha256:'+c.createHash('sha256').update(lines.map(l=>l+'\n').join(''),'utf8').digest('hex'))"
```

## Regras para todas as tasks

- Executor: só executa. Toda decisão está em `design.md`. Se algo do design não puder ser feito como escrito, se um trecho citado não existir no código ou na fonte, se o porte exigir mudança fora das adaptações A1–A13 (design §5), ou se um comando de `Verify` não puder rodar, parar com `PARKED_SPEC_DRIFT` e reportar, em vez de escolher outra solução.
- Fonte aprovada: `C:\faculdoug-scrollcraft-test\app`, só leitura. Nada de `npm install`, `vite build`, edição ou arquivo novo nessa pasta. As pastas `v2` a `v13` ao lado dela não são fonte.
- Cópia literal: o visual da v14 não muda. Nada de corrigir contraste, trocar cor, mexer em espaçamento ou "melhorar" animação.
- Shell: todo comando roda no Git Bash, na raiz de um clone novo da `dev` (task 0.2).
- Comando de teste focado: `pnpm exec vitest run <arquivos>` na raiz do clone. Cada task termina com o `Verify` dela verde (código de saída 0, nenhum teste falhando e nenhum pulado além dos que já eram pulados) e com `pnpm typecheck` verde.
- Comportamento novo segue red-green: o teste da task é escrito primeiro e precisa falhar pelo motivo esperado antes do código.
- Commits em Conventional Commits, um por task, sem `Co-Authored-By` e sem atribuição a ferramenta de geração de código em commit, PR ou código. Texto de PR na primeira pessoa do singular ("portei", "rodei").
- Nenhuma dependência nova e nenhuma atualização de dependência (design §8). Sem Docker. Sem Playwright (`@playwright/test`, Playwright MCP, `@axe-core/playwright`): navegador só pelo agent-browser no WSL, que o `pnpm e2e` já usa.
- Nenhum dado pessoal real, matrícula real, senha ou credencial em código, fixture, log, screenshot, commit ou PR. O único nome real permitido é o do rodapé aprovado ("Douglas Siqueira", link `https://github.com/doglaS2`).
- Navegador: toda execução do agent-browser (E2E ou conferência) ocupa uma vaga criada de forma atômica em `C:\faculdoug-browser-slots` (`mkdir slot1` ou `mkdir slot2`, com `owner.txt`). Se as duas existirem, esperar. Apagar a própria vaga ao terminar. Nunca mais de 2 navegadores ao mesmo tempo, sempre headless (nunca `--headed`).
- E2E: usa as portas 4317 (app) e 4400 (mock), reservadas para E2E. Nunca rodar dois E2E ao mesmo tempo, nem com outro clone ou outra sessão usando essas portas. Antes de cada E2E, rodar `netstat -ano | findstr ":4317 :4400"`. Sem linha `LISTENING`, seguir. Com linha `LISTENING`, não encerrar nada, esperar 5 minutos e conferir de novo, por até 2 horas; passadas 2 horas, parar e reportar. Processo `node` só se encerra pelo PID que este executor iniciou (`MSYS_NO_PATHCONV=1 taskkill /PID <pid> /F`), nunca por nome.
- Rodar só os specs E2E afetados (`landing`, `login`, `journey`, `public-surface`), nunca a suíte inteira.
- Violação de CSP em qualquer teste E2E: parar com `PARKED_SPEC_DRIFT` e reportar o texto. Esta change não muda a CSP.
- Fase dos screenshots do E2E: `FACULDOUG_PHASE=lp1` em todo `pnpm e2e` desta change.
- Arquivos novos e editados em LF.
- PR só para `dev`. Merge só por ordem do operador.

## 0. Aprovação e preparo

- [x] 0.1 Obter aprovação explícita do operador para proposal, design e specs antes de qualquer código.
  - Verify: a mensagem de aprovação do operador cita o fingerprint `sha256:` desta change e responde às duas perguntas de design §15 (aceite do padrão ou alternativa).
- [x] 0.2 Clonar o repositório numa pasta nova, `git fetch origin`, confirmar que a spec está na `dev` e criar a branch `feat-scrollcraft-landing` a partir de `origin/dev`; depois `pnpm install --frozen-lockfile`.
  - Verify: `git ls-tree -d origin/dev openspec/changes/port-scrollcraft-landing` imprime uma linha; `git rev-parse --abbrev-ref HEAD` imprime `feat-scrollcraft-landing`; o comando de fingerprint acima imprime exatamente o fingerprint aprovado. Qualquer diferença: parar e reportar.
- [x] 0.3 Conferir a fonte e as âncoras do design.
  - Verify: para cada arquivo da tabela de design §2, `tr -d '\r' < "C:/faculdoug-scrollcraft-test/app/src/<arquivo>" | sha256sum` imprime o hash da tabela. Cada comando imprime exatamente uma linha: `git grep -n "const LandingPage = lazy(() => import('@/routes/landing/LandingPage'));" -- apps/web/src/router.tsx`; `git grep -n "export const LANDING_SRC = 'src/routes/landing/LandingPage.tsx';" -- apps/web/scripts/check-chunks.mjs`; `git grep -n "import { useLandingStylesheet } from '@/routes/landing/useLandingStylesheet';" -- apps/web/src/routes/login/LoginPage.tsx`; `git grep -n "const landingShader = readFileSync" -- apps/web/src/styles/tokens.test.ts`; `git grep -n "'apps/web/src/components/magicui/\*\*'," -- eslint.config.js`; `git grep -n "^@custom-variant dark" -- apps/web/src/styles/globals.css`. `ls "C:/Users/dougx/scrollcraft-src/LICENSE"` lista o arquivo. Outro resultado: parar e reportar.

## 1. Login fora da landing e folha por rota

- [ ] 1.1 Criar `apps/web/src/lib/route-stylesheet.ts` (`setMarkedSheetsDisabled` e `useRouteStylesheet`) e o teste dele; mover `LoginPanel.tsx` e `landing.css` (como `login.css`) para `apps/web/src/routes/login/` com `git mv`; `LoginPage.tsx` passa a importar `./LoginPanel`, `./login.css` e `useRouteStylesheet('.landing-root')`; apagar `useLandingStylesheet.ts`.
  - Covers: `landing-page :: Landing Styles Stay On The Landing :: Leaving the landing without a reload` (base do mecanismo)
  - Touch: `apps/web/src/lib/route-stylesheet.ts`, `apps/web/src/lib/route-stylesheet.test.ts`, `apps/web/src/routes/login/LoginPage.tsx`, `apps/web/src/routes/login/LoginPanel.tsx`, `apps/web/src/routes/login/login.css`, `apps/web/src/routes/landing/LandingPage.tsx` (antigo: passa a importar `LoginPanel`, `login.css` e `useRouteStylesheet('.landing-root')` de `routes/login` e `lib`; o visual dele entre esta task e a 2.1 não importa, porque a 2.1 o apaga), design §4 e §7 (D-CSS1)
  - Verify: `pnpm exec vitest run apps/web/src/lib/route-stylesheet.test.ts` cobre os três casos de design §12.2; depois de `git add -A`, `git diff --cached -M --name-status origin/dev -- apps/web/src/routes/landing/LoginPanel.tsx apps/web/src/routes/landing/landing.css apps/web/src/routes/login/LoginPanel.tsx apps/web/src/routes/login/login.css` imprime duas linhas, ambas começando com `R100`; `git grep -n "useLandingStylesheet" -- apps/web/src` não imprime nada; `pnpm build`.

## 2. Porte da landing

- [ ] 2.1 Copiar a fonte para `apps/web/src/routes/landing/` conforme o mapa de design §4, aplicando A1–A13 (design §5) e nada mais; apagar o `LandingPage.tsx` antigo, `CloudShader.tsx`, `DashboardPreview.tsx` e `demo-data.ts`; acrescentar `'apps/web/src/routes/landing/components/**'` a `ignores` em `eslint.config.js`; criar `docs/designs/LICENSE-scrollcraft.md` com o texto MIT de `C:\Users\dougx\scrollcraft-src\LICENSE`; atualizar o teste de shader de `tokens.test.ts` (design §12.2).
  - Covers: `landing-page :: Approved Source Fidelity :: Text matches the approved source`; `landing-page :: Desktop Split Story` (todos); `landing-page :: Phone Curtain Flow :: Phone layout`; `landing-page :: Animated Background` (todos); `landing-page :: Reduced Motion` (todos); `landing-page :: Brand And Footer` (todos); `landing-page :: Login Entry From The Landing :: Closing call to action opens the login page`; `landing-page :: Login Entry From The Landing :: Hero call to action opens the login page`; `landing-page :: Same-Origin Landing Under The Current Policy :: No policy violation on the landing`; `landing-page :: Fictitious Illustration Data :: Landing makes no API request`
  - Touch: `apps/web/src/routes/landing/**`, `eslint.config.js`, `docs/designs/LICENSE-scrollcraft.md`, `apps/web/src/styles/tokens.test.ts`
  - Verify: para cada arquivo portado, `diff <(tr -d '\r' < "C:/faculdoug-scrollcraft-test/app/src/<fonte>") apps/web/src/routes/landing/<destino>` só mostra linhas que uma adaptação A1–A13 explica, e o PR lista cada trecho com a adaptação correspondente; `grep -rnE "transition-all|from ['\"]@/|ScrollCraft\.mount\(document\.body\)" apps/web/src/routes/landing` não imprime nada; para cada arquivo da A9, `head -n1 <arquivo> | grep -cF "<aviso exato da A9>"` imprime `1`; `pnpm exec vitest run apps/web/src/styles/tokens.test.ts apps/web/src/styles/fonts.test.ts`; `pnpm lint`; `pnpm typecheck`; `pnpm build`.
- [ ] 2.2 Isolar o CSS: aplicar A5 em `landing.css` e `engine/scrollcraft.css`, ligar `useRouteStylesheet('html.sc-landing')` e a classe `sc-landing` (A6), limpar `--sz` (A7) e acrescentar `@source not '../routes/landing';` em `apps/web/src/styles/globals.css` logo depois de `@custom-variant dark`.
  - Covers: `landing-page :: Landing Styles Stay On The Landing` (todos)
  - Touch: `apps/web/src/routes/landing/landing.css`, `apps/web/src/routes/landing/engine/scrollcraft.css`, `apps/web/src/routes/landing/LandingPage.tsx`, `apps/web/src/routes/landing/useScrollStory.ts`, `apps/web/src/styles/globals.css`, design §5 (A5–A7) e §7
  - Verify: `grep -nE "^\s*(:root|html|body|\*|\*::before|\*::after|img|video|canvas|svg|button|input|select|textarea|main|::selection|:focus-visible|:where\(a\)|:where\(table)\s*[{,]" apps/web/src/routes/landing/landing.css apps/web/src/routes/landing/engine/scrollcraft.css` não imprime nada (seletor global sem escopo); `grep -nE "\{\s*(:root|html|body|\*)\s*[{,]" apps/web/src/routes/landing/landing.css apps/web/src/routes/landing/engine/scrollcraft.css` também não imprime nada (regra de uma linha dentro de `@media`, como `scrollcraft.css:98` da fonte); `grep -nE "^\s*video\[" apps/web/src/routes/landing/engine/scrollcraft.css` não imprime nada (seletor de tipo com atributo, A5); `grep -c "^html.sc-landing {" apps/web/src/routes/landing/landing.css` imprime 1 ou mais; `pnpm build`; o arquivo CSS listado em `apps/web/dist/.vite/manifest.json` para `src/routes/landing/LandingPage.tsx` contém `html.sc-landing` e não contém `:is(.dark`.

## 3. Chunks

- [ ] 3.1 `check-chunks.mjs`: `scrollcraft` em `FORBIDDEN` e um único CSS no chunk da landing; casos novos em `check-chunks.test.ts` (design §10).
  - Covers: `landing-page :: Landing In Its Own Chunk :: Engine reachable from the app entry`; `landing-page :: Landing In Its Own Chunk :: Landing styles split in two files`
  - Touch: `apps/web/scripts/check-chunks.mjs`, `apps/web/scripts/check-chunks.test.ts`
  - Verify: `pnpm exec vitest run apps/web/scripts/check-chunks.test.ts`; `pnpm build` e `pnpm --filter @faculdoug/web check:chunks` com código de saída 0.

## 4. E2E

- [ ] 4.1 Reescrever `apps/web/e2e/landing.spec.ts` (design §12.1).
  - Covers: `landing-page :: Landing Routes` (todos); `landing-page :: Desktop Split Story` (todos); `landing-page :: Phone Curtain Flow :: Phone layout`; `landing-page :: Animated Background` (todos); `landing-page :: Reduced Motion` (todos); `landing-page :: Brand And Footer` (todos); `landing-page :: Login Entry From The Landing :: Closing call to action opens the login page`; `landing-page :: Landing Styles Stay On The Landing` (todos); `landing-page :: Fictitious Illustration Data :: Landing makes no API request`; `landing-page :: Same-Origin Landing Under The Current Policy :: Every resource from the same origin`; `landing-page :: Landing Accessibility` (todos)
  - Touch: `apps/web/e2e/landing.spec.ts`
  - Verify: `pnpm build` e `FACULDOUG_PHASE=lp1 pnpm e2e landing`, com as portas livres; os screenshots `landing-1863`, `landing-1440` e `landing-390` existem em `.e2e-screenshots/lp1/`.
- [ ] 4.2 `login.spec.ts` sem modal e `journey.spec.ts` pelo CTA até `/login` (design §12.1).
  - Covers: `landing-page :: Login Entry From The Landing :: Hero call to action opens the login page`; `landing-page :: Login Entry From The Landing :: Closing the login page returns to the landing`; `landing-page :: Same-Origin Landing Under The Current Policy :: No policy violation on the landing`
  - Touch: `apps/web/e2e/login.spec.ts`, `apps/web/e2e/journey.spec.ts`, `apps/web/e2e/public-surface.spec.ts` (só `await viewport(1440, 900);` no início do teste da landing, design §9)
  - Verify: `git grep -n "openModalLoggedOut\|role=\"dialog\"\] \[data-login-panel" -- apps/web/e2e` não imprime nada; `pnpm build` e `FACULDOUG_PHASE=lp1 pnpm e2e login journey public-surface`, com as portas livres.

## 5. Conferência com a fonte e documentação

- [ ] 5.1 Conferência de texto (design §12.4, item 1): servir a fonte com `npx vite preview --host 127.0.0.1 --port 4620 --strictPort` a partir de `C:\faculdoug-scrollcraft-test\app` e o build do porte; comparar o `textContent` de `main#topo` com `?bg=off` nos dois.
  - Covers: `landing-page :: Approved Source Fidelity :: Text matches the approved source`
  - Verify: os dois textos, com espaços colapsados, são iguais; o comando e o resultado vão para o PR. Depois da conferência, `ls -la --time-style=full-iso C:/faculdoug-scrollcraft-test/app/dist/index.html` continua com a data 2026-12-14 14:56:19 (a fonte não foi reconstruída).
- [ ] 5.2 Conferência de imagem (design §12.4, item 2) nas três telas, no topo e com cada ato pinado, fonte e porte com `?bg=off`, com o método de rolagem e espera do design.
  - Covers: `landing-page :: Approved Source Fidelity :: Layout matches at the reference viewports`
  - Verify: `.e2e-screenshots/lp1/fonte/` e `.e2e-screenshots/lp1/porte/` têm o mesmo número de arquivos (3 telas × 7 posições = 21 cada); o PR lista, par a par, "igual" ou a diferença com o arquivo; nenhuma diferença listada. Diferença encontrada: `PARKED_SPEC_DRIFT` com os dois arquivos, sem corrigir por conta própria fora de A1–A13.
- [ ] 5.3 Atualizar `docs/design-system.md` (tabela de designs: `/` e `/sobre` vêm do experimento ScrollCraft v14 portado em `apps/web/src/routes/landing/`, e `docs/designs/landing/landingpage.html` fica só para `/login`; tabela de fontes; §6.1 último item; §8 item 5 com `scrollcraft`; §10 último item) e `docs/arquitetura.md` (`:339`, `:356`, `:358`).
  - Verify: `git grep -n "CloudShader\|DashboardPreview\|modal de login" -- docs/design-system.md docs/arquitetura.md` não imprime nada; `git grep -n "scrollcraft" -- docs/design-system.md docs/arquitetura.md` imprime ao menos uma linha em cada arquivo.

## 6. Validação

- [ ] 6.1 Gates: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm --filter @faculdoug/web check:chunks` e `pnpm check:secrets`.
  - Verify: todos com código de saída 0.
- [ ] 6.2 `npx openspec validate port-scrollcraft-landing --strict --no-interactive`.
  - Verify: imprime que a change é válida.
- [ ] 6.3 Abrir o PR para `dev` com o fingerprint aprovado, a lista das adaptações aplicadas por arquivo (task 2.1) e o resultado das tasks 5.1 e 5.2. O operador confere os pares de screenshots antes do merge.
  - Verify: `gh pr view --json baseRefName,body` mostra `baseRefName` `dev` e o fingerprint no corpo; o corpo não tem atribuição a ferramenta de geração de código.

## Cobertura

| Requirement | Tasks |
|---|---|
| Landing Routes | 4.1 |
| Approved Source Fidelity | 2.1, 5.1, 5.2 |
| Desktop Split Story | 2.1, 4.1 |
| Phone Curtain Flow | 2.1, 4.1 |
| Animated Background | 2.1, 4.1 |
| Reduced Motion | 2.1, 4.1 |
| Brand And Footer | 2.1, 4.1 |
| Login Entry From The Landing | 2.1, 4.1, 4.2 |
| Landing Styles Stay On The Landing | 1.1, 2.2, 4.1 |
| Same-Origin Landing Under The Current Policy | 2.1, 4.1, 4.2 (`public-surface`) |
| Landing In Its Own Chunk | 3.1 |
| Fictitious Illustration Data | 2.1, 4.1 |
| Landing Accessibility | 4.1, 4.2 (`journey` axe) |
