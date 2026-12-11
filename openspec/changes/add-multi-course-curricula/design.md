# Design: add-multi-course-curricula

Este documento fecha todas as decisões. O executor implementa exatamente o que está aqui. Onde aparece um nome, um número, um texto ou uma ordem, ele é normativo. Nada aqui pede escolha ao executor. Se o código real impedir algo escrito aqui, o executor para e registra `PARKED_SPEC_DRIFT` com o arquivo, a linha e o motivo, sem improvisar.

As linhas citadas são da `dev` em `f84304c` (merge do PR #64, change `add-multi-user-sessions`, a "fase M"; em produção na `main` `680de42`).

## 1. Contexto

O faculdoug atende vários alunos desde a fase M. Cada aluno tem um SQLite próprio em `users/<id>/faculdoug.db` (`apps/server/src/context.ts:169-170`). Os dados acadêmicos já vêm do GURI por aluno: o relatório Integralização é parseado no sync (`packages/core/src/sync/guri-sync.ts:175-180`) e gravado em `academic_components` e `academic_totals` (`packages/core/src/db/migrations.ts:45-48`).

Só a tela Grade e um bloco das Horas são de Engenharia de Software:

- A Grade desenha uma matriz fixa de ES, com 37 caixas e 9 colunas (`apps/web/src/routes/app/grade/curriculo-engenharia-de-software.ts:25-72`, `GradePage.tsx:65`). O selo do topo diz "Engenharia de Software" (`apps/web/src/components/app/AppShell.tsx:617`).
- As Horas usam os mínimos de ACG do PPC de ES (`apps/web/src/routes/app/HoursPage.tsx:217-223`) e o texto "Mínimo de 36 h…" (`HoursPage.tsx:277-280`).

Sondagem só de leitura no GURI real, em 2026-12-11, com a conta do operador (aluno de ES). O registro está em `discovery/multi-course.md` §3 do clone de pesquisa, fora do repo.

- O cabeçalho da Integralização tem pares `<label>` + `<input readonly value>`. Entre eles estão `Curso:` = `ALES - CURSO DE ENGENHARIA DE SOFTWARE` (com espaços à direita), `Versão Currículo:` = `2018T ` e `Código EMEC do curso:` = `1103689`, que é o código e-MEC do PPC de ES.
- A tabela `#data_table2` lista, por categoria, todos os componentes obrigatórios da versão de matriz do aluno, inclusive os não cursados, com o "Período Ideal". A lista real de ES tem 30 em "Demais Componentes Curriculares Obrigatórios de Graduação", 1 em "Estágio Obrigatório", 2 em "Trabalho de Conclusão de Curso", 1 em "Unipampa Cidadã" e os CCCGs que o aluno cursou (sem período ideal). Os 30 + 1 + 2 códigos e semestres batem com os 33 do arquivo de ES do app.
- Cada linha de categoria é `<td colspan="7"><b>…</b>` seguido de 6 `<td class="hidden"></td>`. O parser atual já reconhece essa forma pelo primeiro `td` (`packages/core/src/guri/parsers/integralizacao.ts:50`).
- A coluna "C.H." só tem valor em componente cursado ou em curso. Nos 10 componentes "Não Vencido" ela vale `0.00`.
- Os `th` reais são `Código | Disciplina | C.H. | Créd. | Situação | Período/Ano | Período Ideal`. As tabelas de totais têm `th` `Estrutura Curricular | Carga Horária Exigida | Carga Horária Vencida` e `Estrutura Curricular de Extensão Vinculada | …`.
- Os rótulos reais dos totais são: "Atividades Complementares de Graduação(ACGs)", "Atividades Curriculares de Extensão" (sem valor), "Unipampa Cidadã", "Componentes Curriculares Complementares de Graduação(CCCGs)", "Componentes Curriculares Obrigatórios de Graduação" (sem valor), "Demais Componentes Curriculares Obrigatórios de Graduação", "Trabalho de Conclusão de Curso", "Estágio Obrigatório" e "Atividades Curriculares de Extensão Vinculadas (ACEVs)". Não há linha "Carga Horária Total do Curso".
- Nenhuma página do aluno no GURI lista a matriz nem pré-requisitos. Pré-requisitos e áreas não vêm do GURI.

Os PPCs vigentes dos 6 cursos foram lidos nas fontes oficiais. As tabelas que esta change usa estão nos Anexos A a F, com a página do PDF em cada linha. Um pré-requisito que só foi possível ler por coordenada, cor, seta ou layout quebrado, ou que tinha conflito, ficou fora. Também ficaram fora os pré-requisitos "concomitantes" da Civil. Cada anexo lista o que ficou fora.

## 2. Decisões do operador (rodada de 2026-12-11)

1. **A grade vem da Integralização do aluno.** As caixas, nomes do GURI e semestres vêm de `academic_components`. As vagas de CCCG, os pré-requisitos, as áreas de ES, os nomes do PPC e os atalhos vêm de dado fixo por curso em `packages/core/src/curricula/`. Sem Integralização sincronizada, a Grade mostra só a frase vazia de §6.5, sem matriz fixa.
2. **Pré-requisitos dos 6 cursos** saem só dos Anexos A a F. Seta faltando é melhor que seta errada.
3. **Áreas.** ES mantém os 5 eixos aprovados. Os outros 5 cursos usam como legenda as categorias do GURI, nas mesmas 5 cores aprovadas (§6.3). Não há cor nova.
4. **O dado de ES é corrigido pelo PPC 2025**: nomes, área de AL0331 e pré-requisitos (Anexo A). §8.3 diz o efeito nos testes.
5. **Atalhos** são um trio fixo por curso (Anexos). Atalho cujo componente não está na grade do aluno não aparece.
6. **"Unipampa na Comunidade"** é ACEE, casado pelo prefixo `unipampa na comunidade`.
7. **ACG por grupo** usa o mínimo do PPC vigente de cada curso nos grupos I, II e IV, para todas as versões de matriz daquele curso. O total exigido vem do GURI. Fora dos 6 cursos, o bloco "ACG por grupo" não aparece.
8. **Telecom versão 2027** fica fora. Um aluno de matriz 2027 vê a grade do GURI com os pré-requisitos dos códigos que existirem no Anexo F; os códigos novos ficam sem seta. A task 7.4 abre a emenda quando houver aluno nessa matriz.
9. **Curso não reconhecido** (nem por e-MEC nem por códigos, decisão 13): grade do GURI sem setas, sem áreas e sem atalhos, com o nome do curso do GURI no selo. Sem o campo `Curso:`, o selo não aparece.
10. **Validação real** acontece na homologação da fase M, com alunos de outros cursos, antes da entrega. O mock tem um aluno fictício por curso para o CI e o E2E. O servidor registra em log o curso lido e os rótulos não reconhecidos, sem dado pessoal. O admin continua sem ver dado acadêmico.
11. **Fora do escopo**: dados de demonstração da landing, sugestões da biblioteca, outros campi, pós-graduação, Telecom 2027, matrizes antigas com pré-requisito próprio.
12. **Grade vazia** (pergunta extra): sem filtros, quadro, inspetor, selo nem a dica do topo "Clique em uma cadeira…". No lugar fica só a frase "Sincronize o GURI para ver a sua grade.", no estilo da frase vazia de "Pra se formar" (`HoursPage.tsx:85-87`).

13. **Reconhecimento do curso em duas etapas** (segunda rodada): (a) e-MEC igual ao do anexo; (b) se não casar ou vier `null`, o currículo com mais códigos em comum com as caixas da grade do aluno, desde que sejam mais da metade das caixas; empate fica com o primeiro na ordem de `CURRICULA`. O casamento por nome sai. `findCurriculum` e o dado de cada curso ficam em `packages/core`, para o servidor registrar no log `guri_course` o currículo casado e a forma do casamento (§5.7, §6.2).
14. **AL0390** em Mecânica se chama "Fundamentos da Gestão Ambiental", sem "(EC)" (Anexo E).
15. **Oferta Ímpar/Par só em ES** (terceira rodada): a pílula "Ímpar/Par" das colunas, a parte "· Oferta Ímpar/Par" da pílula do inspetor e a menção a semestre ímpar/par na frase de impacto só aparecem em Engenharia de Software. Nos outros cursos e no curso não reconhecido, não são renderizadas (§6.4).

## 3. Entrega

- Branch `feat-multi-course`, criada de `origin/dev`. Um PR para `dev` no fim, com texto na primeira pessoa do singular. O merge acontece só por ordem do operador. A release para `main` segue o fluxo normal (PR `dev` → `main` por ordem do operador, deploy automático da `main`).
- Fase do E2E: `FACULDOUG_PHASE=c1`, que casa com o regex de `apps/web/e2e/smoke.spec.ts:24-25`.
- Gates do fim: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm check:secrets` e o E2E completo (`FACULDOUG_PHASE=c1 pnpm e2e`). Se outro terminal estiver usando as portas 4317/4400, espere elas ficarem livres. Processo node só se mata por PID.

## 4. Estrutura (arquivos novos, tocados e removidos)

```
packages/core/src/guri/types.ts                          GuriCourseHeader, GuriIntegralizacao.header/unknown
packages/core/src/guri/parsers/integralizacao.ts         cabeçalho, rótulos não reconhecidos, "unipampa na comunidade"
packages/core/src/guri/parsers/integralizacao.test.ts    casos novos (§8.1)
packages/core/src/domain/hour-groups.ts                  novo: classifyHourGroup
packages/core/src/domain/hour-groups.test.ts             novo
packages/core/src/db/repositories/meta.ts                deleteMeta
packages/core/src/db/repositories/academic.ts            grava/lê o curso em meta
packages/core/src/queries/academic.ts                    course na resposta
packages/core/src/api-types.ts                           AcademicCourse, AcademicRecordResponse.course
packages/core/src/sync/guri-sync.ts                      course, curriculum e unknownLabels no resultado
packages/core/src/sync/engine.ts                         SourceResult.course/curriculum/unknownLabels
packages/core/src/index.ts                               exporta classifyHourGroup e packages/core/src/curricula/index.ts
packages/core/src/curricula/types.ts                     novo
packages/core/src/curricula/engenharia-de-software.ts    novo (Anexo A)
packages/core/src/curricula/ciencia-da-computacao.ts     novo (Anexo B)
packages/core/src/curricula/engenharia-civil.ts          novo (Anexo C)
packages/core/src/curricula/engenharia-eletrica.ts       novo (Anexo D)
packages/core/src/curricula/engenharia-mecanica.ts       novo (Anexo E)
packages/core/src/curricula/engenharia-de-telecomunicacoes.ts  novo (Anexo F)
packages/core/src/curricula/index.ts                     novo: CURRICULA, gradeCodes, findCurriculum
packages/core/src/curricula/index.test.ts                novo
apps/server/src/context.ts                               eventos guri_course e guri_unknown_labels
apps/web/src/lib/queries.ts                              useAcademic({ enabled })
apps/web/src/routes/app/grade/grid.ts                    novo: buildGrid, getChain
apps/web/src/routes/app/grade/grid.test.ts               novo
apps/server/src/guri-course-log.test.ts                  novo
apps/web/src/routes/app/grade/curriculo-engenharia-de-software.ts       removido
apps/web/src/routes/app/grade/GradePage.tsx              usa a grade montada
apps/web/src/components/app/AppShell.tsx                 selo com o curso, dica só com a grade
apps/web/src/routes/app/HoursPage.tsx                    ACG por curso, ACEE somado
packages/mock-unipampa/src/scenarios.ts                  alunos por curso, cenário guri-unknown-labels
packages/mock-unipampa/src/server.ts                     sessão do GURI guarda a matrícula
packages/mock-unipampa/src/guri-data.ts                  Integralização por aluno
packages/mock-unipampa/fixtures/guri/integralizacao.html          layout real (§7.2)
packages/mock-unipampa/fixtures/guri/integralizacao-<slug>.html   novos, 6 arquivos (§7.3)
apps/web/e2e/support/fixture.ts                          COURSE_STUDENTS
apps/web/e2e/grade.spec.ts, academic.spec.ts             ids por código (§8.3)
apps/web/e2e/grade-courses.spec.ts                       novo (§8.4)
docs/arquitetura.md                                      nota da grade por curso (§9)
```

Também são tocados os testes que já existem e mudam pela fixture, pelo resultado do sync ou pelos ids: `packages/core/src/sync/guri-sync.test.ts`, `packages/core/src/guri/parsers/integralizacao.test.ts`, `apps/server/src/routes/academic-routes.test.ts`, `packages/core/src/db/migrations.test.ts`, `packages/mock-unipampa/src/server.test.ts` e `apps/web/src/lib/home.test.ts` (§8.1), e `apps/web/e2e/grade.spec.ts` e `academic.spec.ts` (§8.3). Nada fora desta lista muda.

## 5. Core e servidor

### 5.1 Tipos (`packages/core/src/guri/types.ts`)

```ts
export interface GuriCourseHeader {
  /** Texto do campo `Curso:` com trim. */
  name: string;
  /** Texto do campo `Versão Currículo:` com trim; null se o campo faltar ou vier vazio. */
  curriculumVersion: string | null;
  /** Texto do campo `Código EMEC do curso:` com trim; null se o campo faltar ou vier vazio. */
  emec: string | null;
}

export interface GuriUnknownLabels {
  /** Cabeçalhos de categoria de `#data_table2` que caíram em `outro`. */
  categories: string[];
  /** Rótulos de total com valor exigido que ficaram com `key: null`. */
  totals: string[];
}

export interface GuriIntegralizacao {
  header: GuriCourseHeader | null;
  components: GuriAcademicComponent[];
  totals: GuriAcademicTotal[];
  unknown: GuriUnknownLabels;
}
```

`GuriAcademicComponent`, `GuriAcademicTotal`, `AcademicKind` e `AcademicTotalKey` não mudam.

### 5.2 Parser da Integralização (`packages/core/src/guri/parsers/integralizacao.ts`)

1. `KINDS` ganha `['unipampa na comunidade', 'acee']` no fim. `TOTAL_KEYS` ganha `['unipampa na comunidade', 'acee']` logo depois de `['unipampa cidada', 'acee']`.
2. **Cabeçalho.** Para cada `label` do documento, o rótulo é `cleanText(label.text())`, sem `:` no fim, normalizado com `normalizeName(...).toLowerCase()`. O valor é o atributo `value` do elemento seguinte (`$(label).next('input')`), com `cleanText`; valor vazio vira `null`.
   - `curso` dá `name`;
   - `versao curriculo` dá `curriculumVersion`;
   - `codigo emec do curso` dá `emec`.

   Se `name` for `null` (campo ausente ou vazio), `header` é `null`. Se um rótulo aparecer mais de uma vez, vale o primeiro.
3. **Rótulos não reconhecidos.**
   - Todo cabeçalho de categoria (`td[colspan=7]`) que cair em `outro` entra em `unknown.categories`, com o texto do `cleanText`.
   - Todo total com valor exigido não vazio e `key: null` entra em `unknown.totals`.
   - As duas listas não têm repetição e seguem a ordem do documento.
   - **Limite.** As duas listas passam por `capLabels`, exportada deste arquivo:

     ```ts
     /** Corta cada rótulo em 80 caracteres (code points), tira repetidos depois do corte e fica com os 20 primeiros. */
     export function capLabels(labels: readonly string[]): string[] {
       const out: string[] = [];
       for (const l of labels) {
         const cut = [...l].slice(0, 80).join('');
         if (!out.includes(cut)) out.push(cut);
         if (out.length === 20) break;
       }
       return out;
     }
     ```
   - O parser não lê nem guarda nenhum outro campo do cabeçalho (nome, CPF, RG, matrícula).
4. O resto do parser não muda, inclusive o `ParseError`.

### 5.3 Grupos de horas (`packages/core/src/domain/hour-groups.ts`)

```ts
export type HourGroupClass = 'I' | 'II' | 'III' | 'IV' | 'acee';

/** Classe do grupo de `/pta/aproveitamento` pelo nome; null quando não reconhece. */
export function classifyHourGroup(grupo: string): HourGroupClass | null;
```

Regra, sobre `normalizeName(grupo).toLowerCase()`, na ordem: começa com `acee` dá `'acee'`; contém `ensino` dá `'I'`; contém `pesquisa` dá `'II'`; contém `extensao` dá `'III'`; contém `cultur`, `social` ou `gestao` dá `'IV'`; senão `null`. É a mesma regra das palavras-chave de hoje (`HoursPage.tsx:217-240`), movida para o core. Exportada em `packages/core/src/index.ts`.

### 5.4 Curso guardado por aluno (`repositories/meta.ts`, `repositories/academic.ts`)

- `meta.ts` ganha `deleteMeta(db: Exec, key: string): Promise<void>` (`DELETE FROM meta WHERE key = ?`).
- `academic.ts` ganha as constantes `GURI_COURSE_NAME = 'guri_course_name'`, `GURI_CURRICULUM_VERSION = 'guri_curriculum_version'` e `GURI_COURSE_EMEC = 'guri_course_emec'`.
- `replaceAcademicComponents` grava os três na mesma transação, a partir de `integ.header`. Campo `null`, ou `header` `null`, apaga a chave com `deleteMeta`.
- Sem migration: as chaves ficam na tabela `meta` do banco do aluno. O registro global (`registry.db`) e o admin não recebem nada.

### 5.5 API (`packages/core/src/api-types.ts`, `packages/core/src/queries/academic.ts`)

```ts
export interface AcademicCourse {
  name: string;
  curriculumVersion: string | null;
  emec: string | null;
}
export interface AcademicRecordResponse {
  syncedAt: number | null;
  /** Curso lido do cabeçalho da Integralização; null antes do primeiro sync com cabeçalho. */
  course: AcademicCourse | null;
  components: AcademicComponent[];
  totals: AcademicTotal[];
}
```

`academicQuery` lê as três chaves. `course` é `null` quando `guri_course_name` não existe. A rota `GET /api/academic` não muda (`apps/server/src/routes/academic.ts:6-9`).

### 5.6 Resultado do sync (`guri-sync.ts`, `engine.ts`)

- `GuriSyncResult` ganha:
  - `course: GuriCourseHeader | null`: o `header` da Integralização parseada nesta execução, ou `null` se o relatório falhou ou não tinha cabeçalho;
  - `curriculum: { slug: string; matchedBy: 'emec' | 'codes' } | null`: com a Integralização parseada nesta execução, é `findCurriculum(integ.header, gradeCodes(integ.components))` (§6.2) reduzido a `{ slug: match.curriculum.slug, matchedBy: match.matchedBy }`, ou `null` se não casou; `null` também se o relatório falhou;
  - `unknownLabels: { categories: string[]; totals: string[]; hourGroups: string[]; missingHeader: boolean }`. `missingHeader` é `true` quando a Integralização foi parseada nesta execução e o `header` veio `null`; senão `false`.
- `hourGroups` são os `grupo` de `parseHours` em que `classifyHourGroup` dá `null`, na ordem do documento, passados por `capLabels` (§5.2: 80 caracteres por rótulo, sem repetição, no máximo 20). Se o passo 5 (horas) falhar, `hourGroups` é `[]`. Se o passo 5b (Integralização) falhar, `categories` e `totals` são `[]`.
- `SourceResult` ganha `course?: GuriCourseHeader | null`, `curriculum?: { slug: string; matchedBy: 'emec' | 'codes' } | null` e `unknownLabels?: {…}`. `runSource` repassa os três como já repassa `countMismatches` (`packages/core/src/sync/engine.ts:66`): o tipo do `fn` ganha os três campos opcionais.

### 5.7 Log (`apps/server/src/context.ts`, em `syncWithSlot`)

Logo depois da linha do `guri_count_mismatch` (`context.ts:162`):

```ts
if (result.guri.course) {
  ctx.logger.info(
    {
      event: 'guri_course',
      course: result.guri.course.name,
      curriculumVersion: result.guri.course.curriculumVersion,
      emec: result.guri.course.emec,
      curriculum: result.guri.curriculum?.slug ?? null,
      matchedBy: result.guri.curriculum?.matchedBy ?? null,
    },
    'curso lido da Integralização',
  );
}
const unknown = result.guri.unknownLabels;
if (unknown && (unknown.categories.length || unknown.totals.length || unknown.hourGroups.length || unknown.missingHeader)) {
  ctx.logger.warn(
    { event: 'guri_unknown_labels', categories: unknown.categories, totals: unknown.totals, hourGroups: unknown.hourGroups, missingHeader: unknown.missingHeader },
    'rótulos do GURI não reconhecidos',
  );
}
```

A linha `guri_course` só existe quando a Integralização desta execução foi parseada com cabeçalho (`course` não nulo). Os campos são só texto institucional: nome do curso, versão, e-MEC, slug do currículo, forma do casamento e rótulos de categoria, total ou grupo. Nunca vão para o log matrícula, nome, id do aluno, situação, nota nem horas. Nenhum campo se chama `code` (mascarado por `LOG_REDACT`, `apps/server/src/security.ts:54-70`).

## 6. Web

### 6.1 Dado fixo por curso (`packages/core/src/curricula/`)

O dado fixo por curso fica no core, para o servidor casar o curso no sync e registrar o resultado no log (§5.6, §5.7). O web importa tudo de `@faculdoug/core`, como já importa `formatTz` e outros valores. O `packages/core/src/index.ts` ganha `export * from './curricula/index';`, e `curricula/index.ts` reexporta `types.ts` e os seis currículos.

```ts
// types.ts
/** `color` é o nome de um token CSS do web (`var(--area-*)`). O core só carrega o texto. */
export interface AreaMeta { label: string; short: string; color: string }
export interface CurriculumComponent { code: string; name: string; area?: string; prereqs: string[] }
export interface Curriculum {
  slug: string;                 // 'engenharia-de-software' etc.
  displayName: string;          // texto do selo
  emec: string;                 // código e-MEC do PPC vigente
  areas: Record<string, AreaMeta> | null;  // null = legenda por categoria (§6.3)
  components: CurriculumComponent[];       // ordem do anexo
  cccgSlots: number[];          // um item por caixa CCCG, com o semestre
  shortcuts: { code: string; label: string }[];
  acgMinimum: number;           // mínimo nos grupos I, II e IV
  acgGroupIIINote: string;
  offerByParity: boolean;       // true só em ES: a grade mostra "Ímpar/Par" e "Oferta Ímpar/Par" (§6.4)
}
export interface CurriculumMatch { curriculum: Curriculum; matchedBy: 'emec' | 'codes' }
```

Cada arquivo de curso exporta um `Curriculum` copiado do seu anexo:

- `components`: uma entrada por linha do anexo, na ordem dele, com `code`, `name` (coluna Nome) e `prereqs` (coluna Pré-requisitos; célula que começa com `—` vira `[]`).
- `area`: só em ES, a coluna Área.
- `cccgSlots`, `shortcuts`, `acgMinimum`, `acgGroupIIINote`, `displayName` e `emec`: da seção "Dados do curso" do anexo.
- `offerByParity`: `true` em `engenharia-de-software.ts`, `false` nos outros cinco (decisão 15).
- Cada arquivo começa com um comentário com a fonte (PPC, versão e URL do anexo) e a frase "Pré-requisito fica fora quando não pôde ser lido com certeza no PPC (design §2.2)".

`engenharia-de-software.ts` também exporta `ES_AREAS`, igual ao `AREAS` de hoje (`apps/web/src/routes/app/grade/curriculo-engenharia-de-software.ts:7-13`), e usa `areas: ES_AREAS`. Os outros cinco usam `areas: null`. Nomes exportados: `ENGENHARIA_DE_SOFTWARE`, `CIENCIA_DA_COMPUTACAO`, `ENGENHARIA_CIVIL`, `ENGENHARIA_ELETRICA`, `ENGENHARIA_MECANICA` e `ENGENHARIA_DE_TELECOMUNICACOES`. Nenhum desses nomes, nem `AreaMeta`, `Curriculum`, `CurriculumComponent`, `CurriculumMatch`, `CURRICULA`, `gradeCodes` e `findCurriculum`, existe hoje em `packages/core/src`.

### 6.2 Casamento do curso (`packages/core/src/curricula/index.ts`)

```ts
export const CURRICULA: readonly Curriculum[] = [
  ENGENHARIA_DE_SOFTWARE, CIENCIA_DA_COMPUTACAO, ENGENHARIA_CIVIL,
  ENGENHARIA_ELETRICA, ENGENHARIA_MECANICA, ENGENHARIA_DE_TELECOMUNICACOES,
];
/** Códigos das caixas da grade: kind obrigatoria, estagio ou tcc, com idealSem inteiro >= 1; sem repetição, na ordem da lista. */
export function gradeCodes(components: readonly { code: string; kind: string; idealSem: number | null }[]): string[];
export function findCurriculum(course: { emec: string | null } | null, codes: readonly string[]): CurriculumMatch | null;
```

`gradeCodes` serve aos dois lados: o sync passa `GuriAcademicComponent[]` e o web passa `AcademicComponent[]`. É o mesmo critério do passo 1 de `buildGrid` (§6.3).

`findCurriculum`, em duas etapas:

1. **e-MEC.** Se `course?.emec` não é `null` e é igual ao `emec` de um currículo, devolve `{ curriculum: esse, matchedBy: 'emec' }`.
2. **Códigos.** Se a etapa 1 não casou (e-MEC `null`, e-MEC sem currículo ou `course` `null`):
   - `n` = número de códigos distintos em `codes`. Com `n === 0`, devolve `null`;
   - para cada currículo, na ordem de `CURRICULA`, conta quantos códigos distintos de `codes` estão em `curriculum.components`;
   - o vencedor é o de maior contagem. Empate fica com o primeiro na ordem de `CURRICULA` (só uma contagem estritamente maior troca o vencedor);
   - se `contagem * 2 > n`, devolve `{ curriculum: vencedor, matchedBy: 'codes' }`; senão, `null`. Metade exata não casa.
3. Nenhuma etapa casou: `null`, que é o curso não reconhecido (decisão 9).

O nome do curso não entra no casamento. `normalizeCourseName` não existe.

Exemplos com os mocks de §7: os cinco alunos de outros cursos e o de ES casam por e-MEC; o aluno `desconhecido` (e-MEC `999999`, códigos `AL9101` a `AL9105`) não casa; o cenário `guri-unknown-labels` (sem `Curso:`, portanto `course` `null`, com os 33 códigos de ES) casa ES por códigos.

### 6.3 Montagem da grade (`apps/web/src/routes/app/grade/grid.ts`)

```ts
export interface GridBox { id: string; code: string | null; name: string; sem: number; area: string; prereqs: string[]; component: AcademicComponent | null }
export interface Grid {
  boxes: GridBox[];
  semesters: number[];
  areas: Record<string, AreaMeta>;
  showAreaFilters: boolean;
  byId: Map<string, GridBox>;
  dependentsMap: Map<string, string[]>;
  shortcuts: { id: string; label: string }[];
  showOffer: boolean;
}
export const CATEGORY_AREAS: Record<'obrigatoria' | 'estagio' | 'tcc' | 'undef', AreaMeta>;
/** `findCurriculum(data.course, gradeCodes(data.components))`; `null` sem `data`. */
export function matchCurriculum(data: AcademicRecordResponse | undefined): CurriculumMatch | null;
export function buildGrid(components: AcademicComponent[], curriculum: Curriculum | null): Grid;
export function getChain(grid: Grid, selectedId: string | null): { ancestors: Set<string>; descendants: Set<string>; edges: Edge[] };
```

`CATEGORY_AREAS`, nesta ordem:

| Chave | label | short | color |
|---|---|---|---|
| `obrigatoria` | Componentes obrigatórios | Obrigatórias | `var(--area-comp)` |
| `estagio` | Estágio obrigatório | Estágio | `var(--area-prof)` |
| `tcc` | Trabalho de Conclusão de Curso | TCC | `var(--area-es)` |
| `undef` | Não Definido | CCCGs | `var(--area-undef)` |

`buildGrid`:

1. **Componentes da grade.** São os de `kind` `obrigatoria`, `estagio` ou `tcc`, com `idealSem` inteiro ≥ 1, na ordem da resposta (o critério de `gradeCodes`, §6.2). Cada um vira uma caixa com `id` e `code` = código do GURI, `sem` = `idealSem` e `component` = o próprio componente.
2. **Nome.** É o `name` do currículo, se o código estiver em `curriculum.components`; senão, o `name` do GURI sem mudança.
3. **Área.**
   - Currículo com `areas` não nulas (ES): a `area` do componente no currículo; sem entrada, `'undef'`.
   - Currículo com `areas: null`: o `kind` do GURI (`obrigatoria`, `estagio` ou `tcc`).
   - Sem currículo: `'undef'`.
4. **Pré-requisitos.** Os `prereqs` do currículo para aquele código, filtrados para códigos que também são caixas desta grade, na ordem do anexo. Sem currículo, `[]`.
5. **Vagas de CCCG.** Só com currículo e com ao menos uma caixa do passo 1; sem caixa do passo 1, a grade é vazia (`boxes: []`, `semesters: []`) e não nasce vaga. Para cada semestre de `cccgSlots`, na ordem, nasce uma caixa com:
   - `id` = `cccg-<sem>-<n>`, onde `n` conta a partir de 1 dentro do semestre;
   - `code` `null`, `name` `CCCGs`, `area` `'undef'`, `prereqs` `[]` e `component` `null`.
6. **Ordem dentro do semestre.** Primeiro as caixas cujo código está no currículo, na ordem do anexo. Depois as que não estão, na ordem da resposta. Por último as vagas de CCCG.
7. **Colunas.** `semesters` vai de 1 até o maior `sem` entre as caixas, sem pular colunas. Sem caixas, `[]`.
8. **Legenda e filtros.**
   - Com `areas` do currículo: essas áreas e `showAreaFilters: true`.
   - Com currículo e `areas: null`: as entradas de `CATEGORY_AREAS`, na ordem da tabela, cuja chave é a `area` de pelo menos uma caixa, e `showAreaFilters: true`. Ex.: CC não tem estágio, então não tem o filtro `estagio`.
   - Sem currículo: `{ undef: CATEGORY_AREAS.undef }` e `showAreaFilters: false`.
9. **Mapas.** `byId` e `dependentsMap` são construídos das caixas, como em `curriculo-engenharia-de-software.ts:74-82`.
10. **Atalhos.** Os `shortcuts` do currículo cujo código é uma caixa, na ordem do anexo, com `id` = código. Sem currículo, `[]`.
11. **Oferta.** `showOffer` = `curriculum?.offerByParity ?? false`.

`getChain` é a função de `curriculo-engenharia-de-software.ts:91-136`, com os mapas vindo de `grid`. O tipo `Edge` vai junto para `grid.ts`. `AreaMeta`, `Curriculum`, `CurriculumMatch`, `findCurriculum` e `gradeCodes` vêm de `@faculdoug/core`.

### 6.4 `GradePage.tsx`

- O import de `./curriculo-engenharia-de-software` sai. Entram `useAcademic` (`@/lib/queries`), `matchCurriculum`, `buildGrid` e `getChain` (`./grid`).
- `const academic = useAcademic();`
- `const grid = useMemo(() => buildGrid(academic.data?.components ?? [], matchCurriculum(academic.data)?.curriculum ?? null), [academic.data]);`
- Toda referência a `COURSES`, `byId`, `dependentsMap`, `AREAS` e `getChain(selectedId)` passa a usar `grid`:
  - `drawEdges` recebe `grid.boxes`;
  - `SEMESTERS` vira `grid.semesters`;
  - os filtros iteram `grid.areas`, e o grupo de botões de área (`GradePage.tsx:521-541`) só é renderizado com `grid.showAreaFilters`. O botão "Todas" fica sempre;
  - o estado `areaFilter` passa a ser `string | 'all'`.
- O status da caixa é `box.component?.status`. `componentByCode` e `hasAcademic` saem.
- A legenda de situação (`GradePage.tsx:563-582`) aparece sempre que a grade é renderizada.
- O bloco "Sincronize o GURI para ver a situação desta cadeira." de `AcademicBlock` (`GradePage.tsx:327-332`) sai junto com o parâmetro `hasData`. A assinatura passa a ser `function AcademicBlock({ component }: { component: AcademicComponent })`, e as linhas `const status = component?.status ?? 'nao_cursada'` e `const attempts = component?.attempts ?? []` passam a `component.status` e `component.attempts`. O inspetor (`GradePage.tsx:811`) renderiza `{selected.component && <AcademicBlock component={selected.component} />}`.
- **Oferta só em ES** (decisão 15), com `grid.showOffer`:
  - pílula da coluna (`GradePage.tsx:625-632`, o `span` com `{isOdd ? 'Ímpar' : 'Par'}`): ganha `data-semester-offer` e só é renderizada com `grid.showOffer`. O `div` do cabeçalho da coluna e o `span` "Nº Semestre" ficam;
  - pílula do inspetor (`GradePage.tsx:779-784`): ganha `data-insp-sem`; o texto é `` `${selected.sem}º Semestre · ${selected.sem % 2 === 1 ? 'Oferta Ímpar' : 'Oferta Par'}` `` com `grid.showOffer` e `` `${selected.sem}º Semestre` `` sem ele;
  - frase de impacto (`GradePage.tsx:792-796`), sem `grid.showOffer`: `` `Se reprovar nesta cadeira, ${n} cadeira${n > 1 ? 's ficam bloqueadas' : ' fica bloqueada'} em cascata.` `` com dependentes e `Nenhuma cadeira posterior depende desta.` sem dependentes. Com `grid.showOffer`, as duas frases de hoje ficam iguais.
- Os atalhos (`GradePage.tsx:747-765`) iteram `grid.shortcuts` (`data-quick-select={id}`, texto `label`). Lista vazia não renderiza o `div` dos atalhos.
- O comentário do topo e o JSDoc citam esta change e não falam mais em Engenharia de Software.
- O resto da marcação, das classes e dos textos do componente não muda, fora a oferta descrita acima.

### 6.5 Grade vazia

Todos os hooks continuam no topo do componente. Depois deles:

- se `academic.isPending`, o retorno é `<main className="enter-fade flex min-w-0 flex-1 flex-col gap-4 px-4 py-2 lg:px-8" />`, **sem** `data-grade-page`. Assim os E2E que esperam `[data-grade-page]` (`design-port.spec.ts:121`, `journey.spec.ts:196`, `mobile-qa-regressions.spec.ts:21-22`) só seguem com o quadro ou a frase vazia já na tela;
- se `grid.boxes.length === 0` (sem dados, erro sem cache ou resposta sem componente que vire caixa), o retorno é `<main data-grade-page>` com as mesmas classes e um filho só:

```tsx
<p data-grade-empty className="text-[14px]" style={{ color: 'var(--text-muted)' }}>
  Sincronize o GURI para ver a sua grade.
</p>
```

Um erro de refetch com dados já em cache não esvazia a grade: a condição olha só `grid.boxes`, que vem de `academic.data`. Os efeitos que usam `boardRef`, `svgRef` e `nodeEls` já toleram referência nula. O efeito de arrastar recebe `grid.boxes.length > 0` nas dependências, para ligar o quadro quando ele aparecer. O efeito das linhas (`GradePage.tsx:417-441`) recebe `grid` nas dependências, ao lado de `selectedId`, `showAllLines` e `areaFilter`.

### 6.6 Selo do curso (`AppShell.tsx:608-623`)

- `useAcademic` ganha `opts?: { enabled?: boolean }`, repassado ao `useQuery` (`apps/web/src/lib/queries.ts:116`).
- `AppShell` chama `useAcademic({ enabled: screen === 'grade' })` e, num `useMemo` sobre `academic.data`, calcula e passa ao `Topbar`:
  - `gradeReady` = `gradeCodes(academic.data?.components ?? []).length > 0`. É o mesmo critério da grade vazia de §6.5, porque `buildGrid` só tem caixas quando há caixa do passo 1 (§6.3);
  - `courseLabel` = `null` quando `gradeReady` é `false`; senão `matchCurriculum(academic.data)?.curriculum.displayName ?? academic.data?.course?.name.trim() ?? null`.
- O `div` que contém o selo e a dica (`AppShell.tsx:611-621`, `hidden sm:flex`) só é renderizado com `gradeReady`. Assim, na grade vazia e enquanto os dados não chegaram, nem o selo nem a dica "Clique em uma cadeira para ver requisitos e o que ela tranca." aparecem.
- Dentro dele:
  - o `span` do selo ganha o atributo `data-course-badge` e só é renderizado com `courseLabel` não nulo, com o texto `courseLabel` depois do ícone;
  - o `span` da dica ganha o atributo `data-grade-hint`; texto, classes e estilo não mudam.
- O `h1` não muda.

### 6.7 Horas (`HoursPage.tsx`)

- `ACG_GROUPS` perde `min`, `note` e `keywords` e fica `{ id: 'I' | 'II' | 'III' | 'IV'; label: string }[]` com os mesmos rótulos.
- A função `plain` e o comentário dela (`HoursPage.tsx:60-61`) saem: o único uso (`HoursPage.tsx:233`) passa a `classifyHourGroup`, e `plain` sem uso quebraria o lint.
- `acgByGroup` usa `classifyHourGroup`. `'acee'` fica fora, `null` vai para `others` e as classes `I`–`IV` somam no grupo.
- `AcgGroups` recebe `curriculum: Curriculum` e `acgRequired: number | null`:
  - mínimo dos grupos I, II e IV = `curriculum.acgMinimum`;
  - grupo III sem mínimo, com a nota `curriculum.acgGroupIIINote`;
  - horas do grupo: `${aprovadas} / ${fmt(min)} h` quando `min > 0`, senão `${aprovadas} h`. `fmt(n)` é `String(n).replace('.', ',')`.
- O parágrafo de `HoursPage.tsx:277-280` vira:
  - com `acgRequired`: `Mínimo de ${fmt(min)} h nos grupos I, II e IV. O resto, até ${acgRequired} h, vale de qualquer grupo. Horas da Unipampa Cidadã não contam como ACG.`
  - sem `acgRequired`: `Mínimo de ${fmt(min)} h nos grupos I, II e IV. Horas da Unipampa Cidadã não contam como ACG.`
- `acgRequired` é o `required` do total `acg` de `/api/academic`.
- `HoursPage` renderiza `AcgGroups` só quando `/api/hours` tem dados **e** `matchCurriculum(academic.data)` (de `./grade/grid`) não é `null`; o `curriculum` passado é o do casamento.
- `GraduationProgress`:
  - a linha `acee` soma `required` e `completed` de todos os totais com `key === 'acee'`;
  - com um só total `acee`, o rótulo fica "Extensão – Unipampa Cidadã (ACEE)"; com dois ou mais, vira "Extensão – Unipampa Cidadã e na Comunidade (ACEE)";
  - as demais linhas não mudam.

## 7. Mock

### 7.1 Alunos por curso (`scenarios.ts`, `server.ts`, `guri-data.ts`)

`scenarios.ts` ganha:

```ts
export const COURSE_STUDENTS = [
  { username: '0000000011', password: 'senha-teste-cc', fullName: 'ALUNO TESTE CC', moodleUserId: 2, course: 'cc' },
  { username: '0000000012', password: 'senha-teste-civil', fullName: 'ALUNO TESTE CIVIL', moodleUserId: 2, course: 'civil' },
  { username: '0000000013', password: 'senha-teste-eletrica', fullName: 'ALUNO TESTE ELETRICA', moodleUserId: 2, course: 'eletrica' },
  { username: '0000000014', password: 'senha-teste-mecanica', fullName: 'ALUNO TESTE MECANICA', moodleUserId: 2, course: 'mecanica' },
  { username: '0000000015', password: 'senha-teste-telecom', fullName: 'ALUNO TESTE TELECOM', moodleUserId: 2, course: 'telecom' },
  { username: '0000000016', password: 'senha-teste-outro', fullName: 'ALUNO TESTE OUTRO', moodleUserId: 2, course: 'desconhecido' },
] as const;
```

- `isTestStudent` aceita também esses seis.
- A sessão do GURI do mock (`MockState.guriSessions`, `scenarios.ts:94`) passa a ser `{ authenticated: boolean; username: string | null }`, com `username` gravado no login. `guriSession` (`server.ts:284-296`) cria a sessão nova com `{ authenticated: false, username: null }`.
- No handler de `geraRelatorio` (`server.ts:358`), a primeira linha passa a ser `const s = guriSession(c);`, e o `redirect` (`server.ts:369`) usa `s.username ?? TEST_STUDENT.username`.
- `server.ts` ganha `const courseOf = (m: string) => COURSE_STUDENTS.find((x) => x.username === m)?.course ?? null;`, importando `COURSE_STUDENTS` de `./scenarios`. `visualizaRelatorio/:n/:m/:x` chama `reportHtml(n, state.scenario === 'guri-report-broken', courseOf(c.req.param('m')), state.scenario === 'guri-unknown-labels')`.
- `guri-data.ts` não importa `COURSE_STUDENTS` (evita o ciclo `scenarios.ts` ↔ `guri-data.ts`; `scenarios.ts:2` já importa de `guri-data.ts`). Recebe só o slug.
- `reportHtml(n, broken = false, course: string | null = null, unknownLabels = false)`, com os parâmetros novos opcionais, para que as chamadas de hoje (`historico.test.ts:16`, `integralizacao.test.ts:19, 136`) não mudem: com `n === 5` e `course` não nulo, lê `integralizacao-${course}.html`; senão, `integralizacao.html`. `broken` segue como hoje (`guri-data.ts:186-189`). O relatório 4 é o mesmo `historico.html` para todos. `hoursHtml(unknownLabels = false)` recebe o mesmo sinal (`parsers.test.ts:176` não muda). O servidor passa `state.scenario === 'guri-unknown-labels'` nos dois.
- Todas as outras páginas do mock servem os mesmos dados a todos os alunos, como hoje.
- Cenário novo `guri-unknown-labels`, no fim de `SCENARIOS` com o comentário `// add-multi-course-curricula (design §7.1): rótulos que o parser não reconhece.`:
  - a Integralização servida ganha, antes do `</tbody>` de `#data_table2`, a categoria "Práticas Fictícias" com a linha AL9201 `PRÁTICA FICTÍCIA` `0.00` `0` `Não Vencido` `Não Consta` `1`;
  - a primeira tabela de totais ganha, no fim, a linha "Total Fictício" 10/0;
  - o par `<label>Curso:</label>` + `<input>` sai do cabeçalho;
  - `/pta/aproveitamento` ganha, no fim, o grupo `{ grupo: 'Grupo Fictício', chSolicitada: '0h', chAprovada: '0h', periodo: '2026/1', requests: [] }`, no formato de `HoursFixture` (`packages/mock-unipampa/src/guri-data.ts:33-35`: horas como string com `h`).

### 7.2 Fixture de ES no layout real (`fixtures/guri/integralizacao.html`)

Fica com dados fictícios e passa a seguir o layout real de §1:

1. Rótulos do cabeçalho com dois-pontos: `Matrícula:`, `CPF:`, `Discente:`, `RG:`, `Curso:`, `Versão Currículo:`, `Código EMEC do curso:`.
   - Valores: matrícula `0000000000`, CPF `000.000.000-00`, discente `ALUNO TESTE`, RG `0000000000`, curso `ALES - CURSO DE ENGENHARIA DE SOFTWARE` (com 3 espaços no fim), versão `2018T ` e e-MEC `1103689`.
2. `th` das tabelas iguais aos reais.
3. Tabela de totais com as linhas reais, nesta ordem e com estes valores exigidos/vencidos:
   - "Atividades Complementares de Graduação(ACGs)" 360/20;
   - "Atividades Curriculares de Extensão" vazio/vazio;
   - "Unipampa Cidadã" 60/60;
   - "Componentes Curriculares Complementares de Graduação(CCCGs)" 480/60;
   - "Componentes Curriculares Obrigatórios de Graduação" vazio/vazio;
   - "Demais Componentes Curriculares Obrigatórios de Graduação" 1920/360;
   - "Trabalho de Conclusão de Curso" 240/0;
   - "Estágio Obrigatório" 240/0.

   Depois, a segunda tabela "Estrutura Curricular de Extensão Vinculada" com "Atividades Curriculares de Extensão Vinculadas (ACEVs)" 300/75. A linha "Carga Horária Total do Curso" sai.

   As duas tabelas de totais mantêm `id="data_table_estrutura"` e a estrutura de hoje (`fixtures/guri/integralizacao.html:15-34`): um `<tr>` por linha com três `<td>`, na ordem rótulo, exigida, vencida; célula sem valor fica `<td></td>`. Só os `th` e os rótulos mudam para os reais de §1. Vale para todas as fixtures de Integralização (§7.2 e §7.3) e para a linha "Total Fictício" do cenário de §7.1.
4. Cada linha de categoria passa a ser `<td colspan="7"><b>…</b></td>` seguido de 6 `<td class="hidden"></td>`. Os textos de categoria ficam iguais aos reais: "Componentes Curriculares Complementares de Graduação(CCCGs)", "Demais Componentes Curriculares Obrigatórios de Graduação", "Estágio Obrigatório", "Trabalho de Conclusão de Curso", "Unipampa Cidadã".
5. Toda linha de componente com situação "Não Vencido" passa a ter C.H. `0.00`.
6. Componentes, situações, períodos e semestres ideais ficam como estão.

### 7.3 Fixtures dos outros cursos (`fixtures/guri/integralizacao-<course>.html`)

Seis arquivos, `<course>` ∈ `cc`, `civil`, `eletrica`, `mecanica`, `telecom`, `desconhecido`, no mesmo layout de §7.2.

- **Cabeçalho:** matrícula do aluno de §7.1, CPF `000.000.000-00`, discente `fullName`, RG `0000000000`. Curso, versão e e-MEC conforme a tabela abaixo.

| course | Curso: | Versão Currículo: | Código EMEC do curso: |
|---|---|---|---|
| cc | `ALCC - CURSO DE CIÊNCIA DA COMPUTAÇÃO` | `2023` | `103441` |
| civil | `ALEC - CURSO DE ENGENHARIA CIVIL` | `2023` | `103445` |
| eletrica | `ALEE - CURSO DE ENGENHARIA ELÉTRICA` | `2023` | `103447` |
| mecanica | `ALEM - CURSO DE ENGENHARIA MECÂNICA` | `2023` | `12250` |
| telecom | `ALET - CURSO DE ENGENHARIA DE TELECOMUNICAÇÕES` | `2023` | `5000908` |
| desconhecido | `XXXX - CURSO DE BACHARELADO FICTÍCIO` | `2099T` | `999999` |

As siglas e as versões são fictícias. O casamento usa o e-MEC e, sem casamento por e-MEC, os códigos (§6.2); o nome do curso não entra.

- **Componentes:** todas as linhas do anexo do curso, na ordem do anexo. Cada linha tem:
  - código;
  - nome em maiúsculas (`toLocaleUpperCase('pt-BR')` do nome do anexo);
  - C.H. `0.00`, créditos `0`, situação `Não Vencido`, período `Não Consta`;
  - período ideal = coluna Sem.

  Os códigos listados em "Estágio" e "TCC" na seção "Dados do curso" do anexo ficam nas categorias "Estágio Obrigatório" e "Trabalho de Conclusão de Curso". O resto fica em "Demais Componentes Curriculares Obrigatórios de Graduação".
- **Unipampa Cidadã:** categoria com a linha `UNICI` / `Unipampa Cidadã` / `0.00` / `0` / `Não Vencido` / `Não Consta` / vazio.
- **Unipampa na Comunidade:** só em `eletrica` e `mecanica`, mais a categoria "Unipampa na Comunidade" com a linha `UNICO` / `Unipampa na Comunidade`, nos mesmos valores.
- **Totais** (exigida/vencida), todos com vencida 0:

| course | ACGs | Unipampa Cidadã | Unipampa na Comunidade | CCCGs | Demais obrigatórios | TCC | Estágio | ACEVs |
|---|---|---|---|---|---|---|---|---|
| cc | 240 | 60 | — | 660 | 1920 | 240 | — | 260 |
| civil | 75 | 60 | — | 180 | 3585 | 60 | 240 | 180 |
| eletrica | 180 | 60 | 20 | 180 | 2865 | 90 | 240 | 315 |
| mecanica | 105 | 60 | 15 | 105 | 2925 | 60 | 300 | 330 |
| telecom | 60 | 120 | — | 120 | 3300 | 60 | 165 | 165 |
| desconhecido | 100 | 60 | — | 120 | 1000 | 60 | 120 | 100 |

  "—" quer dizer sem a linha.
- **`desconhecido`:** os componentes não vêm de anexo. São 5 linhas:
  - em "Demais Componentes Curriculares Obrigatórios de Graduação": AL9101 `COMPONENTE FICTÍCIO A` (ideal 1), AL9102 `COMPONENTE FICTÍCIO B` (ideal 1), AL9103 `COMPONENTE FICTÍCIO C` (ideal 2), AL9104 `COMPONENTE FICTÍCIO D` (ideal 3);
  - em "Estágio Obrigatório": AL9105 `ESTÁGIO FICTÍCIO` (ideal 4).

## 8. Testes

### 8.1 Unidade

- `integralizacao.test.ts`, sobre a fixture de §7.2:
  - `header` = `{ name: 'ALES - CURSO DE ENGENHARIA DE SOFTWARE', curriculumVersion: '2018T', emec: '1103689' }`;
  - `unknown` = `{ categories: [], totals: [] }`;
  - os totais deixam de ter a linha "Carga Horária Total do Curso";
  - `ch` dos "Não Vencido" é 0. Em `integralizacao.test.ts:55` (objeto de `AL0325`, `:51-59`), o `AL0325` (Não Vencido) passa de `ch: 60` a `ch: 0`; vale o mesmo para qualquer outro "Não Vencido" esperado no arquivo.

  Casos novos em HTML inline: cabeçalho sem `Curso:` dá `header: null`; uma categoria "Práticas Fictícias" dá `kind: 'outro'` e entra em `unknown.categories`; um total "Total Fictício" com valor entra em `unknown.totals`; a categoria e o total "Unipampa na Comunidade" dão `acee`; uma linha de categoria `<td colspan="7"><b>${'Z'.repeat(200)}</b></td>` (mais os 6 `td.hidden`) dá `unknown.categories` igual a `['Z'.repeat(80)]`. As asserções que hoje dependem da linha removida ou do `ch` antigo são atualizadas para os valores novos.

  `capLabels`, direto: 25 rótulos distintos `R01` a `R25` dão `R01` a `R20`; `['a'.repeat(90), 'a'.repeat(85)]` dá `['a'.repeat(80)]`; `['x', 'x', 'y']` dá `['x', 'y']`.

  Fixtures de §7.3 (task 2.2), um caso por fixture, lendo `packages/mock-unipampa/fixtures/guri/integralizacao-<course>.html` como o arquivo já lê a fixture de ES:
  - `header` = a linha da tabela de §7.3 (com trim) e `unknown` = `{ categories: [], totals: [] }`;
  - `components.length`: `cc` 33, `civil` 72, `eletrica` 59, `mecanica` 62, `telecom` 63 e `desconhecido` 6 (as linhas do anexo, mais `UNICI`, mais `UNICO` em `eletrica` e `mecanica`; em `desconhecido`, as 5 de §7.3 mais `UNICI`);
  - fora `desconhecido`: os códigos de `components`, sem `UNICI` e `UNICO`, ordenados com `.sort()`, são `toEqual` aos `code` de `components` do currículo do curso ordenados com `.sort()` (a fixture separa Estágio e TCC em categorias próprias, então a ordem não é a do anexo), com `cc` = `CIENCIA_DA_COMPUTACAO`, `civil` = `ENGENHARIA_CIVIL`, `eletrica` = `ENGENHARIA_ELETRICA`, `mecanica` = `ENGENHARIA_MECANICA` e `telecom` = `ENGENHARIA_DE_TELECOMUNICACOES` (importados de `../../curricula/index`).
- `hour-groups.test.ts`: os nomes de `fixtures/guri/hours.json` dão `acee`, `I` e `II`; "ACG - Grupo III - Atividades de Extensão" dá `III`; "ACG - Grupo IV - Atividades Culturais" dá `IV`; "Grupo Fictício" dá `null`.
- `guri-sync.test.ts`:
  - com o mock padrão, `course` é o `header` de ES, `curriculum` é `{ slug: 'engenharia-de-software', matchedBy: 'emec' }` e `unknownLabels` é `{ categories: [], totals: [], hourGroups: [], missingHeader: false }`;
  - depois do sync, `getMeta` das três chaves dá os valores de §7.2;
  - com o cenário `guri-report-broken`, `course` e `curriculum` são `null` e `unknownLabels.missingHeader` é `false` (o relatório não foi parseado);
  - com o cenário `guri-unknown-labels` (§7.1), `course` é `null`, `curriculum` é `{ slug: 'engenharia-de-software', matchedBy: 'codes' }` e `unknownLabels` é `{ categories: ['Práticas Fictícias'], totals: ['Total Fictício'], hourGroups: ['Grupo Fictício'], missingHeader: true }`.

  Asserções que mudam com a fixture de §7.2 e com o resultado novo:
  - `guri-sync.test.ts:83`: `r.guri` passa a ser `{ ran: true, errorCode: null, authCode: null, countMismatches: 0, course: { name: 'ALES - CURSO DE ENGENHARIA DE SOFTWARE', curriculumVersion: '2018T', emec: '1103689' }, curriculum: { slug: 'engenharia-de-software', matchedBy: 'emec' }, unknownLabels: { categories: [], totals: [], hourGroups: [], missingHeader: false } }`. `r.moodle` não muda: `runSource` só inclui `course`, `curriculum` e `unknownLabels` quando o `fn` os devolve, como já faz com `countMismatches`;
  - `guri-sync.test.ts:293-302`: a lista de totais passa a ser, nesta ordem, `['acg', 360, 20]`, `['acee', 60, 60]`, `['cccg', 480, 60]`, `['obrigatorias', 1920, 360]`, `['tcc', 240, 0]`, `['estagio', 240, 0]`, `['acev', 300, 75]`. A linha `null` 3300/575 sai;
  - `integralizacao.test.ts:75-94` (o `toEqual` dos totais): o título do teste em `:74` passa a "totais dos dois quadros, com a key; linha sem valor exigido é ignorada", porque não há mais rótulo desconhecido com `key: null` na fixture; o `toEqual` fica na mesma ordem e com os rótulos reais (`Atividades Complementares de Graduação(ACGs)`, `Componentes Curriculares Complementares de Graduação(CCCGs)`, `Demais Componentes Curriculares Obrigatórios de Graduação`, `Atividades Curriculares de Extensão Vinculadas (ACEVs)`), sem a linha `Carga Horária Total do Curso`;
  - `apps/server/src/routes/academic-routes.test.ts:52-54`: o espelho zod `AcademicResponse` ganha `course: z.object({ name: z.string(), curriculumVersion: z.string().nullable(), emec: z.string().nullable() }).strict().nullable()`; `:121`: `toEqual({ syncedAt: null, course: null, components: [], totals: [] })`; `:183`: o rótulo passa a `Atividades Complementares de Graduação(ACGs)`; `:187`: `toHaveLength(7)`;
  - `packages/core/src/db/migrations.test.ts:196-198`: os dois objetos passados a `replaceAcademicComponents` ganham `header: null, unknown: { categories: [], totals: [] }`.
- `apps/server/src/routes/academic-routes.test.ts`: `GET /api/academic` devolve `course` com os valores de ES. Um banco sem sync devolve `course: null`.
- `apps/server/src/guri-course-log.test.ts` (novo). Montagem igual a `apps/server/src/routes/academic-routes.test.ts:75-100` (mock em `beforeAll`, `POST /__reset` e `dataDir` temporário em `beforeEach`, `createTestApp` com `MoodleClient` e `GuriClient` reais), com uma diferença: o `logger` é o de `apps/server/src/moodle-proxy.test.ts:119-126`, um `createLogger` sobre um `Writable` que acumula cada linha em `logs: string[]`. Cada teste:
  1. quando usa cenário, faz `POST ${mock.url}/__scenario` com `{ name: 'guri-unknown-labels' }` **antes** do login, como `apps/server/src/sync.test.ts:191`;
  2. faz o login com `POST /api/session` (`0000000000` / `senha-teste`) e espera `ctx.scheduler.idle()`, como `loginAndSync` em `academic-routes.test.ts:109-117`;
  3. lê `userId = (await findUserByMatricula(t.server.registry, '0000000000'))!.id` (`apps/server/src/registry/users.ts`);
  4. filtra `courseLines` = linhas com `"event":"guri_course"` e `unknownLines` = linhas com `"event":"guri_unknown_labels"`, cada uma com `JSON.parse`.

  Casos:
  - mock padrão: `courseLines` tem exatamente 1 linha, com `course: 'ALES - CURSO DE ENGENHARIA DE SOFTWARE'`, `curriculumVersion: '2018T'`, `emec: '1103689'`, `curriculum: 'engenharia-de-software'` e `matchedBy: 'emec'`; `unknownLines` tem 0 linhas;
  - cenário `guri-unknown-labels`: `unknownLines` tem exatamente 1 linha, com `categories: ['Práticas Fictícias']`, `totals: ['Total Fictício']`, `hourGroups: ['Grupo Fictício']` e `missingHeader: true`; `courseLines` tem 0 linhas (sem `Curso:` não há cabeçalho);
  - curso não reconhecido: `createTestApp` recebe também `matricula: '0000000016'`, e o login usa `0000000016` / `senha-teste-outro` (aluno `desconhecido` de §7.1); o `userId` do passo 3 é lido com `'0000000016'`. `courseLines` tem exatamente 1 linha, com `course: 'XXXX - CURSO DE BACHARELADO FICTÍCIO'`, `curriculumVersion: '2099T'`, `emec: '999999'`, `curriculum: null` e `matchedBy: null`; `unknownLines` tem 0 linhas;
  - nos três casos, o texto bruto de cada linha de `courseLines` e `unknownLines` não contém a matrícula usada no login, `ALUNO TESTE` (prefixo dos dois nomes fictícios) nem `userId`. As outras linhas do log não entram nessa asserção.
- `apps/server/src/isolation.test.ts:138-141` não muda e continua garantindo que a lista do admin só tem `createdAt`, `id`, `lastSeenAt` e `matricula`.
- `packages/core/src/curricula/index.test.ts`:
  - `gradeCodes([{ code: 'A', kind: 'obrigatoria', idealSem: 1 }, { code: 'B', kind: 'cccg', idealSem: null }, { code: 'C', kind: 'estagio', idealSem: 0 }, { code: 'D', kind: 'tcc', idealSem: 8 }, { code: 'A', kind: 'obrigatoria', idealSem: 1 }, { code: 'E', kind: 'obrigatoria', idealSem: null }])` dá `['A', 'D']`;
  - **e-MEC certo:** para cada currículo `c` de `CURRICULA`, `findCurriculum({ emec: c.emec }, [])` dá `{ curriculum: c, matchedBy: 'emec' }`;
  - **e-MEC errado com códigos de Civil:** `findCurriculum({ emec: '000000' }, ENGENHARIA_CIVIL.components.map((x) => x.code))` dá `{ curriculum: ENGENHARIA_CIVIL, matchedBy: 'codes' }`; o mesmo com `{ emec: null }` e com `course` `null`;
  - **códigos de outro campus:** `findCurriculum({ emec: '999999' }, ['AL9101', 'AL9102', 'AL9103', 'AL9104', 'AL9105'])` dá `null`;
  - **empate:** `findCurriculum({ emec: null }, ['AL0363', 'AL0010'])` dá `{ curriculum: ENGENHARIA_CIVIL, matchedBy: 'codes' }`. Os dois códigos estão em Civil, Elétrica, Mecânica e Telecom (Anexos C a F), e Civil é o primeiro dos quatro em `CURRICULA`;
  - **metade exata não casa:** `findCurriculum({ emec: null }, ['AL0363', 'AL9101'])` dá `null`; `findCurriculum({ emec: null }, ['AL0363', 'AL0010', 'AL9101'])` dá Civil por `codes`;
  - **lista vazia:** `findCurriculum({ emec: '999999' }, [])` e `findCurriculum(null, [])` dão `null`;
  - **e-MEC vence os códigos:** `findCurriculum({ emec: '1103689' }, ENGENHARIA_CIVIL.components.map((x) => x.code))` dá `{ curriculum: ENGENHARIA_DE_SOFTWARE, matchedBy: 'emec' }`;
  - cada currículo: todo pré-requisito é código do próprio `components`; códigos sem repetição; os seis `emec` são distintos;
  - **dados por curso, literais:** `CURRICULA.map((c) => ({ slug: c.slug, emec: c.emec, displayName: c.displayName, cccgSlots: c.cccgSlots, shortcuts: c.shortcuts.map((s) => s.code), acgMinimum: c.acgMinimum, offerByParity: c.offerByParity, n: c.components.length }))` é `toEqual` a:

  | slug | emec | displayName | cccgSlots | shortcuts | acgMinimum | offerByParity | n |
  |---|---|---|---|---|---|---|---|
  | `engenharia-de-software` | `'1103689'` | `'Engenharia de Software'` | `[5, 6, 7, 8]` | `['AL0330', 'AL0334', 'AL0326']` | `36` | `true` | `33` |
  | `ciencia-da-computacao` | `'103441'` | `'Ciência da Computação'` | `[5, 5, 6, 7, 7, 7, 7, 7, 8, 8, 9]` | `['AL0493', 'AL0495', 'AL0506']` | `24` | `false` | `32` |
  | `engenharia-civil` | `'103445'` | `'Engenharia Civil'` | `[7, 8, 9]` | `['AL0375', 'AL0378', 'AL0381']` | `7.5` | `false` | `71` |
  | `engenharia-eletrica` | `'103447'` | `'Engenharia Elétrica'` | `[6, 7, 8]` | `['AL0363', 'AL0010', 'AL0413']` | `18` | `false` | `57` |
  | `engenharia-mecanica` | `'12250'` | `'Engenharia Mecânica'` | `[7, 8]` | `['AL0363', 'AL0010', 'AL0002']` | `15` | `false` | `60` |
  | `engenharia-de-telecomunicacoes` | `'5000908'` | `'Engenharia de Telecomunicações'` | `[9, 9]` | `['AL0363', 'AL0010', 'AL0021']` | `6` | `false` | `62` |

  O `n` é o número de linhas da tabela "Componentes" de cada anexo.
- `apps/web/src/routes/app/grade/grid.test.ts`. Os componentes vêm de um helper do próprio teste:

  ```ts
  const comp = (code: string, kind: AcademicComponent['kind'], idealSem: number | null, name = `NOME ${code}`): AcademicComponent =>
    ({ code, name, kind, ch: 0, situation: 'Não Vencido', status: 'nao_cursada', termLabel: null, idealSem, attempts: [] });
  /** Linhas do anexo do currículo, como o GURI as listaria: Sem. do anexo, kind pela seção "Dados do curso". */
  const rows = (c: Curriculum, sems: Record<string, number>, estagio: string[], tcc: string[]): AcademicComponent[] =>
    c.components.map((x) => comp(x.code, estagio.includes(x.code) ? 'estagio' : tcc.includes(x.code) ? 'tcc' : 'obrigatoria', sems[x.code]!));
  ```

  `sems`, `estagio` e `tcc` de cada curso são escritos no teste como literais copiados do anexo (coluna Sem.; linhas "Estágio" e "TCC" de "Dados do curso"). `CurriculumComponent` não tem semestre, por isso a tabela fica no teste. Casos:
  - **ES:** `buildGrid(rows(ES, semsA, ['AL0352'], ['AL0350', 'AL0351']), ENGENHARIA_DE_SOFTWARE)` tem 37 caixas, `semesters` `[1, …, 9]`, ids `cccg-5-1`, `cccg-6-1`, `cccg-7-1` e `cccg-8-1`, e `AL0331` com `area` `'comp'` e `prereqs` `['AL0323']`;
  - **CC sem semestre 7:** com todas as linhas do Anexo B (nenhuma tem Sem. 7), a coluna 7 existe e tem as 5 vagas `cccg-7-1` a `cccg-7-5`;
  - **CC sem estágio:** as chaves de `grid.areas` são `['obrigatoria', 'tcc', 'undef']`, nessa ordem;
  - **currículo nulo:** `buildGrid([comp('AL9101', 'obrigatoria', 1), comp('AL9102', 'obrigatoria', 2), comp('AL9105', 'estagio', 3)], null)` tem 3 caixas, todas com `prereqs` `[]` e `area` `'undef'`, nenhum id `cccg-*`, `showAreaFilters: false`, `areas` só com `undef` e `shortcuts` `[]`;
  - **fora do currículo:** ES + `comp('AL9999', 'obrigatoria', 1, 'COMPONENTE NOVO')` dá a caixa `AL9999` com nome `COMPONENTE NOVO`, `area` `'undef'` e posição depois das caixas do Anexo A no semestre 1; CC + o mesmo componente dá `area` `'obrigatoria'`;
  - **pré-requisito descartado:** ES sem a linha `AL0323` dá `AL0331` com `prereqs` `[]`;
  - **atalho ausente:** ES sem a linha `AL0334` dá `shortcuts` com ids `['AL0330', 'AL0326']`;
  - **componentes fora da grade:** `comp('X1', 'cccg', null)`, `comp('X2', 'acee', null)` e `comp('X3', 'obrigatoria', null)` não viram caixa;
  - **lista vazia:** `buildGrid([], ENGENHARIA_DE_SOFTWARE)` e `buildGrid([], null)` dão `boxes: []` e `semesters: []`;
  - **matchCurriculum:** `matchCurriculum(undefined)` dá `null`; com `{ syncedAt: 1, course: { name: 'X', curriculumVersion: null, emec: '103441' }, components: [], totals: [] }` dá Ciência da Computação por `emec`.
- `apps/web/src/lib/home.test.ts`, no `describe('homeHours (arco das horas)')`, um caso novo com o helper `total` que já existe ali (`home.test.ts:219-224`):

  ```ts
  const h = homeHours(
    { groups: [{ grupo: 'ACG - Grupo I', periodo: '2026/1', chSolicitada: 30, chAprovada: 26 }] },
    [total('acg', 180), total('acee', 60), total('acee', 20)],
  );
  expect(h.approved).toBe(26);
  expect(h.pct).toBeCloseTo((26 / 260) * 100, 10);
  ```

  `homeHours` já soma todos os totais `acg` e `acee` (`apps/web/src/lib/home.ts:158-160`); o caso trava esse comportamento para "Unipampa na Comunidade". `home.ts` não muda.

### 8.2 Ids de ES nos E2E

Os ids da grade passam do apelido de ES ao código do GURI:

| Antes | Depois |
|---|---|
| lm, md, ap, rp1 | AL0324, AL0325, AL0323, AL0326 |
| bd, poo, rp2, ihc, cs | AL0327, AL0330, AL0331, AL0329, AL0328 |
| aoc, ed, lf, aps, rp3, ic | AL0333, AL0334, AL0336, AL0332, AL0337, AL0335 |
| pe, apa, so, pqs, rp4, vv | AL0022, AL0338, AL0341, AL0340, AL0343, AL0342 |
| rc, ma, rp5, ae | AL0344, AL0345, AL0346, AL0104 |
| mpa, rp6 | AL0339, AL0347 |
| ee, el, tcc1 | AL0125, AL0348, AL0350 |
| tc, tcc2 | AL0349, AL0351 |
| eo | AL0352 |
| cccg5, cccg6, cccg7, cccg8 | cccg-5-1, cccg-6-1, cccg-7-1, cccg-8-1 |

### 8.3 E2E que mudam

- `grade.spec.ts:21`: continua 37 (33 componentes + 4 vagas).
- `grade.spec.ts:41`, "POO selecionada": com os pré-requisitos do Anexo A, `AL0330` fica Selecionada e `AL0323` fica Pré-requisito. Ficam Bloqueadas só `AL0343`, `AL0346` e `AL0347`. `AL0334`, `AL0332` e `AL0338` não têm estado, porque o PPC não põe POO como pré-requisito delas. `AL0324` segue sem estado.
- `grade.spec.ts`: novo teste: `[data-course-badge]` tem o texto "Engenharia de Software"; `[data-grade-hint]` existe (1) com o texto "Clique em uma cadeira para ver requisitos e o que ela tranca."; os atalhos são `AL0330` "Testar POO", `AL0334` "Testar Estruturas" e `AL0326` "Testar RP I"; os filtros de área são `all`, `math`, `comp`, `es`, `prof` e `undef`; há 9 `[data-semester-offer]`, e o de `[data-semester="2"]` tem o texto "Par"; depois de `click('[data-course-id="AL0330"]')`, `[data-insp-sem]` tem o texto "2º Semestre · Oferta Par" e `[data-insp-impact]` contém "só reabre em semestre par".
- `academic.spec.ts:20-134` (os quatro testes do `describe('Grade com a situação do GURI')`, inclusive o de axe, que usa `md` e `lm` em `:119`, `:124` e `:128`): mesmas asserções, com os ids de §8.2 em todo seletor e em toda chamada de `status`, `nodeState` e `bg`. O título dos testes muda só nos apelidos (ex.: "md e lf reprovadas…" vira "AL0325 e AL0336 reprovadas…"). As vagas `cccg-5-1` a `cccg-8-1` seguem sem `data-status` e sem `[data-academic]`.
- `academic.spec.ts:82`, "`/api/academic` respondendo 500":
  - ficam como estão `:83-100` (viewport, abrir Configurações, trocar o `fetch`, clicar na Grade), `await wait('[data-grade-page]')` (`:101`), o comentário e `await until('window.__academicCalls >= 2', 15000)` (`:102-103`) e `await wait(500)` (`:104`);
  - as linhas `:105-113` (de `expect(await count('[data-course-id][data-status]'))` até a asserção do texto de `[data-academic]`) saem e no lugar entram:

  ```ts
  expect(await text('[data-grade-empty]')).toBe('Sincronize o GURI para ver a sua grade.');
  expect(await count('[data-course-id]')).toBe(0);
  expect(await count('[data-area-filter]')).toBe(0);
  expect(await count('[data-inspector]')).toBe(0);
  expect(await count('[data-course-badge]')).toBe(0);
  expect(await count('[data-grade-hint]')).toBe(0);
  ```

  - o título passa a "com /api/academic respondendo 500, a Grade mostra só a frase de sincronizar".
- `academic.spec.ts:192-210` não muda. ES tem mínimo 36 e acg 360, e o texto continua "Mínimo de 36 h nos grupos I, II e IV. O resto, até 360 h, vale de qualquer grupo. Horas da Unipampa Cidadã não contam como ACG.".
- `academic.spec.ts:144-169` não muda: a soma das linhas continua 3300 h.
- **`design-port.spec.ts` não muda** (pergunta do operador na decisão 4). Ele não compara cor nem pixel. Só grava o par `par-grade-{html,app}-{light,dark}.png` (`apps/web/e2e/design-port.spec.ts:121-156`) e confere textos de exemplo e o CloudBackdrop.
  - A correção de AL0331 aparece só no par gravado. No `.html` aprovado, a bolinha da caixa "Resolução de Problemas II" é `var(--area-es)` e a caixa não tem pré-requisito (`docs/designs/grade-curricular/grade_curricular.html:552`). No app, ela fica `var(--area-comp)` e ganha a linha de pré-requisito de AL0323.
  - As outras diferenças do par são os pré-requisitos corrigidos de §8.3 e os nomes de AL0338 e AL0348.
  - Essa divergência foi aceita pelo operador (decisão 4) e fica registrada no PR.
  - Nenhuma asserção de cor de caixa existe hoje. As de `academic.spec.ts:37-44` comparam `backgroundColor` e `boxShadow` por situação, não por área, e seguem iguais com os ids novos.

### 8.4 E2E novo (`apps/web/e2e/grade-courses.spec.ts`)

`apps/web/e2e/support/fixture.ts` exporta:

```ts
export const COURSE_STUDENTS = {
  cc: { username: '0000000011', password: 'senha-teste-cc' },
  civil: { username: '0000000012', password: 'senha-teste-civil' },
  eletrica: { username: '0000000013', password: 'senha-teste-eletrica' },
  mecanica: { username: '0000000014', password: 'senha-teste-mecanica' },
  telecom: { username: '0000000015', password: 'senha-teste-telecom' },
  desconhecido: { username: '0000000016', password: 'senha-teste-outro' },
} as const;
```

As chaves são as da coluna "Aluno" da tabela abaixo. Cada teste faz `loginViaApi(aluno)`, espera a sincronização terminar (o mesmo `waitSyncIdle` do `beforeEach`, `fixture.ts:204-223`) e abre a página.

| Aluno | `[data-course-badge]` | `[data-semester]` | `[data-course-id]` | Seleção e efeito | Atalhos |
|---|---|---|---|---|---|
| cc | Ciência da Computação | 9 | 43 | `AL0506`: `AL0493` Pré-requisito | AL0493, AL0495, AL0506 |
| civil | Engenharia Civil | 10 | 74 | `AL0381`: `AL0375` Pré-requisito | AL0375, AL0378, AL0381 |
| eletrica | Engenharia Elétrica | 10 | 60 | `AL0009`: `AL0002` Pré-requisito | AL0363, AL0010, AL0413 |
| mecanica | Engenharia Mecânica | 10 | 62 | `AL0010`: `AL0363` Pré-requisito | AL0363, AL0010, AL0002 |
| telecom | Engenharia de Telecomunicações | 10 | 64 | `AL0010`: `AL0363` Pré-requisito | AL0363, AL0010, AL0021 |
| desconhecido | XXXX - CURSO DE BACHARELADO FICTÍCIO | 4 | 5 | `AL9103`: nenhuma caixa com `data-node-state` além dela | nenhum |

- Filtros de área: `cc` tem `all`, `obrigatoria`, `tcc` e `undef`; `civil`, `eletrica`, `mecanica` e `telecom` têm `all`, `obrigatoria`, `estagio`, `tcc` e `undef`; `desconhecido` só tem `all`.
- Horas:
  - aluno `civil`: `[data-acg-group="I"] [data-acg-group-hours]` = `20 / 7,5 h`, e o parágrafo contém "Mínimo de 7,5 h nos grupos I, II e IV. O resto, até 75 h, vale de qualquer grupo.";
  - aluno `eletrica`: `[data-graduation-row="acee"]` tem "Extensão – Unipampa Cidadã e na Comunidade (ACEE)" e `0 / 80 h`;
  - aluno `desconhecido`: 0 `[data-acg-groups]` e 1 `[data-graduation-total]` (o quadro "Pra se formar" continua).
- Oferta (decisão 15): aluno `civil`: 0 `[data-semester-offer]`; depois de `click('[data-course-id="AL0381"]')`, `[data-insp-sem]` tem o texto "5º Semestre" e `[data-insp-impact]` termina em "em cascata." e não contém "semestre". Aluno `desconhecido`: 0 `[data-semester-offer]`.
- Snap e axe do aluno `civil`, num teste próprio, só no tema claro:

  ```ts
  await viewport(1440, 900);
  await theme('light');
  await open('/app/grade');
  await wait('[data-grade-page]');
  await wait('[data-course-id="AL0381"]');
  await snap('grade-civil', { settleMs: 800 });
  await axe({ skipContrast: true });
  ```

  Sem tema escuro e sem axe com contraste ligado: as cores e o contraste são os da grade de ES, já cobertos por `academic.spec.ts`.
- **Custo no E2E completo:** estimativa de 3 min a mais. São 6 alunos e o teste de snap/axe, e cada aluno faz login, sync no mock e abre Grade e Horas, cerca de 20 a 30 s por aluno. A task 5.2 mede o tempo real do arquivo na saída do `pnpm e2e grade-courses` e registra no PR.

## 9. Documentação

`docs/arquitetura.md`: a tabela de rotas (`docs/arquitetura.md:322-339`) não muda. A frase entra como parágrafo novo, fora da tabela, logo depois da última linha dela (`| /admin | … |`, `:339`) e antes do parágrafo de `RequireSession`, separada por uma linha em branco de cada lado: "A grade vem da Integralização do aluno; pré-requisitos, vagas de CCCG e atalhos vêm de `packages/core/src/curricula/`, um arquivo por curso de Alegrete. Atualizar quando o PPC mudar = editar o arquivo do curso citando a página do PPC."

## 10. Homologação (antes da entrega)

A validação real é na homologação da fase M, com alunos de outros cursos, depois do deploy desta change.

1. Depois que cada aluno de outro curso sincronizar, o operador lê no servidor as linhas `guri_course` e `guri_unknown_labels` (`journalctl -u faculdoug`).
2. Para cada curso, registrar no PR:
   - o par Curso/Versão e o e-MEC lido;
   - os campos `curriculum` e `matchedBy` da linha (casou por `emec`, por `codes` ou não casou);
   - os rótulos não reconhecidos.
3. O aluno confere a própria grade e as Horas e relata ao operador. O operador não vê dado acadêmico.
4. e-MEC diferente do anexo, rótulo novo ou componente sem semestre ideal vira emenda desta change, com o valor real.

## 11. Riscos

| Risco | Mitigação |
|---|---|
| e-MEC no GURI diferente do PPC para algum curso (só ES foi visto) | Casamento por códigos (decisão 13); log `guri_course` com `matchedBy: 'codes'`; emenda com o e-MEC real |
| Aluno de outro campus com códigos parecidos | Casa só com mais da metade das caixas em comum; metade exata não casa |
| Rótulos de categoria, total ou grupo de horas diferentes nos outros cursos | Log `guri_unknown_labels`; o parser não quebra (`outro`, `null`) |
| Pré-requisito do PPC lido errado | Só entrou o que foi lido em texto sem ambiguidade; o resto ficou fora (anexos) |
| Aluno de matriz antiga com códigos diferentes | A grade vem da Integralização dele; códigos fora do anexo ficam sem seta |
| Aluno com componente obrigatório sem período ideal | Fica fora da grade; aparece na homologação e vira emenda |
| Cabeçalho da Integralização com rótulo diferente de `Curso:` | `guri_unknown_labels` com `missingHeader: true`; a grade casa por códigos, sem selo se não casar, até a emenda |
| CH do componente não vem do GURI | A grade não mostra CH; nada lê `ch` para a grade |
## Anexo A. Engenharia de Software

Fonte: PPC 2018, atualização 18.4.4 (abril de 2025), https://dspace.unipampa.edu.br/bitstream/riu/100/16/PPC%20Engenharia%20Software%20.pdf. As páginas são do PDF.

### Dados do curso

- `slug`: `engenharia-de-software`
- `displayName`: `Engenharia de Software`
- `emec`: `1103689`
- `cccgSlots`: `[5, 6, 7, 8]` (4 caixas de 120 h, 480 h (PDF pp. 57-58, 61))
- `shortcuts`: `AL0330` "Testar POO", `AL0334` "Testar Estruturas", `AL0326` "Testar RP I"
- `acgMinimum`: `36`; `acgGroupIIINote`: "não obrigatório: a Unipampa Cidadã já cobre" (ACG: 360 h; I, II e IV: 36 h; III: 0 (Apêndice A, Art. 5º, PDF pp. 249-250; Tabela 16, p. 65))
- Estágio: AL0352. TCC: AL0350, AL0351.
- `areas`: `ES_AREAS` (§6.1). Coluna Área: `math` = FM, `comp` = FC, `es` = ES, `prof` = CP (eixos do PPC).

### Componentes

| Código | Nome | Sem. | Área | Pré-requisitos | Fonte (PDF p.) |
|---|---|---|---|---|---|
| AL0324 | Lógica Matemática | 1 | `math` | — | 56 (Tab.); 88 (Ementário) |
| AL0325 | Matemática Discreta | 1 | `math` | — | 56 (Tab.); 89 (Ementário) |
| AL0323 | Algoritmos e Programação | 1 | `comp` | — | 56 (Tab.); 87 (Ementário) |
| AL0326 | Resolução de Problemas I | 1 | `es` | — | 56 (Tab.); 90 (Ementário) |
| AL0327 | Banco de Dados | 2 | `comp` | — | 56 (Tab.); 92 (Ementário) |
| AL0330 | Programação Orientada a Objetos | 2 | `comp` | AL0323 | 56 (Tab.); 95 (Ementário) |
| AL0331 | Resolução de Problemas II | 2 | `comp` | AL0323 | 56 (Tab.); 96 (Ementário) |
| AL0329 | Interação Humano-Computador | 2 | `es` | — | 56 (Tab.); 94 (Ementário) |
| AL0328 | Computação e Sociedade | 2 | `prof` | — | 56 (Tab.); 93 (Ementário) |
| AL0333 | Arquitetura e Organização de Computadores | 3 | `comp` | — | 56 (Tab.); 99 (Ementário) |
| AL0334 | Estruturas de Dados | 3 | `comp` | AL0323 | 56 (Tab.); 100 (Ementário) |
| AL0336 | Linguagens Formais | 3 | `comp` | — | 56 (Tab.); 102 (Ementário) |
| AL0332 | Análise e Projeto de Software | 3 | `es` | — | 56 (Tab.); 98 (Ementário) |
| AL0337 | Resolução de Problemas III | 3 | `es` | AL0323 | 56 (Tab.); 103 (Ementário) |
| AL0335 | Inovação e Criatividade | 3 | `prof` | — | 56 (Tab.); 101 (Ementário) |
| AL0022 | Probabilidade e Estatística | 4 | `math` | — | 57 (Tab.); 106 (Ementário) |
| AL0338 | Análise e Projeto de Algoritmos | 4 | `comp` | AL0334 | 57 (Tab.); 104 (Ementário) |
| AL0341 | Sistemas Operacionais | 4 | `comp` | — | 57 (Tab.); 108 (Ementário) |
| AL0340 | Processo e Qualidade de Software | 4 | `es` | — | 57 (Tab.); 107 (Ementário) |
| AL0343 | Resolução de Problemas IV | 4 | `es` | AL0330, AL0332 | 57 (Tab.); 110 (Ementário) |
| AL0342 | Verificação e Validação | 4 | `es` | — | 57 (Tab.); 109 (Ementário) |
| AL0344 | Redes de Computadores | 5 | `comp` | — | 57 (Tab.); 114 (Ementário) |
| AL0345 | Medição e Análise | 5 | `es` | — | 57 (Tab.); 113 (Ementário) |
| AL0346 | Resolução de Problemas V | 5 | `es` | AL0326, AL0330, AL0332, AL0331 | 57 (Tab.); 115 (Ementário) |
| AL0104 | Administração e Empreendedorismo | 5 | `prof` | — | 57 (Tab.); 111 (Ementário) |
| AL0339 | Metodologia da Pesquisa Acadêmica | 6 | `es` | — | 57 (Tab.); 116 (Ementário) |
| AL0347 | Resolução de Problemas VI | 6 | `es` | AL0326, AL0330, AL0332, AL0331 | 57 (Tab.); 117 (Ementário) |
| AL0125 | Engenharia Econômica | 7 | `prof` | — | 58 (Tab.); 118 (Ementário) |
| AL0348 | Ética e Legislação em Computação | 7 | `prof` | — | 58 (Tab.); 120 (Ementário) |
| AL0350 | Trabalho de Conclusão de Curso I | 7 | `es` | AL0339 | 58 (Tab.); 121 (Ementário) |
| AL0349 | Teoria da Computação | 8 | `comp` | AL0325 | 58 (Tab.); 122 (Ementário) |
| AL0351 | Trabalho de Conclusão de Curso II | 8 | `es` | AL0350 | 58 (Tab.); 123 (Ementário) |
| AL0352 | Estágio Obrigatório | 9 | `prof` | — | 58 (Tab.); 124 (Ementário) |

### Pré-requisitos fora da tabela

- AL0339 Metodologia da Pesquisa Acadêmica: PR impresso como "Anteprojeto de TCC Aprovado" (Tabela 7, PDF p. 57) e "Anteprojeto de TCC aprovado" (Ementário, PDF p. 116). Não é componente nem código. Excluída (não é aresta).
- AL0352 Estágio Obrigatório: PR impresso como "1650 horas Integralizadas" (Tabela 10, PDF p. 58) e "Ter 1650 horas integralizadas no curso" (Ementário, PDF p. 124). Exigência em horas, não código. Excluída. (Mesma regra em Apêndice B Art. 1º, citada em es.md, PDF p. 258; não reli.)
- Figura 6 (grafo com setas, PDF p. 59): não usada. Nenhum pré-requisito veio de seta, cor ou coordenada. Não comparei as setas com as tabelas; nenhum conflito entre Tabelas 2 a 10 e Ementário foi encontrado.
- Pré-requisitos de CCCGs (ex.: AL2187, AL2188 exigem AL0330, Ementário PDF pp. 135+) ficam fora do escopo (não estão na matriz obrigatória).

Arestas excluídas: 2 (AL0339 e AL0352, ambas não-código).

## Anexo B. Ciência da Computação

Fonte: PPC 2023 (janeiro de 2023), https://repositorio.unipampa.edu.br/server/api/core/bitstreams/c13b38ad-1313-40ad-a048-78778fea3e4c/content (handle riu/97). As páginas são do PDF.

### Dados do curso

- `slug`: `ciencia-da-computacao`
- `displayName`: `Ciência da Computação`
- `emec`: `103441`
- `cccgSlots`: `[5, 5, 6, 7, 7, 7, 7, 7, 8, 8, 9]` (11 caixas de 60 h, 660 h (Figura 4, PDF p. 59; Tabela 2, p. 58))
- `shortcuts`: `AL0493` "Testar Algoritmos", `AL0495` "Testar Fundamentos de Matemática", `AL0506` "Testar Estruturas de Dados I"
- `acgMinimum`: `24`; `acgGroupIIINote`: "sem mínimo" (ACG: 240 h; I, II e IV: 24 h; III sem mínimo (Apêndice A, art. 5º, PDF p. 368))
- Estágio: —. TCC: AL0350, AL0351.
- `areas`: `null` (legenda por categoria, §6.3).

### Componentes

| Código | Nome | Sem. | Pré-requisitos | Fonte (PDF p.) |
|---|---|---|---|---|
| AL0493 | Algoritmos e Programação para Computação | 1 | — | 58; ementa 86 |
| AL0494 | Introdução à Computação | 1 | — | 58; ementa 88 |
| AL0013 | Circuitos Digitais | 1 | — | 58; ementa 90 |
| AL0495 | Fundamentos de Matemática para Computação | 1 | — | 58; ementa 92 |
| AL0324 | Lógica Matemática | 1 | — | 58; ementa 94 |
| AL0506 | Estruturas de Dados I | 2 | AL0493 | 58; ementa 97 |
| AL0023 | Arquitetura e Organização de Computadores I | 2 | — | 58; ementa 99 |
| AL0002 | Geometria Analítica | 2 | — | 58; ementa 101 |
| AL0496 | Cálculo para Computação I | 2 | AL0495 | 58; ementa 103 |
| AL0348 | Ética e Legislação em Computação | 2 | — | 58; ementa 105 |
| AL0335 | Inovação e Criatividade | 2 | — | 58; ementa 107 |
| AL0507 | Estruturas de Dados II | 3 | AL0506 | 58; ementa 110 |
| AL0050 | Programação Orientada a Objetos | 3 | AL0506 | 58; ementa 112 |
| AL0508 | Arquitetura e Organização de Computadores II | 3 | — | 58; ementa 114 |
| AL0009 | Álgebra Linear | 3 | — | 58; ementa 116 |
| AL0497 | Cálculo para Computação II | 3 | AL0496 | 58; ementa 118 |
| AL0498 | Estruturas de Dados III | 4 | AL0506 | 58; ementa 121 |
| AL0499 | Teoria dos Grafos | 4 | AL0495, AL0506 | 58; ementa 123 |
| AL0509 | Projeto e Análise de Algoritmos | 4 | AL0495, AL0506 | 58; ementa 125 |
| AL0510 | Sistemas Operacionais | 4 | — | 58; ementa 127 |
| AL0022 | Probabilidade e Estatística | 4 | — | 58; ementa 129 |
| AL0336 | Linguagens Formais | 5 | AL0495 | 58; ementa 132 |
| AL0069 | Inteligência Artificial | 5 | — | 58; ementa 134 |
| AL0500 | Banco de Dados | 5 | — | 58; ementa 136 |
| AL0511 | Redes de Computadores | 5 | — | 58; ementa 138 |
| AL0501 | Teoria da Computação | 6 | AL0495 | 58; ementa 141 |
| AL0512 | Computação Gráfica | 6 | — | 58; ementa 143 |
| AL0504 | Engenharia de Software | 6 | — | 58; ementa 145 |
| AL0502 | Interação Humano-Computador | 6 | — | 58; ementa 147 |
| AL0503 | Metodologia Científica | 6 | — | 58; ementa 149 |
| AL0350 | Trabalho de Conclusão de Curso I | 8 | — | 58; ementa 153 |
| AL0351 | Trabalho de Conclusão de Curso II | 9 | AL0350 | 58; ementa 155 |

### Pré-requisitos fora da tabela

1. Pré-requisitos "desejáveis" (setas pontilhadas) da Figura 4: só existem na figura; o texto extraído não permite identificar origem/destino. Legenda e descrição: p.57 e p.59. Excluídos todos.
2. AL0350 TCC I: "Ter 1600 horas integralizadas no curso" (ementa p.153; Norma de TCC art. 30, 50% de 3200 h, p.395). Pré-requisito de carga horária, não de código. Mantido fora da coluna de códigos.
3. AL0350 TCC I: Metodologia Científica (AL0503) é apenas "sugerido" (Norma de TCC art. 30, parágrafo único, p.395). Não é requisito.
4. Quebra de pré-requisito (Apêndice H, p.413-414): regra de exceção, não pré-requisito. Não se aplica a TCC (art. 3º §2º IV, p.414).
5. Nenhum conflito encontrado entre Tabela 2 (p.58) e ementas para os 32 componentes; portanto nenhuma aresta excluída por conflito. Tabela 2 exibe a coluna "Requisitos Obrigatórios" (p.58).

Contagem de exclusões: 3 itens de pré-requisito (1 grupo de figura, 1 de horas, 1 de "sugerido") mais 1 regra de exceção citada.

## Anexo C. Engenharia Civil

Fonte: PPC 2023, https://repositorio.unipampa.edu.br/bitstreams/325cd660-0453-4929-88ac-01d465d4b8b1/download (handle riu/99). As páginas são do PDF.

### Dados do curso

- `slug`: `engenharia-civil`
- `displayName`: `Engenharia Civil`
- `emec`: `103445`
- `cccgSlots`: `[7, 8, 9]` (3 caixas, 180 h no total (Tabela 4, PDF p. 60; Tabela 5, pp. 64-66; p. 70))
- `shortcuts`: `AL0375` "Testar Resistência dos Materiais I", `AL0378` "Testar Geologia de Engenharia", `AL0381` "Testar Resistência dos Materiais II"
- `acgMinimum`: `7.5`; `acgGroupIIINote`: "sem mínimo" (ACG: 75 h; I, II e IV: 7,5 h; III sem mínimo (Apêndice C, Tabela 15, PDF p. 349))
- Estágio: AL0410. TCC: AL0148, AL0157.
- `areas`: `null` (legenda por categoria, §6.3).
- Pré-requisitos "concomitantes" (`*`) ficaram fora: AL0385 ← AL0037 e AL0142 ← AL0397 (Tabela 5, pp. 63 e 66).

### Componentes

| Código | Nome | Sem. | Pré-requisitos | Fonte (PDF p.) |
|---|---|---|---|---|
| AL0362 | Introdução à Engenharia Civil | 1 | — (fora, lista abaixo) | 61 |
| AL0002 | Geometria Analítica | 1 | — (fora, lista abaixo) | 61 |
| AL0363 | Cálculo I | 1 | — (fora, lista abaixo) | 61 |
| AL0007 | Desenho Técnico | 1 | — (fora, lista abaixo) | 61 |
| AL0364 | Geometria Descritiva | 1 | — (fora, lista abaixo) | 61 |
| AL0005 | Algoritmos e Programação | 1 | — (fora, lista abaixo) | 61 |
| AL0365 | Práticas de Extensão em Engenharia Civil I | 1 | — (fora, lista abaixo) | 61 |
| AL0366 | Química Geral e Experimental | 2 | — (fora, lista abaixo) | 61 |
| AL0009 | Álgebra Linear | 2 | — (fora, lista abaixo) | 61 |
| AL0010 | Cálculo II | 2 | — (fora, lista abaixo) | 61 |
| AL0367 | Desenho Técnico Civil e Digital | 2 | — (fora, lista abaixo) | 61 |
| AL0368 | Segurança e Saúde no Trabalho | 2 | — (fora, lista abaixo) | 61 |
| AL0003 | Física I | 2 | — (fora, lista abaixo) | 61 |
| AL0369 | Práticas de Extensão em Engenharia Civil II | 2 | — (fora, lista abaixo) | 61 |
| AL0015 | Mecânica Geral | 3 | — (fora, lista abaixo) | 62 |
| AL0371 | Ciência dos Materiais | 3 | — (fora, lista abaixo) | 62 |
| AL0022 | Probabilidade e Estatística | 3 | — (fora, lista abaixo) | 62 |
| AL0019 | Equações Diferenciais I | 3 | — (fora, lista abaixo) | 62 |
| AL0372 | Sistemas de Transportes | 3 | — (fora, lista abaixo) | 62 |
| AL0011 | Física II | 3 | — (fora, lista abaixo) | 62 |
| AL0374 | Práticas de Extensão em Engenharia Civil III | 3 | — (fora, lista abaixo) | 62 |
| AL0375 | Resistência dos Materiais I | 4 | — (fora, lista abaixo) | 62 |
| AL0376 | Materiais de Construção Civil I | 4 | — (fora, lista abaixo) | 62 |
| AL0377 | Estruturas Isostáticas | 4 | — (fora, lista abaixo) | 62 |
| AL0046 | Topografia e elementos de Geodésia | 4 | — (fora, lista abaixo) | 62 |
| AL0378 | Geologia de Engenharia | 4 | — (fora, lista abaixo) | 62 |
| AL0038 | Fenômenos de Transferência | 4 | — (fora, lista abaixo) | 62 |
| AL0379 | Engenharia de Tráfego | 4 | — (fora, lista abaixo) | 62 |
| AL0380 | Introdução à Engenharia Econômica | 4 | — (fora, lista abaixo) | 62 |
| AL0381 | Resistência dos Materiais II | 5 | AL0375 | 63 |
| AL0382 | Materiais de Construção Civil II | 5 | AL0376 | 63 |
| AL0109 | Hidrologia | 5 | AL0022 | 63 |
| AL0170 | Hidráulica Geral | 5 | AL0038 | 63 |
| AL0383 | Mecânica dos Solos I | 5 | AL0378 | 63 |
| AL0063 | Projeto de Estruturas Viárias | 5 | AL0367, AL0046 | 63 |
| AL0006 | Eletrotécnica | 5 | — | 63 |
| AL0037 | Cálculo Numérico | 5 | AL0005, AL0009, AL0010 | 63 |
| AL0384 | Estruturas Hiperestáticas | 6 | AL0377, AL0381 | 63 |
| AL0089 | Construção Civil I | 6 | AL0382 | 63 |
| AL0385 | Ações e Segurança das Estruturas | 6 | AL0381 | 63 |
| AL0163 | Instalações Hidráulicas Prediais | 6 | AL0109, AL0170 | 63 |
| AL0386 | Mecânica dos Solos II | 6 | AL0383 | 63 |
| AL0086 | Terraplanagem e movimentação de terra | 6 | AL0383, AL0063 | 63 |
| AL0081 | Instalações Elétricas Prediais | 6 | AL0006 | 64 |
| AL0171 | Arquitetura | 6 | AL0367 | 64 |
| AL0388 | Concreto Armado I | 7 | AL0381, AL0037, AL0385 | 64 |
| AL0389 | Construção Civil II | 7 | AL0089 | 64 |
| AL0390 | Fundamentos da Gestão Ambiental | 7 | — | 64 |
| AL0391 | Sistemas de Saneamento Básico I | 7 | AL0109, AL0170 | 64 |
| AL0392 | Obras de Terra | 7 | AL0386 | 64 |
| AL0393 | Materiais de Estruturas Viárias | 7 | AL0383, AL0086 | 64 |
| AL0394 | Administração | 7 | AL0380 | 64 |
| AL0395 | Práticas de Extensão em Engenharia Civil VII | 7 | AL0374 | 64 |
| AL0396 | Concreto Armado II | 8 | AL0388, AL0384 | 64 |
| AL0397 | Orçamento e Programação de Obras | 8 | AL0389, AL0081, AL0163 | 65 |
| AL0398 | Estruturas de Madeira | 8 | AL0384, AL0385 | 65 |
| AL0399 | Sistemas de Saneamento Básico II | 8 | AL0391 | 65 |
| AL0400 | Fundações | 8 | AL0392 | 65 |
| AL0401 | Estruturas Viárias e Mecânica dos Pavimentos | 8 | AL0372, AL0393 | 65 |
| AL0402 | Empreendedorismo | 8 | AL0394 | 65 |
| AL0403 | Práticas de Extensão em Engenharia Civil VIII | 8 | AL0374 | 65 |
| AL0404 | Concreto Armado III | 9 | AL0396 | 65 |
| AL0405 | Gerenciamento de Obras | 9 | AL0394, AL0397 | 65 |
| AL0406 | Estruturas de Aço | 9 | AL0384, AL0385 | 65 |
| AL0407 | Patologia das Construções | 9 | AL0389 | 65 |
| AL0148 | Trabalho de Conclusão de Curso I | 9 | — | 65 |
| AL0142 | Legislação, Ética e Exercício Profissional da Engenharia | 9 | — | 66 |
| AL0408 | Projeto Integrado | 9 | AL0396, AL0399, AL0171, AL0400 | 66 |
| AL0409 | Práticas de Extensão em Engenharia Civil IX | 9 | AL0395 | 66 |
| AL0410 | Estágio Supervisionado | 10 | — | 66 |
| AL0157 | Trabalho de Conclusão de Curso II | 10 | AL0148 | 66 |

### Pré-requisitos fora da tabela

##### A. Semestres 1 a 4, pp.61-62: texto plano deslocado

Na p.61 os códigos do 2º semestre aparecem nas linhas do 1º (ex.: "AL0002 / AL0363" ao lado de AL0005, "AL0007, AL0364" ao lado de AL0365, "AL0363" ao lado de "Total do Primeiro Semestre") e as linhas do 2º semestre quase não têm código de pré-requisito. Na p.62 cada código aparece meia linha acima ou abaixo da linha do componente (ex.: AL0371 aparece ao lado de "AL0010", AL0022 ao lado de "-"). Atribuir exige coordenadas. Os candidatos abaixo vêm de reconstrução por coordenadas, não foram confirmados e não entram na tabela:

| Componente | Candidato (não confirmado) | Motivo | Página |
|---|---|---|---|
| AL0009 Álgebra Linear | AL0002 | texto plano deslocado | 61 |
| AL0010 Cálculo II | AL0363 | texto plano deslocado | 61 |
| AL0367 Desenho Técnico Civil e Digital | AL0007, AL0364 | texto plano deslocado | 61 |
| AL0003 Física I | AL0363 | texto plano deslocado | 61 |
| AL0369 Práticas de Extensão em Engenharia Civil II | AL0365 | texto plano deslocado | 61 |
| AL0015 Mecânica Geral | AL0003 | texto plano deslocado | 62 |
| AL0371 Ciência dos Materiais | AL0366 | texto plano deslocado | 62 |
| AL0022 Probabilidade e Estatística | AL0010 | texto plano deslocado | 62 |
| AL0019 Equações Diferenciais I | AL0010 | texto plano deslocado | 62 |
| AL0011 Física II | AL0003 | texto plano deslocado | 62 |
| AL0374 Práticas de Extensão em Engenharia Civil III | AL0365 | texto plano deslocado | 62 |
| AL0375 Resistência dos Materiais I | AL0015 | texto plano deslocado | 62 |
| AL0376 Materiais de Construção Civil I | AL0371 | texto plano deslocado | 62 |
| AL0377 Estruturas Isostáticas | AL0015 | texto plano deslocado | 62 |
| AL0046 Topografia e elementos de Geodésia | AL0002 | texto plano deslocado | 62 |
| AL0038 Fenômenos de Transferência | AL0010, AL0011 | texto plano deslocado | 62 |
| AL0379 Engenharia de Tráfego | AL0372 | texto plano deslocado | 62 |
| AL0380 Introdução à Engenharia Econômica | AL0022 | texto plano deslocado | 62 |

Componentes dos semestres 1 a 4 sem candidato (AL0362, AL0002, AL0363, AL0007, AL0364, AL0005, AL0365, AL0366, AL0368, AL0372, AL0378): a tabela imprime "-" em várias linhas do 1º semestre, mas as posições também estão deslocadas, então "sem pré-requisito" não é confirmável. Na p.61 o texto até mostra "AL0365" ao lado de AL0366 e "AL0002, AL0363" ao lado de AL0005, em posições que não permitem atribuir com certeza. Páginas: 61 (1º, 2º), 62 (3º, 4º).

##### B. Pré-requisitos por percentual de carga horária

- AL0148 TCC I: Tabela 5 imprime `**` ("Ter vencido cinquenta por cento da carga horária dos Componentes Curriculares Obrigatórios do Curso", nota de rodapé), p.65 e p.66. Conflito dentro do PPC: o texto da seção de TCC diz "aprovação ou aproveitamento em 80% da carga horária das disciplinas do curso" (p.81); o Apêndice A, Art. 3º, I, diz 50% "da carga horária das disciplinas específicas obrigatórias" (p.330). Três regras distintas. A planilha do site também mostra 80%.
- AL0410 Estágio Supervisionado: Tabela 5 imprime `**` (50% da CH dos obrigatórios), p.66. O regulamento de estágio diz 50% "da carga horária das disciplinas específicas do curso" (p.343). Base de cálculo diferente. A planilha do site mostra 80%.

##### C. Conflitos
- Nenhum pré-requisito dos semestres 5 a 10 conflita com outra parte do PPC. AL0157 recebe AL0148 como pré-requisito em Tabela 5 (p.66), no texto (p.81, "pré-requisito obrigatório que o aluno tenha cursado ... TCC I") e no Apêndice A Art. 3º, II (p.330). Mantido.
- AL0385 (AL0037*) e AL0142 (AL0397*) têm `*` (concomitante) impresso colado ao código (p.63 e p.66). Por decisão desta change (Dados do curso), esses dois ficam fora. AL0388 lista AL0037 sem `*` (p.64) e fica na tabela.
- Pré-requisitos de CCCG (Tabela 6, pp.71-72) fora do escopo desta lista.

## Anexo D. Engenharia Elétrica

Fonte: PPC 2023 (capa "Novembro, 2022"), https://repositorio.unipampa.edu.br/server/api/core/bitstreams/401d23ce-5394-4c7d-bd5d-ec42e6ad1139/content. As páginas são do PDF.

### Dados do curso

- `slug`: `engenharia-eletrica`
- `displayName`: `Engenharia Elétrica`
- `emec`: `103447`
- `cccgSlots`: `[6, 7, 8]` (3 caixas de 60 h, 180 h (Tabela 5, PDF p. 80; seção 2.4.4.1, p. 55))
- `shortcuts`: `AL0363` "Testar Cálculo I", `AL0010` "Testar Cálculo II", `AL0413` "Testar Circuitos Elétricos I"
- `acgMinimum`: `18`; `acgGroupIIINote`: "sem mínimo" (ACG: 180 h; I, II e IV: 18 h; III sem mínimo (Apêndice A, Art. 9, PDF p. 248))
- Estágio: AL0447. TCC: AL0440, AL0444.
- `areas`: `null` (legenda por categoria, §6.3).

### Componentes

| Código | Nome | Sem. | Pré-requisitos | Fonte (PDF p.) |
|---|---|---|---|---|
| AL0363 | Cálculo I | 1 | — | 81 |
| AL0002 | Geometria Analítica | 1 | — | 81 |
| AL0003 | Física I | 1 | — | 81 |
| AL0428 | Introdução à Engenharia Elétrica | 1 | — | 81 |
| AL0005 | Algoritmos e Programação | 1 | — | 81 |
| AL0009 | Álgebra Linear | 2 | AL0002 | 81 |
| AL0010 | Cálculo II | 2 | AL0363 | 81 |
| AL0011 | Física II | 2 | AL0363 | 81 |
| AL0412 | Introdução a Circuitos e Medidas Elétricas | 2 | AL0003 | 81 |
| AL0013 | Circuitos Digitais | 2 | AL0005 | 81 |
| AL0007 | Desenho Técnico | 2 | — | 81 |
| AL0366 | Química Geral e Experimental | 2 | — | 81 |
| AL0019 | Equações Diferenciais I | 3 | AL0010 | 81 |
| AL0020 | Cálculo III | 3 | AL0010 | 81 |
| AL0021 | Física III | 3 | — | 81 |
| AL0022 | Probabilidade e Estatística | 3 | AL0363 | 81 |
| AL0023 | Arquitetura e Organização de Computadores I | 3 | AL0013 | 81 |
| AL0413 | Circuitos Elétricos I | 3 | — | 81 |
| AL0036 | Equações Diferenciais II | 4 | AL0019 | 81 |
| AL0037 | Cálculo Numérico | 4 | — | 81 |
| AL0272 | Sinais e Sistemas | 4 | AL0010 | 81 |
| AL0429 | Eletromagnetismo | 4 | — | 81 |
| AL0038 | Fenômenos de Transferência | 4 | AL0011 | 81 |
| AL0414 | Circuitos Elétricos II | 4 | AL0413 | 81 |
| AL0415 | Laboratório de Circuitos Elétricos I | 4 | AL0413 | 81 |
| AL0430 | Sistemas de Controle I | 5 | AL0036 | 81 |
| AL0310 | Sistemas de Comunicação I | 5 | — | 81 |
| AL0432 | Microcontroladores | 5 | AL0023 | 81 |
| AL0419 | Circuitos Eletrônicos I | 5 | AL0414 | 81 |
| AL0431 | Introdução a Sistemas Elétricos de Potência | 5 | — | 81 |
| AL0418 | Laboratório de Circuitos Elétricos II | 5 | — | 81 |
| AL0041 | Circuitos Magnéticos e Transformadores | 5 | — | 81 |
| AL0433 | Sistemas de Controle II | 6 | AL0430 | 82 |
| AL0421 | Circuitos Eletrônicos II | 6 | AL0419 | 82 |
| AL0420 | Processamento Digital de Sinais I | 6 | AL0272 | 82 |
| AL0434 | Análise de Sistemas Elétricos de Potência | 6 | — | 82 |
| AL0058 | Máquinas Elétricas I | 6 | AL0041 | 82 |
| AL0380 | Introdução à Engenharia Econômica | 6 | AL0022 | 82 |
| AL0438 | Eletrônica de Potência | 7 | AL0419 | 82 |
| AL0436 | Máquinas Elétricas II | 7 | AL0058 | 82 |
| AL0437 | Eletrônica Aplicada e Instrumentação | 7 | AL0419 | 82 |
| AL0056 | Sistemas Hidráulicos e Térmicos | 7 | AL0038 | 82 |
| AL0435 | Distribuição de Energia Elétrica | 7 | AL0434 | 82 |
| AL0394 | Administração | 7 | AL0380 | 82 |
| AL0441 | Instalações Elétricas Prediais | 8 | — | 82 |
| AL0442 | Automação de Processos Industriais | 8 | AL0023 | 82 |
| AL0402 | Empreendedorismo | 8 | AL0394 | 82 |
| AL0440 | Trabalho de Conclusão de Curso I | 8 | — | 82 |
| AL0439 | Projeto Integrado I | 8 | — | 82 |
| AL0446 | Instalações Elétricas Industriais | 9 | — | 82 |
| AL0142 | Legislação, Ética e Exercício Profissional da Engenharia | 9 | — | 82 |
| AL0445 | Planejamento, Operação e Controle de SEP | 9 | — | 82 |
| AL0390 | Fundamentos da Gestão Ambiental | 9 | AL0394 | 82 |
| AL0368 | Segurança e Saúde no Trabalho | 9 | — | 82 |
| AL0443 | Projeto Integrado II | 9 | AL0439 | 82 |
| AL0444 | Trabalho de Conclusão de Curso II | 9 | AL0440 | 82 |
| AL0447 | Estágio Supervisionado em Engenharia Elétrica | 10 | — | 82 |

### Pré-requisitos fora da tabela

Regra: pareamento só por posição fica fora. Nas 11 células de 2 linhas, no texto simples (ordem de extração sem layout) as linhas de pré-requisito aparecem soltas antes/depois do código do componente, e só a posição vertical liga cada linha ao componente. Excluídos 22 arestas, todas com motivo "pareamento só por posição" (Tabela 6, PDF p.81-82):

- AL0021 Física III (sem. 3, p.81): AL0003, AL0010. Motivo: pareamento só por posição.
- AL0413 Circuitos Elétricos I (sem. 3, p.81): AL0010, AL0412. Motivo: pareamento só por posição.
- AL0429 Eletromagnetismo (sem. 4, p.81): AL0020, AL0021. Motivo: pareamento só por posição.
- AL0041 Circuitos Magnéticos e Transformadores (sem. 5, p.81): AL0429, AL0413. Motivo: pareamento só por posição.
- AL0310 Sistemas de Comunicação I (sem. 5, p.81): AL0272, AL0036. Motivo: pareamento só por posição.
- AL0418 Laboratório de Circuitos Elétricos II (sem. 5, p.81): AL0414, AL0415. Motivo: pareamento só por posição.
- AL0431 Introdução a Sistemas Elétricos de Potência (sem. 5, p.81): AL0429, AL0414. Motivo: pareamento só por posição.
- AL0434 Análise de Sistemas Elétricos de Potência (sem. 6, p.82): AL0431, AL0037. Motivo: pareamento só por posição.
- AL0441 Instalações Elétricas Prediais (sem. 8, p.82): AL0007, AL0414. Motivo: pareamento só por posição.
- AL0445 Planejamento, Operação e Controle de SEP (sem. 9, p.82): AL0434, AL0433. Motivo: pareamento só por posição.
- AL0446 Instalações Elétricas Industriais (sem. 9, p.82): AL0441, AL0434. Motivo: pareamento só por posição.

Outras exclusões e itens sem aresta:

- AL0440 TCC I: "Ter integralizado 2400 horas cursadas" (p.82). Pré-requisito de horas, não de componente.
- AL0439 Projeto Integrado I: "Ter integralizado 2400 horas cursadas" (p.82). Idem.
- AL0142 Legislação, Ética e Exercício Profissional da Engenharia: "Ter integralizado 2400 horas cursadas" (p.82). Idem.
- AL0447 Estágio Supervisionado: "Ter integralizado 2950 horas cursadas." (p.82). Idem.
- AL0037 Cálculo Numérico: Tabela 6 não lista pré-requisito (p.81). Uma leitura anterior citava setas da Figura 4 chegando a ele (Cálculo I/II); setas não são evidência aceita, então fica sem pré-requisito.
- AL0368 Segurança e Saúde no Trabalho: Tabela 6 não lista pré-requisito (p.82).
- Componentes de 1º semestre e AL0007, AL0366: sem pré-requisito na Tabela 6 (p.81).
- Pré-requisitos dos CCCGs da Tabela 8 (p.170-171): fora do escopo desta lista e não relidos por mim.

## Anexo E. Engenharia Mecânica

Fonte: PPC 2023 (rev7), https://repositorio.unipampa.edu.br/server/api/core/bitstreams/22e422eb-ec27-4f43-9bfc-ef7f58239821/content (handle riu/103). As páginas são do PDF.

### Dados do curso

- `slug`: `engenharia-mecanica`
- `displayName`: `Engenharia Mecânica`
- `emec`: `12250`
- `cccgSlots`: `[7, 8]` (1 caixa de 75 h e 1 de 30 h, 105 h (Tabelas 9 e 10, PDF p. 49; p. 46))
- `shortcuts`: `AL0363` "Testar Cálculo I", `AL0010` "Testar Cálculo II", `AL0002` "Testar Geometria Analítica"
- `acgMinimum`: `15`; `acgGroupIIINote`: "sem mínimo" (ACG: 105 h; I, II e IV: 15 h; III sem mínimo (Norma de ACG, Art. 3 e Tabela 1, PDF pp. 253-255))
- Estágio: AL0242. TCC: AL0241, AL0159.
- `areas`: `null` (legenda por categoria, §6.3).

### Componentes

| Código | Nome | Sem. | Pré-requisitos | Fonte (PDF p.) |
|---|---|---|---|---|
| AL0002 | Geometria Analítica | 1 | — | PDF p.47 (cruzado com ementa p.75) |
| AL0003 | Física I | 1 | — | PDF p.47 (cruzado com ementa p.76) |
| AL0005 | Algoritmos e Programação | 1 | — | PDF p.47 (cruzado com ementa p.84) |
| AL0007 | Desenho Técnico | 1 | — | PDF p.47 (cruzado com ementa p.80) |
| AL0363 | Cálculo I | 1 | — | PDF p.47 (cruzado com ementa p.73) |
| AL0366 | Química Geral e Experimental | 1 | — | PDF p.47 (cruzado com ementa p.82) |
| AL0465 | Introdução à Engenharia Mecânica | 1 | — | PDF p.47 (cruzado com ementa p.78) |
| AL0006 | Eletrotécnica | 2 | — | PDF p.48 (cruzado com ementa p.86) |
| AL0009 | Álgebra Linear | 2 | — | PDF p.48 (cruzado com ementa p.88) |
| AL0010 | Cálculo II | 2 | AL0363 | PDF p.48 (cruzado com ementa p.90) |
| AL0011 | Física II | 2 | AL0363 | PDF p.48 (cruzado com ementa p.92) |
| AL0015 | Mecânica Geral | 2 | AL0002, AL0003 | PDF p.48 (cruzado com ementa p.98) |
| AL0033 | Desenho Mecânico I | 2 | AL0007 | PDF p.48 (cruzado com ementa p.94) |
| AL0175 | Ciência e Engenharia de Materiais | 2 | AL0366 | PDF p.48 (cruzado com ementa p.96) |
| AL0019 | Equações Diferenciais I | 3 | AL0009, AL0010 | PDF p.48 (cruzado com ementa p.101) |
| AL0020 | Cálculo III | 3 | AL0010 | PDF p.48 (cruzado com ementa p.103) |
| AL0021 | Física III | 3 | AL0010 | PDF p.48 (cruzado com ementa p.105) |
| AL0075 | Termodinâmica I | 3 | AL0010, AL0011 | PDF p.48 (cruzado com ementa p.107) |
| AL0192 | Desenho Mecânico Computacional | 3 | AL0033 | PDF p.48 (cruzado com ementa p.109) |
| AL0375 | Resistência dos Materiais I | 3 | AL0015 | PDF p.48 (cruzado com ementa p.100) |
| AL0474 | Oficina de Práticas Mecânicas | 3 | — | PDF p.48 (cruzado com ementa p.111) |
| AL0022 | Probabilidade e Estatística | 4 | AL0010 | PDF p.48 (cruzado com ementa p.113) |
| AL0034 | Metrologia | 4 | AL0033 | PDF p.48 (cruzado com ementa p.117) |
| AL0037 | Cálculo Numérico | 4 | AL0010, AL0005 | PDF p.48 (cruzado com ementa p.119) |
| AL0053 | Máquinas Operatrizes | 4 | AL0033 | PDF p.48 (cruzado com ementa p.121) |
| AL0054 | Laboratório de Metalografia e Ensaios Mecânicos | 4 | AL0175 | PDF p.48 (cruzado com ementa p.122) |
| AL0078 | Mecânica dos Fluidos | 4 | AL0011, AL0019 | PDF p.48 (cruzado com ementa p.126) |
| AL0381 | Resistência dos Materiais II | 4 | AL0375 | PDF p.48 (cruzado com ementa p.115) |
| AL0466 | Termodinâmica Aplicada | 4 | AL0075 | PDF p.48 (cruzado com ementa p.124) |
| AL0055 | Dinâmica | 5 | AL0015 | PDF p.48 (cruzado com ementa p.130) |
| AL0074 | Mecanismos | 5 | AL0015 | PDF p.48 (cruzado com ementa p.132) |
| AL0076 | Usinagem | 5 | AL0053, AL0175 | PDF p.48 (cruzado com ementa p.134) |
| AL0098 | Transferência de Calor e Massa | 5 | AL0078, AL0020 | PDF p.48 (cruzado com ementa p.140) |
| AL0136 | Máquinas de Fluido | 5 | AL0078 | PDF p.48 (cruzado com ementa p.136) |
| AL0176 | Tratamentos Térmicos e Superficiais | 5 | AL0054 | PDF p.48 (cruzado com ementa p.138) |
| AL0467 | Mecânica da Fratura e Fadiga | 5 | AL0381 | PDF p.48 (cruzado com ementa p.128) |
| AL0096 | Elementos de Máquinas I | 6 | AL0176, AL0467 | PDF p.48 (cruzado com ementa p.152) |
| AL0118 | Conformação Mecânica | 6 | AL0375, AL0176 | PDF p.48 (cruzado com ementa p.142) |
| AL0194 | Vibrações de Sistemas Mecânicos | 6 | AL0055, AL0019 | PDF p.48 (cruzado com ementa p.144) |
| AL0196 | Sistemas de Produção | 6 | AL0053 | PDF p.48 (cruzado com ementa p.150) |
| AL0221 | Tópicos de Máquinas Elétricas | 6 | AL0006, AL0021 | PDF p.48 (cruzado com ementa p.148) |
| AL0380 | Introdução à Engenharia Econômica | 6 | AL0022 | PDF p.48 (cruzado com ementa p.146) |
| AL0471 | Refrigeração e Ar Condicionado | 6 | AL0466, AL0098 | PDF p.48 (cruzado com ementa p.153) |
| AL0099 | Sistemas Hidráulicos e Pneumáticos | 7 | AL0078, AL0221 | PDF p.49 (cruzado com ementa p.155) |
| AL0117 | Elementos de Máquinas II | 7 | AL0381 | PDF p.49 (cruzado com ementa p.163) |
| AL0468 | Manufatura Assistida por Computador | 7 | AL0192, AL0076 | PDF p.49 (cruzado com ementa p.157) |
| AL0469 | Soldagem | 7 | AL0176 | PDF p.49 (cruzado com ementa p.159) |
| AL0470 | Metodologia de Projeto de Produto | 7 | AL0118 | PDF p.49 (cruzado com ementa p.161) |
| AL0142 | Legislação, Ética e Exercício Profissional de Engenharia | 8 | AL0465 | PDF p.49 (cruzado com ementa p.164) |
| AL0215 | Controle de Sistemas Mecânicos | 8 | AL0194 | PDF p.49 (cruzado com ementa p.171) |
| AL0394 | Administração | 8 | AL0380 | PDF p.49 (cruzado com ementa p.173) |
| AL0472 | Fundição | 8 | AL0176 | PDF p.49 (cruzado com ementa p.167) |
| AL0473 | Projeto Integrado I | 8 | AL0470, AL0117 | PDF p.49 (cruzado com ementa p.169) |
| AL0116 | Sistemas e Gestão de Qualidade | 9 | AL0034, AL0196 | PDF p.49 (cruzado com ementa p.175) |
| AL0241 | Trabalho de Conclusão de Curso I | 9 | — | PDF p.49 (cruzado com ementa p.177) |
| AL0368 | Segurança e Saúde no Trabalho | 9 | — | PDF p.49 (cruzado com ementa p.183) |
| AL0390 | Fundamentos da Gestão Ambiental | 9 | — | PDF p.49 (cruzado com ementa p.179) |
| AL0475 | Projeto Integrado II | 9 | AL0473 | PDF p.49 (cruzado com ementa p.181) |
| AL0159 | Trabalho de Conclusão de Curso II | 10 | AL0241 | PDF p.49 (cruzado com ementa p.185) |
| AL0242 | Estágio Supervisionado | 10 | — | PDF p.49 (cruzado com ementa p.187) |

### Pré-requisitos fora da tabela

| Componente | Item | Motivo | Página |
|---|---|---|---|
| AL0074 Mecanismos | AL0010 (Cálculo II) | CONFLITO: matriz (Tabela 7) lista AL0015 e AL0010; ementa lista só AL0015 (obrigatório). AL0015 mantido (concorda nas duas), AL0010 excluído. | matriz p.48; ementa p.132 |
| AL0474 Oficina de Práticas Mecânicas | "20 CR" (20 créditos) | Pré-requisito por créditos, não por componente. Matriz e ementa concordam. | matriz p.48; ementa p.111 ("20 Créditos (obrigatório)") |
| AL0241 TCC I | "160 CR" (160 créditos) | Por créditos. Texto do PPC: 160 créditos vencidos, sem contar ACG. Ementa só diz "Ver Norma TCC". | matriz p.49; texto p.61; ementa p.177 |
| AL0242 Estágio Supervisionado | "222 CR" (222 créditos) | Por créditos. Texto do PPC: 222 créditos vencidos, sem contar ACG. Ementa só diz "Veja Norma de Estágio". | matriz p.49; texto p.59; ementa p.187 |
| AL0009 Álgebra Linear | AL0002 (Geometria Analítica) | Só "desejável" na ementa; matriz tem "-". Não é pré-requisito obrigatório. | matriz p.48; ementa p.88 |
| AL0390 Fundamentos da Gestão Ambiental | marca "(EC)" no nome | Sigla não definida no PPC; PR da matriz é "-". Nenhuma aresta gerada. O nome na tabela fica sem "(EC)" (decisão 14). | matriz p.49 |

Observações: regime de pré-requisitos "desejáveis" descrito no texto (p.45); não há tabela de desejáveis além do caso AL0009. Pré-requisitos de CCCG (Tabela 13, p.50) não entram (fora do escopo dos obrigatórios). Os campos de área "ET" (AL0471) e "O" (AL0142) não estão definidos na Tabela 2 (p.47), sem efeito nos pré-requisitos.

## Anexo F. Engenharia de Telecomunicações

Fonte: PPC 2023 (fevereiro de 2023), https://repositorio.unipampa.edu.br/bitstreams/31277630-d1ff-46a9-a8c5-9c3d7baa1a43/download (handle riu/101). As páginas são do PDF.

### Dados do curso

- `slug`: `engenharia-de-telecomunicacoes`
- `displayName`: `Engenharia de Telecomunicações`
- `emec`: `5000908`
- `cccgSlots`: `[9, 9]` (2 caixas de 60 h, 120 h (PDF pp. 71, 79, 81))
- `shortcuts`: `AL0363` "Testar Cálculo I", `AL0010` "Testar Cálculo II", `AL0021` "Testar Física III"
- `acgMinimum`: `6`; `acgGroupIIINote`: "sem mínimo" (ACG: 60 h; I, II e IV: 6 h; III sem mínimo (Apêndice A, Art. 9º, PDF p. 279))
- Estágio: AL0448. TCC: AL0155.
- `areas`: `null` (legenda por categoria, §6.3).

### Componentes

| Código | Nome | Sem. | Pré-requisitos | Fonte (PDF p.) |
|---|---|---|---|---|
| AL0363 | Cálculo I | 1 | — | 73 |
| AL0003 | Física I | 1 | — | 73 |
| AL0002 | Geometria Analítica | 1 | — | 73 |
| AL0004 | Introdução à Ciência e Tecnologia | 1 | — | 73 |
| AL0005 | Algoritmos e Programação | 1 | — | 73 |
| AL0368 | Segurança e Saúde no Trabalho | 1 | — | 73 |
| AL0411 | Extensão I | 1 | — | 73 |
| AL0009 | Álgebra Linear | 2 | — | 73 |
| AL0010 | Cálculo II | 2 | AL0363 | 73 |
| AL0011 | Física II | 2 | AL0003 | 73 |
| AL0366 | Química Geral e Experimental | 2 | — | 74 |
| AL0013 | Circuitos Digitais | 2 | — | 74 |
| AL0022 | Probabilidade e Estatística | 2 | — | 74 |
| AL0412 | Introdução a Circuitos e Medidas Elétricas | 2 | — | 74 |
| AL0019 | Equações Diferenciais I | 3 | AL0010 | 74 |
| AL0020 | Cálculo III | 3 | AL0010 | 74 |
| AL0021 | Física III | 3 | AL0010 | 74 |
| AL0390 | Fundamentos da Gestão Ambiental | 3 | — | 74 |
| AL0023 | Arquitetura e Organização de Computadores I | 3 | AL0013 | 74 |
| AL0413 | Circuitos Elétricos I | 3 | AL0010 | 74 |
| AL0367 | Desenho Técnico Civil e Digital | 3 | — | 74 |
| AL0270 | Eletromagnetismo Aplicado | 4 | AL0020, AL0021 | 75 |
| AL0271 | Física Aplicada | 4 | AL0021 | 75 |
| AL0036 | Equações Diferenciais II | 4 | AL0019 | 75 |
| AL0272 | Sinais e Sistemas | 4 | AL0010 | 75 |
| AL0414 | Circuitos Elétricos II | 4 | AL0413 | 75 |
| AL0415 | Laboratório de Circuitos Elétricos I | 4 | AL0412 | 75 |
| AL0037 | Cálculo Numérico | 4 | AL0005 | 75 |
| AL0307 | Ondas e Linhas | 5 | AL0270 | 75 |
| AL2165 | Dispositivos Fotônicos | 5 | AL0271 | 75 |
| AL0308 | Processos Estocásticos | 5 | AL0010, AL0022 | 75 |
| AL0310 | Sistemas de Comunicação I | 5 | AL0272 | 76 |
| AL0341 | Sistemas Operacionais | 5 | AL0005 | 76 |
| AL0418 | Laboratório de Circuitos Elétricos II | 5 | AL0414, AL0415 | 76 |
| AL0419 | Circuitos Eletrônicos I | 5 | AL0413 | 76 |
| AL0420 | Processamento Digital de Sinais I | 6 | AL0272 | 76 |
| AL0315 | Micro-Ondas | 6 | AL0307 | 76 |
| AL0313 | Sistemas de Comunicação II | 6 | AL0310 | 76 |
| AL0309 | Redes de Comunicação | 6 | AL0341 | 76 |
| AL0421 | Circuitos Eletrônicos II | 6 | AL0419, AL0418 | 76 |
| AL0322 | Comunicações Ópticas | 6 | AL2165 | 77 |
| AL0081 | Instalações Elétricas Prediais | 6 | AL0414 | 77 |
| AL0422 | Extensão II | 6 | AL0411 | 77 |
| AL0316 | Antenas | 7 | AL0307 | 77 |
| AL0318 | Sistemas de Comunicação III | 7 | AL0313 | 77 |
| AL0423 | Fundamentos de Sistemas Distribuídos | 7 | AL0309 | 77 |
| AL0059 | Eletrônica Aplicada e Instrumentação | 7 | AL0421 | 77 |
| AL0424 | Circuitos Eletrônicos III | 7 | AL0421 | 77 |
| AL0425 | Processamento Digital de Sinais II | 7 | AL0420 | 77 |
| AL0380 | Introdução à Engenharia Econômica | 7 | AL0022 | 77 |
| AL0426 | Extensão III | 7 | AL0422 | 77 |
| AL0317 | Propagação | 8 | AL0307 | 78 |
| AL0320 | Circuitos Ativos em Micro-Ondas | 8 | AL0315 | 78 |
| AL0321 | Comunicações Móveis | 8 | AL0313 | 78 |
| AL0427 | Projeto de Receptores e Transmissores de RF | 8 | AL0424 | 78 |
| AL0105 | Microcontroladores | 8 | AL0419 | 78 |
| AL0144 | Projeto de Pesquisa e Desenvolvimento | 8 | — | 78 |
| AL0394 | Administração | 8 | AL0380 | 78 |
| AL0155 | Trabalho de Conclusão de Curso | 9 | AL0144 | 78 |
| AL0142 | Legislação, Ética e Exercício Profissional de Engenharia | 9 | — | 78 |
| AL0402 | Empreendedorismo | 9 | AL0394 | 79 |
| AL0448 | Estágio Supervisionado para a Engenharia de Telecomunicações | 10 | — | 79 |

### Pré-requisitos fora da tabela

Componentes sem nenhum pré-requisito listado na Tabela 3 não aparecem aqui; só o que não vira aresta.

| Componente | Pré-requisito no PPC | Motivo da exclusão | Página (PDF) |
| --- | --- | --- | --- |
| AL0144 Projeto de Pesquisa e Desenvolvimento | "70% das componentes curriculares obrigatórias" | Percentual, não é código | 78 |
| AL0448 Estágio Supervisionado para a Engenharia de Telecomunicações | "80% dos componentes curriculares obrigatórios" | Percentual, não é código | 79 |

Observações:
- O PPC grafa o 9º semestre do AL0155 como "TRABALHO DE CONCLUSÃO DE CONCURSO" (erro de digitação na Tabela 3, p.78); a ementa oficial e o resto do PPC dizem "Trabalho de Conclusão de Curso". Código AL0155 e pré-requisito "Projeto de Pesquisa e Desenvolvimento" (AL0144, único código com esse nome) mantidos.
- CCCG1 e CCCG2 (9º semestre) não têm código AL nem pré-requisito na matriz (p.79); ficam fora da tabela de componentes.
- Os pré-requisitos por nome foram todos conferidos contra o texto da Tabela 3: cada nome mapeia para um único código da matriz 2023 (ex.: "Circuitos Elétricos I" = AL0413, "Laboratório de Circuitos Elétricos II" = AL0418, "Extensão I" = AL0411).
- Norma de TCC (Apêndice F, art. 4º) exige também 70% da carga de obrigatórios para matricular em TCC; isso vem da norma, não da Tabela 3. Não vira aresta.
- Divergência de carga horária (não é pré-requisito): Extensão I AL0411 = T15+E45 = 60 h no PPC (p.73), mas 45 h na ementa do site.

