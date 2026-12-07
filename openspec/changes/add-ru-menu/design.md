# Design: add-ru-menu

## 1. Fonte

- URL: `<GURI_BASE_URL>run/publico/`, com o mesmo `GURI_BASE_URL` do resto do app (`apps/server/src/config.ts:53`). No E2E e nos testes ela aponta para o mock.
- Um `GET` simples, sem login e sem cookie de sessão. O servidor cria um cliente próprio com `createFetchHttpClient({ userAgent: userAgent(), timeoutMs: 10000 })` e não usa o `GuriClient`, que trataria a página como sessão expirada se ela tivesse um campo `senha`.
- O corpo é decodificado com `res.text('iso-8859-1')`.
- Resposta diferente de 2xx conta como falha de rede (§4).

## 2. Parser (`packages/core/src/ru/menu-parser.ts`)

`parseRuMenu(html: string, campus: string): RuMenuWeek | null`, puro, com cheerio (`guri/parsers/util.ts`).

```ts
export type RuMealKind = 'lunch' | 'dinner';
export interface RuMealInput {
  date: string;            // YYYY-MM-DD
  meal: RuMealKind;
  main: string | null;      // Prato Principal
  sides: string | null;     // Acompanhamento
  garnish: string | null;   // Guarnição
  vegetarian: string | null; // Opção Vegetariana
  salad: string | null;     // Salada
  dessert: string | null;   // Sobremesa
  juice: string | null;     // Suco
}
export interface RuMenuWeek { from: string; to: string; meals: RuMealInput[] }
```

1. Percorre as `table.center_table`. A tabela do campus é a que tem, na primeira linha, um texto que casa `/^RU\s*-\s*<campus>\s*-\s*De\s+(\d{2}\/\d{2}\/\d{4})\s+a\s+(\d{2}\/\d{2}\/\d{4})/i` depois de `cleanText` (comparação sem diferenciar maiúsculas). O campus é a constante `RU_CAMPUS = 'Alegrete'`, no servidor.
2. Sem tabela do campus, devolve `null` (cardápio não publicado).
3. A linha de títulos é a que contém `Data` e `Tipo`. Cada coluna é localizada pelo título, com `cleanText` e comparação exata: `Data`, `Tipo`, `Prato Principal`, `Acompanhamento`, `Guarnição`, `Opção Vegetariana`, `Salada`, `Sobremesa`, `Suco`. Faltou algum título: lança `ParseError('ru_menu')`.
4. Cada linha seguinte com uma data `dd/mm/aaaa` na coluna Data vira uma refeição:
   - `meal`: `Almoço` dá `lunch`, `Janta` ou `Jantar` dá `dinner` (comparação depois de `cleanText`, sem diferenciar maiúsculas). Outro tipo é ignorado.
   - cada célula passa por `cleanText` e tem os espaços e quebras de linha colapsados num espaço só (`Omelete ou\nPTS ao sugo` vira `Omelete ou PTS ao sugo`). Célula vazia vira `null`.
   - a mesma data e refeição repetidas: vale a primeira.
5. `from` e `to` vêm do título, em `YYYY-MM-DD`. Data inválida no título ou numa linha: `ParseError('ru_menu')`.
6. Uma tabela do campus sem nenhuma refeição devolve `{ from, to, meals: [] }`.

As linhas do GURI não fecham o `<tr>`. O cheerio fecha a linha anterior quando abre a próxima, o que a fixture do teste reproduz.

## 3. Banco

Migration M11:

```sql
CREATE TABLE ru_meals (
  date TEXT NOT NULL,
  meal TEXT NOT NULL CHECK (meal IN ('lunch','dinner')),
  main TEXT, sides TEXT, garnish TEXT, vegetarian TEXT, salad TEXT, dessert TEXT, juice TEXT,
  fetched_at INTEGER NOT NULL,
  PRIMARY KEY (date, meal)
);
```

Repository `packages/core/src/db/repositories/ru-meals.ts`:

- `replaceRuWeek(db, week, fetchedAt)`: numa transação, apaga as linhas com `date BETWEEN week.from AND week.to` e insere as refeições da semana. Assim, uma refeição que o GURI tirou some, e as outras semanas ficam como estão.
- `listRuMealsBetween(db, fromDate, toDate)`: ordenado por `date` e depois `lunch` antes de `dinner`.

Não há limpeza de semanas antigas: são no máximo 12 linhas por semana.

## 4. Agendamento (`apps/server/src/ru-menu.ts`)

- `refreshRuMenu(ctx, signal)`: baixa a página, chama `parseRuMenu(html, RU_CAMPUS)` e:
  - semana com refeições: `replaceRuWeek` em `ctx.db` (lido na hora da gravação, porque a limpeza troca o banco) e log `info` `{ event: 'ru_menu_ok', meals: n }`;
  - `null` ou semana sem refeições: não grava nada e loga `warn` `{ event: 'ru_menu_empty' }`;
  - erro de rede, status não 2xx ou `ParseError`: não grava nada e loga `warn` `{ event: 'ru_menu_error', code }`, com `code` `network` ou `parse_ru_menu`;
  - qualquer outro erro, inclusive do banco na gravação: loga `warn` `{ event: 'ru_menu_error', code: 'db' }` quando veio de `replaceRuWeek`, ou `code: 'unknown'`;
  - o corpo inteiro fica num `try/catch`, e a função nunca lança. O log nunca tem o HTML nem a mensagem de erro com conteúdo da página;
  - confere `signal.aborted` antes de gravar.
- A requisição usa `timeoutMs: 10000`. O `HttpClient` não aceita `signal` (`fetch-client.ts:41` usa só `AbortSignal.timeout`), então a limpeza pode esperar até 10 s por uma busca em andamento. Esse atraso é aceito.
- `ctx.ruMenu = new Scheduler({ runner: ({ signal }) => refreshRuMenu(ctx, signal), hasCredential: () => true, manualMinIntervalMs: 0, intervalMs: config.ruMenuSyncIntervalMs, onError: ... })`. O `onError` loga como o do agendador principal, só como defesa. Com o `Scheduler` existente, a primeira busca sai 5 s depois do início e as próximas a cada intervalo.
- `config.ruMenuSyncIntervalMs` vem de `FACULDOUG_RU_MENU_SYNC_INTERVAL_MS`, com `positiveInt` e padrão `21600000` (6 horas). Seis horas pegam uma correção do cardápio no meio da semana e uma partida sem rede, com 4 requisições por dia.
- `main.ts` chama `ctx.ruMenu.start()` junto dos outros agendadores e `await ctx.ruMenu.stop()` no encerramento.
- `wipeLocked` inclui `ctx.ruMenu.lockAndWait()` no `Promise.all` e `ctx.ruMenu.unlock()` no `finally`. Depois de uma limpeza bem-sucedida, e só se o agendador do RU estiver iniciado (`ctx.ruMenu.nextRunAt !== null`), chama `ctx.ruMenu.trigger('session')`, para o cardápio da semana voltar sem esperar 6 horas. O cardápio é dado público e some junto com o banco.
- **Testes nunca buscam no GURI real:** `trigger()` roda mesmo sem `start()` (`scheduler.ts:99-114`), e há teste que chama `wipeData` com `guriBaseUrl` padrão (`apps/server/src/routes/server-routes.test.ts:35-41,183`). Por isso o gatilho da limpeza exige o agendador iniciado, e `start()` só é chamado em `main.ts`. Nenhum teste de unidade chama `ctx.ruMenu.start()` sem `guriBaseUrl` apontando para o mock.

## 5. Contrato e consulta

`packages/core/src/api-types.ts`:

```ts
export interface RuMeal {
  meal: 'lunch' | 'dinner';
  main: string | null; sides: string | null; garnish: string | null; vegetarian: string | null;
  salad: string | null; dessert: string | null; juice: string | null;
}
// CalendarResponse.days[i] ganha: meals: RuMeal[]
```

`calendarQuery` lê `listRuMealsBetween(db, <primeiro dia do mês>, <último dia do mês>)` e põe cada linha no dia de mesma `date`. Dia sem cardápio: `meals: []`.

O campo é obrigatório. Consumidores que montam `CalendarResponse` à mão e precisam de `meals: []` ou do schema novo:

- `apps/web/src/lib/home.test.ts:90-101,118,150` e `apps/web/src/lib/note-done.test.ts:26,27,108` (literais tipados);
- `apps/server/src/routes/queries.test.ts:149-153`: o schema zod `.strict()` dos dias ganha `meals: z.array(RuMeal)`, com `RuMeal` também `.strict()`;
- `apps/web/src/lib/note-done.ts:8` copia o dia com `...d` e preserva `meals` sem mudança.

## 6. Interface (`CalendarPage.tsx`)

- "Marcado" e "habilitado" passam a ser coisas separadas. `hasAny` continua só com prazos, anotações e eventos, e controla, como hoje, a classe `day-tile-marked`, o `style` de fundo, a prévia, os pontos e `markedCount`. Um novo `canOpen = hasAny || day.meals.length > 0` controla o `disabled` e o `onClick`. Um dia só com cardápio fica com o visual de dia vazio, mas abre o painel.
- O botão do dia ganha `data-meal-count`.
- O texto `sr-only` do botão passa de ", abrir prazos e anotações" para ", abrir detalhes do dia" e é renderizado sempre que `canOpen` for verdadeiro, fora do ramo `hasAny` que hoje o contém (`CalendarPage.tsx:199,226`). Assim, um dia só com cardápio também tem nome acessível completo.
- O painel do dia ganha, depois de "Anotações", a seção "Restaurante Universitário" (`data-day-meals`), com um cartão por refeição (`data-day-meal="lunch"` ou `"dinner"`), almoço primeiro, títulos "Almoço" e "Janta".
- Cada cartão lista, nesta ordem e só os itens não nulos, o rótulo e o texto: Prato principal, Acompanhamento, Guarnição, Opção vegetariana, Salada, Sobremesa, Suco. Usa uma lista de definição (`<dl>`), com o cartão e a faixa colorida das outras seções e a cor `--success` na faixa.
- A seção segue o visual e a animação `popup-stagger` das outras seções do painel. O texto do cardápio é renderizado como texto, nunca como HTML.

## 7. Mock (`packages/mock-unipampa`)

- `ruMenuHtml(now: number)` em `src/guri-data.ts` gera uma página no formato do §2 com duas tabelas: "RU - Bagé" primeiro e "RU - Alegrete" depois, as duas da semana de segunda a sábado que contém `now` em America/Sao_Paulo. Alegrete tem almoço e janta de segunda a sexta, só almoço no sábado, pratos fictícios diferentes por dia (por exemplo, "Prato teste segunda almoço"), a opção vegetariana com quebra de linha, a guarnição de quarta vazia e as linhas sem `</tr>`. Bagé tem pratos que começam com "Bagé", para o teste provar que eles não entram.
- `GET /guri/run/publico/` responde `latin1(c, ruMenuHtml(state.clockNow ?? Date.now()))`, sem exigir sessão.
- Domingo: a semana é a que termina no sábado anterior, para o mock não ficar sem cardápio nesse dia.

## 8. Testes

- `packages/core/src/ru/menu-parser.test.ts`: com o HTML do mock (`asGuri` latin1), cobre a tabela de Alegrete escolhida e a de Bagé ignorada, as 11 refeições, o sábado só com almoço, a quebra de linha colapsada, a célula vazia como `null`, o período `from` e `to`, a página sem Alegrete (`null`), a falta de um título (`ParseError`) e o tipo desconhecido ignorado.
- `packages/core/src/db/repositories/ru-meals.test.ts`: `replaceRuWeek` substitui só a semana, preserva a semana anterior e remove a refeição que sumiu; `listRuMealsBetween` ordena almoço antes de janta.
- `packages/core/src/queries/calendar.test.ts`: `meals` no dia certo, vazio nos outros, e linhas fora do mês ignoradas.
- `apps/server/src/ru-menu.test.ts` (contra o mock): grava a semana; HTTP 500, página sem Alegrete e HTML quebrado não apagam o que já existe e não lançam; `signal` abortado não grava.
- `apps/server/src/config.test.ts`: padrão de 6 horas e valor inválido volta ao padrão.
- Teste da limpeza, com `guriBaseUrl` apontando para o mock: com `ctx.ruMenu.start()` chamado antes, depois de `wipeData` o agendador do RU está destravado e uma busca foi disparada; sem `start()`, nenhuma busca é disparada.
- `apps/web/e2e/support/global-setup.ts` define `FACULDOUG_RU_MENU_SYNC_INTERVAL_MS: '5000'`. Assim o servidor do E2E busca de novo a cada 5 s, e um teste que mexe no relógio do mock (`home.spec.ts:137`) não deixa uma semana errada guardada por mais de 5 s.
- `apps/web/e2e/ru-menu.spec.ts`: calcula a quarta-feira da semana do mock (a mesma regra do §7, com a data real), navega até o mês dela se for outro, espera (até 30 s, recarregando a página) esse dia mostrar `data-meal-count` maior que 0, abre o dia, confere "Almoço" e o prato do mock, confere que "Bagé" não aparece, tira screenshots nos dois temas (`snap('calendario-ru')`) e roda axe na tela e com contraste no recorte `[data-day-meals]`. Também confere que o dia só com cardápio não tem a classe `day-tile-marked`.
