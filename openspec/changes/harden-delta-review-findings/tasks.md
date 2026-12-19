## Regras para todas as tasks

- Comportamento novo segue red-green: o teste da task é escrito primeiro e precisa falhar pelo motivo esperado antes do código.
- Comando de teste focado: `pnpm exec vitest run <arquivos>` na raiz do clone.
- Nenhum teste fala com Moodle, GURI, Google ou Meu Pergamum reais: todo teste usa o `packages/mock-unipampa` ou dublês em memória. Nenhum teste de tempo no CI.
- Sem migração de banco, sem dependência nova, sem mudança visual além das duas mensagens.
- Commits em Conventional Commits, sem atribuição de ferramenta; PR só para `dev`, nunca merge.

## 1. Teto de tarefas próprias (D-1)

- [x] 1.1 Teste em `packages/core/src/queries/board.test.ts`: com 200 tarefas contáveis, `createBoardCard` devolve `card_limit` e a contagem de `board_cards` não muda; com 199, cria; com 200, apagar uma e criar outra funciona; cartões do Moodle e tarefas próprias de semestre anterior não contam. Teste de rota em `apps/server/src/routes/board.test.ts`: 409 `card_limit`.
  - Verify: os testes novos falham antes do código e passam depois.
- [x] 1.2 `BOARD_OWN_TASK_LIMIT = 200` exportado de `packages/core/src/domain/board.ts`; `createBoardCard` conta as tarefas próprias que não são de semestre anterior (`isPast`) dentro da mesma transação da inserção; `BoardWriteError` ganha `card_limit`, e a rota responde 409.
  - Verify: `git grep -n "200" -- packages/core/src/queries/board.ts apps/server/src/routes/board.ts` não acha o teto escrito por extenso.
- [x] 1.3 Web: em `card_limit`, o toast "Você chegou ao limite de 200 tarefas neste semestre. Apague alguma para criar outra." (texto montado com a constante), e o pop-up "Nova tarefa" continua aberto com o rascunho. Teste unitário do texto e do mapeamento do erro.
  - Verify: teste web verde.
- [x] 1.4 Repro do D-1 contra a instância local: depois de 200 criações o servidor só devolve 409 e a base para de crescer. Números no PR.

## 2. Lista do quadro sem o texto (D-2)

- [x] 2.1 Teste em `packages/core/src/queries/board.test.ts`: a linha de `listBoardJoin` de uma tarefa com descrição, passos, links e observações não tem as chaves `description`, `observations`, `steps_json` e `links_json`; o detalhe devolve os quatro iguais ao gravado (rota em `apps/server/src/routes/board.test.ts`).
  - Verify: o teste da lista falha antes do código e passa depois.
- [x] 2.2 `listBoardJoin` seleciona as colunas do cartão uma a uma, sem os quatro campos, e devolve `BoardListRow`; `getBoardJoin` continua com `b.*` (`BoardJoinRow`). `toCardState`, `toFacts`, `toBoardCard`, `isPast` e `saveState` recebem `BoardListRow`.
  - Verify: `pnpm typecheck` verde; os testes existentes do quadro passam sem mudar expectativa.
- [x] 2.3 Medição fora do CI (aluno com 200 tarefas no tamanho máximo, 10 `GET /api/board` em paralelo), antes e depois: tempo do GET (mediana e pior), espera do `GET /api/health` e memória do processo. Números no PR.

## 3. Id de push fora do log (D-3)

- [x] 3.1 Teste em `apps/server/src/app.test.ts`, junto dos de log existentes: `/api/push/subscriptions/<id>` e subcaminho saem com `:id`; nenhuma linha com o id.
  - Verify: o teste falha antes do código e passa depois.
- [x] 3.2 Troca em `accessLog` (`apps/server/src/security.ts`). Conferir as outras rotas novas desde `746ea18` e listar no PR.

## 4. Trava de repetição na renovação (D-6)

- [x] 4.1 Teste em `apps/server/src/routes/library-loans.test.ts`: 409 `renew_too_soon` sem chamada nova ao mock; pedido com um item travado recusado inteiro; 30 s depois volta (relógio controlado, sem espera); `unknown` trava; `unavailable` e item não `ok` não travam; dois pedidos juntos renovam uma vez só; outro aluno não é afetado. Teste unitário da trava: entrada vencida sai.
  - Verify: os testes falham antes do código e passam depois.
- [x] 4.2 `apps/server/src/renew-guard.ts` (Map em memória, 30 s contados do fim da renovação, item travado também durante a renovação, poda das vencidas) montado em `libraryRoutes` por aluno; `LibraryRenewError` ganha `renew_too_soon`.
- [x] 4.3 Web: texto "Você acabou de renovar esse empréstimo. Espere um pouco para renovar de novo." para `renew_too_soon` em `LoansSection`.

## 5. Fechamento

- [x] 5.1 `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm --filter @faculdoug/web check:chunks`, `pnpm check:secrets`.
  - Verify: todos com código de saída 0.
- [x] 5.2 `openspec validate harden-delta-review-findings --strict --no-interactive`.
  - Verify: imprime `Change 'harden-delta-review-findings' is valid`.
- [x] 5.3 Revisão de segurança do próprio diff.
- [x] 5.4 Push da branch `fix-security-delta` e PR para `dev`, com a tabela critério de aceite, teste ou evidência.

## Cobertura

| Requirement | Tarefas |
|---|---|
| Student Task Limit | 1.1, 1.2, 1.3, 1.4 |
| Board List Without Task Text | 2.1, 2.2, 2.3 |
| Push Device Id Hidden In The Access Log | 3.1, 3.2 |
| Renewal Repeat Guard | 4.1, 4.2, 4.3 |
