## Why

O estado de leitura do Chat vive em dois lugares que não conversam. Quem lê uma DM no Google Chat oficial continua vendo o contador de não lidas no Faculdoug e ainda recebe o push daquela DM. Quem lê no Faculdoug continua vendo a conversa como não lida no Google Chat. A API do Google Chat expõe o estado de leitura do próprio usuário em `users.spaces.getSpaceReadState` e `users.spaces.updateSpaceReadState` (campo `lastReadTime`). Ela não expõe quem mais leu: "visualizado pelo outro" fica fora.

## What Changes

- **Bloco OAuth novo `leitura`** ("Leitura sincronizada no Chat"), com o escopo sensível `chat.users.readstate`. Quem não reconectar segue como hoje, com o aviso "Há funcionalidades novas. Reconecte para liberar: …" que já existe.
- **Ao abrir uma conversa:** o `POST /api/chat/spaces/:id/seen` de hoje continua marcando a conversa como vista no banco. Com `leitura` concedido e a chave ligada, ele também dispara, sem esperar, 1 `updateSpaceReadState` com `lastReadTime` logo depois da mensagem mais nova guardada daquela conversa. Ele não repete o PATCH quando esse horário não avançou. Uma falha do Google nunca muda a resposta do `/seen`.
- **Na sincronização do Chat:** com `leitura` concedido, 1 `getSpaceReadState` por espaço em que o ciclo trouxe mensagem nova de outra pessoa (não na primeira busca do espaço). O `seen_at` local passa a ser o maior entre ele e o `lastReadTime` do Google. O contador zera, e a notificação e o push de DM de mensagens já lidas no Google Chat não nascem.
- **Chave em Configurações**, na seção Conta Google: "Marcar como lida no Google ao abrir a conversa", com o aviso "A outra pessoa pode ver no Google Chat que você visualizou a conversa.". Começa ligada. Desligada, o app não escreve no Google, mas continua lendo o estado de leitura dele.
- **Banco:** migração M16 com a coluna `chat_spaces.google_read_at`.
- **Mock:** o `mock-unipampa` ganha as duas rotas de estado de leitura e os cenários `google-chat-read-elsewhere`, `google-chat-readstate-down` e `google-no-leitura-scope`. Tudo com dados fictícios.

## Non-Goals

- Mostrar se a outra pessoa leu ("visualizado"). A API não oferece isso.
- Estado de leitura de respostas em tópico (`threadReadState`). O Faculdoug não separa tópicos.
- Marcar como não lida, no app ou no Google.
- Mudar o intervalo da sincronização (5 min) ou buscar estado de leitura de espaço sem atividade. Consequência aceita (design D7): se o aluno ler no Google Chat oficial depois do ciclo em que a mensagem chegou, o contador do Faculdoug só some quando ele abrir a conversa no app.
- Estado de leitura do Gmail, que já tem o fluxo dele.

## Evidence And Scope

| Evidence | Status | Implication |
|---|---|---|
| Google, `updateSpaceReadState`: `PATCH …/v1/{spaceReadState.name=users/*/spaces/*/spaceReadState}`, `updateMask` obrigatório (`lastReadTime`), só o escopo `chat.users.readstate`; "The `lastReadTime` is coerced to match the latest message create time." (https://developers.google.com/workspace/chat/api/reference/rest/v1/users.spaces/updateSpaceReadState) | VERIFIED (doc oficial) | O PATCH precisa do escopo novo; um horário posterior à última mensagem marca tudo como lido. |
| Google, guia de update: aceita o alias `users/me/spaces/SPACE/spaceReadState` e só o usuário que chama (https://developers.google.com/workspace/chat/update-space-read-state) | VERIFIED (doc oficial) | O app usa `users/me`, sem guardar o id do usuário na URL. |
| Google, `getSpaceReadState`: `GET …/v1/{name=users/*/spaces/*/spaceReadState}`, aceita `chat.users.readstate` ou `.readonly`, alias `me` (https://developers.google.com/workspace/chat/api/reference/rest/v1/users.spaces/getSpaceReadState) | VERIFIED (doc oficial) | Um escopo só cobre leitura e escrita. |
| Google, escopos: `chat.users.readstate` está na tabela "Sensitive scopes" (https://developers.google.com/workspace/chat/authenticate-authorize) | VERIFIED (doc oficial) | Mesmo nível de `chat.spaces.create`; o projeto OAuth Interno não muda. |
| `packages/core/src/google/oauth.ts:7-20`: escopos por bloco; `grantedFeatures` exige todos os escopos do bloco (`:38-40`); `missingFeatures` (`:43-46`) | VERIFIED | `leitura` num bloco novo não tira nada de quem não reconectar. |
| `apps/web/src/components/app/settings/GoogleSection.tsx:186-195`: aviso de funcionalidades faltando com "Reconectar" | VERIFIED | Nenhum aviso novo é preciso. |
| `apps/server/src/config.ts:75`: `googleSyncIntervalMs` padrão 300000 | VERIFIED | O GET roda no máximo a cada 5 min por espaço ativo. |
| `packages/core/src/google/chat.ts:253-256`: só busca espaço novo, sem cursor ou com `lastActiveTime` maior | VERIFIED | O GET vai nesse mesmo filtro (`activity`). |
| `packages/core/src/google/chat.ts:257-272`: notificação `chat_message` e evento `chat_dm` logo depois de `fetchSpace` | VERIFIED | O estado de leitura entra entre os dois. |
| `packages/core/src/push/planner.ts:536`: o planner descarta o evento `chat_dm` com `seen_at >= lastCreateTime` | VERIFIED | Com o `seen_at` atualizado, um evento já gravado também não vira push. |
| `packages/core/src/google/chat.ts:306`: não vistas = `create_time > COALESCE(seen_at, first_synced_at)`; `create_time` em segundos | VERIFIED | O `seen_at` vindo do Google só sobe, e nunca abaixo de `first_synced_at` (design §4.2). |
| `apps/server/src/routes/chat.ts:362-366` e `packages/core/src/db/repositories/chat-spaces.ts:79-81`: `/seen` grava `seen_at = now` e responde 204 | VERIFIED | O PATCH é disparado depois do `markChatSpaceSeen`, sem a resposta esperar por ele. |
| `packages/core/src/google/client.ts:29`, `:247-281`: o `GoogleClient` tem timeout de 30 s, não repassa o `signal` ao HTTP, renova o token em 401 e faz backoff em 429; o `send` não aceita `PATCH` | VERIFIED | O `/seen` não espera o PATCH (design §5.1), e o `send` ganha `PATCH` (design §4.1). |
| `apps/web/src/routes/app/ChatTab.tsx:424-432`: o `/seen` roda ao abrir e a cada mensagem nova de outra pessoa | VERIFIED | O debounce por `google_read_at` evita PATCH repetido. |
| `packages/core/src/push/messages.ts:298`: a ação "Marcar como lida" do push chama o mesmo `/seen` | VERIFIED | A ação também marca como lida no Google (com a chave ligada). |

## Impact

- Capability nova: `chat-read-sync`.
- Código afetado:
  - core: `google/oauth.ts`, `google/client.ts` (`patchJson`), `google/chat-read-state.ts` (novo), `google/chat.ts`, `google/sync.ts`, `db/migrations.ts`, `db/repositories/chat-spaces.ts`, `api-types.ts`, `index.ts`;
  - servidor: `routes/chat.ts`, `routes/google.ts`, `google/account.ts`;
  - web: `lib/google.ts`, `lib/api.ts`, `settings/GoogleSection.tsx`;
  - mock: `chat-data.ts`, `server.ts`, `scenarios.ts`;
  - testes unitários e E2E (`chat.spec.ts`, `google-account.spec.ts`);
  - docs: `docs/arquitetura.md`.
- Banco: M16, uma coluna anulável. Sem backfill.
- Google: no máximo 1 GET por espaço com mensagens buscadas por ciclo e 1 PATCH por abertura em que a última mensagem avançou.
- Operação: nada muda no deploy. Quem já conectou vê "Há funcionalidades novas. Reconecte para liberar: Leitura sincronizada no Chat." em Configurações.
