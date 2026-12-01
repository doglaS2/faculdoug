# Relatório da etapa G1: Conta Google e Agenda

Change OpenSpec `add-google-workspace-integration`, etapa G1, branch `google-g1-agenda` (criada a partir de `main`
em `e4563db`, com o PR #18 já mergeado). Fingerprint conferido no início e antes da entrega:
`sha256:d64a8dfc9e8a056734cacda0cbcb72c26a0c714614b81b543a1edb2f56296c90`, inalterado.
`npx openspec validate add-google-workspace-integration --strict --no-interactive`: válido.

## Tasks concluídas

- [x] G1.1 Migration M6 e repositórios (`e3d82be`)
- [x] G1.2 Mock Google: OAuth e Agenda (`40e8e62`)
- [x] G1.3 OAuth e GoogleClient no core (`6fbc445`)
- [x] G1.4 Sincronização da Agenda e agendador Google (`b648b13`, `6c2140b`)
- [x] G1.5 Chaveiro, rotas de conta e listener (`74db498`), mais as correções da revisão (`ae71340`, `18b7a84`)
- [x] G1.6 Calendário da API e do front (`bba0468`, `172e080`)
- [x] G1.7 Seção Conta Google em Configurações, banner e notificações (`9bc68e7`)
- [x] G1.8 E2E com mock obrigatório, README e smoke (`bd0553d`)
- [x] G1.G Gate, este relatório e parada

As correções da revisão final estão em ``360bd0f``. A G2 não foi começada.

## Comandos e resultado

Rodei o gate inteiro numa única execução, com `FACULDOUG_PHASE=g1`:

```
pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm --filter @faculdoug/web check:chunks && pnpm e2e && pnpm check:secrets
```

| Comando | Resultado |
|---|---|
| `pnpm lint` | ok |
| `pnpm typecheck` | ok |
| `pnpm test` | 44 arquivos, 629 testes, todos verdes |
| Cobertura de `packages/core` | 97,61% linhas, 90,71% branches (mínimo: 85% de linhas e 80% de branches) |
| `pnpm build` | ok |
| `pnpm --filter @faculdoug/web check:chunks` | ok |
| `pnpm e2e` | 21 specs, 133 testes, todos verdes (2706 s) |
| `pnpm check:secrets` | ok (secretlint sem achados) |

Nenhum teste acessou o Google real:

- Todo teste de integração usa o mock em processo.
- O E2E sobe o servidor com `GOOGLE_BASE_URL=http://127.0.0.1:4400/google`.
- O `global-setup` falha se a base não for `127.0.0.1`.
- O spec `google-account.spec.ts` confere que o `authUrl` real do servidor aponta para o mock.

O `pnpm smoke:google` só rodou em modo `memory`, sem rede, para conferir que o script carrega (saída: a mensagem de "sem cliente ou token", código 2). O smoke contra o Google real fica para o auditor (G1.G).

Testes novos desta etapa:

- **core:** `db/migrations.test.ts` (M6), `google/oauth.test.ts`, `google/client.test.ts`, `google/calendar.test.ts` e `google/google-sync.test.ts`.
- **mock:** `google-mock.test.ts`.
- **servidor:** `google/scheduler.test.ts` e `routes/google-routes.test.ts`, mais o teste de travas contadas em `sync.test.ts`.
- **web:** `lib/home.test.ts` (eventos) e `lib/google.test.ts`.
- **raiz:** `scripts/smoke-google.test.ts`.
- **E2E:** `google-calendar.spec.ts` (6 testes) e `google-account.spec.ts` (9 testes).

## Screenshots

Ficam em `docs/phase-reports/fase-g1/`:

- `google-calendario-{light,dark}.png`: grade do mês com os eventos
- `google-calendario-dia-{light,dark}.png`: painel do dia com a seção Agenda, convite pendente e prazo
- `google-inicio-{light,dark}.png`: Calendário da Semana com o item "Agenda"
- `google-configuracoes-{light,dark}.png` e `google-configuracoes-390-{light,dark}.png`: conta conectada
- `google-configuracoes-sem-cliente-{light,dark}.png`: estado sem cliente

As capturas que os specs do MVP gravam quando rodam com `FACULDOUG_PHASE=g1` não entram no commit.

## Desvios

O esperado era "nenhum". Estes são os pontos em que precisei interpretar a spec, sem mudar nenhum contrato:

1. **`mail_rules` na G1.5.** O Verify pede "reconectar com `google-other-account` ... mantém `mail_rules`", mas a tabela é da M7 (G2). Pela instrução da etapa, não criei a tabela. O teste confere que os dados da conta anterior somem e que outra tabela do aluno (`notes`) continua. Esse ponto precisa ser reaberto na G2.
2. **Contraste do axe no Calendário e no Início.** As duas telas são portadas dos designs e já rodavam com `skipContrast` no MVP. As partes novas rodam o axe com contraste ligado, escopado por seletor: a seção Agenda do painel, os itens "Agenda" do Início, a seção Conta Google e o banner. A tela inteira segue com `skipContrast`. O helper `axe()` ganhou a opção `include`.
3. **Screenshots do Calendário.** Os eventos podem cair no mês seguinte, e o `snap` recarrega a página no mês atual. Por isso o spec navega até o mês dos eventos e grava com `shot`, nos dois temas.
4. **README.** A G1 descreve só os dados que esta etapa guarda (os eventos). Os 200 e-mails e as mensagens do Chat entram nos READMEs da G2 e da G4. O passo 7 (Chat) fica para a G4.5, como diz o `tasks.md`.
5. **`smoke.spec.ts`.** A asserção do caminho do screenshot aceitava só `fase-<número>`. Agora aceita também `fase-g<número>`, porque o design §18 manda usar `FACULDOUG_PHASE=g<n>`.
6. **Decisões internas que o design não fixa:**
   - 5xx do Google vira `error_code='network'`, e outro 4xx inesperado vira `parse_google_<feature>`.
   - O agendador Google reaproveita a classe `Scheduler` do MVP com a opção `intervalMs`, dentro de `GoogleAccount`. Por isso não existe `google/scheduler.ts`; os nomes de arquivo do §4 são sugestão.
   - `missingFeatures` sem conta conectada segue a fórmula literal, e a tela só mostra o aviso quando a conta está conectada.
   - O cenário `google-revoked` do mock revoga todos os tokens já emitidos, então uma conexão nova volta a funcionar.

## Revisão

Cada fatia passou por um auditor read-only novo, avaliando os 4 pilares:

- **Core e servidor, 1ª rodada:** FAIL em Solidez.
  - Achado 1: a trava do agendador era booleana.
  - Achado 2: um callback OAuth em voo regravava o token depois de Desconectar ou de "Sair e apagar dados".
  - Corrigi com uma trava contada no `Scheduler`, mais `GoogleAccount.exclusive` e um contador de geração. O `wipeData` roda dentro desse `exclusive`. Os testes de concorrência ficam em `google-routes.test.ts`.
- **Core e servidor, 2ª rodada:** sobrou o listener que não fechava se a aba fechasse durante a troca do código. Corrigi registrando `res.on('close')` antes da troca, com teste.
- **Auditor final (diff completo):** os 4 pilares passaram. O único MEDIUM era o diálogo "Desconectar" fechando mesmo quando a chamada falhava, e está corrigido.

Também corrigi estes LOWs:

- o polling de 2 s agora tem teto de 5 min;
- o `authUrl` passa por `safeHttpUrl` antes de abrir ou virar link;
- o anel do convite agora é sempre verificado, mesmo na virada do mês;
- o mês dos testes agora é calculado no fuso de São Paulo;
- `firstEvent` pega o primeiro evento sem ordenar a lista;
- o ref do toast é atualizado em efeito, não no render.

Ficaram como residuais aceitos:

- **Textos portados:** "Prazos e anotações deste dia", "abrir prazos e anotações" e "Prazos + anotações" não citam a Agenda. São textos copiados dos designs, que a regra de cópia literal não deixa mudar.
- **`dayItems` no Início:** é chamado uma vez por dia da semana. O padrão já existia antes desta etapa.
- **Fonte de `sync_error`:** sai do título da notificação, mesmo critério que o MVP já usa para o GURI.
- **Linha de `sync_runs` aberta:** fica aberta quando a execução é abortada. É o mesmo comportamento do MVP (`runSource`).

## PARKED

Nenhum.

## Verificação real

Não houve verificação contra o Google real nesta etapa, por regra. Para o G1.G, o auditor roda `pnpm smoke:google` com a conta do aprovador e confere `events > 0` e `grantedFeatures.agenda=true`.

## `git diff --stat main...HEAD`

Gerado no commit que marca o G1.G, antes deste relatório ser preenchido.

```
 README.md                                          |  53 ++-
 apps/server/src/app.ts                             |   2 +
 apps/server/src/config.ts                          |  11 +
 apps/server/src/context.ts                         |  84 ++--
 apps/server/src/google/account.ts                  | 331 ++++++++++++++
 apps/server/src/google/credentials.ts              | 140 ++++++
 apps/server/src/google/loopback.ts                 |  96 +++++
 apps/server/src/google/scheduler.test.ts           | 177 ++++++++
 apps/server/src/main.ts                            |   7 +-
 apps/server/src/routes/google-routes.test.ts       | 479 +++++++++++++++++++++
 apps/server/src/routes/google.ts                   |  44 ++
 apps/server/src/routes/queries.test.ts             |  20 +-
 apps/server/src/routes/sync.ts                     |  15 +-
 apps/server/src/scheduler.ts                       |  41 +-
 apps/server/src/security.ts                        |  16 +-
 apps/server/src/sync.test.ts                       |  22 +-
 apps/web/e2e/google-account.spec.ts                | 202 +++++++++
 apps/web/e2e/google-calendar.spec.ts               | 136 ++++++
 apps/web/e2e/smoke.spec.ts                         |   5 +-
 apps/web/e2e/support/ab.ts                         |   8 +-
 apps/web/e2e/support/fixture.ts                    |  76 +++-
 apps/web/e2e/support/global-setup.ts               |  12 +
 .../web/src/components/app/NotificationToaster.tsx |  12 +-
 apps/web/src/components/app/ShellBanners.tsx       |  16 +-
 .../src/components/app/settings/GoogleSection.tsx  | 339 +++++++++++++++
 apps/web/src/lib/api.ts                            |  18 +
 apps/web/src/lib/google.test.ts                    |  24 ++
 apps/web/src/lib/google.ts                         |  25 ++
 apps/web/src/lib/home.test.ts                      |  69 ++-
 apps/web/src/lib/home.ts                           |  37 +-
 apps/web/src/lib/note-done.test.ts                 |   6 +-
 apps/web/src/lib/queries.ts                        |  29 ++
 apps/web/src/routes/app/CalendarPage.tsx           |  99 ++++-
 apps/web/src/routes/app/HomePage.tsx               |  12 +-
 apps/web/src/routes/app/NotificationsPage.tsx      |  12 +-
 apps/web/src/routes/app/SettingsPage.tsx           |   7 +-
 .../fase-g1/google-calendario-dark.png             | Bin 0 -> 167717 bytes
 .../fase-g1/google-calendario-dia-dark.png         | Bin 0 -> 248992 bytes
 .../fase-g1/google-calendario-dia-light.png        | Bin 0 -> 237864 bytes
 .../fase-g1/google-calendario-light.png            | Bin 0 -> 135680 bytes
 .../fase-g1/google-configuracoes-390-dark.png      | Bin 0 -> 61677 bytes
 .../fase-g1/google-configuracoes-390-light.png     | Bin 0 -> 56867 bytes
 .../fase-g1/google-configuracoes-dark.png          | Bin 0 -> 144888 bytes
 .../fase-g1/google-configuracoes-light.png         | Bin 0 -> 124500 bytes
 .../google-configuracoes-sem-cliente-dark.png      | Bin 0 -> 144694 bytes
 .../google-configuracoes-sem-cliente-light.png     | Bin 0 -> 123907 bytes
 docs/phase-reports/fase-g1/google-inicio-dark.png  | Bin 0 -> 197916 bytes
 docs/phase-reports/fase-g1/google-inicio-light.png | Bin 0 -> 185282 bytes
 docs/phase-reports/google-g1.md                    | 125 ++++++
 .../add-google-workspace-integration/tasks.md      |  18 +-
 package.json                                       |   1 +
 packages/core/src/api-types.ts                     |  38 +-
 packages/core/src/db/migrations.test.ts            |  57 ++-
 packages/core/src/db/migrations.ts                 |   8 +
 packages/core/src/db/repositories/google-events.ts | 107 +++++
 packages/core/src/db/repositories/sync-runs.ts     |   4 +-
 packages/core/src/domain/notification-rules.ts     |  34 ++
 packages/core/src/google/calendar.test.ts          | 207 +++++++++
 packages/core/src/google/calendar.ts               | 177 ++++++++
 packages/core/src/google/client.test.ts            | 209 +++++++++
 packages/core/src/google/client.ts                 | 146 +++++++
 packages/core/src/google/errors.ts                 |  43 ++
 packages/core/src/google/google-sync.test.ts       | 140 ++++++
 packages/core/src/google/oauth.test.ts             | 225 ++++++++++
 packages/core/src/google/oauth.ts                  | 228 ++++++++++
 packages/core/src/google/sync.ts                   |  95 ++++
 packages/core/src/index.ts                         |   6 +
 packages/core/src/queries/calendar.ts              |  83 +++-
 packages/core/src/queries/common.ts                |  13 +-
 packages/core/src/sync/engine.ts                   |  10 +-
 packages/mock-unipampa/src/google-data.ts          | 268 ++++++++++++
 packages/mock-unipampa/src/google-mock.test.ts     | 234 ++++++++++
 packages/mock-unipampa/src/scenarios.ts            |  86 ++++
 packages/mock-unipampa/src/server.ts               | 112 ++++-
 scripts/smoke-google.test.ts                       |  89 ++++
 scripts/smoke-google.ts                            |  94 ++++
 tsconfig.json                                      |   2 +-
 vitest.config.ts                                   |   2 +-
 78 files changed, 5395 insertions(+), 148 deletions(-)
```
