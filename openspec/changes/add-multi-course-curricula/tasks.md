## 0. Aprovação e branch

- [x] 0.1 Obter aprovação explícita do operador para proposal, design e delta specs antes de qualquer código.
- [x] 0.2 Criar a branch `feat-multi-course` a partir de `origin/dev` (design §3).

Fingerprint desta change: para cada arquivo sob `openspec/changes/add-multi-course-curricula/`, SHA-256 do conteúdo UTF-8 com CRLF trocado por LF; em `tasks.md`, antes do hash, a regex multilinha `^(\s*[-*] )\[[xX]\]` é trocada por `$1[ ]` (só checkbox no início de item de lista). Manifesto: uma linha por arquivo, com o hash em hex minúsculo, dois espaços e o caminho, relativo ao diretório da change e separado por `/` (`design.md`, `proposal.md`, `specs/course-curriculum/spec.md`, `tasks.md`), ordenado pelo caminho, com `\n` no fim de cada linha. Fingerprint = `sha256:` + SHA-256 do manifesto.

Regra do executor: se algo do design não puder ser feito como escrito, pare e registre `PARKED_SPEC_DRIFT` com arquivo, linha e motivo. Não escolha alternativa por conta própria. Durante as tasks, rode só os testes citados em cada `Verify` (`pnpm vitest run <arquivo>`); os gates completos ficam para a seção 6.

## 1. Core e servidor

- [x] 1.1 Fixture de ES no layout real (design §7.2).
  - Covers: `course-curriculum :: Course Read From Integralização`
  - Touch: `packages/mock-unipampa/fixtures/guri/integralizacao.html`
  - Verify: nenhum isolado; as asserções que dependem dela mudam na 1.2, na 1.4 e na 1.7 e ficam verdes ali
- [x] 1.2 Tipos, parser do cabeçalho, rótulos não reconhecidos e "unipampa na comunidade" (design §5.1, §5.2).
  - Covers: `course-curriculum :: Course Read From Integralização`, `Unipampa Na Comunidade Counted As ACEE`, `GURI Course And Unknown Labels Logged`
  - Touch: `packages/core/src/guri/types.ts`, `packages/core/src/guri/parsers/integralizacao.ts`, `integralizacao.test.ts`, `packages/core/src/db/migrations.test.ts` (só `:196-198`)
  - Verify: `pnpm vitest run packages/core/src/guri/parsers/integralizacao.test.ts packages/core/src/db/migrations.test.ts` com os casos e as asserções de design §8.1, inclusive `capLabels`, a categoria de 200 caracteres cortada em 80, o `ch: 0` de `AL0325` e o título novo de `:74`
- [x] 1.3 `classifyHourGroup` (design §5.3).
  - Covers: `course-curriculum :: GURI Course And Unknown Labels Logged`, `ACG Minimums Per Course`
  - Touch: `packages/core/src/domain/hour-groups.ts`, `hour-groups.test.ts` (novos), `packages/core/src/index.ts`
  - Verify: `pnpm vitest run packages/core/src/domain/hour-groups.test.ts`
- [x] 1.4 Curso em `meta`, `deleteMeta`, `course` na consulta e no tipo da API (design §5.4, §5.5).
  - Covers: `course-curriculum :: Course Read From Integralização`
  - Touch: `packages/core/src/db/repositories/meta.ts`, `repositories/academic.ts`, `packages/core/src/queries/academic.ts`, `packages/core/src/api-types.ts`, `apps/server/src/routes/academic-routes.test.ts`
  - Verify: `pnpm vitest run apps/server/src/routes/academic-routes.test.ts` com `course` e as asserções de `:52-54`, `:121`, `:183` e `:187` de design §8.1
- [x] 1.5 `curricula/types.ts` e os seis arquivos de curso copiados dos Anexos A a F, no core (design §6.1).
  - Covers: `course-curriculum :: Known Course Data`
  - Touch: `packages/core/src/curricula/types.ts` e os seis arquivos de curso (novos)
  - Verify: `curricula/index.test.ts` da 1.6
- [x] 1.6 `curricula/index.ts` com `CURRICULA`, `gradeCodes` e `findCurriculum` em duas etapas; export em `packages/core/src/index.ts` (design §6.1, §6.2).
  - Covers: `course-curriculum :: Known Course Data`, `Unknown Course Fallback`
  - Touch: `packages/core/src/curricula/index.ts`, `index.test.ts` (novos), `packages/core/src/index.ts`
  - Verify: `pnpm vitest run packages/core/src/curricula/index.test.ts` com os casos de design §8.1: e-MEC certo, e-MEC errado com códigos de Civil, códigos de outro campus, empate, metade exata, lista vazia, e-MEC de ES com códigos de Civil (`{ curriculum: ENGENHARIA_DE_SOFTWARE, matchedBy: 'emec' }`) e a tabela literal por curso (n = 33, 32, 71, 57, 60, 62)
- [x] 1.7 `course`, `curriculum` e `unknownLabels` no resultado do sync e no `SourceResult` (design §5.6).
  - Covers: `course-curriculum :: GURI Course And Unknown Labels Logged`, `Known Course Data`
  - Touch: `packages/core/src/sync/guri-sync.ts`, `packages/core/src/sync/engine.ts`, `guri-sync.test.ts`
  - Verify: `pnpm vitest run packages/core/src/sync/guri-sync.test.ts` com os casos e as asserções de `:83` e `:293-302` de design §8.1. O caso do cenário `guri-unknown-labels` só fica verde depois da 2.1; ao fim da 2.1, rode este Verify de novo
- [ ] 1.8 Eventos `guri_course` (com `curriculum` e `matchedBy`) e `guri_unknown_labels` (design §5.7).
  - Covers: `course-curriculum :: GURI Course And Unknown Labels Logged`
  - Touch: `apps/server/src/context.ts`, `apps/server/src/guri-course-log.test.ts` (novo)
  - Verify: `pnpm vitest run apps/server/src/guri-course-log.test.ts`. O caso do cenário `guri-unknown-labels` só fica verde depois da 2.1, e o caso do aluno `desconhecido` só depois da 2.2 (precisa de `integralizacao-desconhecido.html`); ao fim da 2.2, rode este Verify de novo

## 2. Mock

- [ ] 2.1 Alunos por curso, sessão do GURI com a matrícula, Integralização por aluno e cenário `guri-unknown-labels` (design §7.1).
  - Covers: `course-curriculum :: Known Course Data`, `Unknown Course Fallback`, `GURI Course And Unknown Labels Logged`
  - Touch: `packages/mock-unipampa/src/scenarios.ts`, `server.ts`, `guri-data.ts` (`guri-data.ts` recebe o slug do curso e não importa `scenarios.ts` além do tipo que já importa)
  - Verify: `pnpm vitest run packages/mock-unipampa` com os testes existentes verdes; depois, o Verify da 1.7 de novo
- [ ] 2.2 Seis fixtures de Integralização dos outros cursos (design §7.3).
  - Covers: `course-curriculum :: Grade Built From The Student's Integralização`, `Unknown Course Fallback`, `Unipampa Na Comunidade Counted As ACEE`
  - Touch: `packages/mock-unipampa/fixtures/guri/integralizacao-{cc,civil,eletrica,mecanica,telecom,desconhecido}.html` (novos), `packages/mock-unipampa/src/server.test.ts`, `packages/core/src/guri/parsers/integralizacao.test.ts`
  - Verify: teste novo em `packages/mock-unipampa/src/server.test.ts`: o login de `0000000012` faz `visualizaRelatorio/5` devolver a fixture `civil`; teste novo em `integralizacao.test.ts`: cada fixture parseia sem erro, com o `header` da tabela de §7.3, `components.length` igual a `cc` 33, `civil` 72, `eletrica` 59, `mecanica` 62, `telecom` 63 e `desconhecido` 6, `unknown` vazio e, fora `desconhecido`, os códigos (sem `UNICI` e `UNICO`, ordenados) iguais aos do currículo do curso em `CURRICULA` (design §8.1); depois, rode de novo o Verify da 1.8

## 3. Montagem da grade

- [ ] 3.1 `grid.ts` com `matchCurriculum`, `buildGrid` (inclusive `showOffer`), `getChain` e `CATEGORY_AREAS` (design §6.3). `curriculo-engenharia-de-software.ts` continua até a 4.1.
  - Covers: `course-curriculum :: Grade Built From The Student's Integralização`, `Known Course Data`, `Unknown Course Fallback`
  - Touch: `apps/web/src/routes/app/grade/grid.ts`, `grid.test.ts` (novos)
  - Verify: `pnpm vitest run apps/web/src/routes/app/grade/grid.test.ts` com os casos de design §8.1

## 4. Telas

- [ ] 4.1 `useAcademic({ enabled })`; `GradePage` sobre a grade montada, `AcademicBlock` sem `hasData`, oferta só com `grid.showOffer` e a grade vazia (design §6.4, §6.5).
  - Covers: `course-curriculum :: Grade Built From The Student's Integralização`, `Known Course Data`, `Unknown Course Fallback`, `Grade Empty Without Integralização`
  - Touch: `apps/web/src/lib/queries.ts`, `apps/web/src/routes/app/grade/GradePage.tsx`, `apps/web/src/routes/app/grade/curriculo-engenharia-de-software.ts` (removido junto com o último import)
  - Verify: `pnpm --filter @faculdoug/web typecheck`; E2E da 5.1
- [ ] 4.2 Selo do curso e dica do topo só com a grade (design §6.6).
  - Covers: `course-curriculum :: Known Course Data`, `Unknown Course Fallback`, `Grade Empty Without Integralização`
  - Touch: `apps/web/src/components/app/AppShell.tsx`
  - Verify: E2E da 5.1 e 5.2
- [ ] 4.3 Horas: ACG por curso, `classifyHourGroup` (com a remoção de `plain`, `HoursPage.tsx:60-61`), texto com o total do GURI e ACEE somado (design §6.7).
  - Covers: `course-curriculum :: ACG Minimums Per Course`, `Unipampa Na Comunidade Counted As ACEE`
  - Touch: `apps/web/src/routes/app/HoursPage.tsx`, `apps/web/src/lib/home.test.ts`
  - Verify: `pnpm vitest run apps/web/src/lib/home.test.ts` com o caso literal de design §8.1; E2E da 5.1 e 5.2

## 5. E2E

- [ ] 5.1 `grade.spec.ts` e `academic.spec.ts` com os ids de design §8.2 e as asserções de design §8.3.
  - Covers: `course-curriculum :: Known Course Data`, `Grade Empty Without Integralização`, `ACG Minimums Per Course`
  - Touch: `apps/web/e2e/grade.spec.ts`, `apps/web/e2e/academic.spec.ts`
  - Verify: `pnpm build` e `FACULDOUG_PHASE=c1 pnpm e2e grade academic`
- [ ] 5.2 `COURSE_STUDENTS` no suporte e `grade-courses.spec.ts` (design §8.4).
  - Covers: `course-curriculum :: Grade Built From The Student's Integralização`, `Known Course Data`, `Unknown Course Fallback`, `ACG Minimums Per Course`, `Unipampa Na Comunidade Counted As ACEE`
  - Touch: `apps/web/e2e/support/fixture.ts`, `apps/web/e2e/grade-courses.spec.ts` (novo)
  - Verify: `FACULDOUG_PHASE=c1 pnpm e2e grade-courses`; anotar o tempo do arquivo para o PR (estimativa de design §8.4: 3 min)

## 6. Documentação e gates

- [ ] 6.1 Nota da grade por curso em `docs/arquitetura.md`, como parágrafo depois da tabela de rotas (design §9).
  - Touch: `docs/arquitetura.md`
  - Verify: `grep -n "curricula/" docs/arquitetura.md` mostra a frase
- [ ] 6.2 Gates do fim: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm check:secrets` e `FACULDOUG_PHASE=c1 pnpm e2e`, todos verdes (design §3).
- [ ] 6.3 `npx openspec validate add-multi-course-curricula --strict --no-interactive` verde.
- [ ] 6.4 Abrir o PR para `dev`, com texto na primeira pessoa do singular e a divergência aceita do par `par-grade` (design §8.3) registrada.

## 7. Release e homologação (operador presente)

- [ ] 7.1 Com a ordem do operador, merge do PR em `dev` e release para `main` pelo fluxo normal (design §3).
- [ ] 7.2 Na homologação da fase M, para cada aluno de outro curso que sincronizar, ler as linhas `guri_course` e `guri_unknown_labels` e registrar no PR o que design §10 pede.
- [ ] 7.3 Para cada e-MEC diferente do anexo, rótulo novo ou componente sem período ideal, abrir uma emenda desta change com o valor real (design §10).
- [ ] 7.4 Quando o primeiro aluno de Engenharia de Telecomunicações versão 2027 aparecer no log `guri_course`, abrir a emenda com a matriz 2027 (design §2.8).

## Cobertura

| Capability | Requirement | Tasks |
|---|---|---|
| course-curriculum | Course Read From Integralização | 1.1, 1.2, 1.4 |
| course-curriculum | Grade Built From The Student's Integralização | 2.2, 3.1, 4.1, 5.2 |
| course-curriculum | Known Course Data | 1.5, 1.6, 1.7, 2.1, 3.1, 4.1, 4.2, 5.1, 5.2 |
| course-curriculum | Unknown Course Fallback | 1.6, 2.1, 2.2, 3.1, 4.1, 4.2, 5.2 |
| course-curriculum | Grade Empty Without Integralização | 4.1, 4.2, 5.1 |
| course-curriculum | ACG Minimums Per Course | 1.3, 4.3, 5.1, 5.2 |
| course-curriculum | Unipampa Na Comunidade Counted As ACEE | 1.2, 2.2, 4.3, 5.2 |
| course-curriculum | GURI Course And Unknown Labels Logged | 1.2, 1.3, 1.7, 1.8, 2.1 |

O cenário "Admin does not see the course" fica coberto por `apps/server/src/isolation.test.ts:138-141`, que não muda (design §8.1).
