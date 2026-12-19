## Why

A revisão de segurança incremental de 2026-12-19 (código que entrou entre `746ea18` e `c73fb7f`, testado contra a instância local com o mock) achou dois problemas Medium no quadro de tarefas e dois itens Info que valem corrigir antes de o app sair da rede privada para a internet (cerca de 2.000 alunos na porta 443):

- **D-1.** Não há teto de tarefas próprias. Cada tarefa aceita cerca de 65 KB de texto, e uma única conta criou 2000 tarefas em 587 s, com a base dela chegando a 129 MiB. Várias contas enchem o disco do servidor.
- **D-2.** Toda rota do quadro (lista, detalhe, criação, edição e exclusão) roda `reconcileBoard`, que lê com `b.*` o texto completo de todos os cartões, de forma síncrona (`better-sqlite3`), no laço de eventos único. Com 2022 cartões, um `GET /api/board` levou 1,16 s, e com 10 em paralelo o `GET /api/health` anônimo esperou 8,6 s.
- **D-3.** O log de acesso grava o id do aparelho de push (`DELETE /api/push/subscriptions/<sha256 do endpoint>`), um identificador estável de aparelho.
- **D-6.** A renovação no Meu Pergamum não tem trava contra repetição: três pedidos seguidos do mesmo item renovaram três vezes, gastando renovações do aluno e gerando um e-mail por vez.

## What Changes

- **Teto de tarefas próprias.** No máximo 200 tarefas próprias por aluno no semestre atual (`BOARD_OWN_TASK_LIMIT`). Contam todas as tarefas próprias que não são de semestre anterior (mesma regra de `isPast`), em qualquer coluna, ocultas inclusive, com ou sem cadeira. Cartão do Moodle e tarefa própria de semestre anterior não contam. Acima do teto, `POST /api/board/cards` responde 409 `card_limit` sem gravar nada. A contagem e a inserção ficam na mesma transação. O pop-up "Nova tarefa" continua aberto, mantém o que foi digitado e mostra "Você chegou ao limite de 200 tarefas neste semestre. Apague alguma para criar outra."
- **Lista do quadro sem o texto dos cartões.** A consulta que devolve vários cartões deixa de selecionar `description`, `observations`, `steps_json` e `links_json`; só a consulta de um cartão (detalhe) os traz. O tipo da linha de lista não tem esses campos. A resposta de `GET /api/board` não muda.
- **Id de push fora do log.** O log de acesso troca por `:id` o identificador em `/api/push/subscriptions/<id>` e em qualquer subcaminho.
- **Trava de repetição na renovação.** Depois de uma renovação com resultado `ok` ou de resultado desconhecido (`pergamum_renew_unknown`), o mesmo item fica travado por 30 s para aquele aluno, contados do fim da renovação, só em memória; durante a renovação o item também fica travado, para dois pedidos juntos não renovarem duas vezes. Pedido com item travado responde 409 `renew_too_soon` sem chamar o Pergamum. A página mostra "Você acabou de renovar esse empréstimo. Espere um pouco para renovar de novo."

## Non-Goals

- F-9 (deploy), F-13 (partida escalonada), D-4 (troca de dono da inscrição de push), D-5 (texto na tela bloqueada) e D-7 (revogação do token do Pergamum).
- Limite por bytes de texto, paginação do quadro e qualquer refatoração além do necessário.
- Migração de banco, dependência nova e mudança visual além das duas mensagens.

## Evidence And Scope

| Evidence | Status | Implication |
|---|---|---|
| `apps/server/src/routes/board.ts:43-63,100-105`; `packages/core/src/queries/board.ts:242-259` | VERIFIED | O POST valida o tamanho de cada campo e nunca a quantidade. |
| Revisão delta, `ev/A2-board-quantity.txt` e `ev/A2-fill.log` (fora do repositório) | VERIFIED (execução local) | 250 tarefas de 65 857 bytes em 12 s; 2000 em 587 s; base do aluno com 134 926 344 bytes. |
| `packages/core/src/db/repositories/board.ts:81-98` | VERIFIED | `JOIN_SELECT` traz `b.*`, com os quatro campos de texto, na lista. |
| `packages/core/src/queries/board.ts:98-100,190,218,257,286` | VERIFIED | `reconcileBoard` lê a lista inteira em toda rota do quadro. |
| `packages/core/src/queries/board.ts:50-153` | VERIFIED | `toCardState`, `toFacts` e `toBoardCard` não usam os quatro campos; só `toBoardDetail` usa. |
| `apps/server/src/db-node.ts:42` | VERIFIED | `db.prepare(sql).all()` é síncrono. |
| Revisão delta, `ev/A2-board-memory.txt` | VERIFIED (execução local) | Com 2022 cartões: GET 1,16 s; 10 em paralelo, health esperou 8,6 s. |
| `apps/server/src/security.ts:77-90` | VERIFIED | As trocas por `:id` cobrem admin, Chat e Gmail, não push. |
| `apps/server/src/push/subscriptions.ts:31-33` | VERIFIED | O id do aparelho é o SHA-256 do endpoint. |
| Rotas novas desde `746ea18` (`git grep` nas rotas) | VERIFIED | Só `/api/push/subscriptions/:id` e `/api/board/cards/:id` têm parâmetro; o segundo é id numérico local, fora desta troca. `/api/chat/spaces/:id/seen` já é coberto pela troca do Chat. |
| `apps/server/src/routes/library.ts:115-158`; revisão delta `ev/A3-pergamum.txt` | VERIFIED | Três renovações seguidas do mesmo item: 3 × 200, `renewals` de 0 para 3. |
| `apps/server/src/student-app.ts`; `apps/server/src/routes/chat.ts` (`issuedPeople`) | VERIFIED | As rotas são montadas por aluno; estado em memória no fechamento das rotas é por aluno. |
