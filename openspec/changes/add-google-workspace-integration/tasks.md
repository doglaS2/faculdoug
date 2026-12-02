# Tasks — add-google-workspace-integration

## Regras de execução

- Leia `design.md` inteiro antes da primeira task, e a seção citada em cada `Touch` antes de começar a task. As regras de `openspec/changes/build-faculdoug-app/design.md` §6.10, §7.2, §10 e §14 continuam valendo.
- **G2, G3 e G4 juntas** (emenda de 01/12/2026, design §18): uma branch `google-g2-g4-inbox`, um gate no fim com `FACULDOUG_PHASE=g4`, relatório `docs/phase-reports/google-g2-g4.md` e screenshots em `fase-g4/`. Nas G2.G, G3.G e G4.G o executor só marca o gate; as partes reais dessas tasks e a G4.1 são do auditor, depois do gate.
- **Uma etapa por vez**, na branch `google-g<n>-<slug>` a partir de `main`. Ao fim da etapa: gate, relatório `docs/phase-reports/google-g<n>.md` e **pare**. A etapa seguinte só começa depois do PASS do auditor e do merge.
- **Gate de toda etapa:** `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm --filter @faculdoug/web check:chunks && pnpm e2e && pnpm check:secrets`, todos verdes. Os E2E rodam com `FACULDOUG_PHASE=g<n>`.
- **Dados e credenciais:** nenhum teste acessa o Google real (só o mock via `GOOGLE_BASE_URL`). Nenhum client ID, secret, token ou dado pessoal real entra no repositório.
- **Testes:** `Verify:` indica o teste que precisa existir e passar. Use TDD em `oauth.ts`, `mime.ts`, `classify.ts` e no sync.
- **Bloqueio:** algo prescrito não funciona? `PARKED: <task> — <saída literal>` no relatório e pare.
- **Sem dependência nova.**

---

## 0. Aprovação

- [x] 0.1 Obter aprovação explícita do aprovador para `proposal.md`, `design.md`, `tasks.md` e os delta specs, com o fingerprint registrado, antes de qualquer código.

## G1. Conta Google e Agenda (branch `google-g1-agenda`)

- [x] G1.1 Migration M6 e repositórios.
  - Covers: `google-account :: Independent Google Scheduler :: Linha em sync_runs`
  - Touch: `packages/core/src/db/migrations.ts`, `db/repositories/sync-runs.ts` (`SyncSource` ganha `'google'`), `db/repositories/google-events.ts` (design §6.1, §6.4)
  - Verify: `migrations.test.ts` aplica M1–M6 sobre um banco com linhas em `sync_runs` e confere que as linhas e ids continuam iguais e que `source='google'` é aceito
- [x] G1.2 Mock Google: OAuth e Agenda.
  - Covers: base de todos os scenarios da G1
  - Touch: `packages/mock-unipampa/src/server.ts`, `src/google-data.ts`, `src/scenarios.ts` (design §9: oauth, calendar, cenários `google-denied`, `google-revoked`, `google-narrow-scope`, `google-other-account`, `google-new-invite`, `google-recurring-invite`, `google-bad-link`, `google-rate-limit`)
  - Verify: `google-mock.test.ts` (PKCE conferido, Bearer obrigatório, cenários aplicados e zerados por `__reset`)
- [x] G1.3 OAuth e GoogleClient no core.
  - Covers: `google-account :: Loopback OAuth Connection With PKCE :: *`, `google-account :: Token Lifecycle And Reconnect Pause :: Renovações concorrentes`, `google-account :: Staged Feature Scopes :: *`
  - Touch: `packages/core/src/google/oauth.ts`, `client.ts` (design §5.2–§5.4, §5.7, §5.8)
  - Verify: `oauth.test.ts` (challenge S256 de um verifier fixo, URL com todos os parâmetros, troca e refresh contra o mock da G1.2, decodificação do `id_token`, `grantedFeatures`/`missingFeatures` com `IMPLEMENTED_FEATURES` injetado como `['agenda','email']` e o cenário `google-narrow-scope`); `client.test.ts` (3 chamadas concorrentes = 1 refresh; `invalid_grant` vira `reconnect_required`; 403 de escopo vira `scope_missing`; 403 `accessNotConfigured` vira `api_disabled`; 429 duas vezes e depois 200 = sucesso)
- [x] G1.4 Sincronização da Agenda e agendador Google.
  - Covers: `google-calendar :: Google Calendar Snapshot :: *`, `google-calendar :: Invitations Visible :: *`, `google-account :: Independent Google Scheduler :: Linha em sync_runs`, `google-account :: Token Lifecycle And Reconnect Pause :: Token revogado`
  - Touch: `packages/core/src/google/calendar.ts`, `google/sync.ts`, `domain/notification-rules.ts` (`calendar_invite`, `sync_error` com google), `apps/server/src/google/scheduler.ts`, `context.ts`, `routes/sync.ts` (design §7, §7.1, §8)
  - Verify: `calendar.test.ts` e `google-sync.test.ts` contra o mock (filtros, `eventTypes=default` e `fields` exatos na query, retrato, `first_seen_at`, `series_key`, título "(sem título)", link `javascript:` vira NULL, convite novo só a partir da segunda sincronização, convite recorrente notifica uma vez com o relógio 7 dias à frente, dedupe, pausa); `scheduler.test.ts` (single-flight, sem token não roda, pausado não roda, `POST /api/sync` dispara o Google)
- [x] G1.5 Chaveiro, rotas de conta e listener.
  - Covers: `google-account :: Own OAuth Client Per Student :: *`, `google-account :: Loopback OAuth Connection With PKCE :: *`, `google-account :: Disconnect And Wipe :: *`
  - Touch: `apps/server/src/google/credentials.ts`, `google/loopback.ts`, `routes/google.ts`, `context.ts` (`wipeData`), `security.ts` (`LOG_REDACT`), `config.ts` (design §5.1, §5.2, §5.5–§5.7, §10)
  - Verify: `google-routes.test.ts` (PUT client válido e inválidos; connect sem cliente = 409; fluxo completo contra o mock com GET no loopback; `GET /` sem `state` responde 400 e não fecha o listener; state errado; `access_denied`; timeout com relógio injetado; `connect/cancel` durante reconexão mantém token e dados; reconectar com o cenário `google-other-account` revoga o token antigo, apaga os dados e mantém `mail_rules`; desconectar chama revoke e apaga dados mas mantém regras; `DELETE /api/session` apaga as duas entradas; nenhum arquivo novo no data dir contém `client_secret`)
- [x] G1.6 Calendário da API e do front.
  - Covers: `google-calendar :: Events In App Calendar :: *`, `google-calendar :: Events In Home Week :: *`
  - Touch: `packages/core/src/queries/calendar.ts`, `api-types.ts`, `apps/web/src/routes/app/CalendarPage.tsx`, `routes/app/HomePage.tsx`, `lib/home.ts`, `lib/queries.ts` (design §10, §12.3)
  - Verify: `calendar.test.ts` (query: dia inteiro de vários dias, evento com hora atravessando a meia-noite em America/Sao_Paulo, `events` vazio sem conta); `home.test.ts` (ordem eventos, prazos, notas); E2E `google-calendar.spec.ts` (indicador na grade, seção Agenda antes de prazos, "Entrar na call" com `target=_blank`, `google-bad-link` sem o botão, selo "Convite pendente", item "Agenda" no Início, axe com contraste, snap nos dois temas)
- [x] G1.7 Seção Conta Google em Configurações, banner e notificações.
  - Covers: `google-account :: Own OAuth Client Per Student :: *`, `google-account :: Loopback OAuth Connection With PKCE :: Cancelar uma reconexão`, `google-account :: Disconnect And Wipe :: Desconectar`, `google-account :: Token Lifecycle And Reconnect Pause :: Token revogado`, `google-account :: Google Setup Guide :: Link de Configurações`
  - Touch: `apps/web/src/components/app/settings/GoogleSection.tsx`, `routes/app/SettingsPage.tsx`, `components/app/ShellBanners.tsx`, `routes/app/NotificationsPage.tsx` (fonte Google, `url` relativo), `lib/api.ts` (design §8, §12.2)
  - Verify: E2E `google-account.spec.ts` (carregar JSON fictício por upload, conectar via `connectGoogle()` com o agent-browser abrindo o `authUrl`, "Conectado como aluno.teste@unipampa.edu.br", link "Abrir a página do Google" no estado Conectando, "Cancelar" durante uma reconexão volta a "Conectado como" com os eventos intactos, `google-denied` mostra "Você cancelou a conexão.", `google-revoked` mostra o banner, Desconectar com confirmação, axe, snap)
- [x] G1.8 E2E com mock obrigatório, README e smoke.
  - Covers: `google-account :: Google Setup Guide :: *`
  - Touch: `apps/web/e2e/support/global-setup.ts` (`GOOGLE_BASE_URL`), `apps/web/e2e/support/fixture.ts` (`connectGoogle()`), `README.md` (design §13), `scripts/smoke-google.ts` e o script `smoke:google` no `package.json` (design §14)
  - Verify: teste que falha se o servidor E2E subir sem `GOOGLE_BASE_URL` apontando para `127.0.0.1`; `smoke-google.test.ts` contra o mock imprime só chaves de contagem e booleanos (nenhum e-mail, título ou token na saída)
- [x] G1.9 Correções da auditoria G1 (emenda).
  - Covers: `google-calendar :: Events In App Calendar :: Dia inteiro de vários dias`, `google-calendar :: Events In App Calendar :: Sem conta Google`, `google-account :: Token Lifecycle And Reconnect Pause :: Token revogado`, `google-account :: Staged Feature Scopes :: *`
  - Touch: `packages/core/src/queries/calendar.test.ts` (novo), `packages/core/src/google/client.ts` (backoff), `apps/web/src/components/app/settings/GoogleSection.tsx`, `routes/app/CalendarPage.tsx`, `lib/queries.ts` (design §5.3, §12.2 item 5)
  - Verify: `calendar.test.ts` com os três casos do Verify da G1.6 contra `calendarQuery` com linhas reais em `google_events`; teste de unidade em que o backoff de 429 do `GoogleClient` termina logo ao abortar o `signal`, sem esperar o `sleep`; `lib/queries.ts` invalida também o status Google quando `lastRun.google` muda (teste de unidade); E2E `google-account.spec.ts`: depois de `google-revoked`, a seção mostra o texto de reconexão e "Reconectar", reconectar via `connectGoogle()` faz o banner sumir e os eventos continuam no Calendário; teste de unidade do helper do front que decide o aviso da Agenda (mostra "Reconecte sua conta Google em Configurações para liberar a Agenda." só com a conta conectada e `agenda` em `missingFeatures`; não mostra sem conta nem com a Agenda concedida), já que nenhum cenário do mock nega `calendar.readonly`; o botão "Reconectar" do aviso é um link para `/app/configuracoes`
- [x] G1.G Gate da etapa, relatório `docs/phase-reports/google-g1.md` e parada.
  - Verify: gate verde; o auditor roda `pnpm smoke:google` com a conta real do aprovador e confere `events > 0` e `grantedFeatures` contendo `agenda`

## G2. Caixa de entrada: leitura (branch `google-g2-email`)

- [x] G2.1 Migration M7, regras-semente e classificação.
  - Covers: `mail-inbox :: Rule-Based Classification :: *`
  - Touch: `packages/core/src/db/migrations.ts`, `db/repositories/mail-*.ts`, `google/classify.ts`, `apps/server/src/context.ts` (gancho de reclassificação depois de `runSync` em `performSync`) (design §6.2, §7.3)
  - Verify: `classify.test.ts` (tabela com cada campo, ordem, rótulos do `shortname` e do `fullname`, cadeira com rótulo mais longo, rótulo curto ignorado, os 9 casos do mock); `mail-rules.test.ts` (PUT reclassifica tudo; fim da sync do Moodle reclassifica)
- [x] G2.2 Gmail no core e no mock.
  - Covers: `mail-inbox :: Inbox Window Sync :: *`, `mail-inbox :: New Mail Notification :: *`, `google-account :: Independent Google Scheduler :: Falha parcial`, `google-account :: Loopback OAuth Connection With PKCE :: API não ativada`
  - Touch: `packages/core/src/google/gmail.ts`, `google/mime.ts` (parse), `google/sync.ts`, `notification-rules.ts` (`mail_new`), `oauth.ts` (`IMPLEMENTED_FEATURES` += `email`), mock (design §5.3, §7.2, §8, §9, cenários `google-new-mail`, `google-api-disabled`, `google-gmail-down`)
  - Verify: `gmail.test.ts` (janela de 200, unread pelo segundo list, metadata só para ids novos, remoção fora da janela, RFC 2047 B e Q, `From` nos três formatos); `mime.test.ts` (texto, HTML, charset iso-8859-1, anexo); `google-sync.test.ts` (`mail_new` só professores e coordenação, só da segunda sync, máx. 5; `google-gmail-down` mantém os e-mails e atualiza a Agenda com `ok = false`/`network`; `google-api-disabled` grava `api_disabled:email`)
- [x] G2.3 Rotas de e-mail.
  - Covers: `mail-inbox :: Inbox Filters And Search :: *`, `mail-inbox :: Mark As Read On Open :: *`, `mail-inbox :: Safe Message Reading :: Anexo listado`
  - Touch: `apps/server/src/routes/mail.ts`, `packages/core/src/queries/mail.ts`, `api-types.ts` (design §7.2.1, §10)
  - Verify: `mail-routes.test.ts` (filtros AND, `q` sem acento, `counts`, detalhe com anexos, read chama modify só se não lida, 404, 409 `feature_unavailable`, rules 400); `google-routes.test.ts`: reconectar com o cenário `google-other-account` mantém `mail_rules` (refaz o item da G1.5, que na G1 usou `notes` porque a tabela ainda não existia)
- [x] G2.4 Tela Caixa de entrada, aba E-mail.
  - Covers: `mail-inbox :: Inbox Filters And Search :: *`, `mail-inbox :: Safe Message Reading :: *`, `mail-inbox :: Mark As Read On Open :: *`, `mail-inbox :: Rule-Based Classification :: Classificar remetente`, `mail-inbox :: New Mail Notification :: E-mail de professor`, `google-account :: Staged Feature Scopes :: Etapa nova exige reconexão`, `google-account :: Loopback OAuth Connection With PKCE :: API não ativada`
  - Touch: `apps/web/src/router.tsx`, `components/app/AppShell.tsx`, `components/app/nav.ts`, `routes/app/InboxPage.tsx`, `MailTab.tsx`, `MailReader.tsx`, `RulesSheet.tsx`, `lib/mail-html.ts`, `components/app/settings/GoogleSection.tsx`, `lib/api.ts`, `lib/queries.ts` (design §12.1, §12.2, §12.4)
  - Verify: `mail-html.test.ts` (`stripActiveTags` remove meta refresh, base, link, form, script e iframe, sem diferença de maiúsculas); E2E `mail.spec.ts` (9 itens; filtros e contagens; subfiltro de cadeira; busca "matricula"; abrir não lida tira o ponto e o mock conta 1 modify; iframe com o `sandbox` exato, CSP sem `https:` em `img-src` e com `form-action 'none'`, `srcdoc` sem o meta refresh; "Mostrar imagens"; anexo listado; Classificar remetente move o Bruno; sheet de regras salva e reordena; notificação `google-new-mail` abre a mensagem; sem conta mostra o convite para conectar; `google-narrow-scope` mostra "Há funcionalidades novas. Reconecte para liberar: E-mail." em Configurações e o aviso na aba E-mail; `google-api-disabled` mostra o aviso do passo 3 do README; abaixo de 1024 px a leitura abre por cima com "Voltar"; axe com contraste; snap nos dois temas)
- [x] G2.5 README e smoke da etapa.
  - Touch: `README.md` (regras-semente são palpites; dados guardados), `scripts/smoke-google.ts` (`inboxWindow`, `unread`, `byCategory`)
  - Verify: `smoke-google.test.ts` atualizado
- [ ] G2.G Gate, relatório `docs/phase-reports/google-g2.md` e parada.
  - Verify: gate verde; o auditor roda `pnpm smoke:google` (reconexão real com `email` concedido) e, com o aprovador presente, abre um e-mail não lido escolhido por ele e confere no Gmail que ficou lido

## G3. Envio de e-mail (branch `google-g3-envio`)

- [x] G3.1 Montagem MIME, rota de envio e mock.
  - Covers: `mail-inbox :: Send And Reply :: Responder`, `mail-inbox :: Send And Reply :: Responder a todos`, `mail-inbox :: Send And Reply :: Clique duplo`, `mail-inbox :: Send And Reply :: Envios simultâneos`, `mail-inbox :: Send And Reply :: Falha no envio`, `mail-inbox :: Send And Reply :: Cabeçalho injetado`
  - Touch: `packages/core/src/google/mime.ts` (montagem), `google/gmail.ts` (send), `apps/server/src/routes/mail.ts`, mock `messages/send` (design §10, §11). Sem escopo novo: o envio usa `gmail.modify` (D11)
  - Verify: `mime.test.ts` (bytes exatos de uma mensagem nova e de uma resposta com `In-Reply-To`/`References`, assunto UTF-8 em encoded-words de até 75 caracteres sem partir caractere, "Re: " sem duplicar, Cc sem o próprio e-mail e sem duplicatas, base64url sem padding, citação a partir de HTML na mensagem 8); `mail-send.test.ts` (201, 409 duplicate sequencial e simultâneo com um único envio no mock, reserva liberada depois de falha, 400 com CR/LF ou vírgula em `to`, 409 sem escopo, 404 replyTo, 502 sem reenvio)
- [x] G3.2 Compositor no front.
  - Covers: `mail-inbox :: Send And Reply :: *`
  - Touch: `apps/web/src/routes/app/Composer.tsx`, `MailTab.tsx`, `MailReader.tsx` (design §11, §12.4)
  - Verify: E2E `mail-send.spec.ts` (Escrever e enviar; Responder com citação e assunto "Re: "; Responder a todos; "fulano@" bloqueia Enviar; botão desabilitado durante o envio; falha mantém o texto; Descartar pede confirmação; o mock confere os campos do `raw`; axe; snap)
- [ ] G3.G Gate, relatório `docs/phase-reports/google-g3.md` e parada.
  - Verify: gate verde; com o aprovador presente: enviar um e-mail para o próprio endereço, depois responder a ele, e conferir no Gmail que a resposta ficou na mesma conversa. Se o envio falhar por escopo, `PARKED` com a saída literal (design §19)

## G4. Chat (branch `google-g4-chat`)

- [ ] G4.1 Spike real com o aprovador presente (pela emenda de 01/12/2026, roda com o auditor depois do gate da branch conjunta; o executor não faz esta task e implementa a G4 como o design descreve).
  - Covers: risco "Envio no Chat exigir configuração do Chat app" e "`sub` diferente do id do Chat" (design §17, §19)
  - Touch: script descartável fora do repositório (scratchpad), com o cliente e o token do chaveiro, que lista um espaço escolhido pelo aprovador e envia uma mensagem de texto autorizada por ele
  - Verify: o relatório registra só booleanos: `selfIdMatches` e `createOk` (com o código de erro literal, sem dados, se falhar). Se `createOk` for falso mesmo depois do passo 7 do README (design §13), `PARKED` e parar
- [x] G4.2 Migration M8, Chat no core e no mock.
  - Covers: `google-chat :: Chat Spaces And Messages Sync :: *`, `google-chat :: Conversation Names :: *`, `google-chat :: Chat Notification :: *`
  - Touch: `packages/core/src/db/migrations.ts`, `db/repositories/chat-*.ts`, `google/chat.ts`, `google/sync.ts`, `notification-rules.ts` (`chat_message`), `oauth.ts` (`IMPLEMENTED_FEATURES` += `chat`), mock (design §6.3, §7.4, §8, §9, cenário `google-new-chat`)
  - Verify: `chat.test.ts` (primeira busca de 30 dias, primeira busca vazia mantém o cursor nulo, incremental pelo `createTime` paginando por `nextPageToken`, espaço sem atividade não chama `messages.list`, nome de DM pelos remetentes sem "Alguém", limite de 500, espaço removido apaga mensagens); `google-sync.test.ts` (uma notificação por conversa e por sync, nunca na primeira busca)
- [x] G4.3 Rotas de Chat.
  - Covers: `google-chat :: Read Conversation :: *`, `google-chat :: Send Chat Message :: *`
  - Touch: `apps/server/src/routes/chat.ts`, `packages/core/src/queries/chat.ts`, `api-types.ts` (design §10)
  - Verify: `chat-routes.test.ts` (lista ordenada com `unseenCount`, mensagens com `mine`, refresh=1 busca no mock, mutex por espaço, create com `requestId`, repetição devolve a mesma mensagem, o envio não move `last_synced_create_time` e a mensagem do colega anterior ao envio é lida na busca seguinte, `seen`, 404, 409 sem escopo)
- [x] G4.4 Aba Chat no front.
  - Covers: `google-chat :: Read Conversation :: *`, `google-chat :: Send Chat Message :: *`, `google-chat :: Chat Notification :: Nova mensagem na DM`, `google-chat :: Conversation Names :: Nome da DM`
  - Touch: `apps/web/src/routes/app/ChatTab.tsx`, `InboxPage.tsx` (abas), `lib/api.ts`, `lib/queries.ts` (design §12.1, §12.5)
  - Verify: E2E `chat.spec.ts` (3 conversas; DM "Colega Fictício"; mensagens próprias à direita; `<b>oi</b>` literal; `google-new-chat` aparece em ≤ 12 s com a conversa aberta; Enter envia e Shift+Enter quebra; badge some ao abrir; notificação abre a conversa; axe; snap nos dois temas)
- [x] G4.5 README e smoke da etapa.
  - Touch: `README.md` (passo 7 com o resultado do spike), `scripts/smoke-google.ts` (`spaces`, `byType`, `messagesSample`, `selfIdMatches`)
  - Verify: `smoke-google.test.ts` atualizado
- [ ] G4.G Gate, relatório `docs/phase-reports/google-g4.md` e parada.
  - Verify: gate verde; o auditor roda `pnpm smoke:google` (com `selfIdMatches = true`) e, com o aprovador presente, envia uma mensagem numa conversa escolhida por ele pelo próprio app

## Cobertura

| Capability | Requirement | Tasks |
|---|---|---|
| google-account | Own OAuth Client Per Student | G1.5, G1.7 |
| google-account | Loopback OAuth Connection With PKCE | G1.3, G1.5, G1.7, G2.2, G2.4 |
| google-account | Staged Feature Scopes | G1.3, G2.4 |
| google-account | Token Lifecycle And Reconnect Pause | G1.3, G1.4, G1.7 |
| google-account | Disconnect And Wipe | G1.5, G1.7 |
| google-account | Independent Google Scheduler | G1.1, G1.4, G2.2 |
| google-account | Google Setup Guide | G1.7, G1.8 |
| google-calendar | Google Calendar Snapshot | G1.4 |
| google-calendar | Events In App Calendar | G1.6 |
| google-calendar | Invitations Visible | G1.4, G1.6 |
| google-calendar | Events In Home Week | G1.6 |
| mail-inbox | Inbox Window Sync | G2.2 |
| mail-inbox | Rule-Based Classification | G2.1, G2.4 |
| mail-inbox | Inbox Filters And Search | G2.3, G2.4 |
| mail-inbox | Safe Message Reading | G2.3, G2.4 |
| mail-inbox | Mark As Read On Open | G2.3, G2.4, G2.G |
| mail-inbox | New Mail Notification | G2.2, G2.4 |
| mail-inbox | Send And Reply | G3.1, G3.2, G3.G |
| google-chat | Chat Spaces And Messages Sync | G4.2 |
| google-chat | Conversation Names | G4.1, G4.2, G4.4 |
| google-chat | Read Conversation | G4.3, G4.4 |
| google-chat | Send Chat Message | G4.1, G4.3, G4.4, G4.G |
| google-chat | Chat Notification | G4.2, G4.4 |

## Validação final (a cada etapa)

- [ ] V.1 `npx openspec validate add-google-workspace-integration --strict --no-interactive` verde.
- [ ] V.2 Nenhum segredo, token ou dado real no diff (`pnpm check:secrets` e revisão do auditor).
