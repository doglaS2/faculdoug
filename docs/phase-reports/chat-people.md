# Relatório: improve-chat-people (G5, nomes e fotos no Chat)

- Branch: `chat-people`, criada a partir de `main` em `1978801` (merge do PR #24).
- Fingerprint da change, conferido antes de começar e antes de cada commit: `sha256:47e785fba4e1bfb5f0a81f5ade14f57e7e47ac5be09b84ae4a90ceb5501c7323`.
- Etapa única G5. Gate com `FACULDOUG_PHASE=g5`.
- Nenhum acesso ao Google real. Todo teste e todo E2E rodaram contra o mock (`GOOGLE_BASE_URL=http://127.0.0.1:4400/google`). Não abri o app real (porta 4318), não usei o diretório de dados nem o chaveiro dele, e não rodei `pnpm smoke:google`.

## Tasks concluídas

| Task | Commit |
|---|---|
| G5.1 Mock: DM antiga, participantes, People API, foto e cenários | `133a16d` |
| G5.2 Funcionalidade `pessoas`, endpoints e HTTP | `a86fcea` |
| G5.3 Migration M10 e repositórios | `be87d20` |
| G5.4 Primeira busca sem janela e nome da conversa | `ada5828` |
| G5.5 Sincronização `pessoas`: participantes e fotos | `e6a796c` |
| G5.6 API `avatar` | `e4efe30` |
| G5.7 Aba Chat e Configurações | `7f5767b` |
| G5.8 README | `34e900f` |
| Revisão adversarial: testes reforçados e membership nula | `33400f3` |
| G5.G Gate e relatório | este commit |

A G5.A (verificação real) fica desmarcada. Ela é do auditor.

TDD: escrevi os testes antes do código em `conversationName`, `people.ts` (participantes, fotos, troca de sufixo e validação do download) e `redirect: 'error'`. Antes da implementação, vi cada um falhar:
- `oauth.test.ts`: 6 falhas;
- `fetch-client.test.ts`: o 302 com `redirect: 'error'` falhando;
- `chat.test.ts`: 6 falhas;
- `people.test.ts`: falhou com `Cannot find module './people'` enquanto o módulo não existia.

## Item do Verify e teste

### G5.1 (`google-mock.test.ts`)

| Item | Teste |
|---|---|
| Participantes com paginação e 404 | `packages/mock-unipampa/src/google-mock.test.ts:395` |
| People API com os três desfechos, registrada em `state.google.requests` | `packages/mock-unipampa/src/google-mock.test.ts:420` |
| `GET /google/photos/:file` (`colega`, `grande`, `html`, `redireciona`), com `photoCalls` e `photoAuth` | `packages/mock-unipampa/src/google-mock.test.ts:447` |
| `google-people-disabled` aplicado e zerado por `__reset` | `packages/mock-unipampa/src/google-mock.test.ts:470` |
| `google-chat-empty` aplicado e zerado por `__reset` | `packages/mock-unipampa/src/google-mock.test.ts:482` |
| `google-no-people-scope` aplicado e zerado por `__reset` | `packages/mock-unipampa/src/google-mock.test.ts:493` |
| DM antiga (Colega Dois, 60 dias, `lastActiveTime` = a mensagem) | `packages/mock-unipampa/src/google-mock.test.ts:377` |
| Testes do mock com 4 espaços | `packages/mock-unipampa/src/google-mock.test.ts:326` (linha `:333`) |

### G5.2

| Item | Teste |
|---|---|
| `requestedScopes()` inclui os dois escopos | `packages/core/src/google/oauth.test.ts:81` |
| `grantedFeatures` com os escopos antigos não inclui `pessoas`; `missingFeatures` = `['pessoas']` | `packages/core/src/google/oauth.test.ts:122` |
| `googleEndpoints` com e sem base, incluindo `people` | `packages/core/src/google/oauth.test.ts:142` |
| `redirect: 'error'` lança `unexpected_redirect` num 302 sem seguir | `packages/core/src/http/fetch-client.test.ts:121` |
| Sem a opção, o comportamento não muda | `packages/core/src/http/fetch-client.test.ts:121` e `:142` |
| `google-routes.test.ts:196` ajustado | `apps/server/src/routes/google-routes.test.ts:196` |

### G5.3

| Item | Teste |
|---|---|
| `migrations.test.ts` aplica M1–M10 sem perder linhas | `packages/core/src/db/migrations.test.ts:12` e `:131` |
| Grupo com nome gravado antes da M10 fica com `api_display_name` igual ao nome; DMs ficam `''` | `packages/core/src/db/migrations.test.ts:131` |
| Tabelas novas, cascata e CHECK de `photo_status` | `packages/core/src/db/migrations.test.ts:154` |
| `upsertChatSpaces` grava `api_display_name` | `packages/core/src/db/repositories/chat-people.test.ts:24` |
| `deleteGoogleData` apaga `google_people` e, por cascata, `chat_space_members` | `packages/core/src/db/repositories/chat-people.test.ts:117` |

### G5.4

| Item | Teste |
|---|---|
| Primeira busca sem `filter` | `packages/core/src/google/chat.test.ts:71` |
| Espaço conhecido com cursor nulo é buscado sem notificação | `packages/core/src/google/chat.test.ts:110` |
| Primeira busca vazia mantém o cursor nulo, com `google-chat-empty` e sem relógio | `packages/core/src/google/chat.test.ts:103` |
| `conversationName`, passo 1 | `packages/core/src/google/chat.test.ts:266` |
| `conversationName`, passo 2 (ordem `pt-BR`, aluno excluído) | `packages/core/src/google/chat.test.ts:273` |
| `conversationName`, passo 3 | `packages/core/src/google/chat.test.ts:280` |
| `conversationName`, passo 4 | `packages/core/src/google/chat.test.ts:285` |
| `refresh=1` usa `api_display_name` | `packages/core/src/google/chat.test.ts:221` |
| `google-sync.test.ts` ajustado (contagem de espaços) | `packages/core/src/google/google-sync.test.ts:237` |

### G5.5 (`people.test.ts` contra o mock, mais `google-sync.test.ts`)

| Item de design §13 | Teste |
|---|---|
| Participantes da DM antiga, com o `BOT` ignorado e o nome "Colega Dois" | `packages/core/src/google/people.test.ts:75` |
| Nenhuma chamada de participantes para `SPACE` nem para grupo com nome | `packages/core/src/google/people.test.ts:101` |
| 2ª execução sem chamadas novas (relógio do mock fixo em `state.clockNow`) | `packages/core/src/google/people.test.ts:290` |
| Foto do Colega Fictício gravada como `data:image/png;base64,…` | `packages/core/src/google/people.test.ts:169` |
| Colega Dois `default` sem download (`photoCalls` 1) | `packages/core/src/google/people.test.ts:169` |
| Id 404 vira `not_found`; 403 sem razão também, sem interromper as outras fotos | `packages/core/src/google/people.test.ts:195` |
| `google-people-disabled` dá `api_disabled:pessoas`, com os participantes gravados | `packages/core/src/google/people.test.ts:391` e `packages/core/src/google/google-sync.test.ts:286` |
| URL de foto fora da origem permitida é recusada sem requisição (`photoCalls` não muda) | `packages/core/src/google/people.test.ts:342` (regra da origem: `:329`) |
| `grande`, `html` e `redireciona` viram `none` | `packages/core/src/google/people.test.ts:208` (ponta a ponta) e `:354` (download) |
| `redireciona` não chega a `exemplo.org` | `packages/core/src/google/people.test.ts:365` |
| `state.google.photoAuth` só tem `null` | `packages/core/src/google/people.test.ts:184` e `:354` |
| Troca de sufixo (`=s200` vira `=s96-c`; sem sufixo, acrescenta) | `packages/core/src/google/people.test.ts:322` |
| Limite de 30 candidatos por execução | `packages/core/src/google/people.test.ts:239` |
| Abort entre espaços e entre pessoas (§12) | `packages/core/src/google/people.test.ts:121`, `:149`, `:263` e `:271` |
| `pessoas` só roda com `chat` | `packages/core/src/google/google-sync.test.ts:263` |
| `pessoas` não concedida: nome pelos remetentes, sem chamadas | `packages/core/src/google/google-sync.test.ts:271` |
| Falha de `pessoas` não desfaz o Chat; `api_disabled:pessoas` | `packages/core/src/google/google-sync.test.ts:286` |

### G5.6 (`chat-routes.test.ts`)

| Item | Teste |
|---|---|
| `avatar` da DM com foto | `apps/server/src/routes/chat-routes.test.ts:80` |
| `null` na DM antiga, no grupo e no espaço | `apps/server/src/routes/chat-routes.test.ts:80` |
| DM sem participantes ou com mais de uma outra pessoa fica `null` | `apps/server/src/routes/chat-routes.test.ts:95` |
| Contagens com 4 espaços | `apps/server/src/routes/chat-routes.test.ts:113` |

### G5.7

| Item | Teste |
|---|---|
| A DM "Colega Fictício" mostra `img[data-chat-avatar]` com `src` começando por `data:image/png;base64,` | `apps/web/e2e/chat.spec.ts:42` |
| A DM antiga aparece como "Colega Dois", com `data-chat-avatar-initial` = "C" e a prévia "Colega Dois: Mandei o relatório por e-mail." | `apps/web/e2e/chat.spec.ts:42` |
| O cabeçalho da DM antiga mostra a inicial | `apps/web/e2e/chat.spec.ts:42` |
| axe sem violação, com contraste | `apps/web/e2e/chat.spec.ts:42` |
| Screenshots dos dois temas | `apps/web/e2e/chat.spec.ts:42` (`google-caixa-chat-pessoas`) |
| "3 conversas" passa a esperar 4, com a DM antiga por último | `apps/web/e2e/chat.spec.ts:28` |
| `google-account.spec.ts` com `google-no-people-scope` mostra "Reconecte para liberar: Nomes e fotos no Chat", e a aba Chat continua listando | `apps/web/e2e/google-account.spec.ts:220` |
| Texto "A API People não está ativada…" em Configurações | `apps/web/e2e/google-account.spec.ts:244` |
| `mail.spec.ts:310` ajustado | `apps/web/e2e/mail.spec.ts:310` |
| Teste unitário de `apiDisabledText('api_disabled:pessoas')` | `apps/web/src/lib/google.test.ts:26` |

### G5.8

| Item | Teste |
|---|---|
| O passo 3 lista as quatro APIs | `scripts/readme.test.ts:12` |
| A nota de reconexão existe | `scripts/readme.test.ts:18` |

## Testes existentes ajustados

Os testes de design §13 e o que mudou em cada um:

- `packages/core/src/google/chat.test.ts`:
  - `:71-87`: 3 espaços passam a 4, e a primeira busca não manda `filter`;
  - `:99-104`, agora `:103`: usa `google-chat-empty` no lugar do relógio de 60 dias atrás;
  - `:215-219`: substituído pelos testes da nova assinatura de `conversationName` (`:266-289`). As mesmas asserções de remetentes ficaram no passo 3 e no passo 4.
- `packages/core/src/google/google-sync.test.ts:234`, agora `:237`: `chat_spaces` passa de 3 para 4.
- `packages/core/src/google/oauth.test.ts`:
  - `:82`: `IMPLEMENTED_FEATURES` e o mapa com `pessoas`;
  - `:106`, `:110-116` e `:122-130`: `missingFeatures` passa a incluir `pessoas`, e a URL de autorização ganha os dois escopos;
  - `:170`: a troca devolve 9 escopos, e `grantedFeatures` inclui `pessoas`.
- `packages/core/src/db/migrations.test.ts`: versão 9 passa a 10.
- `apps/server/src/routes/google-routes.test.ts:196`: `grantedFeatures` e `implementedFeatures` com `pessoas`.
- `apps/web/e2e/mail.spec.ts:310`: "Reconecte para liberar: E-mail, Chat, Nomes e fotos no Chat."
- `apps/web/e2e/chat.spec.ts:28` (o teste "3 conversas"): 4 conversas, com a DM antiga por último.
- `apps/server/src/routes/chat-routes.test.ts:113`: 4 espaços (listado em design §13, G5.6).
- `packages/mock-unipampa/src/google-mock.test.ts:326`: a lista de espaços com 4.

Outras contagens e literais que mudaram e não estavam em design §13:

- `scripts/smoke-google.test.ts:111`:
  - `spaces=3` passa a `spaces=4`;
  - `byType.dm=1` passa a `byType.dm=2`;
  - `messagesSample=9` passa a `messagesSample=10`.
  - Motivo: a DM antiga do mock.
- `apps/server/src/routes/google-routes.test.ts:183-185`: o `scope` do `authUrl` ganha os dois escopos novos. Motivo: `requestedScopes()`.

Não apaguei nenhum teste existente. O único caso de substituição é `chat.test.ts:215-219`, cuja chamada com a assinatura antiga não compila mais. As asserções dele continuam nos testes novos dos passos 3 e 4.

## Screenshots (`docs/phase-reports/fase-g5/`)

Novas desta branch:
- `google-caixa-chat-pessoas-{light,dark}.png`: DM antiga aberta, com a inicial "C" na lista e no cabeçalho, e a foto do Colega Fictício;
- `google-configuracoes-pessoas-{light,dark}.png`: aviso "Há funcionalidades novas. Reconecte para liberar: Nomes e fotos no Chat."

Alteradas pela branch (a lista do Chat passa a ter foto, inicial e a DM antiga; as Configurações têm a funcionalidade nova):
- `google-caixa-chat-{light,dark}.png`;
- `google-caixa-chat-mobile-{light,dark}.png`;
- `google-configuracoes-{light,dark}.png`;
- `google-configuracoes-390-{light,dark}.png`;
- `google-configuracoes-reconectar-{light,dark}.png`;
- `google-configuracoes-sem-cliente-{light,dark}.png`.

Os screenshots dos outros specs, gerados pelo E2E completo, foram apagados. Todos eram arquivos novos não rastreados, porque `fase-g5/` não existia em `main`.

## Desvios

Nenhum desvio de contrato. Três decisões de execução:

1. Os mapas de `apps/web/src/lib/google.ts` e o `FEATURE_ICON.pessoas` de `GoogleSection.tsx` (design §1, task G5.7) entraram no commit da G5.2. Ao acrescentar `pessoas` a `GoogleFeature`, os `Record<GoogleFeature, …>` do web deixam de compilar. Para cada commit continuar passando no typecheck, os quatro mapas (`FEATURE_LABEL`, `API_NAME`, `FEATURE_ARTICLE`, `FEATURE_ICON`) e a regex de `apiDisabledText` foram junto, com o teste unitário em `apps/web/src/lib/google.test.ts:26`. O commit da G5.7 traz o resto (avatar na aba Chat e os E2E).
2. Na G5.1, as contagens de espaços dos testes existentes (`chat.test.ts`, `google-sync.test.ts`, `chat-routes.test.ts`, `smoke-google.test.ts`) foram ajustadas no próprio commit do mock, para `pnpm test` continuar verde a cada commit. A troca do comportamento (sem `filter`, nome "Colega Dois") veio nas tasks seguintes.
3. README, nota de reconexão: o design diz "depois do passo de reconectar". A seção não tem um passo numerado de reconexão, então a nota entrou como item da lista de Avisos, logo depois do item "Quando uma versão nova do faculdoug trouxer funcionalidades novas do Google, o app avisa em Configurações e pede para reconectar."

Detalhes internos dentro do que o executor pode decidir:
- repositório novo `packages/core/src/db/repositories/chat-people.ts`;
- `refreshChatSpaceName` exportado de `chat.ts` e reaproveitado por `people.ts` (§6.1 passo 7);
- membership sem `member` (membro do Google Groups) é ignorada; membership nula, lista que não é array ou membro sem `name` dão `GoogleParseError('pessoas')`;
- `conversationName`: se os participantes guardados forem só o próprio aluno, a função cai no passo 3 (remetentes).

## Revisão adversarial

Um `readonly-checker` fresco revisou o diff antes do gate. Resultado: nenhum finding HIGH nem MEDIUM, 7 LOW.

Corrigidos em `33400f3`:
- LOW-1: o teste de `redireciona` passa a afirmar `HttpTransportError('unexpected_redirect')`;
- LOW-2: `grande`, `html` e `redireciona` ponta a ponta até `none`;
- LOW-3: abort no meio do laço de espaços e de pessoas;
- LOW-6: inicial com par substituto;
- LOW-7: membership nula vira `GoogleParseError('pessoas')`.

Ficam como residuais, ambos conforme a spec:
- LOW-4: um 403 ou 5xx na leitura de participantes de um espaço interrompe a funcionalidade inteira; só o 404 pula o espaço. Vale observar na G5.A.
- LOW-5: `photoUrlAllowed` não restringe porta. O host continua restrito ao do Google.

## PARKED

Nenhum.

## Gate (`FACULDOUG_PHASE=g5`, uma execução)

| Comando | Resultado |
|---|---|
| `pnpm lint` | ok (exit 0) |
| `pnpm typecheck` | ok (exit 0) |
| `pnpm test` | 65 arquivos, 904 testes, todos verdes. Cobertura do core: 98,62% de linhas e 90,49% de branches (mínimo 85% e 80%) |
| `pnpm build` | ok (exit 0) |
| `pnpm --filter @faculdoug/web check:chunks` | `check:chunks: ok (nenhum chunk de /app/* alcança a landing, gsap, lenis ou @paper-design)` |
| `pnpm e2e` | 25 arquivos, 173 testes, todos verdes em 3948 s. Nenhum spec precisou ser repetido |
| `pnpm check:secrets` | ok (exit 0) |

## `git diff --stat main...HEAD`

Está no fim deste arquivo, gerado depois do commit do relatório.

## Para o auditor

A G5.A (verificação real), com o aprovador presente:
1. a People API já está ativada no projeto do aprovador;
2. reconectar;
3. sincronizar;
4. conferir:
   - as DMs antigas têm nome e prévia;
   - quem tem foto aparece com foto, e os outros com a inicial;
   - nenhuma conversa aparece como "Conversa";
   - nenhum screenshot real entra no repositório.

Também vale observar o residual LOW-4 (403 em participantes de algum espaço real).

```
 README.md                                          |   5 +-
 apps/server/src/google/account.ts                  |   9 +-
 apps/server/src/routes/chat-routes.test.ts         |  29 +-
 apps/server/src/routes/google-routes.test.ts       |   4 +-
 apps/web/e2e/chat.spec.ts                          |  49 ++-
 apps/web/e2e/google-account.spec.ts                |  33 ++
 apps/web/e2e/mail.spec.ts                          |   4 +-
 apps/web/e2e/support/fixture.ts                    |   2 +
 .../src/components/app/settings/GoogleSection.tsx  |   4 +-
 apps/web/src/lib/google.test.ts                    |  10 +
 apps/web/src/lib/google.ts                         |  13 +-
 apps/web/src/routes/app/ChatTab.tsx                |  35 +-
 docs/phase-reports/chat-people.md                  | 242 +++++++++++++
 .../fase-g5/google-caixa-chat-dark.png             | Bin 0 -> 134688 bytes
 .../fase-g5/google-caixa-chat-light.png            | Bin 0 -> 112724 bytes
 .../fase-g5/google-caixa-chat-mobile-dark.png      | Bin 0 -> 27388 bytes
 .../fase-g5/google-caixa-chat-mobile-light.png     | Bin 0 -> 27454 bytes
 .../fase-g5/google-caixa-chat-pessoas-dark.png     | Bin 0 -> 123166 bytes
 .../fase-g5/google-caixa-chat-pessoas-light.png    | Bin 0 -> 101848 bytes
 .../fase-g5/google-configuracoes-390-dark.png      | Bin 0 -> 62288 bytes
 .../fase-g5/google-configuracoes-390-light.png     | Bin 0 -> 57353 bytes
 .../fase-g5/google-configuracoes-dark.png          | Bin 0 -> 143316 bytes
 .../fase-g5/google-configuracoes-light.png         | Bin 0 -> 123129 bytes
 .../fase-g5/google-configuracoes-pessoas-dark.png  | Bin 0 -> 146014 bytes
 .../fase-g5/google-configuracoes-pessoas-light.png | Bin 0 -> 125991 bytes
 .../google-configuracoes-reconectar-dark.png       | Bin 0 -> 133588 bytes
 .../google-configuracoes-reconectar-light.png      | Bin 0 -> 115825 bytes
 .../google-configuracoes-sem-cliente-dark.png      | Bin 0 -> 145001 bytes
 .../google-configuracoes-sem-cliente-light.png     | Bin 0 -> 124377 bytes
 openspec/changes/improve-chat-people/tasks.md      |  18 +-
 packages/core/src/api-types.ts                     |   5 +
 packages/core/src/db/migrations.test.ts            |  67 +++-
 packages/core/src/db/migrations.ts                 |   6 +
 .../core/src/db/repositories/chat-people.test.ts   | 125 +++++++
 packages/core/src/db/repositories/chat-people.ts   |  77 ++++
 packages/core/src/db/repositories/chat-spaces.ts   |  14 +-
 packages/core/src/db/repositories/google-events.ts |   2 +
 packages/core/src/google/chat.test.ts              | 107 +++++-
 packages/core/src/google/chat.ts                   |  87 +++--
 packages/core/src/google/client.ts                 |  15 +-
 packages/core/src/google/google-sync.test.ts       | 101 ++++--
 packages/core/src/google/oauth.test.ts             |  37 +-
 packages/core/src/google/oauth.ts                  |   9 +-
 packages/core/src/google/people.test.ts            | 401 +++++++++++++++++++++
 packages/core/src/google/people.ts                 | 171 +++++++++
 packages/core/src/google/sync.ts                   |  20 +-
 packages/core/src/http/fetch-client.test.ts        |  33 ++
 packages/core/src/http/fetch-client.ts             |   3 +
 packages/core/src/http/types.ts                    |   5 +
 packages/core/src/index.ts                         |   1 +
 packages/mock-unipampa/src/chat-data.ts            |  48 ++-
 packages/mock-unipampa/src/google-data.ts          |  63 ++++
 packages/mock-unipampa/src/google-mock.test.ts     | 142 ++++++++
 packages/mock-unipampa/src/scenarios.ts            |  28 ++
 packages/mock-unipampa/src/server.ts               |  63 +++-
 scripts/readme.test.ts                             |  21 ++
 scripts/smoke-google.test.ts                       |   2 +-
 57 files changed, 1960 insertions(+), 150 deletions(-)
```

## Verificação real (G5.A, auditoria de 03/12/2026)

Rodei o código da branch na porta 4318 com o chaveiro e o diretório de dados do app real. A People API já estava ativada no projeto Google Cloud. O aprovador reconectou a conta Google, concedeu os escopos novos e rodou a sincronização. A M10 foi aplicada ao banco real (`schema_version = 10`).

Conferi o banco em modo só leitura:

- `chat_spaces`: 22 DMs, 2 grupos e 11 espaços. Nenhum fica com o nome "Conversa", e nenhum fica sem cursor de mensagens.
- `chat_space_members`: 49 participantes em 23 conversas. São as 23 conversas sem nome da sondagem.
- `google_people`: 12 com foto, 11 com a foto padrão do Google e 2 `not_found`. Os números batem com a sondagem. A maior foto gravada tem 20.506 caracteres de data URL, abaixo do teto de 32 KB.

Na aba Chat, o aprovador conferiu que todas as DMs têm o nome da pessoa e a prévia da última mensagem. Quem tem foto aparece com foto. Os outros aparecem com a inicial, e são as mesmas pessoas que também não têm foto no Gmail. Os grupos e espaços continuam com o ícone.

O residual LOW-4 (erro diferente de 404 nos participantes) não aconteceu: as 23 conversas tiveram os participantes gravados.

Os screenshots da conta real não entraram no repositório, porque têm dados pessoais.
