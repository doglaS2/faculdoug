# Tasks: add-library

## Regras de execução

- **Leitura:** leia `design.md` inteiro antes da primeira task.
- **Branch:** etapa única L1, na branch `library`, criada a partir de `dev`. PR para a `dev`.
- **Gate:** `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm --filter @faculdoug/web check:chunks && pnpm e2e && pnpm check:secrets`, todos verdes, com `FACULDOUG_PHASE=l1`.
- **Dados:** nenhum teste acessa o Pergamum, o GURI, o Moodle ou o Google reais. O acervo dos testes é o fictício do mock. Nenhuma resposta real do Pergamum entra no repositório como fixture.
- **Credencial:** nenhuma requisição ao Pergamum leva credencial do aluno. O app não faz login no Pergamum.
- **Dependência:** nenhuma nova.
- **Bloqueio:** se algo prescrito não funcionar, escreva `PARKED: <task> — <saída literal>` no PR e pare.

---

## 0. Aprovação

- [x] 0.1 Obter aprovação explícita do aprovador para `proposal.md`, `design.md`, `tasks.md` e o delta spec, com o fingerprint registrado, antes de qualquer código.

## L1. Biblioteca (branch `library`)

- [x] L1.1 Mock do Pergamum.
  - Covers: os dados de todos os scenarios de `library`
  - Touch: `packages/mock-unipampa/src/pergamum-data.ts` (novo), `packages/mock-unipampa/src/server.ts`, `packages/mock-unipampa/src/scenarios.ts` (design §7)
  - Verify: os testes de L1.2 e L1.4 rodando contra o mock
- [x] L1.2 Cliente e regras no core.
  - Covers: `library :: Library Catalog Search :: Busca sem resultado`, `E-book com link`, `Pergamum fora do ar`; `library :: Alegrete Copy Availability` (todos); `library :: Current Courses Bibliography :: Sem credencial no Pergamum`
  - Touch: `packages/core/src/pergamum/client.ts` (novo), `packages/core/src/pergamum/library.ts` (novo), `packages/core/src/errors.ts`, `packages/core/src/api-types.ts`, `packages/core/src/index.ts` (design §1, §2, §3, §5)
  - Verify: `packages/core/src/pergamum/client.test.ts` e `library.test.ts`, com todos os itens do design §8 de core
- [ ] L1.3 Serviço, config e limpeza no servidor.
  - Covers: `library :: Library Catalog Search :: Busca repetida usa o cache`; `library :: Current Courses Bibliography :: Cache por disciplina`, `Limpeza apaga o cache`
  - Touch: `apps/server/src/config.ts`, `apps/server/src/library.ts` (novo), `apps/server/src/context.ts` (design §4.1, §4.2)
  - Verify: `config.test.ts` e `apps/server/src/library.test.ts` (design §8). Os itens 3, 6, 8 e 9 de `library-routes.test.ts` ficam para a L1.4.
- [ ] L1.4 Rotas.
  - Covers: `library :: Library Catalog Search` (todos), `library :: Alegrete Copy Availability :: Título inexistente`, `library :: Current Courses Bibliography` (todos)
  - Touch: `apps/server/src/routes/library.ts` (novo), `apps/server/src/app.ts` (design §4.3)
  - Verify: `apps/server/src/routes/library-routes.test.ts`, com todos os itens do design §8 de servidor
- [ ] L1.5 Página e navegação.
  - Covers: `library :: Library Page` (todos)
  - Touch: `apps/web/src/router.tsx`, `apps/web/src/components/app/AppShell.tsx`, `apps/web/src/components/app/nav.ts`, `apps/web/src/lib/api.ts`, `apps/web/src/lib/queries.ts`, `apps/web/src/lib/use-debounced.ts` (novo), `apps/web/src/routes/app/MailTab.tsx` (só o import de `useDebounced`), `apps/web/src/lib/library.ts` (novo), `apps/web/src/routes/app/LibraryPage.tsx` (novo), `apps/web/e2e/support/global-setup.ts`, `apps/web/e2e/library.spec.ts` (novo), `apps/web/e2e/smoke.spec.ts`, `apps/web/e2e/shell.spec.ts`, screenshots em `docs/phase-reports/fase-l1/` (design §6, §8)
  - Verify: `apps/web/src/lib/library.test.ts`; `FACULDOUG_PHASE=l1 pnpm e2e library shell mail smoke`

## 2. Validação

- [ ] 2.1 Testes focados de L1.1 a L1.5.
- [ ] 2.2 Gate completo das regras de execução.
- [ ] 2.3 `npx openspec validate add-library --strict --no-interactive`.

## L1.O Verificação real (auditor, antes do merge)

- [ ] L1.O.1 Rodar o servidor da branch na porta 4318 com o banco do aprovador e o `PERGAMUM_BASE_URL` padrão. Fazer 5 buscas seguidas com termos diferentes e conferir que nenhuma falha. Buscar "engenharia de software" na página e conferir 3 títulos contra o site do Pergamum: as contagens e a situação de Alegrete devem bater com a aba de exemplares de cada título. Conferir também que um e-book tem o link "Abrir no Pergamum".
- [ ] L1.O.2 Abrir a bibliografia e conferir que as cadeiras atuais aparecem em `courses`, e não todas em `missing`. Se todas caírem em `missing`, registrar os códigos do GURI e do Pergamum, sem nome nem matrícula, e parar: o casamento por código precisa ser revisto na spec.
- [ ] L1.O.3 Conferir no log que nenhuma linha `library_failed` aparece durante o teste. Se aparecer `PergamumStatusError:403`, registrar e parar.
- [ ] L1.O.4 Depois do merge na `main` e do auto-deploy, abrir a Biblioteca na VPS e fazer uma busca. Se der `pergamum_unreachable` (firewall bloqueando o IP de datacenter), registrar e avisar o aprovador; a feature não conta como entregue na VPS até isso ser resolvido numa change própria.
