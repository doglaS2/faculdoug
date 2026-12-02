# Tasks: add-academic-record

## Regras de execução

- **Leitura:** leia `design.md` inteiro antes da primeira task, e a seção citada em cada `Touch` antes de começar a task. As regras de `openspec/changes/build-faculdoug-app/design.md` §6.10, §7.2, §10, §14 e §16 continuam valendo.
- **Branch:** etapa única R1, na branch `academic-record`, criada a partir de `main` depois do merge de G2–G4.
- **Gate:** `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm --filter @faculdoug/web check:chunks && pnpm e2e && pnpm check:secrets`, todos verdes, com `FACULDOUG_PHASE=r1`.
- **Entrega:** relatório em `docs/phase-reports/academic-record.md`, screenshots em `fase-r1/`. Depois disso, **pare**.
- **Dados:** nenhum teste acessa o GURI real, só o mock. Nenhum dado pessoal real entra no repositório: fixtures, nomes, matrícula e médias são inventados.
- **Testes:** `Verify:` indica o teste que precisa existir e passar. Use TDD nos parsers e em `academic-status.ts`.
- **Bloqueio:** se algo prescrito não funcionar, escreva `PARKED: <task> — <saída literal>` no relatório e pare.
- **Sem dependência nova.**

---

## 0. Aprovação

- [x] 0.1 Obter aprovação explícita do aprovador para `proposal.md`, `design.md`, `tasks.md` e o delta spec, com o fingerprint registrado, antes de qualquer código.

## R1. Histórico acadêmico (branch `academic-record`)

- [x] R1.1 Correção do aproveitamento.
  - Covers: `academic-record :: Complementary Hours Without Nested Rows :: Layout real do aproveitamento`, `:: Solicitações de vários grupos`
  - Touch: `packages/core/src/guri/parsers/hours.ts`, `packages/mock-unipampa/fixtures/guri/aproveitamento.html`, `src/guri-data.ts` (design §9)
  - Verify: `parsers.test.ts` com o fixture novo: 3 grupos e 4 solicitações (design §12), e nenhum `grupo` contém "Código"; mais um HTML mínimo inline com um grupo e uma solicitação para o scenario "Layout real do aproveitamento"; `server.test.ts` do mock continua verde
- [x] R1.2 Mock: relatórios e fixtures.
  - Covers: base de todos os scenarios
  - Touch: `packages/mock-unipampa/fixtures/guri/integralizacao.html`, `historico.html`, `src/server.ts`, `src/guri-data.ts`, `src/scenarios.ts` (design §1, §11)
  - Verify: `server.test.ts`: POST `geraRelatorio` devolve o JSON com `redirect` para 4 e 5; o GET serve o fixture em ISO-8859-1; as duas rotas exigem sessão; `guri-report-broken` e `guri-report-bad-redirect` são aplicados e zerados por `__reset`
- [x] R1.3 Parsers da Integralização e do Histórico.
  - Covers: `Academic Record Sync :: Retrato gravado` (parte de leitura)
  - Touch: `packages/core/src/guri/parsers/integralizacao.ts`, `historico.ts`, `src/guri/types.ts` (design §4.2, §4.3)
  - Verify: `integralizacao.test.ts` e `historico.test.ts` (seções e `kind`, totais e `key`, "Não Consta", período especial, média `-`, linhas ignoradas, `ParseError`)
- [x] R1.4 Leitura dos relatórios.
  - Covers: `Academic Record Sync :: Redirect para fora do GURI`
  - Touch: `packages/core/src/guri/client.ts` (`postForm`, `pageAt`), `packages/core/src/guri/reports.ts` (design §2.6, §4.1)
  - Verify: `reports.test.ts` contra o mock (design §12: multipart, re-login no POST e no GET, resposta não JSON dá `ParseError`, redirect fora do prefixo dá `ParseError` sem GET)
- [x] R1.5 Migration M9, repositório e situação derivada.
  - Covers: `Derived Component Status :: Reprovada sendo refeita`, `Derived Component Status :: Semestre do curso`
  - Touch: `packages/core/src/db/migrations.ts`, `db/repositories/academic.ts`, `domain/academic-status.ts` (design §5, §6)
  - Verify: `migrations.test.ts` aplica M1–M9 sem perder linhas; `academic-status.test.ts` cobre os casos de design §12
- [ ] R1.6 Sync passo 5b.
  - Covers: `Academic Record Sync :: Retrato gravado`, `:: Integralização quebrada`, `:: Redirect para fora do GURI`
  - Touch: `packages/core/src/sync/guri-sync.ts` (design §10)
  - Verify: `guri-sync.test.ts` (retrato gravado; `guri-report-broken` dá `parse_integralizacao`, com o retrato anterior mantido e o Histórico regravado; `guri-report-bad-redirect` sem GET para fora; nenhum log com `visualizaRelatorio`)
- [ ] R1.7 Rota `GET /api/academic`.
  - Covers: `Derived Component Status` (pela API)
  - Touch: `packages/core/src/queries/academic.ts`, `src/api-types.ts`, `apps/server/src/routes/academic.ts`, registro no app (design §7)
  - Verify: `academic-routes.test.ts` (vazio antes do sync; depois do sync, `status` de `lm`/`md`/`lf`/`ap` e `courseSemester` de AL9001 = 6)
- [ ] R1.8 Grade com situação e inspetor.
  - Covers: `Curriculum Grid Status :: Reprovação visível`, `:: Detalhe no inspetor`, `:: Volta ao normal ao refazer`, `:: Sem dados acadêmicos`
  - Touch: `apps/web/src/lib/api.ts`, `routes/app/grade/curriculo-engenharia-de-software.ts`, `routes/app/grade/GradePage.tsx` (design §8.1)
  - Verify: `academic.spec.ts`, parte da Grade (design §12), com axe e screenshots dos dois temas
- [ ] R1.9 Horas: quadros novos.
  - Covers: `Graduation Progress On Hours Screen :: Quadro com os totais do mock`, `:: ACG por grupo`, `:: Como pedir ACG`, `:: CCCG em curso`, `:: Antes da primeira leitura`
  - Touch: `apps/web/src/routes/app/HoursPage.tsx` (design §8.2)
  - Verify: `academic.spec.ts`, parte das Horas (design §12), com axe e screenshots dos dois temas; `hours.spec.ts` existente continua verde
- [ ] R1.10 Emenda da auditoria: recarga depois do sync e pasta `fase-r1` no smoke.
  - Covers: `Curriculum Grid Status` e `Graduation Progress On Hours Screen` (dados novos sem sair da tela); gate da etapa
  - Touch: `apps/web/src/lib/queries.ts`, `apps/web/e2e/smoke.spec.ts` (design §15)
  - Verify: `smoke.spec.ts` verde com `FACULDOUG_PHASE=r1`; teste que confere que `DATA_KEYS` contém `['academic']`, ou um E2E em que a Grade passa a mostrar a situação depois do fim de uma sincronização sem trocar de tela
- [ ] R1.G Gate e relatório.
  - Verify: gate completo verde com `FACULDOUG_PHASE=r1`; relatório com os elementos fora do `.html` da Grade (design §8.1)
- [ ] R1.A Verificação real (auditor, depois do gate).
  - Verify: sync contra a conta do aprovador; a Grade mostra as reprovações reais em vermelho; Horas mostra os totais reais e as CCCGs; o card "Horas complementares" do Início sem o grupo falso
