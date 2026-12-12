## Fingerprint desta change

O fingerprint aprovado é calculado assim, e o executor o confere na task 0.2 antes de qualquer código:

1. Para cada arquivo sob `openspec/changes/harden-public-surface/`, ler o conteúdo como UTF-8 e converter CRLF em LF.
2. Só no `tasks.md`, antes do hash, trocar cada ocorrência da regex multiline `^(\s*[-*] )\[[xX]\]` por `$1[ ]`.
3. Calcular o SHA-256 do conteúdo resultante (bytes UTF-8), em hex minúsculo.
4. Cada linha do manifest é `<hash hex minúsculo><dois espaços><path relativo à pasta da change, com />`.
5. Ordenar as linhas por path (ordem de código de caractere) e pôr `\n` depois de cada linha, inclusive a última.
6. Fingerprint = `sha256:` + SHA-256 em hex minúsculo dos bytes UTF-8 do manifest.

Comando que faz exatamente isso, no Git Bash, na raiz do repositório:

```
node -e "const fs=require('fs'),p=require('path'),c=require('crypto');const root='openspec/changes/harden-public-surface';const walk=d=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(p.join(d,e.name)):[p.join(d,e.name)]);const lines=walk(root).map(f=>{const rel=p.relative(root,f).split(p.sep).join('/');let t=fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n');if(rel==='tasks.md')t=t.replace(/^(\s*[-*] )\[[xX]\]/gm,(m,a)=>a+'[ ]');return c.createHash('sha256').update(t,'utf8').digest('hex')+'  '+rel;}).sort((a,b)=>{const x=a.slice(66),y=b.slice(66);return x<y?-1:x>y?1:0;});console.log('sha256:'+c.createHash('sha256').update(lines.map(l=>l+'\n').join(''),'utf8').digest('hex'))"
```

## Regras para todas as tasks

- Executor: só executa. Toda decisão está em `design.md`. Se algo do design não puder ser feito como escrito, se um trecho citado não existir no código, ou se um comando de `Verify` não puder rodar, parar com `PARKED_SPEC_DRIFT` e reportar, em vez de escolher outra solução.
- Shell: todo comando de shell destas tasks roda no Git Bash, na raiz do clone `C:\faculdoug-harden`, exceto os comandos de design §6.3, que rodam no WSL (distro Ubuntu), e os da seção 6, que rodam na VM.
- Comando de teste focado: `pnpm exec vitest run <arquivos>` na raiz do clone. Cada task termina com o `Verify` dela verde (código de saída 0, nenhum teste falhando e nenhum pulado além dos que já eram pulados) e com `pnpm typecheck` verde.
- Comportamento novo segue red-green: o teste da task é escrito primeiro e precisa falhar pelo motivo esperado antes do código.
- Commits em Conventional Commits, um por task, sem `Co-Authored-By` e sem mencionar Claude, IA ou Anthropic em commit, PR ou código. Texto de PR na primeira pessoa do singular ("implementei", "rodei").
- Nenhum teste automático fala com o Google, o Moodle, o GURI, o Gmail ou o Chat reais nem escreve neles: todo teste usa o `packages/mock-unipampa`.
- Nenhuma dependência nova. Sem Docker. Sem Playwright (`@playwright/test`, Playwright MCP, `@axe-core/playwright`): navegador só pelo agent-browser no WSL (distro Ubuntu), que o `pnpm e2e` já usa.
- Nenhum dado pessoal real, credencial, host real da VPS ou da VM do campus em código, fixture, log, screenshot, commit ou PR. Hosts de exemplo: `faculdoug.exemplo.ts.net`, `faculdoug.exemplo.org` e `127.0.0.1`.
- E2E: usa as portas 4317 (app) e 4400 (mock). Há outro executor nesta máquina. Nunca rodar dois E2E ao mesmo tempo, nem com outro clone ou outra sessão usando essas portas. Antes de cada E2E, rodar `netstat -ano | findstr ":4317 :4400"`: sem linha `LISTENING`, seguir; com linha `LISTENING`, não encerrar nada, esperar 5 minutos e conferir de novo, até 2 horas; passadas 2 horas, parar e reportar. Processo `node` só se encerra pelo PID que este executor iniciou (`MSYS_NO_PATHCONV=1 taskkill /PID <pid> /F`), nunca por nome.
- Violação de CSP em qualquer teste (o `afterEach` global de `apps/web/e2e/support/fixture.ts` falha com o texto da violação): parar com `PARKED_SPEC_DRIFT` e reportar o texto, o spec e o teste. Nunca mudar a CSP, nunca acrescentar exceção ao filtro de `cspViolations` e nunca desligar ou contornar o `afterEach`.
- Fase dos screenshots do E2E: `FACULDOUG_PHASE=hp1` em todo `pnpm e2e` desta change.
- PR só para `dev`. Merge só por ordem do usuário.

## 0. Aprovação e preparo

- [x] 0.1 Obter aprovação explícita do operador para proposal, design e specs antes de qualquer código.
  - Verify: a mensagem de aprovação do operador cita o fingerprint `sha256:` desta change.
- [x] 0.2 No clone `C:\faculdoug-harden`: `git fetch origin`, confirmar que a spec está na `dev` e criar a branch `feat-harden-public-surface` a partir de `origin/dev`; depois `pnpm install --frozen-lockfile`.
  - Verify: `git ls-tree -d origin/dev openspec/changes/harden-public-surface` imprime uma linha; `git rev-parse --abbrev-ref HEAD` imprime `feat-harden-public-surface`; o comando de fingerprint acima imprime exatamente o fingerprint aprovado. Qualquer diferença: parar e reportar.
- [x] 0.3 Registrar se o código de `add-chat-mail-attachments` já está na `dev`.
  - Verify: `git ls-tree origin/dev apps/web/src/routes/app/AttachmentCard.tsx` imprime uma linha (anexos na `dev`) ou nada (anexos fora). Anotar o resultado para o corpo do PR (task 7.1). Os dois casos seguem o mesmo plano (design §9).
- [x] 0.4 Conferir as âncoras do design no código da branch.
  - Verify: cada comando imprime exatamente uma linha: `git grep -n "app.get('\*', (c) => c.html(readFileSync" -- apps/server/src/app.ts`; `git grep -n "MOCK_URL}/__axe.js" -- apps/web/e2e/support/ab.ts`; `git grep -n "lastFixture.loginStatus = login.status;" -- apps/web/e2e/support/fixture.ts`; `git grep -n "FACULDOUG_WEB_DIST: webDist" -- apps/web/e2e/support/global-setup.ts`; `git grep -n "^### Atualização automática" -- docs/guia-de-configuracao.md`; `git grep -n "Falha em qualquer checagem devolve" -- docs/arquitetura.md`. Outro número de linhas: parar e reportar.

## 1. Cabeçalhos do servidor

- [x] 1.1 Criar `apps/server/src/public-headers.ts` com `inlineScriptHashes`, `appPageCsp`, `injectOriginTags`, `DEFAULT_CSP`, `publicHeaders` e `appPageHandler`, exatamente como em design §4, e o teste de design §8.1.
  - Covers: `public-surface :: Security Response Headers :: Unhandled error carries the headers`; `public-surface :: Security Response Headers :: Microphone stays available to the app itself`; `public-surface :: App Page Content Security Policy :: Inline theme scripts are allowed by hash`; `public-surface :: App Page Content Security Policy :: Attachment previews are allowed`; `public-surface :: Strict Transport Security On Public Host` (os quatro cenários); `public-surface :: Link Preview Metadata :: No absolute tags without public origin`
  - Touch: `apps/server/src/public-headers.ts`, `apps/server/src/public-headers.test.ts`
  - Verify: `pnpm exec vitest run apps/server/src/public-headers.test.ts`
  - Aceite: todos os casos de design §8.1 presentes e verdes, com as strings de CSP e de cabeçalho escritas por extenso no teste.
- [x] 1.2 Ligar os middlewares e o handler da página em `createApp`, como em design §5, e acrescentar o `describe` de design §8.2.
  - Covers: `public-surface :: Security Response Headers :: API response carries the headers`; `public-surface :: Security Response Headers :: Rejected request carries the headers`; `public-surface :: Security Response Headers :: Google callback redirect carries the headers`; `public-surface :: App Page Content Security Policy :: Every SPA path gets the page policy`; `public-surface :: Strict Transport Security On Public Host :: Public host gets HSTS`; `public-surface :: Strict Transport Security On Public Host :: Local host gets no HSTS`; `public-surface :: Strict Transport Security On Public Host :: No public origin means no HSTS`; `public-surface :: Link Preview Metadata :: Preview tags with public origin`
  - Touch: `apps/server/src/app.ts`, `apps/server/src/app.test.ts`
  - Verify: `pnpm exec vitest run apps/server/src/app.test.ts apps/server/src/public-headers.test.ts`
  - Aceite: casos A a K de design §8.2 verdes; os testes existentes de `app.test.ts` passam sem nenhuma mudança neles; `git diff origin/dev -- apps/server/src/security.ts` vazio.

## 2. Página e arquivos públicos

- [x] 2.1 Acrescentar as 7 linhas de design §6.1 em `apps/web/index.html` e criar `apps/web/public/robots.txt` com o conteúdo de design §6.2.
  - Covers: `public-surface :: Link Preview Metadata`; `public-surface :: Crawler Policy :: robots.txt is served`
  - Touch: `apps/web/index.html`, `apps/web/public/robots.txt`, `apps/web/src/app-icon.test.ts`
  - Verify: `pnpm exec vitest run apps/web/src/app-icon.test.ts`
  - Aceite: os três primeiros casos de design §8.3 verdes; `git diff origin/dev -- apps/web/index.html` só acrescenta as 7 linhas.
- [x] 2.2 Criar `docs/designs/og-image/og-image.html` conforme design §6.3 e gerar `apps/web/public/og-image.png` com os comandos de lá.
  - Covers: `public-surface :: Link Preview Metadata :: Preview tags with public origin`
  - Touch: `docs/designs/og-image/og-image.html`, `apps/web/public/og-image.png`, `apps/web/src/app-icon.test.ts`
  - Verify: o `eval` de design §6.3 imprimiu `true` antes do screenshot; `pnpm exec vitest run apps/web/src/app-icon.test.ts`.
  - Aceite: caso do PNG de design §8.3 verde (1200×630); abrir o PNG e confirmar as três linhas de texto de design §6.3, nas cores dali, na Geist. Imagem diferente: refazer pelo template, sem editar o PNG à mão.

## 3. Documentação

- [x] 3.1 Inserir `### Proteger a VM` em `docs/guia-de-configuracao.md` com o texto exato de design §7.1 e criar o `describe` de design §7.2.
  - Covers: `server-operations :: VM Hardening Guide` (os três cenários)
  - Touch: `docs/guia-de-configuracao.md`, `scripts/guia.test.ts`
  - Verify: `pnpm exec vitest run scripts/guia.test.ts`
  - Aceite: o `describe` novo e todos os existentes verdes, sem mudança nos existentes.
- [x] 3.2 Acrescentar os itens de design §7.3 em `docs/arquitetura.md` §5.3.
  - Covers: documentação durável de `public-surface`
  - Touch: `docs/arquitetura.md`
  - Verify: `git grep -n "microphone=(self)" -- docs/arquitetura.md` imprime uma linha, dentro de §5.3.
  - Aceite: os quatro itens de design §7.3 logo depois do item do 403, texto exato.

## 4. E2E

- [x] 4.1 Infraestrutura: `watchCsp`, `cspViolations` e `MAIL_SRCDOC_IMAGE_BLOCK` em `ab.ts`, `axe()` da mesma origem, cópia do `dist` com `__axe.js` no `global-setup.ts` e a checagem global no `fixture.ts`, como em design §8.5.
  - Covers: `public-surface :: App Page Content Security Policy :: App navigation raises no violation` (infraestrutura)
  - Touch: `apps/web/e2e/support/ab.ts`, `apps/web/e2e/support/fixture.ts`, `apps/web/e2e/support/global-setup.ts`
  - Verify: `pnpm build` e `FACULDOUG_PHASE=hp1 pnpm e2e hours theme mail.spec`, com as portas livres (regra de E2E acima).
  - Aceite: os três specs verdes (`hours` chama `axe()`; `theme` usa os scripts inline; `mail.spec` abre o e-mail com imagem remota bloqueada e "Mostrar imagens"). O número impresso por `ls -d "$TEMP"/faculdoug-e2e-web-* 2>/dev/null | wc -l` depois do E2E é igual ao impresso antes dele.
- [x] 4.2 Criar `apps/web/e2e/public-surface.spec.ts` com os passos de design §8.4.
  - Covers: `public-surface :: App Page Content Security Policy :: Inline theme scripts are allowed by hash`; `public-surface :: App Page Content Security Policy :: App navigation raises no violation`; `public-surface :: Crawler Policy :: robots.txt is served`; `public-surface :: Link Preview Metadata :: Preview tags with public origin`; `public-surface :: Security Response Headers :: API response carries the headers`
  - Touch: `apps/web/e2e/public-surface.spec.ts`
  - Verify: `FACULDOUG_PHASE=hp1 pnpm e2e public-surface`, com as portas livres.
  - Aceite: os quatro `it` de design §8.4, com os 7 passos, verdes, inclusive o passo 7 (o detector acusa a violação provocada).
- [x] 4.3 Prova de que o navegador não faz `fetch` para outra origem (design §8.6).
  - Covers: `public-surface :: App Page Content Security Policy` (justificativa de `connect-src 'self'`)
  - Touch: nenhum arquivo
  - Verify: o comando `git grep` de design §8.6.
  - Aceite: a saída cumpre o critério de design §8.6 e vai colada no corpo do PR.

## 5. Gates

- [x] 5.1 `pnpm lint`
  - Verify: código de saída 0.
- [x] 5.2 `pnpm typecheck`
  - Verify: código de saída 0.
- [x] 5.3 `pnpm test`
  - Verify: código de saída 0, nenhum teste falhando.
- [x] 5.4 `pnpm build`
  - Verify: código de saída 0; `apps/web/dist/robots.txt` e `apps/web/dist/og-image.png` existem.
- [x] 5.5 `pnpm check:secrets`
  - Verify: código de saída 0.
- [x] 5.6 E2E completo: `FACULDOUG_PHASE=hp1 pnpm e2e`, com as portas livres (regra de E2E acima). Ele cobre sob a CSP real e com a checagem global: login e logout (`login.spec.ts`, `multi-user.spec.ts`), admin com TOTP (`admin.spec.ts`), ida e volta do Google (`google-account.spec.ts`), envio ao Moodle (`submission.spec.ts`), leitor de e-mail (`mail.spec.ts`) e, se os anexos já estiverem na branch, as prévias deles.
  - Verify: código de saída 0. Exceção única: se a única falha for `apps/web/e2e/chat.spec.ts:94` (`expected 'flow-end' to be 'flex-end'`, falha anterior do HeadlessChrome 160 do agent-browser), registrar no corpo do PR com a saída literal e seguir. Não alterar essa asserção. Qualquer outra falha: parar e reportar; violação de CSP segue a regra de violação acima.
  - Aceite: anotar no PR o tempo total da suíte.
- [x] 5.7 `npx openspec validate harden-public-surface --strict --no-interactive`
  - Verify: imprime `Change 'harden-public-surface' is valid`.

## 6. Operação (com o operador presente, depois do deploy da `main` na VPS)

Estes passos valem para a VPS atual. A VM do campus executa a mesma seção `### Proteger a VM` e a mesma conferência de cabeçalhos quando a change dela publicar o app. Os comandos de shell rodam na VM; os de navegador, no aparelho do operador.

- [ ] 6.1 Conferir os cabeçalhos no host de `FACULDOUG_PUBLIC_ORIGIN`.
  - Verify: na VM, `ORIGIN="$(sudo sed -n 's/^FACULDOUG_PUBLIC_ORIGIN=//p' /etc/faculdoug/env)"`, `H="${ORIGIN#https://}"; H="${H%/}"` (a variável aceita barra final, `apps/server/src/config.ts:87`) e `curl -sI -H "Host: $H" http://127.0.0.1:4317/app`. A saída precisa ter `strict-transport-security: max-age=31536000`, `x-frame-options: DENY`, `permissions-policy: camera=(), microphone=(self), geolocation=()` e uma linha que começa com `content-security-policy: default-src 'self'; script-src 'self' 'sha256-`. `curl -s -H "Host: $H" http://127.0.0.1:4317/robots.txt` imprime o conteúdo de design §6.2. `curl -sI http://127.0.0.1:4317/ | grep -ci '^strict-transport-security'` imprime `0`.
  - Aceite: no Chrome de desktop do operador, dentro da rede que alcança o endereço público, o endereço de `FACULDOUG_PUBLIC_ORIGIN` seguido de `/app` abre; na aba Network do DevTools, a resposta do documento tem `strict-transport-security: max-age=31536000`; a tela de configurações abre; e o console não mostra "Content Security Policy". Se a `main` implantada já tem os anexos (`git -C /opt/faculdoug ls-tree HEAD apps/web/src/routes/app/AttachmentCard.tsx` imprime uma linha), o operador também abre no Chrome de desktop a prévia de um PDF anexado e confirma que o PDF aparece e o console continua sem "Content Security Policy". No Safari do iPhone, o operador abre o endereço público, entra com a própria matrícula e cria uma nota em Anotações: a nota aparece e nenhum erro de permissão é mostrado (uma recusa por `Origin` seria 403). No Safari do iPhone e no Firefox do computador, o operador abre em E-mail uma mensagem com corpo HTML e confirma que o corpo aparece; depois clica "Mostrar imagens" e confirma que as imagens aparecem. O operador registra no PR desta change, em comentário, o resultado de cada navegador (Chrome, Safari do iPhone, Firefox) em cada conferência desta task. Se alguma falhar, o operador para e reporta, e ninguém muda cabeçalho nem CSP: o operador abre uma emenda desta spec.
- [ ] 6.2 O operador executa os cinco passos de `### Proteger a VM` na VPS, na ordem, com a sessão SSH aberta até o fim do passo 2.
  - Verify: cada verificação do passo, com o resultado literal escrito no guia (`chave-ok`; as três linhas de `sshd -T`; `Permission denied (publickey).`; `Status: active` e `22/tcp (OpenSSH)` com `ALLOW IN`; `APT::Periodic::Unattended-Upgrade "1";` e `enabled`; `127.0.0.1:4317`; sem `Funnel on`; `strict-transport-security: max-age=31536000`; hashes da chave iguais).
  - Aceite: se o `chave-ok` ou o app falhar depois do passo 1 ou 2, o operador roda o rollback literal do passo na sessão aberta e a task fica aberta.

## 7. Entrega e ordem de merge com `add-chat-mail-attachments`

- [ ] 7.1 Antes de abrir o PR: `git fetch origin`. Se `origin/dev` andou desde a criação da branch, `git merge origin/dev` (sem rebase, sem push forçado). Conflito só em `apps/server/src/app.test.ts`: resolver mantendo os blocos inteiros dos dois lados. Conflito em qualquer outro arquivo: parar e reportar. Se o merge trouxe o código dos anexos (`git ls-tree HEAD apps/web/src/routes/app/AttachmentCard.tsx` imprime uma linha e o resultado da task 0.3 era vazio), repetir as tasks 5.1 a 5.7 inteiras. Depois, push da branch e PR para `dev`, com corpo na primeira pessoa contendo: o resultado da task 0.3 e o do `git ls-tree` acima; a saída da task 4.3; o tempo e o resultado da task 5.6 (com a nota do `chat.spec.ts:94`, se houver); e a frase "Se `add-chat-mail-attachments` entrar na `dev` depois deste PR, o PR dela roda o E2E completo sobre esta CSP."
  - Verify: `gh pr view --json baseRefName,state` mostra `dev` e `OPEN`; `gh pr view --json body -q .body | grep -ciE 'claude|anthropic|\bIA\b'` imprime `0`.
  - Aceite: enquanto este PR estiver aberto, toda vez que `origin/dev` receber o merge de `add-chat-mail-attachments`, repetir esta task. O merge do PR só acontece por ordem do usuário.
- [ ] 7.2 (Operador.) Se este PR for mergeado na `dev` antes do PR de `add-chat-mail-attachments`, o operador manda o executor dos anexos, antes de abrir o PR dele, rodar `git fetch origin`, `git merge origin/dev` (sem rebase, sem push forçado) e o E2E completo `FACULDOUG_PHASE=hp1 pnpm e2e`. No merge vale a regra de conflito da task 7.1: conflito só em `apps/server/src/app.test.ts` (os anexos editam `app.test.ts:398-411`), resolvido mantendo os blocos inteiros dos dois lados; conflito em qualquer outro arquivo, inclusive `docs/arquitetura.md`, parar e reportar. No E2E valem a regra de portas e a regra de violação de CSP desta change (parar e reportar, sem mudar a CSP nem o filtro). Se o PR dos anexos for mergeado antes deste, a parte do E2E desta task não tem ação, porque a task 7.1 cobre; a conferência manual do PDF descrita no Aceite vale nos dois casos.
  - Verify: o operador registra no PR desta change, em comentário, qual entrou primeiro e, no primeiro caso, o resultado do E2E completo dos anexos com esta CSP.
  - Aceite: o E2E completo com as duas changes juntas rodou verde (com a exceção única do `chat.spec.ts:94`) antes do merge da segunda. Depois que os anexos estiverem implantados na VPS, qualquer que seja a ordem, o operador abre a prévia de um PDF anexado no Chrome de desktop, no Firefox do computador e no Safari do iPhone e registra no PR desta change, por navegador, se o PDF aparece e se o console do Chrome e o do Firefox mostram "Content Security Policy". Se o PDF não aparecer em um deles, o operador para e reporta, e ninguém muda a CSP: o operador abre uma emenda desta spec para aprovação.

## Cobertura

| Requirement | Tarefas |
|---|---|
| Security Response Headers | 1.1, 1.2, 4.2, 5.6, 6.1 |
| App Page Content Security Policy | 1.1, 1.2, 4.1, 4.2, 4.3, 5.6, 6.1 |
| Strict Transport Security On Public Host | 1.1, 1.2, 6.1 |
| Link Preview Metadata | 1.1, 1.2, 2.1, 2.2, 4.2 |
| Crawler Policy | 2.1, 4.2, 6.1 |
| VM Hardening Guide | 3.1, 6.2 |
