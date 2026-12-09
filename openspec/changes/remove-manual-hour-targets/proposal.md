# Change: Metas de horas vindas do GURI, sem meta manual

## Why

A tela Configurações tem o card "Metas de horas". Nele, o aluno digita à mão quantas horas cada grupo de horas complementares exige, e o app grava em `meta.hour_targets`. A meta alimenta três lugares: a barra e o "meta X h" de cada grupo na aba Horas, o total "aprovadas de X h" no topo da aba Horas e o anel "Horas complementares" da Home. Sem meta digitada, o anel da Home usa as horas solicitadas como total. Por isso ele mostra 100% assim que tudo que foi pedido é aprovado, o que não diz quanto falta.

Desde a change `add-academic-record`, o app já lê do GURI as horas exigidas e cumpridas de cada categoria, pela Integralização Curricular (`academic_totals`). O bloco "Pra se formar" da aba Horas já mostra ACG e ACEE com esses números, inclusive sem nenhuma solicitação, por exemplo "0 / 360 h". A meta manual ficou redundante, pode divergir do GURI e obriga o aluno a descobrir e digitar um número que o app já tem. Na VPS do aprovador, `meta.hour_targets` nunca foi gravado.

## What Changes

- **Configurações:** o card "Metas de horas" sai.
- **Aba Horas:** o topo mostra só o total aprovado de todos os grupos ("{n} h aprovadas"), sem "aprovadas de X h", sem percentual e sem a barra empilhada. Os cards de grupo mostram as horas aprovadas e as solicitadas, sem "meta X h", sem percentual e sem barra. O texto "As metas ficam em Configurações." sai. Os blocos "Pra se formar", "Cadeiras complementares (CCCG)", "ACG por grupo" e "Como pedir ACG" não mudam.
- **Home:** o arco do anel "Horas complementares" passa a ser as horas aprovadas sobre a soma das horas exigidas de ACG e ACEE na Integralização do GURI. Sem esses totais, o arco fica vazio. Ele nunca mais usa as horas solicitadas como total.
- **API:** `GET /api/settings` e `PUT /api/settings` saem e passam a responder `404 not_found`, pelo tratamento atual de rota desconhecida. `GET /api/hours` perde o campo `targets`. O tipo `Settings` sai do contrato.
- **Dados:** o servidor deixa de ler e gravar `meta.hour_targets`. Não há migration. Uma chave já gravada fica no banco sem uso.

## Non-Goals

- Mudar o bloco "Pra se formar", a lista de CCCG, "ACG por grupo" ou "Como pedir ACG".
- Mudar a sincronização do GURI, o parser do aproveitamento ou o da Integralização.
- Mostrar no anel da Home as categorias que não são horas complementares (CCCG, obrigatórias, TCC, estágio, ACEV).
- Apagar `meta.hour_targets` de bancos existentes.
- Qualquer outra opção nova em Configurações.

## Evidence And Scope

| Evidência | Status | Implicação |
|---|---|---|
| `apps/web/src/routes/app/SettingsPage.tsx:496` (`GoalsSection`) e `:652` | VERIFIED | O card é um componente isolado, montado por último na página |
| `apps/server/src/routes/settings.ts:6-19` | VERIFIED | `Settings` tem só `hourTargets`; sem ele, a rota fica vazia |
| `packages/core/src/queries/hours.ts:6-26` e `:44` | VERIFIED | `loadHourTargets`, `settingsQuery`, `updateSettings` e o `targets` de `hoursQuery` são o único uso de `hour_targets` |
| `packages/core/src/api-types.ts:139-146` | VERIFIED | `HoursResponse.targets` e `Settings` saem do contrato |
| `apps/web/src/lib/hours.ts:35-74` | VERIFIED | `goalHours`, `summarizeHours` e `categoryPct` dependem da meta |
| `apps/web/src/routes/app/HoursPage.tsx:326-421` | VERIFIED | Topo e cards da aba Horas usam a meta |
| `apps/web/src/lib/home.ts:150-167` | VERIFIED | O anel usa a soma das metas e, sem meta, a soma de `chSolicitada` |
| `apps/web/src/routes/app/HoursPage.tsx:306` e `:316` | VERIFIED | A aba Horas já lê `GET /api/academic` e mostra "Pra se formar" |
| `packages/core/src/sync/guri-sync.ts:166-186` | VERIFIED | Aproveitamento e Integralização são lidos em toda sincronização do GURI; se a Integralização falha, o retrato anterior fica |
| `apps/web/src/lib/queries.ts:57` | VERIFIED | `['academic']` já está em `DATA_KEYS` e recarrega depois de cada sincronização |
| `apps/web/src/lib/queries.ts:120` (`useSettings`) | VERIFIED | Nenhuma tela usa `useSettings`; `putSettings` só aparece no card de metas |
| `apps/server/src/app.ts:49` (`app.all('/api/*')`) | VERIFIED | Rota removida cai no 404 `not_found` atual |
| VPS do aprovador, `meta.hour_targets` | VERIFIED | Chave ausente; nada a migrar |
| Nomes reais dos grupos de ACG no aproveitamento | UNKNOWN | Não importa: o anel usa a soma de todos os grupos e o total da Integralização, sem casar nomes |

## Impact

- Affected capabilities: `hour-goals` (nova). Supera, sem editar os arquivos antigos, o que as changes não arquivadas dizem sobre metas de horas:
  - `build-faculdoug-app`: `specs/academic-dashboard/spec.md` ("Hours Screen", com o cenário "Sem meta definida", e "Settings Screen"), `specs/guri-integration/spec.md:94` ("progresso contra as metas opcionais"), `design.md` (`hour_targets` em §5, `Settings` e `/api/settings` nos contratos, a tela Horas e o arco "Horas complementares" do §13.4) e as tasks F2.4 e F2.5;
  - `add-academic-record`: `design.md` §8.2 cita "metas" entre os blocos que continuam abaixo; os quatro blocos dela não mudam.
- Affected code: `packages/core` (tipos e query de horas), `apps/server` (rota de configurações), `apps/web` (Configurações, Horas, Home, `lib/hours.ts`, `lib/home.ts`, `lib/api.ts`, `lib/queries.ts`), testes e E2E de horas.
- Database impact: nenhum. Sem migration.
- Operational impact: nenhum. O auto-deploy da VPS aplica.
