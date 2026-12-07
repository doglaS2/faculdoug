# Change: Cardápio do RU de Alegrete no calendário

## Why

O aluno consulta o cardápio do Restaurante Universitário (RU) todo dia, e hoje precisa abrir o GURI para isso. O GURI publica o cardápio numa página pública, sem login: `https://guri.unipampa.edu.br/run/publico/` ("Restaurante Universitário › Visualizar Cardápios"). A página traz uma tabela por campus (Alegrete, Bagé, Santana do Livramento e Uruguaiana), só da semana atual, com uma linha por refeição (almoço e janta) e as colunas Prato Principal, Acompanhamento, Guarnição, Opção Vegetariana, Salada, Sobremesa e Suco.

O aprovador quer ver o almoço e a janta de cada dia no calendário do app. Por enquanto, só o RU de Alegrete.

## What Changes

- **Busca do cardápio:** o servidor baixa a página pública a cada 6 horas, sem login e sem depender da credencial da Unipampa. Guarda só a tabela de Alegrete.
- **Histórico:** a página só mostra a semana atual. Cada semana baixada fica no banco (tabela nova `ru_meals`, migration M11), e as semanas passadas continuam aparecendo no calendário.
- **Contrato:** cada dia de `GET /api/calendar` ganha `meals`, com o almoço e a janta daquele dia.
- **Calendário:** o painel do dia ganha a seção "Restaurante Universitário", com o almoço e a janta e todos os itens do cardápio. Um dia que só tem cardápio passa a abrir o painel, mas continua com o visual de dia vazio na grade: sem destaque, sem ponto e sem contar em "dias marcados", para não marcar todos os dias úteis.
- **Mock:** o servidor mock serve um cardápio fictício da semana atual em `/guri/run/publico/`, para os testes e o E2E.

## Non-Goals

- **Outros campi** e seletor de campus.
- **Cardápio na Home** ("Calendário da Semana") e na lista do dia da Home.
- **Notificação** de cardápio novo ou de falha na busca. A falha só vai para o log.
- **Linha em `sync_runs`** e pill de sincronização para o RU.
- **Botão de atualizar** o cardápio à mão.
- **Interpretar o conteúdo**, como separar as opções vegetarianas ou explicar a marca `*CG`. O texto aparece como o GURI publica.

## Evidence And Scope

| Evidência | Status | Implicação |
|---|---|---|
| `GET https://guri.unipampa.edu.br/run/publico/` sem cookie devolve 200, `charset=iso-8859-1`, com a semana de 07/12/2026 a 12/12/2026 dos 4 campi | verificado em 07/12/2026 | a busca não precisa de login e decodifica ISO-8859-1 |
| Cada campus é uma `<table class="center_table">` cuja primeira linha é `<td colspan="9"><b>RU - Alegrete -  De </b>07/12/2026  <b> a </b>12/12/2026` | verificado em 07/12/2026 | o parser acha a tabela de Alegrete pelo título e lê o período |
| A segunda linha tem os títulos Data, Tipo, Prato Principal, Acompanhamento, Guarnição, Opção Vegetariana, Salada, Sobremesa e Suco; as linhas seguintes têm a data `Segunda-Feira <br>07/12/2026`, o tipo `Almoço` ou `Janta` com espaços à direita, células com quebras de linha, e não fecham o `<tr>` | verificado em 07/12/2026 | o parser mapeia as colunas pelo título e normaliza os espaços |
| Alegrete teve 11 linhas na semana: almoço e janta de segunda a sexta e só almoço no sábado | verificado em 07/12/2026 | um dia pode ter só uma refeição |
| `packages/core/src/http/fetch-client.ts:33,37` tem `createFetchHttpClient` e `text('iso-8859-1')` | VERIFIED | a busca usa o cliente HTTP existente, sem o `GuriClient` |
| `apps/server/src/scheduler.ts:15-21,57` aceita `hasCredential` e `intervalMs` | VERIFIED | um terceiro `Scheduler`, com `hasCredential: () => true`, agenda a busca |
| `apps/server/src/main.ts:100-102` é o único lugar que chama `start()` dos agendadores; `trigger()` roda sem `start()` (`apps/server/src/scheduler.ts:99-114`), e `server-routes.test.ts:35-41,183` chama `wipeData` com o `guriBaseUrl` padrão | VERIFIED | o gatilho depois da limpeza só dispara com o agendador iniciado, e assim nenhum teste de unidade busca no GURI real |
| `apps/server/src/context.ts:204-243` (`wipeLocked`) trava os agendadores e apaga o banco | VERIFIED | o agendador do RU também é travado na limpeza e roda de novo depois dela |
| `packages/core/src/db/migrations.ts:50-54` termina em M10 | VERIFIED | a tabela nova entra como M11 |
| `packages/core/src/api-types.ts:220-222` define os dias de `CalendarResponse` com `deadlines`, `notes` e `events` | VERIFIED | `meals` entra no mesmo objeto |
| `apps/web/src/routes/app/CalendarPage.tsx:154,159-169,300-490` desabilita o dia sem itens e monta as seções Agenda, Prazos e Anotações | VERIFIED | a seção nova entra depois de Anotações, e um dia com cardápio fica habilitado |
| `apps/web/e2e/support/global-setup.ts:98-113` aponta `GURI_BASE_URL` para o mock | VERIFIED | o E2E busca o cardápio no mock, nunca no GURI real |

## Impact

- **Specs:** nova capability `ru-menu`.
- **Código:**
  - `packages/core`: `ru/menu-parser.ts` (novo), `db/migrations.ts` (M11), `db/repositories/ru-meals.ts` (novo), `api-types.ts`, `queries/calendar.ts` e `index.ts`;
  - `apps/server`: `config.ts`, `ru-menu.ts` (novo), `context.ts` e `main.ts`;
  - `apps/web`: `routes/app/CalendarPage.tsx` e `e2e/support/global-setup.ts`;
  - `packages/mock-unipampa`: `src/guri-data.ts` e `src/server.ts`;
  - testes.
- **Banco:** migration M11 cria `ru_meals`. Não mexe em tabela existente.
- **Rede:** uma requisição pública ao GURI a cada 6 horas, mais uma ao iniciar o servidor e outra depois de "Sair e apagar dados".
- **Operação:** nada a fazer na VPS. O auto-deploy aplica o código, e a migration roda ao iniciar o app.
