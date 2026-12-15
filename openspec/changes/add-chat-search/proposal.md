## Why

A aba Chat da Caixa de entrada (`/app/caixa/chat`) lista as conversas do Google Chat, mas não tem campo de busca nem jeito de começar uma conversa. Para falar com alguém da Unipampa com quem ainda não tem DM, o aluno precisa abrir o Google Chat. A aba E-mail tem busca, mas o destinatário do e-mail é um campo de texto livre: não existe autocomplete de pessoas em nenhum lugar do app. O app já procura pessoas no diretório da Unipampa (`people:searchDirectoryPeople`, escopo `directory.readonly` do bloco `pessoas`) para o e-mail dos docentes, e a API do Google Chat oferece `spaces.findDirectMessage` para achar uma DM e `spaces.setup` para criar uma.

## What Changes

- **Busca na lista:** um campo "Buscar conversas ou pessoas" no topo da lista de conversas. Ele filtra na hora, no navegador, pelo nome da conversa (o nome da pessoa na DM), sem diferenciar acento nem maiúscula.
- **Pessoas da Unipampa:** a partir de 3 letras, com 300 ms de espera depois da última tecla, a lista ganha a seção "Pessoas da Unipampa", com até 8 pessoas do diretório do domínio. Entram só endereços `@unipampa.edu.br`, nunca o próprio aluno, e ninguém cuja DM já aparece nas conversas filtradas. A foto aparece só quando já está no cache de fotos do Chat; sem ela, aparece a inicial. A busca não baixa nenhuma foto.
- **Abrir conversa:** escolher uma pessoa abre a DM que já existe, primeiro pelo banco local e depois pelo `spaces.findDirectMessage`, com os escopos de hoje. Sem DM, abre um rascunho com o nome e o e-mail da pessoa. A conversa só nasce no Google no primeiro envio (`spaces.setup` e `messages.create`, os dois com `requestId` = `clientId`). Quem só olha não cria conversa vazia. A primeira mensagem não aceita anexo.
- **Escopo novo:** um bloco OAuth novo, `conversas` ("Conversas novas no Chat"), com `chat.spaces.create`. Quem não reconectar continua com o Chat, o filtro, a busca de pessoas e a abertura de DMs existentes. Só o rascunho mostra o aviso de reconexão no lugar do campo de mensagem.
- **API:** três rotas novas por aluno: `GET /api/chat/people`, `POST /api/chat/direct-messages/lookup` e `POST /api/chat/direct-messages`.
- **Mock:** o `mock-unipampa` ganha `spaces:findDirectMessage`, `spaces:setup`, um diretório com busca por prefixo e os cenários `google-remote-dm`, `google-chat-setup-reject`, `google-chat-find-down` e `google-no-conversas-scope`. Tudo com dados fictícios.
- **Design:** `docs/designs/inbox/chat-busca.html`, gerado do app real da `dev` (a92dc01) rodando com o mock: DOM, CSS compilado com as fontes embutidas e o fundo de nuvens do `CloudBackdrop`. Ele é aprovado junto com esta change e portado literalmente.

## Non-Goals

- Autocomplete de destinatário no compositor de e-mail. Ele não existe hoje e fica para outra change.
- Busca dentro das mensagens de uma conversa, ou busca no Gmail ou no Chat do Google pelo servidor.
- Criar grupo ou espaço, ou adicionar pessoas a uma conversa existente.
- Anexo ou áudio na primeira mensagem de uma conversa nova.
- Pessoas fora do domínio `unipampa.edu.br`.
- Baixar foto para os resultados da busca.
- Mudar a sincronização do Chat ou do bloco `pessoas`.

## Evidence And Scope

| Evidence | Status | Implication |
|---|---|---|
| `apps/web/src/routes/app/ChatTab.tsx:112-133`: a lista não tem cabeçalho nem busca; a conversa aberta fica em `?space=` (`:80-93`) | VERIFIED | O campo entra no topo da `<section data-chat-list>`, e o rascunho usa outro parâmetro (`?pessoa=`). |
| `apps/web/src/routes/app/MailTab.tsx:41-49` e `:277-290`: busca do e-mail com `useDebounced(…, 250)` e o campo `label`/`input type="search"` | VERIFIED | O campo do Chat reaproveita a marcação e o `useDebounced` (`apps/web/src/lib/use-debounced.ts`). |
| `apps/web/src/routes/app/Composer.tsx:125-136`: o "Para" é texto livre; não há rota de contatos | VERIFIED | Não há autocomplete para reaproveitar; o padrão novo nasce aqui. |
| `packages/core/src/google/oauth.ts:7-22` e `:27-45`: os escopos são por bloco, o connect pede todos, e um bloco só vale com todos os seus escopos | VERIFIED | `chat.spaces.create` num bloco novo não tira o Chat de quem não reconectar. |
| `packages/core/src/google/people.ts:199-211`: `searchDirectoryPeople` com `readMask=names,emailAddresses` e `DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE` | VERIFIED | A busca de pessoas usa a mesma chamada, com `pageSize=10`. |
| Google, `spaces.findDirectMessage`: aceita `chat.spaces.readonly`, `users/{id}` = `people/{id}`, 404 sem DM (https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces/findDirectMessage, https://developers.google.com/workspace/chat/identify-reference-users) | VERIFIED (doc oficial) | A abertura de uma DM existente não precisa de escopo novo. |
| Google, `spaces.setup`: só `chat.spaces.create` ou `chat.spaces`; devolve a DM existente; `requestId` repetido devolve o mesmo espaço (https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces/setup) | VERIFIED (doc oficial) | É preciso um escopo novo, e a criação é idempotente. |
| `packages/core/src/db/repositories/chat-spaces.ts:39-53`: só a sincronização grava em `chat_spaces`, e ela apaga o que sumiu da lista | VERIFIED | É preciso um insert avulso que não apague as outras conversas (design §3.2). |
| `packages/core/src/google/chat.ts:277-312`: o avatar da DM vem de `chat_space_members` com `google_people` | VERIFIED | A DM criada pelo app grava o participante, e a lista mostra o nome da pessoa na hora. |
| `apps/server/src/routes/chat.ts:47-82`: as refs de anexo emitidas ficam por aluno, com validade | VERIFIED | As pessoas emitidas pela busca seguem o mesmo padrão (design §4.1). |
| `packages/mock-unipampa/src/server.ts:475-520`: o mock não confere escopo por rota | VERIFIED | O escopo novo é testado pela troca de código (cenário `google-no-conversas-scope`), como `pessoas`. |

## Impact

- Capability nova: `chat-search`.
- Código afetado:
  - core: `google/oauth.ts`, `google/chat-directory.ts` (novo), `db/repositories/chat-spaces.ts`, `db/repositories/chat-people.ts`, `api-types.ts`, `index.ts`;
  - servidor: `routes/chat.ts`;
  - web: `ChatTab.tsx`, `ChatSearch.tsx` (novo), `ChatDraft.tsx` (novo), `lib/api.ts`, `lib/queries.ts`, `lib/chat.ts`, `lib/google.ts`, `settings/GoogleSection.tsx` (ícone do bloco novo);
  - mock: `google-data.ts`, `chat-data.ts`, `server.ts`, `scenarios.ts`;
  - testes: unitários e E2E (design §8);
  - docs: `docs/arquitetura.md`.
- Banco: nenhuma migração. As tabelas `chat_spaces`, `chat_space_members` e `google_people` já existem.
- Google: até 1 `searchDirectoryPeople` por busca e 1 `findDirectMessage` por pessoa escolhida. O primeiro envio para uma pessoa nova faz 1 `spaces.setup` e 1 `messages.create`, com o throttle de hoje.
- Operação: nada muda no deploy. Quem já conectou o Google vê "Há funcionalidades novas. Reconecte para liberar: Conversas novas no Chat." em Configurações. Até reconectar, só o rascunho fica bloqueado.
