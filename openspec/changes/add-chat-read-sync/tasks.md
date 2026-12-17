## Fingerprint desta change

O executor confere o fingerprint aprovado na task 0.2, antes de escrever qualquer código. O cálculo é este:

1. Para cada arquivo sob `openspec/changes/add-chat-read-sync/`, ler o conteúdo como UTF-8 e converter CRLF em LF.
2. Só no `tasks.md`, antes do hash, trocar cada ocorrência da regex multiline `^(\s*[-*] )\[[xX]\]` por `$1[ ]`.
3. Calcular o SHA-256 do conteúdo resultante (bytes UTF-8), em hex minúsculo.
4. Montar uma linha de manifest por arquivo: `<hash hex minúsculo><dois espaços><path relativo à pasta da change, com />`.
5. Ordenar as linhas por path (ordem de código de caractere) e pôr `\n` depois de cada linha, inclusive a última.
6. O fingerprint é `sha256:` seguido do SHA-256, em hex minúsculo, dos bytes UTF-8 do manifest.

Comando que faz exatamente isso, no Git Bash, na raiz do repositório:

```
node -e "const fs=require('fs'),p=require('path'),c=require('crypto');const root='openspec/changes/add-chat-read-sync';const walk=d=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(p.join(d,e.name)):[p.join(d,e.name)]);const lines=walk(root).map(f=>{const rel=p.relative(root,f).split(p.sep).join('/');let t=fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n');if(rel==='tasks.md')t=t.replace(/^(\s*[-*] )\[[xX]\]/gm,(m,a)=>a+'[ ]');return c.createHash('sha256').update(t,'utf8').digest('hex')+'  '+rel;}).sort((a,b)=>{const x=a.slice(66),y=b.slice(66);return x<y?-1:x>y?1:0;});console.log('sha256:'+c.createHash('sha256').update(lines.map(l=>l+'\n').join(''),'utf8').digest('hex'))"
```

## Regras para todas as tasks

- **Só executar.** Toda decisão já está em `design.md`. Pare com `PARKED_SPEC_DRIFT` e reporte, sem escolher outra solução, quando:
  - algo do design não puder ser feito como está escrito;
  - um trecho citado não existir no código;
  - um comando de `Verify` não puder rodar.
- **Shell:** todo comando roda no Git Bash, na raiz do clone `C:\faculdoug-clones\chat-readsync`, na branch `feat-chat-readsync` criada da `dev` atualizada.
- **Testes por task:** `pnpm exec vitest run <arquivos>` na raiz. Cada task termina com o `Verify` dela verde (saída 0, nenhum teste falhando e nenhum pulado além dos que já eram pulados) e `pnpm typecheck` verde.
- **TDD:** comportamento novo segue red-green. Escreva o teste da task primeiro e confirme que ele falha pelo motivo esperado antes de escrever o código.
- **Commits:** Conventional Commits, um por task. Sem `Co-Authored-By` e sem atribuição a ferramenta de geração de código em commit, PR ou código.
- **PR:** só para `dev`, com texto na primeira pessoa do singular. Merge só por ordem do operador.
- **Dependências:** nenhuma nova e nenhuma atualização. Sem Docker.
- **Navegador:** sem Playwright (`@playwright/test`, Playwright MCP, `@axe-core/playwright`). Só o agent-browser no WSL, headless, que o `pnpm e2e` já usa.
- **Sistemas reais:** nunca acesse GURI, Moodle, Google ou a VPS reais, nem use conta real. Tudo roda contra o `mock-unipampa`. A única exceção é a task 6.1, que só o operador executa.
- **Dados:** nunca ponha dado pessoal real, nome real, e-mail real, matrícula, senha ou credencial em código, fixture, log, screenshot, commit ou PR.
- **Vagas de navegador:** no máximo 2 navegadores ao mesmo tempo.
  - Antes de rodar o agent-browser, ocupe uma vaga em `C:\faculdoug-clones\browser-slots` de forma atômica: `mkdir slot1` ou `mkdir slot2`, com um `owner.txt` dentro.
  - Se as duas vagas existirem, espere. Nunca apague a vaga de outro.
  - Ao terminar, apague a sua vaga.
- **Portas do E2E:**
  - o E2E usa as portas 4317 (app) e 4400 (mock), e nunca rodam dois E2E ao mesmo tempo;
  - antes de cada E2E, rode `netstat -ano | findstr ":4317 :4400"`. Se não houver linha `LISTENING`, siga;
  - se houver, não encerre nada. Espere 5 minutos e confira de novo, por até 2 horas. Passadas 2 horas, pare e reporte;
  - só encerre um processo pelo PID que este executor iniciou.
- **Escopo do E2E:** só os specs listados na task 5.2, nunca a suíte inteira. Use `FACULDOUG_PHASE=chat-read-sync` em todo `pnpm e2e` desta change.
- **Arquivos:** novos e editados em LF.

## 0. Aprovação e preparo

- [ ] 0.1 Obter do operador aprovação explícita para proposal, design e spec.
  - Verify: a mensagem de aprovação cita o fingerprint `sha256:` desta change.
- [ ] 0.2 Atualizar a `dev` no clone, criar a branch `feat-chat-readsync` e conferir a âncora.
  - Verify: o comando de fingerprint acima imprime o fingerprint aprovado. Se divergir: `PARKED_SPEC_DRIFT`.

## 1. Mock

- [ ] 1.1 `LEITURA_SCOPES`, estado, as duas rotas de estado de leitura, a troca de código sem o escopo, os três cenários e `readStateUpdates` no `/__state` (design §7).
  - Covers: `chat-read-sync :: Read State Google Feature`, `Mark Read In Google On Open`, `Read State From Google During Sync`
  - Touch: `packages/mock-unipampa/src/google-data.ts`, `src/chat-data.ts`, `src/server.ts`, `src/scenarios.ts`, `src/google-mock.test.ts`
  - Verify: `pnpm exec vitest run packages/mock-unipampa` verde, com os casos de design §8.2 para o mock.

## 2. Core

- [ ] 2.1 Bloco `leitura`, M16 e `patchJson` (design §2, §3 e §4.1).
  - Covers: `chat-read-sync :: Read State Google Feature`
  - Touch: `packages/core/src/google/oauth.ts`, `oauth.test.ts`, `db/migrations.ts`, `db/migrations.test.ts`, `db/repositories/chat-spaces.ts`, `http/types.ts`, `google/client.ts` (inclusive o tipo do `send` em `:247`), `google/client.test.ts`
  - Verify: `pnpm exec vitest run packages/core/src/google/oauth.test.ts packages/core/src/db/migrations.test.ts packages/core/src/google/client.test.ts` verde.
- [ ] 2.2 `chat-read-state.ts` e a preferência (design §4.2 e §4.3), exportados em `packages/core/src/index.ts`; `chatMarkRead` em `GoogleStatus`.
  - Covers: `chat-read-sync :: Mark Read In Google On Open`, `Mark Read Switch In Settings`
  - Touch: `packages/core/src/google/chat-read-state.ts` (novo), `chat-read-state.test.ts` (novo), `api-types.ts`, `index.ts`
  - Verify: `pnpm exec vitest run packages/core/src/google/chat-read-state.test.ts` verde, com os casos de design §8.1.
- [ ] 2.3 Estado de leitura na sincronização do Chat (design §4.4).
  - Covers: `chat-read-sync :: Read State From Google During Sync`
  - Touch: `packages/core/src/google/chat.ts`, `chat.test.ts`, `google/sync.ts`, `google/google-sync.test.ts`
  - Verify: `pnpm exec vitest run packages/core/src/google/chat.test.ts packages/core/src/google/google-sync.test.ts packages/core/src/push` verde.

## 3. Servidor

- [ ] 3.1 PATCH no `/seen`, `chatMarkRead` no status e `PUT /api/google/chat-mark-read` (design §5).
  - Covers: `chat-read-sync :: Mark Read In Google On Open`, `Mark Read Switch In Settings`
  - Touch: `apps/server/src/routes/chat.ts`, `routes/google.ts`, `google/account.ts`, `routes/chat-routes.test.ts`, `routes/google-routes.test.ts`
  - Verify: `pnpm exec vitest run apps/server/src/routes/chat-routes.test.ts apps/server/src/routes/google-routes.test.ts apps/server/src/isolation.test.ts` verde.

## 4. Web

- [ ] 4.1 Textos do bloco, `setChatMarkRead` e a chave em `GoogleSection` (design §2 e §6).
  - Covers: `chat-read-sync :: Read State Google Feature :: Connection made before this change`, `Mark Read Switch In Settings`
  - Touch: `apps/web/src/lib/google.ts`, `google.test.ts`, `lib/api.ts`, `apps/web/src/components/app/settings/GoogleSection.tsx`
  - Verify: `pnpm exec vitest run apps/web/src/lib/google.test.ts` verde; `pnpm lint` e `pnpm --filter @faculdoug/web build` verdes.
- [ ] 4.2 E2E (design §8.3).
  - Covers: os cenários de `chat-read-sync` que passam pela interface.
  - Touch: `apps/web/e2e/chat.spec.ts`, `apps/web/e2e/google-account.spec.ts`, `apps/web/e2e/support/fixture.ts` e qualquer outro spec com lista de funcionalidades achado por `rg -n "grantedFeatures|missingFeatures|Reconecte para liberar" apps/web/e2e`
  - Verify: na task 5.2.

## 5. Documentação e validação

- [ ] 5.1 `docs/arquitetura.md` (design §10).
  - Verify: `rg -n "chat.users.readstate|google_read_at|leitura" docs/arquitetura.md` imprime pelo menos 3 linhas, e as listas de funcionalidades e escopos citadas no design §10 trazem `leitura`.
- [ ] 5.2 Gates:
  - `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm --filter @faculdoug/web check:chunks` e `pnpm check:secrets` verdes;
  - revisão de segurança do diff (design §9), com os achados no relatório;
  - E2E só dos afetados, verde: `FACULDOUG_PHASE=chat-read-sync pnpm e2e apps/web/e2e/chat.spec.ts apps/web/e2e/google-account.spec.ts`, mais os specs achados na task 4.2;
  - `npx openspec validate add-chat-read-sync --strict --no-interactive` verde.
  - Verify: o relatório traz as saídas de todos os comandos.
- [ ] 5.3 Push da branch e PR para `dev`, com corpo em português na primeira pessoa, citando o fingerprint.
  - Verify: `gh pr view --json baseRefName` devolve `dev`.

## 6. Depois do deploy (só o operador)

- [ ] 6.1 Com a própria conta, depois de reconectar o Google em Configurações:
  - ler uma DM no Google Chat oficial e conferir, depois da sincronização seguinte, que o Faculdoug não mostra contador nem manda push dela;
  - abrir no Faculdoug uma DM com mensagem nova e conferir que ela aparece como lida no Google Chat oficial.
  - Verify: o operador registra o resultado no PR ou na memória do projeto, sem nome nem e-mail de ninguém.

## Cobertura

| Requirement | Tasks |
|---|---|
| Read State Google Feature | 1.1, 2.1, 4.1, 4.2 |
| Mark Read In Google On Open | 1.1, 2.2, 3.1, 4.2 |
| Read State From Google During Sync | 1.1, 2.3, 4.2 |
| Mark Read Switch In Settings | 2.2, 3.1, 4.1, 4.2 |
