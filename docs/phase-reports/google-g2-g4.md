# Google G2–G4: Caixa de entrada (E-mail e Chat)

Change `add-google-workspace-integration`, branch `google-g2-g4-inbox` (a partir de `main`), pela emenda de 01/12/2026: uma branch, um gate no fim com `FACULDOUG_PHASE=g4`, screenshots em `docs/phase-reports/fase-g4/`. Todo acesso ao Google foi contra o mock (`GOOGLE_BASE_URL=http://127.0.0.1:4400/google` no E2E, mock em porta aleatória nos testes de unidade). Não abri o app real (porta 4318), não usei o diretório de dados nem o chaveiro dele, não rodei `pnpm smoke:google` contra o Google e não enviei e-mail nem mensagem de verdade. Nenhuma dependência nova.

Cada fatia passou pelo auditor fresco dos 4 pilares (Elegância, Solidez, Eficiência, Segurança):

| Fatia | Rodada 1 | Correção | Rodada 2 |
|---|---|---|---|
| G2 back (core, rotas, mock) | PASS com LOW | `e48e2dd` | — |
| G2 front | FAIL (loop de marcar como lido; tag remontada pelo `stripActiveTags`) | `4c8fa2a` | PASS |
| G3 | PASS com LOW | `00f9ce1` | — |
| G4 | FAIL (HIGH: `refresh=1` trocava o nome de grupo e espaço nomeados pelos remetentes) | `b870517` | PASS |

## G2 — E-mail (leitura)

Tasks: G2.1 (`9549099`), G2.2 (`db486b7`, `e48e2dd`), G2.3 (`e7405ca`), G2.4 (`df0f0ef`, `4c8fa2a`), G2.5 (`7294ba0`). `IMPLEMENTED_FEATURES` passou a `['agenda','email']` na G2.2.

| Item do Verify | Teste |
|---|---|
| classify: cada campo da regra | `packages/core/src/google/classify.test.ts:57`, `:63`, `:70`, `:84` |
| classify: ordem | `packages/core/src/google/classify.test.ts:76` |
| classify: rótulos do `shortname` e do `fullname` | `packages/core/src/google/classify.test.ts:29`, `:34`, `:84` |
| classify: cadeira com rótulo mais longo | `packages/core/src/google/classify.test.ts:90` |
| classify: rótulo curto ignorado | `packages/core/src/google/classify.test.ts:97` |
| classify: os 9 casos do mock | `packages/core/src/google/classify.test.ts:42` |
| mail-rules: PUT reclassifica tudo | `apps/server/src/routes/mail-rules.test.ts:83` |
| mail-rules: fim da sync do Moodle reclassifica | `apps/server/src/routes/mail-rules.test.ts:64`, `:74` |
| gmail: janela de 200 | `packages/core/src/google/gmail.test.ts:53`, `:62` |
| gmail: unread pelo segundo list | `packages/core/src/google/gmail.test.ts:125` |
| gmail: metadata só para ids novos | `packages/core/src/google/gmail.test.ts:92` |
| gmail: remoção fora da janela | `packages/core/src/google/gmail.test.ts:134` |
| gmail: RFC 2047 B e Q | `packages/core/src/google/mime.test.ts:20`, `:27`; `gmail.test.ts:103` |
| gmail: `From` nos três formatos | `packages/core/src/google/mime.test.ts:41`; `gmail.test.ts:148` |
| mime: texto, HTML, charset iso-8859-1, anexo | `packages/core/src/google/mime.test.ts:68`, `:72`, `:81`, `:88` |
| sync: `mail_new` só professores e coordenação, só da segunda sync | `packages/core/src/google/google-sync.test.ts:143`, `:153`, `:167` |
| sync: no máximo 5 `mail_new` | `packages/core/src/google/google-sync.test.ts:176` |
| sync: `google-gmail-down` mantém os e-mails, Agenda atualiza, `ok = false`/`network` | `packages/core/src/google/google-sync.test.ts:200` |
| sync: `google-api-disabled` grava `api_disabled:email` | `packages/core/src/google/google-sync.test.ts:213` |
| rotas: filtros AND e `counts` | `apps/server/src/routes/mail-routes.test.ts:86`, `:106` |
| rotas: `q` sem acento | `apps/server/src/routes/mail-routes.test.ts:118` |
| rotas: detalhe com anexos | `apps/server/src/routes/mail-routes.test.ts:133`, `:153` |
| rotas: read chama modify só se não lida | `apps/server/src/routes/mail-routes.test.ts:179` |
| rotas: 404 | `apps/server/src/routes/mail-routes.test.ts:162`, `:190` |
| rotas: 409 `feature_unavailable` | `apps/server/src/routes/mail-routes.test.ts:77` |
| rotas: rules 400 | `apps/server/src/routes/mail-routes.test.ts:219` |
| `google-other-account` mantém `mail_rules` (refeito da G1.5) | `apps/server/src/routes/google-routes.test.ts:285` |
| `stripActiveTags` (meta refresh, base, link, form, script, iframe, sem diferença de maiúsculas) | `apps/web/src/lib/mail-html.test.ts:5`, `:16`, `:21` |
| E2E: sem conta mostra o convite para conectar | `apps/web/e2e/mail.spec.ts:33` |
| E2E: 9 itens, filtros e contagens, subfiltro de cadeira, busca "matricula" | `apps/web/e2e/mail.spec.ts:48` |
| E2E: abrir não lida tira o ponto e o mock conta 1 modify; `sandbox` exato, CSP, `srcdoc` sem meta refresh; "Mostrar imagens" | `apps/web/e2e/mail.spec.ts:89` |
| E2E: anexo listado | `apps/web/e2e/mail.spec.ts:150` |
| E2E: Classificar remetente move o Bruno | `apps/web/e2e/mail.spec.ts:165` |
| E2E: sheet de regras salva e reordena | `apps/web/e2e/mail.spec.ts:185` |
| E2E: notificação `google-new-mail` abre a mensagem | `apps/web/e2e/mail.spec.ts:221` |
| E2E: `google-narrow-scope` em Configurações e na aba E-mail | `apps/web/e2e/mail.spec.ts:238` (ver Desvios) |
| E2E: `google-api-disabled` mostra o aviso do passo 3 | `apps/web/e2e/mail.spec.ts:252` |
| E2E: abaixo de 1024 px a leitura abre por cima com "Voltar" | `apps/web/e2e/mail.spec.ts:261` |
| E2E: axe com contraste | `apps/web/e2e/mail.spec.ts:43`, `:86`, `:129`, `:175`, `:194`, `:250`, `:275` |
| E2E: snap nos dois temas | `apps/web/e2e/mail.spec.ts:44`, `:130`, `:217`, `:276` |
| smoke atualizado | `scripts/smoke-google.test.ts:76`, `:94`, `:99` |

Regressões adicionadas pelos achados do auditor: `apps/web/e2e/mail.spec.ts:135` (marcar como lido que falha não tenta de novo), `packages/core/src/google/gmail.test.ts:71` (404 no meio da sync), `packages/core/src/google/mime.test.ts:105` (base64 malformado vira `GoogleParseError email`).

Screenshots: `google-caixa-sem-conta-{light,dark}.png`, `google-caixa-email-{light,dark}.png`, `google-caixa-email-mobile-{light,dark}.png`, `google-caixa-regras-{light,dark}.png`; navegação com o item Caixa de entrada: `shell-{light,dark}.png`, `sidebar-aberta-{light,dark}.png`, `sidebar-fechada-{light,dark}.png`.

PARKED: nenhum.

## G3 — E-mail (envio)

Tasks: G3.1 (`0a3f5a8`, `b7300de`), G3.2 (`59022cf`), mais `00f9ce1` (regex de e-mail numa fonte só, achado LOW).

| Item do Verify | Teste |
|---|---|
| mime: bytes exatos de uma mensagem nova | `packages/core/src/google/mime.test.ts:121` |
| mime: bytes exatos de uma resposta com `In-Reply-To`/`References` | `packages/core/src/google/mime.test.ts:138`, `:167` |
| mime: assunto UTF-8 em encoded-words de até 75 caracteres sem partir caractere | `packages/core/src/google/mime.test.ts:173` |
| mime: "Re: " sem duplicar | `packages/core/src/google/mime.test.ts:194` |
| mime: Cc sem o próprio e-mail e sem duplicatas | `packages/core/src/google/mime.test.ts:201` |
| mime: base64url sem padding | `packages/core/src/google/mime.test.ts:189` |
| mime: citação a partir de HTML na mensagem 8 | `packages/core/src/google/mime.test.ts:209`, `:217` |
| send: 201 | `apps/server/src/routes/mail-send.test.ts:66`, `:84`, `:96` |
| send: 409 duplicate sequencial com um único envio | `apps/server/src/routes/mail-send.test.ts:107` |
| send: 409 duplicate simultâneo com um único envio | `apps/server/src/routes/mail-send.test.ts:117` |
| send: reserva liberada depois de falha; 502 sem reenvio | `apps/server/src/routes/mail-send.test.ts:125` |
| send: 400 com CR/LF ou vírgula em `to` | `apps/server/src/routes/mail-send.test.ts:139`, `:150` |
| send: 409 sem escopo | `apps/server/src/routes/mail-send.test.ts:166` |
| send: 404 replyTo | `apps/server/src/routes/mail-send.test.ts:175` |
| E2E: Escrever e enviar; o mock confere os campos do `raw` | `apps/web/e2e/mail-send.spec.ts:33` |
| E2E: Responder com citação e "Re: " | `apps/web/e2e/mail-send.spec.ts:61` |
| E2E: Responder a todos | `apps/web/e2e/mail-send.spec.ts:88` |
| E2E: "fulano@" bloqueia Enviar | `apps/web/e2e/mail-send.spec.ts:101` |
| E2E: botão desabilitado durante o envio | `apps/web/e2e/mail-send.spec.ts:117` |
| E2E: falha mantém o texto | `apps/web/e2e/mail-send.spec.ts:134` |
| E2E: Descartar pede confirmação | `apps/web/e2e/mail-send.spec.ts:154` |
| E2E: axe | `apps/web/e2e/mail-send.spec.ts:46`, `:151`, `:195` |
| E2E: snap | `apps/web/e2e/mail-send.spec.ts:47`, `:180`, `:188`, `:196`, `:203` |

Screenshots: `google-caixa-escrever-light.png`, `google-caixa-responder-{light,dark}.png`, `google-caixa-email-resposta-{light,dark}.png`.

PARKED: nenhum.

## G4 — Chat

Tasks: G4.2 (`ec2ef72`), G4.3 (`83ba21a`), G4.4 (`0ee5eda`), G4.5 (`b995abb`), mais `b870517` (achado HIGH do auditor). `IMPLEMENTED_FEATURES` passou a `['agenda','email','chat']` na G4.2 (`packages/core/src/google/oauth.test.ts:81`). **A G4.1 (spike real) não foi feita, de propósito:** pela emenda, ela é do auditor.

| Item do Verify | Teste |
|---|---|
| chat: primeira busca de 30 dias | `packages/core/src/google/chat.test.ts:71` |
| chat: primeira busca vazia mantém o cursor nulo | `packages/core/src/google/chat.test.ts:99` |
| chat: incremental pelo `createTime` paginando por `nextPageToken` | `packages/core/src/google/chat.test.ts:113` |
| chat: espaço sem atividade não chama `messages.list` | `packages/core/src/google/chat.test.ts:106` |
| chat: nome de DM pelos remetentes sem "Alguém" | `packages/core/src/google/chat.test.ts:197` |
| chat: limite de 500 | `packages/core/src/google/chat.test.ts:125` |
| chat: espaço removido apaga mensagens | `packages/core/src/google/chat.test.ts:134` |
| sync: uma notificação por conversa e por sync, nunca na primeira busca | `packages/core/src/google/google-sync.test.ts:229`; `chat.test.ts:142`, `:156` |
| rotas: lista ordenada com `unseenCount` | `apps/server/src/routes/chat-routes.test.ts:88` |
| rotas: mensagens com `mine`; refresh=1 busca no mock | `apps/server/src/routes/chat-routes.test.ts:112` |
| rotas: mutex por espaço | `apps/server/src/routes/chat-routes.test.ts:149`; `chat.test.ts:185` |
| rotas: create com `requestId`; repetição devolve a mesma mensagem | `apps/server/src/routes/chat-routes.test.ts:163`, `:177` |
| rotas: o envio não move `last_synced_create_time` e a mensagem do colega anterior é lida na busca seguinte | `apps/server/src/routes/chat-routes.test.ts:187` |
| rotas: `seen` | `apps/server/src/routes/chat-routes.test.ts:88` (linhas 105–107) |
| rotas: 404 | `apps/server/src/routes/chat-routes.test.ts:112`, `:198` |
| rotas: 409 sem escopo | `apps/server/src/routes/chat-routes.test.ts:80` |
| E2E: 3 conversas; DM "Colega Fictício" | `apps/web/e2e/chat.spec.ts:28` |
| E2E: mensagens próprias à direita; `<b>oi</b>` literal | `apps/web/e2e/chat.spec.ts:42` |
| E2E: `google-new-chat` aparece em ≤ 12 s com a conversa aberta | `apps/web/e2e/chat.spec.ts:68` |
| E2E: Enter envia e Shift+Enter quebra | `apps/web/e2e/chat.spec.ts:80` |
| E2E: badge some ao abrir; notificação abre a conversa | `apps/web/e2e/chat.spec.ts:105` |
| E2E: axe | `apps/web/e2e/chat.spec.ts:39`, `:63`, `:65`, `:135` |
| E2E: snap nos dois temas | `apps/web/e2e/chat.spec.ts:64`, `:136` |
| smoke atualizado | `scripts/smoke-google.test.ts:106`, `:118` |

Regressão do achado HIGH: `packages/core/src/google/chat.test.ts` ("refresh de grupo e espaço com nome mantém o nome do Google") e `apps/server/src/routes/chat-routes.test.ts:127-129`.

Screenshots: `google-caixa-chat-{light,dark}.png`, `google-caixa-chat-mobile-{light,dark}.png`.

PARKED: nenhum.

## Desvios

- **Texto do `google-narrow-scope` na G2.4.** O Verify da G2.4 cita "Há funcionalidades novas. Reconecte para liberar: E-mail." Esse texto vale com `IMPLEMENTED_FEATURES = ['agenda','email']`. Na branch conjunta, depois da G4.2, o mesmo cenário (só a Agenda concedida) deixa faltando E-mail e Chat. A tela mostra então "… Reconecte para liberar: E-mail, Chat.", e é isso que o teste confere (`apps/web/e2e/mail.spec.ts:244`, commit `0105fd1`). A regra do texto é a mesma; o que mudou foi só a lista.
- **Gate E2E.** A execução única do gate completo deu 158/159. A falha foi esse mesmo teste, numa spec que eu escrevi: a expectativa ainda era a da G2. Corrigi a expectativa e rodei `mail.spec` sozinho, com 11/11. Não repeti o gate inteiro (cerca de 54 min). Os commits depois do gate só mudam essa expectativa e acrescentam os screenshots e as marcações em `tasks.md`.
- Sem outros desvios de contrato: rotas, corpos, tabelas, chaves de meta, textos, escopos, regras-semente e cenários do mock seguem o design.

Decisões internas (dentro do design, aceitas pelos auditores):
- O mock do Chat ancora os horários em `chatEpoch` para que os testes não dependam do relógio.
- A aba Chat busca a conversa aberta com `refresh=1` a cada 10 s, só com a aba visível.
- A contagem de não vistas usa `COALESCE(seen_at, first_synced_at)`.
- `/seen` em espaço desconhecido devolve 204.
- O compositor tem uma trava `inFlight` contra clique duplo no mesmo tick.
- `stripActiveTags` repete até o texto parar de mudar.

O passo 7 do README descreve o Chat com o que o mock e o design definem. O resultado real depende do spike G4.1.

Residuais LOW da rodada 2 da G4, não corrigidos:
- Linha em branco dupla em `apps/web/src/lib/mail.ts:101-102`. O lint passou.
- `getChatMessageByClientId` não confere o espaço. O `clientId` é um UUID do cliente, então o risco é só teórico.

## Gate (`FACULDOUG_PHASE=g4`, uma execução)

| Comando | Resultado |
|---|---|
| `pnpm lint` | ok (28 s) |
| `pnpm typecheck` | ok (11 s) |
| `pnpm test` | 57 arquivos, 791 testes passando; cobertura do core 98,45% linhas, 90,46% branches |
| `pnpm build` | ok (9 s) |
| `pnpm --filter @faculdoug/web check:chunks` | ok (nenhum chunk de /app/* alcança a landing, gsap, lenis ou @paper-design) |
| `pnpm e2e` | 24 arquivos, 159 testes: 158 passaram, 1 falhou (ver Desvios); depois da correção, `pnpm e2e mail.spec` com 11/11 |
| `pnpm check:secrets` | ok |

Validação da change: `openspec validate add-google-workspace-integration --strict` válido. O fingerprint continua igual (`sha256:fdeb25e891f1ed640d98c59a6641b51b224c9050b12ae072d9f9fa48b5e70527`). Em `tasks.md` mudaram só as caixas G2.1–G2.5, G2.G, G3.1, G3.2, G3.G, G4.2–G4.5 e G4.G. A G4.1 continua `- [ ]`.

## `git diff --stat main...HEAD`

```
 README.md                                                        |  32 +++--
 apps/server/src/app.ts                                           |   4 +
 apps/server/src/context.ts                                       |   4 +
 apps/server/src/db-node.ts                                       |   6 +
 apps/server/src/google/account.ts                                |  19 +++
 apps/server/src/routes/chat-routes.test.ts                       | 217 ++++++++++++++++++++++++++++++++
 apps/server/src/routes/chat.ts                                   |  88 +++++++++++++
 apps/server/src/routes/google-routes.test.ts                     |  21 +++-
 apps/server/src/routes/mail-routes.test.ts                       | 239 +++++++++++++++++++++++++++++++++++
 apps/server/src/routes/mail-rules.test.ts                        | 100 +++++++++++++++
 apps/server/src/routes/mail-send.test.ts                         | 188 ++++++++++++++++++++++++++++
 apps/server/src/routes/mail.ts                                   | 170 +++++++++++++++++++++++++
 apps/web/e2e/chat.spec.ts                                        | 141 +++++++++++++++++++++
 apps/web/e2e/mail-send.spec.ts                                   | 205 ++++++++++++++++++++++++++++++
 apps/web/e2e/mail.spec.ts                                        | 287 ++++++++++++++++++++++++++++++++++++++++++
 apps/web/e2e/shell.spec.ts                                       |   4 +-
 apps/web/src/components/app/AppShell.tsx                         |  14 ++-
 apps/web/src/components/app/nav.ts                               |   3 +
 apps/web/src/lib/api.ts                                          |  52 ++++++++
 apps/web/src/lib/chat.test.ts                                    |  54 ++++++++
 apps/web/src/lib/chat.ts                                         |  64 ++++++++++
 apps/web/src/lib/google.test.ts                                  |  11 +-
 apps/web/src/lib/google.ts                                       |   6 +
 apps/web/src/lib/mail-html.test.ts                               |  55 +++++++++
 apps/web/src/lib/mail-html.ts                                    |  46 +++++++
 apps/web/src/lib/mail.test.ts                                    |  93 ++++++++++++++
 apps/web/src/lib/mail.ts                                         | 113 +++++++++++++++++
 apps/web/src/lib/queries.test.ts                                 |  12 +-
 apps/web/src/lib/queries.ts                                      |  54 +++++++-
 apps/web/src/router.tsx                                          |  12 ++
 apps/web/src/routes/app/ChatTab.tsx                              | 311 ++++++++++++++++++++++++++++++++++++++++++++++
 apps/web/src/routes/app/Composer.tsx                             | 189 ++++++++++++++++++++++++++++
 apps/web/src/routes/app/InboxPage.tsx                            |  69 +++++++++++
 apps/web/src/routes/app/MailReader.tsx                           | 256 ++++++++++++++++++++++++++++++++++++++
 apps/web/src/routes/app/MailTab.tsx                              | 270 ++++++++++++++++++++++++++++++++++++++++
 apps/web/src/routes/app/NotificationsPage.tsx                    |   6 +-
 apps/web/src/routes/app/RulesSheet.tsx                           | 201 ++++++++++++++++++++++++++++++
 docs/phase-reports/fase-g4/google-caixa-chat-dark.png            | Bin 0 -> 133757 bytes
 docs/phase-reports/fase-g4/google-caixa-chat-light.png           | Bin 0 -> 112732 bytes
 docs/phase-reports/fase-g4/google-caixa-chat-mobile-dark.png     | Bin 0 -> 27203 bytes
 docs/phase-reports/fase-g4/google-caixa-chat-mobile-light.png    | Bin 0 -> 27589 bytes
 docs/phase-reports/fase-g4/google-caixa-email-dark.png           | Bin 0 -> 175485 bytes
 docs/phase-reports/fase-g4/google-caixa-email-light.png          | Bin 0 -> 154976 bytes
 docs/phase-reports/fase-g4/google-caixa-email-mobile-dark.png    | Bin 0 -> 31676 bytes
 docs/phase-reports/fase-g4/google-caixa-email-mobile-light.png   | Bin 0 -> 31560 bytes
 docs/phase-reports/fase-g4/google-caixa-email-resposta-dark.png  | Bin 0 -> 176251 bytes
 docs/phase-reports/fase-g4/google-caixa-email-resposta-light.png | Bin 0 -> 156534 bytes
 docs/phase-reports/fase-g4/google-caixa-escrever-light.png       | Bin 0 -> 138590 bytes
 docs/phase-reports/fase-g4/google-caixa-regras-dark.png          | Bin 0 -> 222483 bytes
 docs/phase-reports/fase-g4/google-caixa-regras-light.png         | Bin 0 -> 213274 bytes
 docs/phase-reports/fase-g4/google-caixa-responder-dark.png       | Bin 0 -> 132868 bytes
 docs/phase-reports/fase-g4/google-caixa-responder-light.png      | Bin 0 -> 124712 bytes
 docs/phase-reports/fase-g4/google-caixa-sem-conta-dark.png       | Bin 0 -> 91568 bytes
 docs/phase-reports/fase-g4/google-caixa-sem-conta-light.png      | Bin 0 -> 73419 bytes
 docs/phase-reports/fase-g4/shell-dark.png                        | Bin 0 -> 196899 bytes
 docs/phase-reports/fase-g4/shell-light.png                       | Bin 0 -> 181458 bytes
 docs/phase-reports/fase-g4/sidebar-aberta-dark.png               | Bin 0 -> 220834 bytes
 docs/phase-reports/fase-g4/sidebar-aberta-light.png              | Bin 0 -> 207608 bytes
 docs/phase-reports/fase-g4/sidebar-fechada-dark.png              | Bin 0 -> 200262 bytes
 docs/phase-reports/fase-g4/sidebar-fechada-light.png             | Bin 0 -> 183592 bytes
 openspec/changes/add-google-workspace-integration/tasks.md       |  28 ++---
 packages/core/src/api-types.ts                                   |  71 +++++++++++
 packages/core/src/db/migrations.test.ts                          |  24 ++--
 packages/core/src/db/migrations.ts                               |   9 ++
 packages/core/src/db/repositories/chat-messages.ts               |  62 ++++++++++
 packages/core/src/db/repositories/chat-spaces.ts                 |  63 ++++++++++
 packages/core/src/db/repositories/google-events.ts               |   5 +-
 packages/core/src/db/repositories/mail-messages.ts               |  73 +++++++++++
 packages/core/src/db/repositories/mail-rules.ts                  |  31 +++++
 packages/core/src/domain/notification-rules.ts                   |  38 ++++++
 packages/core/src/google/chat.test.ts                            | 226 +++++++++++++++++++++++++++++++++
 packages/core/src/google/chat.ts                                 | 258 ++++++++++++++++++++++++++++++++++++++
 packages/core/src/google/classify.test.ts                        | 161 ++++++++++++++++++++++++
 packages/core/src/google/classify.ts                             | 105 ++++++++++++++++
 packages/core/src/google/gmail.test.ts                           | 171 +++++++++++++++++++++++++
 packages/core/src/google/gmail.ts                                | 192 ++++++++++++++++++++++++++++
 packages/core/src/google/google-sync.test.ts                     | 130 ++++++++++++++++++-
 packages/core/src/google/mime.test.ts                            | 225 +++++++++++++++++++++++++++++++++
 packages/core/src/google/mime.ts                                 | 316 +++++++++++++++++++++++++++++++++++++++++++++++
 packages/core/src/google/oauth.test.ts                           |  24 ++--
 packages/core/src/google/oauth.ts                                |   2 +-
 packages/core/src/google/sync.ts                                 |  23 +++-
 packages/core/src/index.ts                                       |   9 ++
 packages/core/src/queries/mail.ts                                |  90 ++++++++++++++
 packages/mock-unipampa/src/chat-data.ts                          | 150 ++++++++++++++++++++++
 packages/mock-unipampa/src/gmail-data.ts                         | 242 ++++++++++++++++++++++++++++++++++++
 packages/mock-unipampa/src/google-mock.test.ts                   | 135 ++++++++++++++++++++
 packages/mock-unipampa/src/scenarios.ts                          |  57 +++++++++
 packages/mock-unipampa/src/server.ts                             | 116 ++++++++++++++++-
 scripts/smoke-google.test.ts                                     |  79 +++++++++++-
 scripts/smoke-google.ts                                          | 109 +++++++++++++++-
 91 files changed, 6769 insertions(+), 71 deletions(-)
```

## Para o auditor

- **G4.1:** spike real do Chat com o aprovador presente. Inclui o formato de `sender.name` e o `selfIdMatches` com a conta real. O resultado entra no passo 7 do README.
- **G2.G real:** `pnpm smoke:google` com reconexão real e `email` concedido. Depois, com o aprovador, abrir um e-mail não lido escolhido por ele e conferir no Gmail que ficou lido.
- **G3.G real:** com o aprovador, enviar um e-mail para o próprio endereço, responder a ele e conferir no Gmail que a resposta ficou na mesma conversa. Se o envio falhar por escopo, registrar `PARKED` com a saída literal (design §19).
- **G4.G real:** a parte real do gate do Chat, depois do spike.

## Auditoria (02/12/2026)

- Revisão independente do diff: PASS. O teste "502 sem reenvio" não detectava reenvio, porque o mock derruba a conexão antes de contar a chamada; agora o teste de unidade e o E2E contam as tentativas que chegam ao mock (d82059e).
- `pnpm test` apagava as entradas Google reais do chaveiro: `app.test.ts` rodava "Sair e apagar dados" no modo chaveiro sem uma fábrica Google falsa. Corrigido com a fábrica falsa e com `test-support/keyring-guard.ts`, que bloqueia `@napi-rs/keyring` em todo teste de unidade (30d429e).
- `pnpm smoke:google` com a conta real: `refresh=ok`, agenda, email e chat concedidos, `inboxWindow=200`, `spaces=35`, `selfIdMatches=true`.
- G4.1: `selfIdMatches=true`; `createOk=false` antes do passo 7 do README e `createOk=true` depois de configurar o app de Chat no projeto. O README agora descreve o passo 7 como obrigatório para enviar.
- Verificações reais com o aprovador presente:
  - abrir um e-mail não lido no app marcou o e-mail como lido no Gmail;
  - o envio de e-mail e a resposta ficaram na mesma conversa;
  - a mensagem no Chat apareceu como própria no app e no Google Chat.
- Emenda da auditoria, acentos quebrados: a API do Gmail entrega o corpo já em UTF-8 mesmo com o header `iso-8859-1`. O corpo agora é decodificado como UTF-8 estrito, e o charset do header só é usado quando os bytes não são UTF-8 válido (design §7.2.1). O mock reproduz o comportamento real. Testei 40 e-mails reais e nenhum ficou com mojibake.
- Fluidez na Caixa de entrada: a rota não tinha `data-screen`, então ficava sem as regras de desempenho de inicio.html (superfícies e sidebar sem `backdrop-filter` sobre o fundo animado, e transições pausadas na troca de tema). Agora `data-screen-fallback` aplica as mesmas regras (`styles/screen-fallback.css`).
- Testes reaplicados só para essas correções: as unidades de `google`, `mock-unipampa` e as rotas de e-mail (195), e o E2E `mail.spec` (12).
