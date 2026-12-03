# Design: add-academic-record

As regras de `openspec/changes/build-faculdoug-app/design.md` continuam valendo, sobretudo:

- §6.10, codificação ISO-8859-1 do GURI;
- §7.2, sessão e throttle;
- §10, testes;
- §14, gates;
- §16, `error_code='parse_<página>'`.

## 1. Context

Sondagem só de leitura feita em 02/12/2026, com a conta real:

- **Página Relatórios.** `GET /pta/relatorios/listar/` lista os cartões "Histórico Escolar" (`geraRelatorio(4)`) e "Integralização" (`geraRelatorio(5)`, com as caixas `chkIntegral[]` 1, 2 e 3 marcadas por padrão).
- **Geração.** `geraRelatorio(n)` faz `POST pta/relatorios/geraRelatorio` com o formulário `#frmOne` (multipart: `hdnRelatorio=n` e as caixas marcadas). A resposta é um JSON em ISO-8859-1: `{"ocorrencia":"Redirecionando","redirect":"https://guri.unipampa.edu.br/pta/relatorios/visualizaRelatorio/<n>/<matrícula>/123"}`.
- **Leitura.** `GET` no `redirect` devolve o relatório em HTML ISO-8859-1, dentro do layout normal do portal. Os campos de cabeçalho (nome, CPF, RG) vêm em `input[readonly]`, que o parser ignora.
- **Efeito.** Gerar o relatório não muda nada no GURI. O POST só monta a página.

## 2. Decisões

1. **Fontes.** A Integralização é a fonte da situação atual de cada componente e dos totais. O Histórico Escolar é a fonte das tentativas, com situação detalhada e média.
2. **Retrato.** Cada relatório substitui o seu retrato numa transação própria. Se um relatório falha, o retrato anterior dele fica e o outro segue.
3. **Situação derivada no core** (§6). Front e API não reinterpretam texto do GURI.
4. **Grade.** O vínculo entre cadeira e componente usa o código do GURI, com uma tabela fixa em `curriculo-engenharia-de-software.ts` (§8.1).
5. **Privacidade.** A URL do `redirect` tem a matrícula, então nunca vai para log nem para erro. Docentes, tipo de CH e campos de cabeçalho não são lidos.
6. **Segurança do redirect.** O `redirect` só é seguido se começar com `<guriBaseUrl>pta/relatorios/visualizaRelatorio/`. Qualquer outro valor vira `ParseError`.

## 3. Estrutura (arquivos novos e tocados)

```
packages/core/src/guri/parsers/integralizacao.ts      novo
packages/core/src/guri/parsers/historico.ts           novo
packages/core/src/guri/parsers/hours.ts               correção (§9)
packages/core/src/guri/reports.ts                     novo: fetchGuriReport(guri, n)
packages/core/src/guri/client.ts                      postForm e pageAt (§4.1)
packages/core/src/guri/types.ts                       tipos novos
packages/core/src/db/migrations.ts                    M9
packages/core/src/db/repositories/academic.ts         novo
packages/core/src/domain/academic-status.ts           novo (§6)
packages/core/src/queries/academic.ts                 novo
packages/core/src/sync/guri-sync.ts                   passo 5b
packages/core/src/api-types.ts                        AcademicRecordResponse
packages/mock-unipampa/fixtures/guri/aproveitamento.html   layout real (§9)
packages/mock-unipampa/fixtures/guri/integralizacao.html   novo, fictício
packages/mock-unipampa/fixtures/guri/historico.html        novo, fictício
packages/mock-unipampa/src/guri-data.ts, server.ts, scenarios.ts
apps/server/src/routes/academic.ts                    novo, registrado no app
apps/web/src/lib/api.ts                               getAcademic()
apps/web/src/routes/app/grade/curriculo-engenharia-de-software.ts   campo code
apps/web/src/routes/app/grade/GradePage.tsx           situação e inspetor
apps/web/src/routes/app/HoursPage.tsx                 quadros novos
```

## 4. Leitura dos relatórios

### 4.1 `fetchGuriReport(guri, n: 4 | 5)`

`GuriClient` (`client.ts`) ganha dois métodos públicos, com a mesma regra de `page()`: se `isGuriSessionExpired` vale para a resposta, faz re-login uma vez e repete uma vez; se expirar de novo, lança `SessionExpired`; sem credencial, lança `SessionExpired`.

- `postForm(path: string, form: () => FormData): Promise<GuriPage>` faz `POST <base><path>` com o cabeçalho `X-Requested-With: XMLHttpRequest`. O corpo é recriado pela fábrica `form` a cada tentativa.
- `pageAt(url: string): Promise<GuriPage>` faz `GET` na URL absoluta. Ela só é chamada com URL já validada pelo prefixo de §2.6.

O fluxo de `fetchGuriReport` é:

1. Monta o `FormData` com `hdnRelatorio=String(n)`. Para `n=5`, acrescenta `chkIntegral[]` = `1`, `2` e `3`, nessa ordem.
2. Chama `guri.postForm('pta/relatorios/geraRelatorio', form)`.
3. Faz `JSON.parse` do `html` da resposta, dentro de `try`. Os casos abaixo viram `ParseError(n === 5 ? 'integralizacao' : 'historico')`:
   - `JSON.parse` falha;
   - não há `redirect` string;
   - o prefixo é diferente do de §2.6.
4. Chama `guri.pageAt(redirect)`.
5. Devolve o `html`.

Não precisa visitar `relatorios/listar/` antes: a sessão do login basta. O throttle de 400 ms do `GuriClient` vale para as quatro requisições.

### 4.2 Integralização (`parseIntegralizacao(html)`)

Sem `table#data_table2`: `ParseError('integralizacao')`.

**Componentes.** Percorre os `tr` de `table#data_table2 > tbody`, em ordem:

- **Linha de seção.** É o `tr` cujo primeiro `td` tem `colspan="7"`. O texto do `td` passa por `normalizeName` e vira o `kind` da seção atual:

  | Prefixo normalizado | `kind` |
  |---|---|
  | `componentes curriculares complementares` | `cccg` |
  | `demais componentes curriculares obrigatorios` | `obrigatoria` |
  | `estagio obrigatorio` | `estagio` |
  | `trabalho de conclusao` | `tcc` |
  | `unipampa cidada` | `acee` |
  | outro | `outro` |

- **Linha de componente.** É o `tr` com 7 `td` sem `colspan`. Colunas: código, nome, CH (`"60.00"` vira 60), créditos (ignorado), situação (texto com `trim`), período/ano (texto com `trim`; `"Não Consta"` vira `null`) e período ideal (inteiro, ou `null` se vazio).
- **Antes da primeira seção.** Linha de componente que aparece antes de qualquer seção também é `ParseError`.

**Totais.** Percorre os `tr` de todos os `table#data_table_estrutura > tbody` (são dois, com o mesmo id). Cada linha tem rótulo, exigida e vencida:

- o rótulo perde `&nbsp;` e espaços nas pontas;
- linha com exigida vazia é cabeçalho de grupo e é ignorada;
- o rótulo normalizado define a `key`:

  | Prefixo normalizado | `key` |
  |---|---|
  | `atividades complementares de graduacao` | `acg` |
  | `unipampa cidada` | `acee` |
  | `componentes curriculares complementares` | `cccg` |
  | `demais componentes curriculares obrigatorios` | `obrigatorias` |
  | `trabalho de conclusao` | `tcc` |
  | `estagio obrigatorio` | `estagio` |
  | `atividades curriculares de extensao vinculadas` | `acev` |
  | outro | `null`, guardado com o rótulo |

Sem nenhum componente ou sem nenhum total: `ParseError('integralizacao')`.

### 4.3 Histórico Escolar (`parseHistorico(html)`)

As tabelas do Histórico não são fechadas direito. O parser não depende de aninhamento: percorre `$('tr')` na ordem do documento.

- Um `tr` cujos dois primeiros `td` têm texto `Código` e `Atividade` abre uma tentativa. O próximo `tr` com pelo menos 3 `td` dá código, nome e situação.
- O primeiro `tr` seguinte cujo primeiro `td` tem texto `Período` anuncia os dados. O próximo `tr` com 4 `td` dá período, créditos, CH (`"60,00"` vira 60) e média (`"3.40"` vira 3.4; `"-"` ou vazio vira `null`).
- Linhas "Tipo CH", "Docente (Titulação)" e as de seção são ignoradas.
- Tentativa sem a linha de período é descartada.

**Período.** `^(\d{4})/([12])$` vira `{year, period}`. Qualquer outro valor, como `2026/P`, vira `{year: <4 primeiros dígitos>, period: 0}`, que é período especial.

Sem nenhuma tentativa e sem o texto `Histórico Escolar` na página: `ParseError('historico')`. Com o título e sem tentativas, a lista fica vazia (aluno calouro).

## 5. Banco: M9

```sql
CREATE TABLE academic_components (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('cccg','obrigatoria','estagio','tcc','acee','outro')),
  ch INTEGER NOT NULL,
  situation TEXT NOT NULL,
  term_label TEXT,
  ideal_sem INTEGER,
  position INTEGER NOT NULL
);
CREATE TABLE academic_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  situation TEXT NOT NULL,
  term_year INTEGER NOT NULL,
  term_period INTEGER NOT NULL,
  credits INTEGER,
  ch INTEGER NOT NULL,
  grade REAL,
  position INTEGER NOT NULL
);
CREATE TABLE academic_totals (
  position INTEGER PRIMARY KEY,
  key TEXT,
  label TEXT NOT NULL,
  required INTEGER NOT NULL,
  completed INTEGER NOT NULL
);
```

Se o mesmo código aparecer duas vezes na Integralização, vale a primeira ocorrência e as seguintes são ignoradas. A gravação usa `INSERT OR IGNORE`, na ordem do relatório.

Chaves novas em `meta`: `academic_components_synced_at` e `academic_attempts_synced_at`, em segundos.

`DELETE /api/session` já apaga o banco inteiro, então nada muda ali.

## 6. Situação derivada (`academic-status.ts`)

`componentStatus(component, attempts)` devolve `concluida | cursando | reprovada | nao_cursada`:

1. Se `situation` normalizada é `vencido` ou começa com `aprovado`, devolve `concluida`.
2. Se é `matricula`, devolve `cursando`.
3. Senão, pega a tentativa mais recente do código, ordenando por `term_year` e depois `term_period`, com o período especial `0` entre o 1 e o 2 do mesmo ano (ordem 1, 0, 2) e empate desfeito por `position`. Se a situação dela começa com `reprovado`, devolve `reprovada`.
4. Nos demais casos, devolve `nao_cursada`.

O passo 2 faz a cadeira reprovada que está sendo refeita aparecer como "Cursando", não como reprovada.

`courseSemester(attempt, attempts)` dá o semestre do curso em que a tentativa foi feita:

- o ingresso é o menor `(year, period)` entre as tentativas com `period` 1 ou 2;
- `n = (year − anoIngresso) × 2 + (period − períodoIngresso) + 1`;
- período especial, ou nenhuma tentativa regular: `null`.

## 7. API: `GET /api/academic`

```ts
interface AcademicAttempt {
  termYear: number;
  termPeriod: number;            // 0 = especial
  termLabel: string;             // `${termYear}/${termPeriod}` ("2024/1"); período especial: `Período especial ${termYear}`
  courseSemester: number | null;
  situation: string;             // texto do GURI
  grade: number | null;
  ch: number;
}
interface AcademicComponent {
  code: string;
  name: string;
  kind: 'cccg' | 'obrigatoria' | 'estagio' | 'tcc' | 'acee' | 'outro';
  ch: number;
  situation: string;             // texto da Integralização
  status: 'concluida' | 'cursando' | 'reprovada' | 'nao_cursada';
  termLabel: string | null;      // "2. Semestre/2026", "Período Letivo Especial - Inverno/2026"
  idealSem: number | null;
  attempts: AcademicAttempt[];   // do código, da mais antiga para a mais nova
}
interface AcademicTotal {
  key: 'acg' | 'acee' | 'cccg' | 'obrigatorias' | 'tcc' | 'estagio' | 'acev' | null;
  label: string;
  required: number;
  completed: number;
}
interface AcademicRecordResponse {
  syncedAt: number | null;       // menor dos dois carimbos de meta; null se falta algum
  components: AcademicComponent[];   // na ordem do relatório
  totals: AcademicTotal[];
}
```

- **Tentativa sem componente.** Fica de fora de `components`. Exemplo: a tentativa de uma CCCG que não aparece na Integralização.
- **Antes da primeira sincronização.** A rota devolve 200 `{syncedAt:null, components:[], totals:[]}`.
- **Proteção.** A rota segue as mesmas regras das outras rotas `/api/*`.

## 8. Front

### 8.1 Grade

**Códigos.** `CurriculumCourse` ganha `code?: string`. As caixas `cccg5` a `cccg8` ficam sem código.

| id | code | id | code | id | code |
|---|---|---|---|---|---|
| lm | AL0324 | md | AL0325 | ap | AL0323 |
| rp1 | AL0326 | bd | AL0327 | poo | AL0330 |
| rp2 | AL0331 | ihc | AL0329 | cs | AL0328 |
| aoc | AL0333 | ed | AL0334 | lf | AL0336 |
| aps | AL0332 | rp3 | AL0337 | ic | AL0335 |
| pe | AL0022 | apa | AL0338 | so | AL0341 |
| pqs | AL0340 | rp4 | AL0343 | vv | AL0342 |
| rc | AL0344 | ma | AL0345 | rp5 | AL0346 |
| ae | AL0104 | mpa | AL0339 | rp6 | AL0347 |
| ee | AL0125 | el | AL0348 | tcc1 | AL0350 |
| tc | AL0349 | tcc2 | AL0351 | eo | AL0352 |

**Dados.** A Grade busca `GET /api/academic` com React Query. Enquanto carrega, ou se a rota falhar, ela funciona exatamente como hoje, sem marca de situação.

**Situação na caixa da cadeira.** Vem do componente de mesmo `code` e entra como `data-status="<status>"`:

- `reprovada`: borda e fundo em `--danger`/`--danger-soft`, com o selo "Reprovada";
- `concluida`: cor da área, como hoje, com um ícone `Check` (lucide) e `aria-label` "Concluída";
- `cursando`: cor da área com o selo "Cursando";
- `nao_cursada` ou sem componente: como hoje.

**Simulador.** Seleção, pré-requisitos, filtros e linhas não mudam. A situação é independente da seleção.

**Legenda.** Ganha "Concluída", "Cursando" e "Reprovada" quando há dados.

**Inspetor** (`#inspector-active`). Ganha o bloco `data-academic`, abaixo do semestre:

- pílula da situação ("Concluída", "Cursando", "Reprovada", "Não cursada");
- lista das tentativas (`data-academic-attempt`), uma linha cada: `termLabel` · situação do GURI · "Média 3,40" (com vírgula) ou "Sem média";
- sem tentativas: "Nenhuma tentativa no histórico.";
- sem dados de `/api/academic`: "Sincronize o GURI para ver a situação desta cadeira.";
- caixas CCCG: o bloco não aparece.

Esses elementos ficam fora do `.html` da Grade e vão listados no relatório da etapa.

### 8.2 Horas

Quatro blocos novos acima do conteúdo atual. Grupos, metas, solicitações e "Lançar horas no GURI" continuam abaixo, sem mudança.

1. **"Pra se formar"** (`data-graduation`):
   - uma linha por total, nesta ordem: `acg` ("Atividades complementares (ACG)"), `acee` ("Extensão – Unipampa Cidadã (ACEE)"), `cccg` ("Cadeiras complementares (CCCG)"), `obrigatorias` ("Cadeiras obrigatórias"), `tcc` ("TCC"), `estagio` ("Estágio obrigatório");
   - cada linha (`data-graduation-row="<key>"`) mostra "{completed} / {required} h", a barra `min(100, round(completed/required×100))`% e "Faltam {max(0, required − completed)} h", ou "Concluído" quando não falta nada;
   - abaixo vem `acev` como sub-linha: "Extensão nas cadeiras obrigatórias (ACEV): {completed} / {required} h";
   - total no topo (`data-graduation-total`): a soma de exigida e vencida das seis linhas, "Faltam {n} h para se formar";
   - totais com `key` nula não aparecem;
   - sem totais: "Sincronize o GURI para ver o que falta para se formar."
2. **"Cadeiras complementares (CCCG)"** (`data-cccg-list`):
   - uma linha por componente `kind='cccg'` (`data-cccg="<code>"`), com nome, código, "{ch} h", pílula da situação ("Cursando", "Aprovada" para `concluida`, "Reprovada", "Não cursada") e o período;
   - o período é "{n}º semestre · {termYear}/{termPeriod}" pela tentativa mais recente, ou `termLabel` da Integralização quando `courseSemester` é `null`;
   - média com vírgula, quando houver;
   - ordem: em curso primeiro, depois as demais, da mais recente para a mais antiga pela tentativa mais recente, com a ordenação de §6 invertida; sem tentativa, vai para o fim na ordem do relatório;
   - vazio: "Nenhuma CCCG cursada ainda. Elas aparecem aqui quando a matrícula entra no GURI."
3. **"ACG por grupo"** (`data-acg-groups`). Usa uma constante do cliente, com os mínimos do PPC:

   | Grupo | Mínimo | Palavras-chave no nome normalizado do grupo do aproveitamento |
   |---|---|---|
   | I – Ensino | 36 h | `ensino` |
   | II – Pesquisa | 36 h | `pesquisa` |
   | III – Extensão | 0 h ("não obrigatório: a Unipampa Cidadã já cobre") | `extensao`, desde que não comece com `acee` |
   | IV – Culturais, sociais e de gestão | 36 h | `cultur`, `social` ou `gestao` |

   - grupos que começam com `acee` ficam fora;
   - grupo que não casa entra em "Outros grupos";
   - cada linha mostra "{aprovadas} / {mínimo} h", ou só as aprovadas quando o mínimo é 0;
   - nota: "Mínimo de 36 h nos grupos I, II e IV. O resto, até 360 h, vale de qualquer grupo. Horas da Unipampa Cidadã não contam como ACG."
4. **"Como pedir ACG"** (`data-acg-howto`). Bloco recolhível, fechado por padrão, com quatro passos:
   1. Guarde o certificado ou comprovante com a carga horária.
   2. Preencha o Formulário de Solicitação de ACG do curso.
   3. Entregue na Secretaria Acadêmica dentro do prazo do calendário acadêmico.
   4. O coordenador de ACG avalia, e as horas aparecem aqui depois da próxima sincronização.

Todos os blocos usam os tokens e componentes atuais da tela.

## 9. Correção do aproveitamento

**Parser.** Em `hours.ts`:

- em `tableRows`, as linhas consideradas são as que têm `td` filho e **nenhum** `table` descendente. Isso elimina a linha `tr.content-row`;
- as solicitações passam a vir de **todas** as tabelas cujo `th` próprio tem o texto "Código", concatenadas na ordem do documento. No layout real há uma tabela por grupo, e hoje só a primeira é lida.

**Mock.** O fixture `aproveitamento.html` passa a seguir o layout real, com dados fictícios:

- `table#data_table_grupos`;
- para cada grupo, uma linha com o botão "Solicitações", seguida de `<tr class="content-row" style="display:none;"><td colspan="5"><table>…</table></td></tr>` com as solicitações daquele grupo;
- os grupos e as solicitações do mock, em ordem:

  | Grupo | Solicitada | Aprovada | Período | Solicitações (código · título · CH · status · aprovada) |
  |---|---|---|---|---|
  | ACEE - Unipampa Cidadã | 60h | 60h | 2026/1 | 90001 · Unipampa Cidadã · 60 h · Deferido · 60 h |
  | ACG - Grupo I - Atividades de Ensino | 30h | 20h | 2026/1 | 90002 · Curso online de Git · 20 h · Deferido · 20 h; 90003 · Oficina de testes · 10 h · Em análise · — |
  | ACG - Grupo II - Atividades de Pesquisa | 0h | 0h | 2026/2 | 90004 · Grupo de estudos fictício · 8 h · Indeferido · 0 h |

  Em `guri-data.ts`, cada grupo passa a carregar as próprias solicitações (`requests` dentro do grupo, no lugar da lista plana). O template gera a linha do grupo e a `content-row` dele. Os nomes dos grupos de ACG são suposição do mock, porque o nome real é desconhecido (§14). A soma das aprovadas de ACG (20 h) bate com o total `acg` 360/20 da Integralização do mock.

**Correção automática.** O grupo falso já gravado some na próxima sincronização, porque `replaceHours` substitui o retrato.

## 10. Sync (passo 5b de `guri-sync.ts`, logo depois das horas)

```ts
try {
  const integ = parseIntegralizacao(await report(5));
  await db.transaction((tx) => replaceAcademicComponents(tx, integ, now));
} catch (err) { partial(err); }
try {
  const hist = parseHistorico(await report(4));
  await db.transaction((tx) => replaceAcademicAttempts(tx, hist, now));
} catch (err) { partial(err); }
```

- `report(n)` chama `check()` antes e depois, como `page()`.
- `partial` mantém a regra atual: `ParseError` vira `parse_integralizacao` ou `parse_historico`, e os outros erros sobem.
- **Custo.** Duas requisições a mais por relatório, a cada sincronização do GURI. Relatório lento cai no timeout normal do `GuriClient`.

## 11. Mock

Fixtures fictícios no layout real, com aluno, matrícula e docentes inventados:

**Integralização:**
- CCCG `AL9001` "TÓPICOS FICTÍCIOS DE COMPUTAÇÃO", em "Matrícula", 2. Semestre/2026;
- CCCG `AL9002` "OFICINA FICTÍCIA (EAD)", "Vencido", Período Letivo Especial - Inverno/2026;
- obrigatórias com os códigos de §8.1, na ordem do currículo:
  - concluídas: AL0323 (ap), AL0326 (rp1), AL0327 (bd), AL0330 (poo);
  - em curso: AL0324 (lm), refeita em 2026/2;
  - reprovadas: AL0325 (md, "Reprovado por Frequência") e AL0336 (lf, "Reprovado com nota");
  - as demais obrigatórias em "Não Vencido" / "Não Consta";
- estágio (AL0352) e TCC (AL0350, AL0351) em "Não Vencido" / "Não Consta";
- Unipampa Cidadã (`UNICI`) em "Vencido", 60 h, 1. Semestre/2026;
- a CH das obrigatórias concluídas soma 360: AL0323 com 120, AL0326 com 120, AL0327 com 60 e AL0330 com 60;
- totais: ACG 360/20, ACEE 60/60, CCCG 480/60, obrigatórias 1920/360, TCC 240/0, estágio 240/0, ACEV 300/75.

**Histórico:**
- tentativas coerentes com a Integralização, ingresso em 2024/1;
- AL0324 reprovada em 2024/1 com média 3.40 e em "Matrícula" em 2026/2;
- AL0325 "Reprovado por Frequência" em 2024/1 com média 0.00;
- AL0336 "Reprovado com nota" em 2025/1 com média 4.10;
- AL9002 em `2026/P` com média 9.00;
- AL9001 em "Matrícula" em 2026/2 com média "-".

**Rotas do mock:**
- `POST /guri/pta/relatorios/geraRelatorio` lê `hdnRelatorio` do multipart e responde o JSON de §1, em ISO-8859-1, com `redirect` para `<base>pta/relatorios/visualizaRelatorio/<n>/0000000000/123`. Aqui `<base>` é o `guriBase(c)` da própria requisição. Ele coincide com o `baseUrl` do cliente, porque o `Host` é o que o cliente usou;
- `GET /guri/pta/relatorios/visualizaRelatorio/:n/:m/:x` serve o fixture em ISO-8859-1;
- as duas rotas exigem a sessão do mock, como as outras rotas `/guri/pta/*`.

**Cenários:**
- `guri-report-broken`: a Integralização vem sem `#data_table2`;
- `guri-report-bad-redirect`: o `redirect` aponta para outro host.

`__reset` zera os dois.

## 12. Testes e verificação

- **Parsers:** `integralizacao.test.ts` e `historico.test.ts` sobre os fixtures do mock. Cobrem seções, `kind`, totais e `key`, "Não Consta", período especial, média `-`, linhas ignoradas e `ParseError`.
- **Aproveitamento:** `parsers.test.ts` usa o fixture novo de aproveitamento e confere que:
  - entram exatamente os 3 grupos de §9, sem o texto da tabela de solicitações;
  - entram as 4 solicitações dos 3 grupos, na ordem do documento.
- **Leitura dos relatórios:** `reports.test.ts`, contra o mock:
  - o multipart tem `hdnRelatorio`, e `chkIntegral[]` só no relatório 5;
  - sessão expirada no POST e no GET faz re-login uma vez e repete;
  - resposta do POST que não é JSON vira `ParseError`;
  - redirect fora do prefixo vira `ParseError`, sem GET.
- **Situação e semestre:** `academic-status.test.ts` cobre:
  - `Vencido` dá `concluida`;
  - `Matrícula` com reprovação anterior dá `cursando`;
  - `Não Vencido` com última tentativa reprovada dá `reprovada`;
  - `Não Vencido` sem tentativa dá `nao_cursada`;
  - ordem com período especial;
  - `courseSemester` 2024/1 → 1, 2026/2 → 6 e especial → `null`.
- **Sync:** `guri-sync.test.ts` cobre:
  - retrato gravado;
  - `guri-report-broken` dá `parse_integralizacao` e mantém componentes e totais anteriores, com o Histórico ainda gravado;
  - `guri-report-bad-redirect` dá `ParseError` sem GET para fora;
  - nenhum log contém `visualizaRelatorio`.
- **Rota:** `academic-routes.test.ts` cobre a resposta vazia antes do sync e o formato depois do sync, com `status` e `courseSemester` do mock.
- **E2E na Grade:** `academic.spec.ts`:
  - `md` e `lf` com `data-status="reprovada"`, `lm` com `cursando` e `ap` com `concluida`;
  - clicar em `md` mostra "Reprovado por Frequência" e "Média 0,00";
  - axe sem `serious`/`critical`;
  - com `/api/academic` respondendo 500 (interceptado no teste), a Grade abre sem `data-status` e a seleção funciona;
  - screenshots dos dois temas.
- **E2E nas Horas:**
  - "Pra se formar" com as seis linhas e "Faltam" corretos;
  - a lista CCCG com AL9001 "Cursando" no "6º semestre · 2026/2" e AL9002 com "Período Letivo Especial - Inverno/2026";
  - "ACG por grupo": "I – Ensino" com "20 / 36 h", "II – Pesquisa" com "0 / 36 h" e nenhum grupo ACEE na lista;
  - "Como pedir ACG" fechado por padrão, abrindo os quatro passos;
  - total "Faltam" coerente com os totais do mock;
  - ordem da lista CCCG: AL9001 (em curso) antes de AL9002;
  - nenhum card de grupo cujo nome contenha "Código";
  - screenshots dos dois temas.

## 13. Segurança e privacidade

- Nenhum dado real no repositório: fixtures, nomes, matrícula e médias do mock são inventados.
- A URL de relatório, que tem a matrícula, não vai para log.
- O `redirect` é validado (§2.6).
- Docentes não são lidos.

## 14. Riscos

| Risco | Mitigação |
|---|---|
| O GURI mudar o layout dos relatórios | `ParseError` próprio de cada relatório, sem derrubar o resto do sync; o retrato anterior fica |
| Situações não vistas na sondagem, como "Trancado", "Cancelado" ou "Aproveitamento" | O texto bruto vai para a tela; a situação derivada cai nas regras de §6 (aproveitado vira `concluida` só se a Integralização disser "Vencido") |
| Nome real dos grupos de ACG | Palavras-chave e "Outros grupos"; ajuste por emenda quando a primeira ACG entrar |
| Relatório lento | Timeout normal do cliente e erro parcial |

## 15. Emenda R1.10 (auditoria de 03/12/2026)

Dois arquivos fora de §3 passam a fazer parte da change:

- `apps/web/src/lib/queries.ts`: `DATA_KEYS` ganha `['academic']`, para que a Grade e as Horas recarreguem quando uma sincronização termina, como as outras telas.
- `apps/web/e2e/smoke.spec.ts`: o padrão da pasta de screenshots passa a aceitar a etapa `r1`. O regex vira `fase-(?:\d+|[gr]\d+)` nas duas linhas, e o comentário cita a etapa R1 desta change.

## 16. Etapa e entrega

- Etapa única **R1**, na branch `academic-record`, criada a partir de `main` **depois do merge de G2–G4**.
- Gate com `FACULDOUG_PHASE=r1`, relatório em `docs/phase-reports/academic-record.md` e screenshots em `docs/phase-reports/fase-r1/`.
- A verificação real (sync contra a conta do aprovador, Grade e Horas com os dados reais) é do auditor, depois do gate.
