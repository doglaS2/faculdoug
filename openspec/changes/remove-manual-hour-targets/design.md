# Design: remove-manual-hour-targets

## 1. Estado atual

- `meta.hour_targets` guarda um JSON `{"<grupo>": horas}`. `loadHourTargets` lê o JSON, `settingsQuery` e `updateSettings` o expõem em `GET/PUT /api/settings` e `hoursQuery` o devolve em `GET /api/hours` como `targets` (`packages/core/src/queries/hours.ts`).
- Configurações monta `GoalsSection` (`data-settings-section="metas"`), com um campo por grupo (`data-hour-target`) e o botão "Salvar metas" (`data-save-hour-targets`).
- A aba Horas mapeia os grupos com `mapHourCategories` (`goalHours` vindo de `targets`), resume com `summarizeHours` (`totalGoal`, `overallPct`) e calcula `categoryPct` por card (`apps/web/src/lib/hours.ts`).
- A Home calcula o anel com `homeHours`: as aprovadas sobre a soma das metas maiores que 0 ou, sem meta, sobre a soma de `chSolicitada` (`apps/web/src/lib/home.ts`).
- A aba Horas já lê `GET /api/academic` e mostra "Pra se formar" com `academic_totals` (change `add-academic-record` §8.2).

## 2. O que sai

| Camada | Remoção |
|---|---|
| Core | `loadHourTargets`, `settingsQuery`, `updateSettings`; `targets` de `hoursQuery`; o tipo `Settings` e o campo `HoursResponse.targets` de `api-types.ts` |
| Servidor | `apps/server/src/routes/settings.ts` e a montagem `settingsRoutes` em `app.ts` |
| Web, dados | `getSettings` e `putSettings` de `lib/api.ts`; `queryKeys.settings` e `useSettings` de `lib/queries.ts` |
| Web, Configurações | `GoalsSection` e tudo que só ela usa: a constante `GOAL_TONES`, o import do ícone `Target`, os estados, `data-hour-target`, `data-goals-total`, `data-goals-status`, `data-save-hour-targets` e o toast "Metas de horas salvas" |
| Web, Horas | `goalHours`, os campos `totalGoal` e `overallPct` de `summarizeHours`, `categoryPct`, a barra empilhada (`#stacked-bar`), a pílula de percentual e a barra de cada card (`data-hour-progress`), o sufixo "· meta X h" e a frase "As metas ficam em Configurações." |

Nenhum outro uso de `hour_targets`, `hourTargets`, `targets` de horas ou `/api/settings` pode sobrar. A busca `rg "hour_targets|hourTargets|useSettings|getSettings|putSettings|api/settings|GOAL_TONES|data-goals|data-hour-target|data-save-hour-targets" apps packages -g '!*.css'` só pode achar os testes que afirmam a ausência (§8). O `const Settings` do zod em `apps/server/src/routes/queries.test.ts` sai junto com o `describe` de settings.

O CSS `.goal-input` de `apps/web/src/styles/design-screens.css` fica: o arquivo é a cópia literal do design aprovado e não é editado nesta change. O seletor fica sem uso.

## 3. Dados

- O servidor não lê nem grava `meta.hour_targets`. Sem migration: uma chave já gravada fica sem uso, e "Sair e apagar dados" continua apagando o banco inteiro.
- `GET /api/settings` e `PUT /api/settings` caem no `app.all('/api/*')` atual e respondem `404 {error: 'not_found'}`. O `PUT` continua passando pelo middleware de segurança antes, como qualquer mutação.

## 4. Contrato

```ts
export interface HoursResponse {
  groups: HourGroup[];
  requests: HourRequest[];
}
```

`Settings` deixa de existir. `HourGroup`, `HourRequest` e `AcademicRecordResponse` não mudam.

## 5. Aba Horas

- **Topo (`[data-hours-total]`):** o número é a soma de `chAprovada` de todos os grupos agregados, e o rótulo é sempre "aprovadas". Esse total continua calculado em `lib/hours.ts` por `summarizeHours(categories)`, que passa a devolver só `{ totalApproved: number }`; a `HoursPage` usa esse valor. O texto acima passa a ser "Horas complementares lidas do GURI." Sem dados de `/api/hours`, continua o bloco `aria-busy` atual.
- **Barra empilhada:** sai.
- **Cards (`[data-hour-group]`):** ícone, nome, "{chAprovada} h" (`data-hour-approved`) e "{chSolicitada} h solicitadas" (`data-hour-requested`). Sem pílula de percentual e sem barra.
- O resto da tela não muda: os quatro blocos do histórico acadêmico, a lista de solicitações, o detalhe da solicitação e o link "Lançar horas no GURI".

## 6. Home

`homeHours` passa a receber os totais da Integralização:

```ts
homeHours(hours: Pick<HoursResponse, 'groups'>, totals: readonly AcademicTotal[] | undefined): HomeHours
```

- `approved` e `requested`: somas de `chAprovada` e `chSolicitada` dos grupos agregados, como hoje.
- `goal`: soma de `required` dos totais com `key` igual a `'acg'` ou `'acee'` e `required > 0`.
- `pct`: `goal === 0 ? 0 : min(100, approved / goal × 100)`. Sem totais (`undefined`, lista vazia ou sem `acg` e `acee`), o arco fica vazio. Não existe mais denominador com `chSolicitada`.
- `legend`: igual a hoje.
- **Leitura:** `lib/queries.ts` ganha `useAcademic()`, com a chave `['academic']` e `getAcademic`. A aba Horas troca o `useQuery` inline por ele, sem mudar a chave, e a Home passa a usá-lo para chamar `homeHours(hours, academic.data?.totals)`. A chave continua em `DATA_KEYS`.
- A marcação do anel não muda: `data-hours-arc` com `Math.round(pct)`, só quando `pct > 0`.

Com os dados do mock (aprovadas 60 + 20 + 0 = 80; ACG 360 e ACEE 60), o arco é `round(80 / 420 × 100) = 19`.

## 7. Configurações

A página monta, em ordem, Conta, Sincronização, Google, Servidor e Vínculos. Nada substitui o card de metas.

## 8. Testes

Cada item precisa de um teste que afirme exatamente aquilo.

**Web, `apps/web/src/lib/home.test.ts` (`homeHours`):**

1. Com `acg` 360 e `acee` 60 e grupos aprovados que somam 80 (fixture própria do teste, não a `groups` do `describe` atual), `pct` é `80 / 420 × 100`, e `approved`, `requested` e `legend` são as somas e a legenda dos grupos.
2. Com `totals` `undefined`, com lista vazia e com totais sem `acg` e `acee` (só `cccg`, por exemplo), `pct` é 0, mesmo com `chSolicitada` maior que 0.
3. Um total `acg` com `required: 0` não entra no denominador.
4. Aprovadas acima da soma exigida limitam `pct` a 100.

**Web, `apps/web/src/lib/hours.test.ts`:**

5. Cada grupo agregado vira uma categoria com aprovadas, solicitadas e tom cíclico, sem campo de meta.
6. `summarizeHours` devolve `{ totalApproved }` com a soma das aprovadas de todos os grupos, e nada mais.

**Servidor, `apps/server/src/routes/queries.test.ts`:**

7. `GET /api/hours` devolve só `groups` e `requests`: o schema `strict` sem `targets` passa.
8. `GET /api/settings` responde `404 {error: 'not_found'}`. `PUT /api/settings` com Origin local e corpo `{"hourTargets":{"x":1}}` responde `404 {error: 'not_found'}`, e `meta.hour_targets` continua ausente no banco.

**E2E, `apps/web/e2e/hours.spec.ts`:**

9. Na aba Horas, o card do grupo ACEE mostra "60 h" e "60 h solicitadas", sem `[data-hour-progress]`. O topo mostra "80 h aprovadas", e não existe `#stacked-bar`. O texto "As metas ficam em Configurações." não aparece.
10. Em Configurações, não existe `[data-settings-section="metas"]` nem `[data-hour-target]`.
11. Na Home (1440×900), o teste espera `[data-home-hours] [data-hours-arc]` aparecer (`wait`) e só então confere que o atributo vale `19`. O arco começa vazio até `/api/academic` responder.
12. Os screenshots `horas` e o axe dos dois temas continuam, sem o passo de gravar a meta, em `docs/phase-reports/fase-h1/`.

**Testes existentes que mudam (no PR, com o motivo de cada um):**

- `apps/web/src/lib/home.test.ts`: o `describe` de `homeHours` tem quatro casos. Os três que dependem de meta ("com meta…", "sem meta…" e "denominador 0…") são substituídos pelos itens 1 a 4. O quarto, "as cores seguem a ordem…", fica, só com a chamada nova `homeHours({ groups: many }, undefined)`.
- `apps/web/src/lib/hours.test.ts`: os casos com `targets`, "sem meta em nenhum grupo", "meta em parte dos grupos" e "o percentual do topo não passa de 100" são substituídos pelos itens 5 e 6, e o import de `categoryPct` sai. Os de solicitações e status ficam.
- `apps/server/src/routes/queries.test.ts`: o `describe('settings (hourTargets)')` vira o item 8. O `GET /api/hours` perde o `PUT` de metas e o `targets` do schema e da resposta esperada.
- `apps/web/e2e/hours.spec.ts`: o teste "meta de 120 h em Configurações…" sai, porque o comportamento deixa de existir; os itens 10 e 11 entram no lugar. O teste de screenshots perde o passo de gravar a meta e espera o card do grupo em vez de `[data-hour-progress]`. O primeiro teste ganha as afirmações do item 9.
- `apps/web/e2e/academic.spec.ts`: o teste "com /api/academic respondendo 500…" passa a abrir `/app/configuracoes` em vez de `/app`. A Home agora consulta `['academic']` (§6), e com `staleTime: 30_000` a Grade leria o cache em vez de chamar o `fetch` interceptado.

## 9. Riscos

- **Integralização ausente:** antes da primeira leitura da Integralização, ou se o relatório nunca foi lido, o arco da Home fica vazio, e a aba Horas mostra "Sincronize o GURI para ver o que falta para se formar." no bloco "Pra se formar", como hoje. É o comportamento escolhido: o arco vazio é melhor que um percentual sem sentido.
- **Numerador e denominador de fontes diferentes:** o numerador vem do aproveitamento, e o denominador vem da Integralização. As duas páginas são lidas na mesma sincronização. Se o aproveitamento aprovar ACEE acima do exigido, o limite de 100% cobre.
- **Cliente antigo em cache:** uma aba aberta de um build anterior ainda pode chamar `/api/settings` e receber 404. O auto-deploy recarrega o front na próxima navegação.
