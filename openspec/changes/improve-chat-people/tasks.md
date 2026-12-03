# Tasks: improve-chat-people

## Regras de execução

- **Leitura:** leia `design.md` inteiro antes da primeira task, e a seção citada em cada `Touch` antes de começar a task. As regras de `openspec/changes/build-faculdoug-app/design.md` §6.10, §7.2, §10, §14 e §16 e de `openspec/changes/add-google-workspace-integration/design.md` §14 e §15 continuam valendo.
- **Branch:** etapa única G5, na branch `chat-people`, criada a partir de `main`.
- **Gate:** `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm --filter @faculdoug/web check:chunks && pnpm e2e && pnpm check:secrets`, todos verdes, com `FACULDOUG_PHASE=g5`.
- **Entrega:** relatório em `docs/phase-reports/chat-people.md`, screenshots em `fase-g5/`. Push da branch, sem abrir PR. Depois disso, **pare**.
- **Dados:** nenhum teste acessa o Google real, só o mock. Nenhum teste usa o chaveiro real (`test-support/keyring-guard.ts` continua ativo). Nenhum dado pessoal real entra no repositório. O PNG do mock é gerado no código.
- **Testes:** `Verify:` indica o teste que precisa existir e passar. Use TDD em `conversationName`, `people.ts` e na validação da foto.
- **Bloqueio:** se algo prescrito não funcionar, escreva `PARKED: <task> — <saída literal>` no relatório e pare.
- **Sem dependência nova.**

---

## 0. Aprovação

- [x] 0.1 Obter aprovação explícita do aprovador para `proposal.md`, `design.md`, `tasks.md` e o delta spec, com o fingerprint registrado, antes de qualquer código.

## G5. Nomes e fotos no Chat (branch `chat-people`)

- [x] G5.1 Mock: DM antiga, participantes, People API, foto e cenários.
  - Covers: base de todos os scenarios
  - Touch: `packages/mock-unipampa/src/chat-data.ts`, `google-data.ts`, `server.ts`, `scenarios.ts` (design §9)
  - Verify: `google-mock.test.ts`:
    - participantes com paginação e 404;
    - People API com os três desfechos, registrada em `state.google.requests`;
    - `GET /google/photos/:file` (`colega`, `grande`, `html`, `redireciona`), com `photoCalls` e `photoAuth`;
    - `google-people-disabled`, `google-chat-empty` e `google-no-people-scope` aplicados e zerados por `__reset`;
    - os testes existentes do mock continuam verdes, com as contagens de espaços ajustadas para 4
- [x] G5.2 Funcionalidade `pessoas`, endpoints e HTTP.
  - Covers: `chat-people :: Chat People Feature :: Conexão anterior à G5` (parte do core)
  - Touch: `packages/core/src/google/oauth.ts`, `google/client.ts`, `google/sync.ts` (`RunGoogleSyncOptions.photos`), `http/types.ts`, `http/fetch-client.ts`, `apps/server/src/google/account.ts` (design §1, §2)
  - Verify: `oauth.test.ts` (escopos pedidos, `grantedFeatures` e `missingFeatures` com os escopos antigos, `googleEndpoints` com e sem base incluindo `people`; linhas existentes ajustadas conforme design §13); `fetch-client.test.ts` (`redirect: 'error'`); `google-routes.test.ts:196` ajustado
- [ ] G5.3 Migration M10 e repositórios.
  - Covers: `chat-people :: Profile Photos Cache :: Apagar dados`
  - Touch: `packages/core/src/db/migrations.ts`, `db/repositories/chat-spaces.ts`, um repositório novo para participantes e pessoas, `db/repositories/google-events.ts` (`deleteGoogleData`) (design §3)
  - Verify: `migrations.test.ts` aplica M1–M10 sem perder linhas, e um grupo com nome gravado antes da M10 fica com `api_display_name` igual ao nome; teste do repositório para `upsertChatSpaces` gravando `api_display_name`; teste de `deleteGoogleData` apagando `google_people` e, por cascata, `chat_space_members`
- [ ] G5.4 Primeira busca sem janela e nome da conversa.
  - Covers: `chat-people :: Chat First Fetch Without Time Window :: DM antiga com prévia`, `:: Espaço conhecido sem cursor`
  - Touch: `packages/core/src/google/chat.ts` (design §4, §5)
  - Verify: `chat.test.ts` (primeira busca sem `filter`; espaço conhecido com cursor nulo buscado sem notificação; `conversationName` nos quatro passos, com ordem `pt-BR` e o aluno excluído; `refresh=1` usando `api_display_name`); os testes existentes de Chat e `google-sync.test.ts` ajustados conforme design §13
- [ ] G5.5 Sincronização `pessoas`: participantes e fotos.
  - Covers: `chat-people :: Conversation Name From Members` (os três scenarios), `chat-people :: Profile Photos Cache :: Foto gravada`, `:: Foto padrão e pessoa inexistente`, `:: Foto recusada`, `:: People API desligada` (parte do core)
  - Touch: `packages/core/src/google/people.ts` (novo), `google/sync.ts` (design §6, §12)
  - Verify: `people.test.ts` contra o mock com todos os itens de design §13; `google-sync.test.ts` (`pessoas` só roda com `chat`; falha de `pessoas` não desfaz o Chat; `api_disabled:pessoas`)
- [ ] G5.6 API `avatar`.
  - Covers: `chat-people :: Profile Photos Cache :: Foto gravada` (pela API)
  - Touch: `packages/core/src/api-types.ts`, `google/chat.ts` (`chatSpacesQuery`) (design §7)
  - Verify: `chat-routes.test.ts` (`avatar` da DM com foto, `null` na DM antiga, no grupo e no espaço; contagens com 4 espaços)
- [ ] G5.7 Aba Chat e Configurações.
  - Covers: `chat-people :: Chat Avatars On Screen :: Foto na lista`, `:: Inicial sem foto`, `chat-people :: Chat People Feature :: Conexão anterior à G5`, `chat-people :: Profile Photos Cache :: People API desligada` (texto)
  - Touch: `apps/web/src/routes/app/ChatTab.tsx`, `apps/web/src/lib/google.ts`, `apps/web/src/components/app/settings/GoogleSection.tsx` (design §1, §8)
  - Verify: `chat.spec.ts` (design §13, com axe e screenshots dos dois temas); `google-account.spec.ts` com `google-no-people-scope`; `mail.spec.ts:310` ajustado; teste unitário de `apiDisabledText('api_disabled:pessoas')`
- [ ] G5.8 README.
  - Covers: operação (passo 3)
  - Touch: `README.md` (design §10)
  - Verify: o passo 3 lista as quatro APIs e a nota de reconexão existe
- [ ] G5.G Gate e relatório.
  - Verify: gate completo verde com `FACULDOUG_PHASE=g5`; relatório com tasks, desvios, residuais e screenshots
- [ ] G5.A Verificação real (auditor, depois do gate, com o aprovador presente).
  - Verify: People API ativada; reconexão; sincronização; DMs antigas com nome e prévia; pessoas com foto aparecem com foto e as outras com a inicial; nenhuma conversa como "Conversa"; nenhum screenshot real no repositório

## Cobertura

| Scenario | Task |
|---|---|
| Chat First Fetch Without Time Window :: DM antiga com prévia | G5.4, G5.7 |
| Chat First Fetch Without Time Window :: Espaço conhecido sem cursor | G5.4 |
| Chat People Feature :: Conexão anterior à G5 | G5.2, G5.7 |
| Conversation Name From Members :: Nome pelos participantes | G5.5, G5.7 |
| Conversation Name From Members :: Sem chamadas repetidas | G5.5 |
| Conversation Name From Members :: Espaço com nome não lê participantes | G5.5 |
| Profile Photos Cache :: Foto gravada | G5.5, G5.6 |
| Profile Photos Cache :: Foto padrão e pessoa inexistente | G5.5, G5.6 |
| Profile Photos Cache :: Foto recusada | G5.5 |
| Profile Photos Cache :: People API desligada | G5.5, G5.7 |
| Profile Photos Cache :: Apagar dados | G5.3 |
| Chat Avatars On Screen :: Foto na lista | G5.7 |
| Chat Avatars On Screen :: Inicial sem foto | G5.7 |
