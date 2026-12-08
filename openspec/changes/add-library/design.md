# Design: add-library

## 1. Fonte (Pergamum)

`PERGAMUM_BASE_URL` é a raiz do site, com barra no fim. O padrão é `https://unipampa.pergamum.com.br/`. A API fica em `<PERGAMUM_BASE_URL>api/`. Os links que o app mostra apontam para o site:

- detalhe: `<PERGAMUM_BASE_URL>acervo/<cod>`
- e-book: `<PERGAMUM_BASE_URL>acesso-restrito/<cod>`

Toda requisição leva os headers `lang: 1` e `accept: application/json`, com o user-agent de `userAgent()`, e usa `redirect: 'error'` (`fetch-client.ts:64`). Assim, um 3xx vira `HttpTransportError('unexpected_redirect')`. Nenhuma requisição leva credencial: o app nunca faz login no Pergamum.

| Uso | Requisição | Respostas tratadas |
|---|---|---|
| Busca | `GET api/v2/consulta/pesquisa_geral/<sid>?termo_pesquisa=<q>&coluna_um=LIVRE&page=<p>&perPage=10&orderBy=obra&direction=C` | 200 `{totalRegistros, registros[]}`; 409 = nenhum resultado |
| Exemplares | `GET api/acervo/<cod>/exemplary-data` | 200 `{data: {copies: [...]}}`; 404 = título inexistente |
| Bibliografia da disciplina | `GET api/v2/consulta/plano_ensino/<sid>?tipo_termos=99&coluna_um=DISCIPLINA&termo_pesquisa=<código>&condicao_um=AND&page=1&perPage=100&orderBy=obra&direction=C` | 200 `{totalRegistros, registros[]}`, com registros no mesmo formato da busca; 409 = disciplina sem bibliografia ou inexistente |

- **Id da consulta:** `<sid>`, na busca e na bibliografia, é um inteiro aleatório novo a cada chamada, de 1.000.000 a 1.999.999.999 (cabe em int32; `1999999937` foi aceito numa chamada real), gerado por `randomInt` do `node:crypto` (injetável no teste). O Pergamum guarda a aba da busca nesse id, e reaproveitar um id já usado devolve outra aba.
- **409:** só conta como "nenhum resultado" quando o corpo é JSON com `message` que, sem acento e sem caixa, começa por `nao existe registro`. Qualquer outra 409 vira `PergamumStatusError(409)`.
- **Outros status:** qualquer status fora da tabela vira `PergamumStatusError(status)`, uma classe nova em `packages/core/src/errors.ts` com `name = 'PergamumStatusError'` e `status` numérico. Isso inclui 403 (página HTML de firewall), 5xx e 200 com `content-type` que não seja JSON.
- **Corpo inválido:** JSON que não parseia, ou que não tem os campos obrigatórios da §2, vira `ParseError('pergamum_<recurso>')`, com recurso `search`, `copies` ou `bibliography`.
- **Transporte:** falha de rede e timeout continuam como `HttpTransportError`, que já existe.

## 2. Cliente (`packages/core/src/pergamum/client.ts`)

Assinatura: `new PergamumClient({ http: HttpClient, baseUrl: string, randomId?: () => number })`. O cliente não guarda estado entre chamadas.

O cliente não importa nada de Node além do que o core já usa. `randomId` tem padrão em `apps/server` (`randomInt(1_000_000, 2_000_000_000)`); o core recebe a função pronta.

| Método | Retorno |
|---|---|
| `search(q, page)` | `Promise<{ total: number; records: PergamumRecord[] }>` |
| `copies(cod)` | `Promise<PergamumLibraryGroup[] \| null>` (`null` em 404) |
| `courseBibliography(code)` | `Promise<PergamumRecord[]>` (`[]` em 409) |

A bibliografia pede uma página só, com `perPage=100` (aceito numa chamada real, que devolveu os 9 registros de uma disciplina). Se `totalRegistros` passar de 100, os registros além da primeira página ficam de fora (as disciplinas reais têm de 6 a 9).

Tipos crus (só os campos usados; os outros são ignorados):

- `PergamumRecord { cod_acervo: string; obra: string; autor: string | null; ano_publicacao: string | null; desc_tipo_obra: string }`
- `PergamumLibraryGroup { descLibrary: string; copies: PergamumCopy[] }`
- `PergamumCopy { volume: string | null; desc_situacao: string; desc_local_exemplar: string | null; data_dev_prevista_web: string | null }`

**Campos obrigatórios**, cuja falta vira `ParseError`:

- `cod_acervo` e `obra` em cada registro da busca e da bibliografia;
- `totalRegistros` numérico (ou string numérica) na busca e na bibliografia;
- `data.copies` array e `descLibrary` em cada grupo dos exemplares;

Números que chegam como string são convertidos. A validação é manual (o core não tem zod).

## 3. Regras da biblioteca (`packages/core/src/pergamum/library.ts`, funções puras)

### 3.1 `toLibraryTitle(record, baseUrl): LibraryTitle`

- `id = cod_acervo`;
- `title` é `obra` com espaços colapsados;
- `author` é `autor` com espaços colapsados, ou `null` se vazio;
- `year` é `Number(ano_publicacao)` quando for inteiro de 4 dígitos, senão `null`;
- `kindLabel` é `desc_tipo_obra` sem os parênteses e sem espaços nas pontas (`"( Livros )"` vira `"Livros"`);
- `kind` é `'book'` quando `kindLabel` é `Livros`, `'ebook'` quando é `Ebooks`, e `'other'` no resto, com comparação sem caixa;
- `pergamumUrl = <baseUrl>acervo/<id>`;
- `openUrl = <baseUrl>acesso-restrito/<id>` só quando `kind === 'ebook'`, senão `null`.

### 3.2 `summarizeCopies(groups): LibraryCopies`

**Biblioteca de Alegrete:** os grupos cujo `descLibrary`, sem espaços nas pontas, sem acento e sem caixa, é `alegrete` (constante `LIBRARY_CAMPUS = 'Alegrete'`).

**Situação de cada exemplar**, por `desc_situacao` sem espaços nas pontas, sem acento e sem caixa:

| `desc_situacao` | Situação |
|---|---|
| `emprestado` | `onLoan`; a devolução é a data de `data_dev_prevista_web` (`dd/mm/aaaa ...`), convertida para `YYYY-MM-DD`, ou `null` se não casar |
| `consulta local` | `localOnly` |
| `normal`, com `desc_local_exemplar` começando por `disponivel` (sem acento e sem caixa) | `available` |
| qualquer outro valor, inclusive `normal` com outro local | `unavailable` |

`existe_disponibilidade` é ignorado: o Pergamum devolve `S` até para exemplar emprestado.

**Resultado** `LibraryCopies`:

- `alegrete.total`, `available`, `localOnly`, `onLoan`, `unavailable`: contagens dos exemplares de Alegrete;
- `alegrete.nextDue`: a menor data de devolução entre os emprestados de Alegrete, ou `null`;
- `alegrete.volumes`: lista `{ volume, total, available, localOnly, onLoan, unavailable, nextDue }`, só quando os exemplares de Alegrete têm 2 ou mais valores distintos de `volume` (sem espaços nas pontas; vazio vira `null`, mostrado como "Sem volume"). Fica na ordem da primeira aparição. Com um valor só, a lista é `[]`;
- `otherCampuses`: `{ name, total }` de cada grupo que não é Alegrete e tem exemplares, com `name` sem espaços nas pontas, em ordem alfabética `pt-BR`.

## 4. Servidor

### 4.1 Contexto e config

- **Config:** `pergamumBaseUrl` vem de `env.PERGAMUM_BASE_URL || 'https://unipampa.pergamum.com.br/'`, sem prefixo `FACULDOUG_`, como `GURI_BASE_URL`. A barra final é garantida.
- **Cliente:** `ctx.library` é um `LibraryService` (`apps/server/src/library.ts`, novo). Ele tem o `PergamumClient` e o cache.
  - O cliente HTTP é próprio: `withThrottle(createFetchHttpClient({ userAgent: userAgent(), timeoutMs: 15000 }), { minIntervalMs: 300 })`. Nunca é o do GURI, porque o login do GURI limpa os cookies dele.
  - `ContextOptions` ganha `createPergamumClient?` para os testes.
- **`LibraryService.forget()`:** esvazia o cache inteiro, descarta as promessas em andamento, chama `http.clearCookies()` e incrementa um contador de geração. Uma chamada que começou numa geração anterior pode terminar, mas o resultado não entra no cache.
- **`LibraryService.bibliography(codes)`:** guarda a geração no início e confere de novo antes de cada disciplina. Se a geração mudou no meio, para o laço, não grava nada e devolve `{ courses: [], missing: [] }`.
- **Limpeza (`wipeLocked`):** chama `ctx.library.forget()`, porque o cache da bibliografia deriva das turmas do aluno. `session.ts` não muda: nada da biblioteca depende da senha.

### 4.2 Cache (`LibraryService`)

- Um `Map` em memória com até 300 entradas. Ao passar disso, sai a entrada mais antiga.
- Validade:
  - busca, chave `search:<q em minúsculas>:<página>`: 10 minutos;
  - exemplares, chave `copies:<id>`: 3 minutos;
  - bibliografia de uma disciplina, chave `course:<código em maiúsculas>`: 6 horas. Inclui o resultado vazio (409).
- Erros não entram no cache.
- Duas chamadas iguais ao mesmo tempo compartilham a mesma promessa em andamento, e o Pergamum recebe uma requisição só.

### 4.3 Rotas (`apps/server/src/routes/library.ts`, montada em `app.ts`)

Toda query é validada com `z.object({...}).strict().safeParse(c.req.query())`. Query inválida responde `400 {error: 'invalid_query'}`.

**`GET /api/library/search?q=<texto>&page=<n>`**

- `q`: string; depois do `trim`, de 3 a 120 caracteres.
- `page`: inteiro de 1 a 50, padrão 1.
- 200 `LibrarySearchResponse`:
  `{ query: q (após trim), page, pageSize: 10, total, hasMore: page * 10 < total, items: LibraryTitle[] }`

**`GET /api/library/titles/:id/copies`**

- `:id` casa com `/^\d{1,10}$/`, senão `400 {error: 'invalid_query'}`.
- Título inexistente: `404 {error: 'not_found'}`.
- 200 `LibraryCopiesResponse = { id } & LibraryCopies`.

**`GET /api/library/bibliography`**

- Não exige credencial.
- Turmas atuais: `listGuriClasses` filtrado por `isSameTerm(toTerm(c.term_year, c.term_period), loadCurrentTerm(db, now))`, como em `guri-sync.ts:116-117`. Os códigos são comparados sem espaços nas pontas e em maiúsculas; os vazios e os repetidos são descartados.
- Sem nenhuma turma atual: responde `{ courses: [], missing: [] }` sem chamar o Pergamum.
- Com turmas: `ctx.library.bibliography(codes)`, que consulta cada código **em sequência**, cada um pelo cache da §4.2, com a checagem de geração da §4.1.
- A resposta é tudo ou nada: se a bibliografia de alguma turma falhar, a rota responde o erro da tabela abaixo.
- 200 `LibraryBibliographyResponse`:
  - `courses`: `{ code, name, items: LibraryTitle[] }` das turmas com pelo menos um registro, em ordem alfabética `pt-BR` do nome. `name` vem do GURI; `items` sai de `toLibraryTitle` (§3.1), na ordem do Pergamum;
  - `missing`: `{ code, name }` das turmas sem registro (409), na mesma ordem.

**Erros das três rotas** (formato `{ error }`, como `assignments.ts:53-57`):

| Causa | Resposta |
|---|---|
| `HttpTransportError`, `PergamumStatusError` | `502 pergamum_unreachable` |
| `ParseError` | `502 pergamum_unexpected` |
| outro | sobe para o `onError` global (`500 internal`) |

Cada 502 gera um log `warn` com `{ event: 'library_failed', route: 'search' | 'copies' | 'bibliography', reason }`. `reason` é o nome da classe do erro, mais `:<status>` para `PergamumStatusError`. O log nunca leva o texto buscado, o código da disciplina nem o corpo da resposta. A chave é `reason`, não `code`, porque `LOG_REDACT` mascara `code`.

## 5. Contrato (`packages/core/src/api-types.ts`)

```ts
export type LibraryKind = 'book' | 'ebook' | 'other';
export interface LibraryTitle { id: string; title: string; author: string | null; year: number | null; kind: LibraryKind; kindLabel: string; pergamumUrl: string; openUrl: string | null }
export interface LibraryCopyCounts { total: number; available: number; localOnly: number; onLoan: number; unavailable: number; nextDue: string | null }
export interface LibraryVolume extends LibraryCopyCounts { volume: string | null }
export interface LibraryCopies { alegrete: LibraryCopyCounts & { volumes: LibraryVolume[] }; otherCampuses: { name: string; total: number }[] }
export interface LibrarySearchResponse { query: string; page: number; pageSize: 10; total: number; hasMore: boolean; items: LibraryTitle[] }
export type LibraryCopiesResponse = { id: string } & LibraryCopies;
export interface LibraryBibliographyResponse { courses: { code: string; name: string; items: LibraryTitle[] }[]; missing: { code: string; name: string }[] }
export type LibraryError = 'invalid_query' | 'not_found' | 'pergamum_unreachable' | 'pergamum_unexpected';
```

## 6. Interface

### 6.1 Navegação

- **Rota:** `router.tsx` ganha `{ path: 'biblioteca', element: <LibraryPage /> }` com import estático, como as outras páginas de `/app`.
- **Trilho e gaveta:** `SIDEBAR_ITEMS` ganha `{ to: '/app/biblioteca', label: 'Biblioteca', icon: Library }` depois de "Anotações". O ícone é `Library`, do `lucide-react`.
- **Mobile:** `MORE_ITEMS` e `MORE_PATHS` ganham `biblioteca` / `/app/biblioteca` depois de `horas`. A barra inferior não muda.
- **Título:** `PAGE_TITLES` ganha `'/app/biblioteca': 'Biblioteca'`. `screen.ts` não muda; a rota usa o fallback.

### 6.2 Dados

- **API:** `api.ts` ganha `searchLibrary(q, page)`, `getLibraryCopies(id)` e `getLibraryBibliography()`.
- **Queries:** `queries.ts` ganha `queryKeys.librarySearch(q)`, `libraryCopies(id)` e `libraryBibliography`, e os hooks:
  - `useLibrarySearch(q)`: `useInfiniteQuery`, com `enabled` só com `q.length >= 3`, a próxima página quando `hasMore` e `placeholderData` mantendo a lista anterior;
  - `useLibraryCopies(id)`: `staleTime` de 3 minutos;
  - `useLibraryBibliography()`: `staleTime` de 30 minutos.
- As chaves da biblioteca não entram em `DATA_KEYS`.
- **Debounce:** `useDebounced` sai de `MailTab.tsx` para `apps/web/src/lib/use-debounced.ts`, sem mudar o comportamento, e `MailTab` passa a importar dali. A busca usa 300 ms.

### 6.3 Página (`apps/web/src/routes/app/LibraryPage.tsx`)

O `<main>` tem o mesmo layout de `CoursesPage.tsx:101` e o atributo `data-library`. A página tem duas seções, nesta ordem.

**Seção "Bibliografia das cadeiras"** (`<section data-library-bibliography>`, com `h2`)

| Estado | O que aparece |
|---|---|
| Carregando | bloco `glass-surface animate-pulse` com `aria-busy="true"` |
| Erro | `role="alert"` com o texto da §6.5 e o botão "Tentar de novo" (`refetch`) |
| `courses` e `missing` vazios | "Nenhuma cadeira no semestre atual." |
| Com cadeiras | uma lista de `<details data-library-course="<code>">` por cadeira |

- O `<summary>` de cada cadeira mostra `<nome> · <n> livro(s)`.
- Os itens só montam com o `<details>` aberto, controlado por `onToggle`; a consulta de exemplares só começa ao abrir.
- Os itens vêm numa lista única, na ordem do Pergamum. O Pergamum público não separa bibliografia básica e complementar.
- Com `missing` não vazio, uma nota `data-library-missing` mostra "Sem bibliografia no Pergamum: <nomes separados por vírgula>."

**Seção "Buscar no acervo"** (`<section data-library-search>`, com `h2`)

- **Campo:** `input type="search"` com `data-library-search-input`, `aria-label="Buscar no acervo do Pergamum"`, `placeholder="Título, autor ou assunto"` e `text-[16px]`. Tem o mesmo visual de cápsula da busca de `MailTab.tsx:127-140`, nas duas larguras.
- **Menos de 3 caracteres:** "Digite pelo menos 3 letras." Nenhuma chamada.
- **Carregando a primeira página:** `aria-busy`.
- **Erro:** `role="alert"` com o texto da §6.5 e "Tentar de novo".
- **Sem resultado:** `data-library-empty` com `Nada encontrado no acervo para "<q>".`
- **Resultados:** lista `data-library-results` com a linha de cada título e, abaixo, `<total> resultado(s)`.
- **Mais páginas:** o botão "Mostrar mais" (`data-library-more`) aparece quando `hasMore` e carrega a próxima página no fim da lista.

### 6.4 Linha de título

A mesma linha serve aos dois usos, sempre com um `LibraryTitle` (`data-library-title="<id>"` e `data-kind`).

- **Título:** `font-medium`.
- **Meta:** autor · ano · `kindLabel`, em `--text-muted`, pulando o que for nulo.
- **Exemplares:** só quando `kind !== 'ebook'`. Um bloco `data-library-copies` usa `useLibraryCopies(id)` e mostra as linhas de `formatAlegrete` (§6.5).
  - O bloco começa com um ponto colorido `aria-hidden`: `--success` para `tone: 'available'`, `--warning` para `'loan'`, `--text-muted` para `'none'`. A cor nunca é o único sinal; o texto diz a situação.
  - Carregando: "Consultando exemplares…".
  - Erro: "Não consegui consultar os exemplares." com o botão "Tentar de novo".
- **E-book:** a etiqueta "E-book". Quando há `openUrl`, o link "Abrir no Pergamum" (`data-library-open`) e o texto "Nem todo e-book abre no Pergamum." em `--text-muted`.
- **Link do detalhe:** toda linha tem o link "Ver no Pergamum" (`data-library-detail`).
- **Links externos:** `href={safeHttpUrl(url)}`, `target="_blank"`, `rel="noopener noreferrer"`, ícone `ArrowUpRight` com `aria-hidden` e o texto `<span className="sr-only"> (abre em nova aba)</span>`.
- **Visual:** os tokens atuais (`glass-surface`, `--text`, `--text-muted`, `--border`, `--success`, `--warning`, `focus-ring`, `rounded-[14px]`). Nenhuma cor nova.

### 6.5 Textos (`apps/web/src/lib/library.ts`, funções puras)

**`formatAlegrete(c: LibraryCopies): { tone: 'available' | 'loan' | 'none'; lines: string[] }`**

Datas no formato `dd/mm/aaaa`, com o ano, para que um empréstimo atrasado de outro ano não pareça próximo.

- **`alegrete.total === 0`:**
  - `tone: 'none'`;
  - primeira linha: "Nenhum exemplar em Alegrete";
  - quando `otherCampuses` não é vazio, uma segunda linha: `Também em: <nome> (<total>), <nome> (<total>)`.
- **Senão, a primeira linha:**
  - `<available> de <total> disponível em Alegrete` quando `available === 1`;
  - `<available> de <total> disponíveis em Alegrete` nos outros casos, inclusive 0.
- **Segunda linha**, só quando alguma das partes existe, com as partes nesta ordem e unidas por ` · `:
  - `<n> só para consulta local`;
  - `<n> emprestado` (n = 1) ou `<n> emprestados`, seguido de ` (devolução prevista <dd/mm/aaaa>)` quando `nextDue` não é nulo;
  - `<n> indisponível` (n = 1) ou `<n> indisponíveis`.
- **Volumes:** com `volumes` não vazio, uma linha por volume, depois das anteriores: `<volume ou "Sem volume">: <available> de <total> disponível|disponíveis`.
- **`tone`:** `'available'` quando `available > 0`; senão `'loan'` quando `onLoan > 0`; senão `'none'`.

**`libraryErrorText(code)`**

| Código | Texto |
|---|---|
| `pergamum_unreachable` | "Não consegui falar com o Pergamum agora. Tente de novo em instantes." |
| `pergamum_unexpected` | "O Pergamum respondeu num formato que o app não reconhece." |
| outro | "Não consegui carregar. Tente de novo em instantes." |

## 7. Mock (`packages/mock-unipampa`)

- **Rotas:** ficam sob `/pergamum/api/...`, com dados de `src/pergamum-data.ts` (novo). Todo título, autor, editora e disciplina é fictício. Nenhuma resposta real do Pergamum entra no repositório.
- **Busca:** `GET /pergamum/api/v2/consulta/pesquisa_geral/:sid` filtra o catálogo por `termo_pesquisa` contido em `obra` ou `autor`, sem caixa e sem acento. Pagina por `page` e `perPage`. Sem resultado, responde 409 com a mensagem real da §1. Devolve os títulos na ordem do catálogo abaixo, sem reordenar.
- **Exemplares:** `GET /pergamum/api/acervo/:cod/exemplary-data` responde pela fixture; código desconhecido dá `404 {message: 'Not Found', statusCode: 404}`.
- **Bibliografia:** `GET /pergamum/api/v2/consulta/plano_ensino/:sid` exige `coluna_um=DISCIPLINA` e devolve os registros do catálogo ligados ao código em `termo_pesquisa`, sem caixa. `AL9001` tem `900002`, `900006` e `900003`; `AL9003` tem `900001` e `900005`. `AL9002`, `AL9999` (as outras turmas atuais de `fixtures/guri/classes.json`) e qualquer outro código respondem 409 com a mensagem real.
- **Catálogo**, 12 títulos, todos com `dados` no título, nesta ordem (a busca `dados` traz os 10 primeiros na página 1):

| `cod_acervo` | Título (`obra`) | Tipo | Exemplares |
|---|---|---|---|
| `900001` | Algoritmos e dados fictícios - 1. ed. / 2020 | `( Livros )` | 2 em Alegrete, os dois `Normal` + "Disponível no acervo" |
| `900002` | Banco de dados de teste - 3. ed. / 2019 | `( Livros )` | 3 em Alegrete: um disponível, um `Consulta local`, um `Emprestado` com `data_dev_prevista_web` `14/12/2026 00:00:00` |
| `900003` | Cálculo com dados simulados [recurso eletrônico] - 1. ed. / 2021 | `( Ebooks )` | `copies: []` |
| `900004` | Dados em CD de exemplo / 2015 | `( CD-ROM )` | 1 em Alegrete, disponível |
| `900005` | Estruturas de dados imaginárias - 2. ed. / 2018 | `( Livros )` | Alegrete: `V. 1` com 2 disponíveis e `V. 2` com 1 emprestado |
| `900006` | Mineração de dados inventada - 1. ed. / 2017 | `( Livros )` | só Bagé, 2 exemplares |
| `900007` | Modelagem de dados fictícia - 1. ed. / 2016 | `( Livros )` | 1 em Alegrete, `Em processamento técnico` |
| `900008` a `900012` | Dados de preenchimento 1 a 5 / 2010 | `( Livros )` | 1 em Alegrete, disponível |

  Autores fictícios (`AUTOR TESTE`). Os grupos de exemplares usam `descLibrary` com espaços no fim, como o real.
- **Cenário `pergamum-down`** (kebab-case, como os outros de `scenarios.ts`): toda rota `/pergamum/*` responde 503. Entra em `SCENARIOS`, e os contadores novos entram em `MockState` e `createState`.
- **Cenário `pergamum-slow`:** a rota de bibliografia responde depois de 500 ms, para o teste de limpeza com chamada em andamento.
- **Registro:** o estado do mock ganha `pergamumRequests: { method: string; path: string; query: Record<string, string>; headers: Record<string, string> }[]`, uma entrada por requisição recebida em `/pergamum/*`, com os nomes de header em minúsculas. `__state` o expõe e `__reset` o esvazia. Os testes de core e servidor leem `mock.state.pergamumRequests` (o `startMock` já devolve `state`); o E2E lê `GET /__state`, como `chat.spec.ts:8`. O `sid` de cada consulta é o último segmento de `path`.

**E2E e testes do servidor:** `global-setup.ts` ganha `PERGAMUM_BASE_URL: ${MOCK_URL}/pergamum/`. Os testes do servidor montam a `Config` com `pergamumBaseUrl: ${mock.url}/pergamum/`. Nenhum teste usa o padrão real.

## 8. Testes

Cada item precisa de um teste que afirme exatamente aquilo.

**Core, `pergamum/client.test.ts` (contra o mock na porta 0):**

1. A busca mapeia os campos, manda `lang: 1` e o user-agent recebido, e usa um `sid` diferente em duas chamadas seguidas.
2. A busca com 409 devolve `{ total: 0, records: [] }`.
3. `copies` de um código desconhecido devolve `null`.
4. `courseBibliography('AL9001')` mapeia os 3 registros; `AL9002` (409) devolve `[]`; a consulta usa `coluna_um=DISCIPLINA` e um `sid` novo.
5. Nenhuma requisição do cliente leva o header `authorization`.
6. Um 302 em qualquer chamada vira `HttpTransportError('unexpected_redirect')` (`HttpClient` falso que confere `redirect: 'error'`).
7. No cenário `pergamum-down`, a busca vira `PergamumStatusError(503)`.
8. Uma resposta HTML com status 403 vira `PergamumStatusError(403)`. Uma 409 com outro corpo vira `PergamumStatusError(409)`. JSON sem `cod_acervo` vira `ParseError('pergamum_search')`. Os três usam um `HttpClient` falso.

**Core, `pergamum/library.test.ts`:**

1. `toLibraryTitle`: os três `kind`, `kindLabel` sem parênteses, `year` inválido vira `null`, `openUrl` só no e-book.
2. `summarizeCopies`:
   - as contagens de cada situação;
   - `nextDue` é a menor data;
   - `Alegrete` com espaços e caixa diferente é reconhecido;
   - `existe_disponibilidade: 'S'` em emprestado continua `onLoan`;
   - uma situação desconhecida conta como `unavailable`;
   - `volumes` só aparece com 2 ou mais valores;
   - `otherCampuses` vem em ordem alfabética, sem Alegrete.

**Servidor, `routes/library-routes.test.ts` (contra o mock):**

1. Validação da busca: `q` com 2 caracteres, `page=0`, `page=51` e parâmetro extra dão `400 invalid_query`, com `pergamumRequests` inalterado.
2. A busca devolve o formato da §4.3, com `hasMore` verdadeiro na página 1 de `dados` e falso na página 2. Um termo sem resultado (409 do mock) devolve 200 com `total: 0`.
3. A mesma busca repetida não gera requisição nova ao mock (`pergamumRequests` igual). Duas buscas iguais em paralelo geram uma requisição só.
4. Exemplares: `:id` não numérico dá 400; código desconhecido dá `404 not_found`; o livro misto devolve as contagens certas.
5. Bibliografia: com as turmas do mock, devolve `AL9001` e `AL9003` em `courses`, com `items` no formato `LibraryTitle`, e exatamente `AL9002` e `AL9999` em `missing`, em ordem alfabética do nome. Sem turma atual, devolve listas vazias com `pergamumRequests` inalterado.
6. A bibliografia repetida não gera requisição nova; uma turma nova no semestre gera só a requisição da disciplina nova.
7. No cenário `pergamum-down`, as três rotas dão `502 pergamum_unreachable`. O log capturado tem `event: 'library_failed'` e não contém o texto buscado nem o código da disciplina.
8. Depois de "Sair e apagar dados", a bibliografia não usa o cache. Com `pergamum-slow`, uma bibliografia das 3 turmas iniciada antes da limpeza termina sem gravar nenhuma chave `course:*`, e a resposta dela tem listas vazias.
9. A resposta sem turma atual não usa cache: depois do sync das turmas, o pedido seguinte já traz as cadeiras.

**Config, `config.test.ts`:** o padrão de `pergamumBaseUrl` e a barra final garantida.

**Servidor, `apps/server/src/library.test.ts` (o `LibraryService` com um `PergamumClient` falso):** validade de cada tipo de chave; a entrada mais antiga sai na 301ª; erro não entra no cache; duas chamadas iguais em paralelo compartilham a promessa; `forget()` esvazia o cache e chama `clearCookies`; resultado de geração antiga não grava; `bibliography(codes)` para no meio quando a geração muda.

**Web, `apps/web/src/lib/library.test.ts`:**

- `formatAlegrete`: total 0 com e sem outros campi; singular e plural de "disponível", "emprestado" e "indisponível"; a data de devolução em `dd/mm/aaaa`; a linha de volumes; os três `tone`.
- `libraryErrorText`: os três casos.

**E2E, `apps/web/e2e/library.spec.ts`:**

1. No desktop (1440×900), o trilho tem `[data-rail-item="/app/biblioteca"]`, que abre a página.
2. No mobile (390×844), a folha "Mais" tem `[data-more-item="biblioteca"]`, que abre a página. A barra inferior continua com os 5 rótulos.
3. A bibliografia mostra `AL9001` e `AL9003`, e a nota de `missing` cita os nomes de `AL9002` e `AL9999`. Abrir `AL9001` mostra as linhas com o texto de exemplares.
4. A busca `dados` mostra 10 resultados e "Mostrar mais". O clique leva a 12, e o botão some.
5. Na página 1 de `dados`, o livro misto (`900002`) mostra `1 de 3 disponível em Alegrete` e `1 emprestado (devolução prevista 14/12/2026)`. O livro sem Alegrete mostra `Nenhum exemplar em Alegrete` e `Também em: Bagé (2)`. O e-book tem `[data-library-open]` com `href` terminando em `/pergamum/acesso-restrito/<cod>` e `target="_blank"`.
6. Com o cenário `pergamum-down`, a busca por um termo usado só neste teste (o cache do servidor não é limpo por `__reset`) mostra o `role="alert"` com o texto de `pergamum_unreachable`.
7. `axe({ include: '[data-library]' })`, com contraste, nos temas claro e escuro.
8. Os snaps `library-desktop` e `library-mobile` em `docs/phase-reports/fase-l1/`.

**Testes existentes que mudam:**

- `apps/web/e2e/smoke.spec.ts:26-27`: a regex passa a aceitar `fase-(?:\d+|[a-z]+\d+)`, para a fase `l1`.
- `apps/web/e2e/shell.spec.ts:24` e `:87`: a lista exata do trilho e da gaveta ganha 'Biblioteca' depois de 'Anotações'. A regra de Configurações caber em 900 px (`:55-75`) precisa continuar verde com o 10º item, sem mudar a regra.

## 9. Riscos

- **Firewall do Pergamum:** pode passar a bloquear o user-agent do app. Isso aparece como `pergamum_unreachable`; a L1.O confirma o estado atual.
- **API interna sem contrato:** a API da SPA pode mudar sem aviso. A validação da §2 transforma a mudança em `pergamum_unexpected`, sem quebrar a página.
- **Códigos das disciplinas:** em 2026-12-07, os 4 códigos atuais do aprovador no GURI existiam no Pergamum com o mesmo código, e a consulta pública devolveu de 6 a 9 títulos por disciplina. Uma disciplina nova sem plano no Pergamum cai em `missing`.
- **IP da VPS:** a produção roda numa VM Azure, com IP de datacenter, e o cliente do Pergamum vai direto, sem o proxy do Moodle. Em 2026-12-07, a busca, os exemplares e a bibliografia responderam 200 a partir da VPS com o user-agent do app; o firewall pode mudar. A L1.O confere de novo depois do deploy. Proxy fica fora desta change.
- **Lentidão percebida e fila:** o throttle serializa todas as chamadas ao Pergamum. Uma página de 10 resultados gera até 11 requisições e leva alguns segundos para preencher os exemplares, linha a linha. Trocar de busca não cancela as consultas de exemplares já enfileiradas da busca anterior, e a busca nova espera atrás delas. O cache de 3 minutos e a página de 10 limitam o custo. Cancelamento fica fora desta change.
