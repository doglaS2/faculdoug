## Fingerprint desta change

O executor confere o fingerprint aprovado na task 0.2, antes de escrever qualquer código. O cálculo é este:

1. Para cada arquivo sob `openspec/changes/add-chat-search/`, ler o conteúdo como UTF-8 e converter CRLF em LF.
2. Só no `tasks.md`, antes do hash, trocar cada ocorrência da regex multiline `^(\s*[-*] )\[[xX]\]` por `$1[ ]`.
3. Calcular o SHA-256 do conteúdo resultante (bytes UTF-8), em hex minúsculo.
4. Montar uma linha de manifest por arquivo: `<hash hex minúsculo><dois espaços><path relativo à pasta da change, com />`.
5. Ordenar as linhas por path (ordem de código de caractere) e pôr `\n` depois de cada linha, inclusive a última.
6. O fingerprint é `sha256:` seguido do SHA-256, em hex minúsculo, dos bytes UTF-8 do manifest.

Comando que faz exatamente isso, no Git Bash, na raiz do repositório:

```
node -e "const fs=require('fs'),p=require('path'),c=require('crypto');const root='openspec/changes/add-chat-search';const walk=d=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(p.join(d,e.name)):[p.join(d,e.name)]);const lines=walk(root).map(f=>{const rel=p.relative(root,f).split(p.sep).join('/');let t=fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n');if(rel==='tasks.md')t=t.replace(/^(\s*[-*] )\[[xX]\]/gm,(m,a)=>a+'[ ]');return c.createHash('sha256').update(t,'utf8').digest('hex')+'  '+rel;}).sort((a,b)=>{const x=a.slice(66),y=b.slice(66);return x<y?-1:x>y?1:0;});console.log('sha256:'+c.createHash('sha256').update(lines.map(l=>l+'\n').join(''),'utf8').digest('hex'))"
```

## Regras para todas as tasks

- **Só executar.** Toda decisão já está em `design.md`. Pare com `PARKED_SPEC_DRIFT` e reporte, sem escolher outra solução, quando:
  - algo do design não puder ser feito como está escrito;
  - um trecho citado não existir no código;
  - um comando de `Verify` não puder rodar.
- **Fonte visual aprovada:** `docs/designs/inbox/chat-busca.html`, só leitura, com o SHA-256 da task 0.2. O porte é uma cópia literal da marcação nova (`data-chat-new`), com as adaptações A1–A6 do design §6 e nada mais. Não corrija contraste, não troque cor e não mexa em espaçamento.
- **Shell:** todo comando roda no Git Bash, na raiz de um clone novo da `dev` em `C:\faculdoug-clones\<nome>` (task 0.2).
- **Testes por task:** `pnpm exec vitest run <arquivos>` na raiz. Cada task termina com:
  - o `Verify` dela verde: saída 0, nenhum teste falhando e nenhum pulado além dos que já eram pulados;
  - `pnpm typecheck` verde.
- **TDD:** comportamento novo segue red-green. Escreva o teste da task primeiro e confirme que ele falha pelo motivo esperado antes de escrever o código.
- **Commits:** Conventional Commits, um por task. Sem `Co-Authored-By` e sem atribuição a ferramenta de geração de código em commit, PR ou código.
- **PR:** só para `dev`, com texto na primeira pessoa do singular. Merge só por ordem do operador.
- **Dependências:** nenhuma nova e nenhuma atualização. Sem Docker.
- **Navegador:** sem Playwright (`@playwright/test`, Playwright MCP, `@axe-core/playwright`). Só o agent-browser no WSL, que o `pnpm e2e` já usa.
- **Sistemas reais:** nunca acesse GURI, Moodle, Google ou a VPS reais. Tudo roda contra o `mock-unipampa`. A única exceção é a task 6.1, que só o operador executa.
- **Dados:** nunca ponha dado pessoal real, nome real, e-mail real, matrícula, senha ou credencial em código, fixture, log, screenshot, commit ou PR.
- **Vagas de navegador:** no máximo 2 navegadores ao mesmo tempo, sempre headless.
  - Antes de rodar o agent-browser, ocupe uma vaga em `C:\faculdoug-browser-slots` de forma atômica: `mkdir slot1` ou `mkdir slot2`, com um `owner.txt` dentro.
  - Se as duas vagas existirem, espere.
  - Ao terminar, apague a sua vaga.
- **Portas do E2E:**
  - o E2E usa as portas 4317 (app) e 4400 (mock), e nunca rodam dois E2E ao mesmo tempo;
  - antes de cada E2E, rode `netstat -ano | findstr ":4317 :4400"`. Se não houver linha `LISTENING`, siga;
  - se houver linha `LISTENING`, não encerre nada. Espere 5 minutos e confira de novo, por até 2 horas. Passadas 2 horas, pare e reporte;
  - só encerre um processo pelo PID que este executor iniciou.
- **Escopo do E2E:** só os specs listados na task 5.2, nunca a suíte inteira. Use `FACULDOUG_PHASE=chat-search` em todo `pnpm e2e` desta change.
- **Arquivos:** novos e editados em LF.

## 0. Aprovação e preparo

- [ ] 0.1 Obter do operador aprovação explícita para proposal, design, spec e `docs/designs/inbox/chat-busca.html`.
  - Verify: a mensagem de aprovação cita o fingerprint `sha256:` desta change.
- [ ] 0.2 Clonar a `dev` atualizada num diretório novo em `C:\faculdoug-clones\`, criar a branch `feat-chat-search` e conferir as duas âncoras.
  - Verify: o comando de fingerprint acima imprime o fingerprint aprovado.
  - Verify: `tr -d '\r' < docs/designs/inbox/chat-busca.html | sha256sum` imprime `2445d9eb0ed673f2b4cf7f5bee40792844c105ab9219ce168d99cddc2a126862`.
  - Se qualquer uma das duas divergir: `PARKED_SPEC_DRIFT`.

## 1. Mock

- [ ] 1.1 Diretório com `resourceName`, busca por prefixo e `CONVERSAS_SCOPES` (design §7.1).
  - Covers: `chat-search :: Unipampa Directory People Search`
  - Touch: `packages/mock-unipampa/src/google-data.ts`, `src/google-mock.test.ts`
  - Verify: `pnpm exec vitest run packages/mock-unipampa/src/google-mock.test.ts packages/core/src/google/people.test.ts` verde. Os casos do diretório de `add-class-schedule` passam sem mudar asserção, e há casos novos para "col", "colega novo" e "COLEGA.NOVO".
- [ ] 1.2 `spaces:findDirectMessage`, `spaces:setup`, `dm-remota`, espaços criados, `chatSetupCalls` e os quatro cenários (design §7.2 e §7.3).
  - Covers: `chat-search :: Open Existing Direct Message`, `Start Direct Message On First Send`, `New Conversations Permission`
  - Touch: `packages/mock-unipampa/src/chat-data.ts`, `src/server.ts`, `src/scenarios.ts`, `src/google-mock.test.ts`
  - Verify: `pnpm exec vitest run packages/mock-unipampa` verde, com os casos de design §8.1 para o mock.

## 2. Core

- [ ] 2.1 Bloco `conversas` (design §2).
  - Covers: `chat-search :: New Conversations Permission`
  - Touch: `packages/core/src/google/oauth.ts`, `oauth.test.ts`, `apps/server/src/routes/google-routes.test.ts`. O `CHAT_SCOPES` de `packages/core/src/google/chat.test.ts:36` não muda (é só o token do teste).
  - Verify: `pnpm exec vitest run packages/core/src/google/oauth.test.ts packages/core/src/google/chat.test.ts apps/server/src/routes/google-routes.test.ts` verde.
- [ ] 2.2 `insertChatSpace`, `findLocalDirectMessage` e `cachedPhotos` (design §3.2).
  - Touch: `packages/core/src/db/repositories/chat-spaces.ts`, `chat-spaces.test.ts` (novo), `chat-people.ts`, `chat-people.test.ts`
  - Verify: `pnpm exec vitest run packages/core/src/db/repositories/chat-spaces.test.ts packages/core/src/db/repositories/chat-people.test.ts` verde.
- [ ] 2.3 Tipos e `chat-directory.ts` (design §3.1 e §3.3), exportados em `packages/core/src/index.ts`.
  - Covers: `chat-search :: Unipampa Directory People Search`, `Open Existing Direct Message`, `Start Direct Message On First Send`
  - Touch: `packages/core/src/api-types.ts`, `google/chat-directory.ts`, `google/chat-directory.test.ts`, `index.ts`
  - Verify: `pnpm exec vitest run packages/core/src/google/chat-directory.test.ts` verde, com todos os casos de design §8.1.

## 3. Servidor

- [ ] 3.1 As três rotas e `issuedPeople` (design §4).
  - Covers: `chat-search :: Open Existing Direct Message`, `Start Direct Message On First Send :: Idempotent retry`, `Google refuses the conversation`, `Expired search result`, `Unipampa Directory People Search :: Search failure`, `New Conversations Permission`, `Per-Student People Search Isolation`
  - Touch: `apps/server/src/routes/chat.ts`, `apps/server/src/routes/chat-people-routes.test.ts` (novo)
  - Verify: `pnpm exec vitest run apps/server/src/routes/chat-people-routes.test.ts apps/server/src/routes/chat-routes.test.ts apps/server/src/isolation.test.ts` verde.

## 4. Web

- [ ] 4.1 Funções puras, API, queries e textos do Google (design §2, §5.1 e §5.2).
  - Covers: `chat-search :: Conversation List Filter`, `Unipampa Directory People Search :: Short query`, `New Conversations Permission :: Connection made before this feature`
  - Touch: `apps/web/src/lib/chat.ts`, `chat.test.ts`, `lib/google.ts`, `google.test.ts`, `lib/api.ts`, `lib/queries.ts`, `apps/web/src/components/app/settings/GoogleSection.tsx` (só `FEATURE_ICON`, design §2)
  - Verify: `pnpm exec vitest run apps/web/src/lib/chat.test.ts apps/web/src/lib/google.test.ts apps/web/src/lib/queries.test.ts apps/web/src/lib/api.test.ts` verde.
- [ ] 4.2 Porte de `chat-busca.html` (design §5.3 a §5.5 e §6).
  - Covers: os cenários de interface de `chat-search`, verificados pela task 4.3
  - Touch: `apps/web/src/routes/app/ChatTab.tsx`, `ChatSearch.tsx` (novo), `ChatDraft.tsx` (novo)
  - Verify: `pnpm typecheck`, `pnpm lint` e `pnpm --filter @faculdoug/web build` verdes.
- [ ] 4.3 E2E (design §8.2).
  - Covers: todos os cenários de `chat-search`, exceto estes, que ficam só no teste de rota da task 3.1: `Start Direct Message On First Send :: Idempotent retry`, `Expired search result`; `Per-Student People Search Isolation :: Person issued to another student`, `Nothing personal in logs`.
  - Touch: `apps/web/e2e/chat-search.spec.ts` (novo), `apps/web/e2e/mail.spec.ts:345`, `apps/web/e2e/google-account.spec.ts:63` e `:163` (design §8.2)
  - Verify: na task 5.2.

## 5. Documentação e validação

- [ ] 5.1 `docs/arquitetura.md` (design §9).
  - Verify: `rg -n "chat-directory|direct-messages|chat.spaces.create" docs/arquitetura.md` imprime pelo menos 3 linhas.
- [ ] 5.2 Gates:
  - `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` e `pnpm check:secrets` verdes;
  - E2E só dos afetados, verde: `FACULDOUG_PHASE=chat-search pnpm e2e apps/web/e2e/chat-search.spec.ts apps/web/e2e/chat.spec.ts apps/web/e2e/mail.spec.ts apps/web/e2e/google-account.spec.ts apps/web/e2e/mobile-qa-regressions.spec.ts`;
  - `npx openspec validate add-chat-search --strict --no-interactive` verde.
  - Verify: o relatório traz as saídas dos sete comandos.
- [ ] 5.3 Conferência visual do porte contra `chat-busca.html`:
  - com o agent-browser em `set media <tema> reduced-motion`, gravar em `.e2e-screenshots/chat-search/` o `/app/caixa/chat` portado, rodando com o mock do E2E, e o `chat-busca.html` aberto por `file://`;
  - capturar os estados `#busca`, `#rascunho` e `#busca-sem-permissao` em 1440×900 e 390×844, nos temas claro e escuro;
  - comparar cada par visualmente;
  - qualquer diferença de marcação fora de A1–A6 é `PARKED_SPEC_DRIFT`.
  - Verify: o relatório lista as diferenças encontradas, e a lista está vazia.
- [ ] 5.4 Push da branch e PR para `dev`, com corpo em português na primeira pessoa, citando o fingerprint.
  - Verify: `gh pr view --json baseRefName` devolve `dev`.

## 6. Depois do deploy (só o operador)

- [ ] 6.1 Com a própria conta, depois de reconectar o Google em Configurações:
  - procurar um docente e um colega pelo começo do nome, e anotar se o diretório traz alunos e o domínio exato do e-mail dos resultados, sem nomes (design §14);
  - escolher alguém com quem já tem DM e conferir que a conversa abre;
  - começar uma conversa nova só se quiser de fato falar com a pessoa.
  - Verify: o operador registra o resultado no PR ou na memória do projeto, sem nome nem e-mail de ninguém.

## Cobertura

| Requirement | Tasks |
|---|---|
| Conversation List Filter | 4.1, 4.2, 4.3 |
| Unipampa Directory People Search | 1.1, 2.3, 3.1, 4.1, 4.2, 4.3 |
| Open Existing Direct Message | 1.2, 2.2, 2.3, 3.1, 4.2, 4.3 |
| Start Direct Message On First Send | 1.2, 2.3, 3.1, 4.2, 4.3 |
| New Conversations Permission | 1.2, 2.1, 3.1, 4.1, 4.2, 4.3 |
| Per-Student People Search Isolation | 3.1 |
