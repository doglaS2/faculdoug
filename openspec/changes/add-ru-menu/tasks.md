# Tasks: add-ru-menu

## Regras de execução

- **Leitura:** leia `design.md` inteiro antes da primeira task.
- **Branch:** etapa única RU1, na branch `ru-menu`, criada a partir de `dev`. PR para a `dev`.
- **Gate:** `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm --filter @faculdoug/web check:chunks && pnpm e2e && pnpm check:secrets`, todos verdes, com `FACULDOUG_PHASE=ru1`.
- **Dados:** nenhum teste acessa o GURI, o Moodle ou o Google reais. O cardápio dos testes é o fictício do mock. Nenhuma página real do GURI entra no repositório como fixture.
- **Dependência:** nenhuma nova.
- **Bloqueio:** se algo prescrito não funcionar, escreva `PARKED: <task> — <saída literal>` no PR e pare.

---

## 0. Aprovação

- [x] 0.1 Obter aprovação explícita do aprovador para `proposal.md`, `design.md`, `tasks.md` e o delta spec, com o fingerprint registrado, antes de qualquer código.

## RU1. Cardápio do RU (branch `ru-menu`)

- [x] RU1.1 Mock e parser.
  - Covers: `ru-menu :: RU Menu Snapshot :: Semana de Alegrete gravada`, `Sábado só com almoço`, `Texto normalizado`
  - Touch: `packages/mock-unipampa/src/guri-data.ts`, `packages/mock-unipampa/src/server.ts`, `packages/core/src/ru/menu-parser.ts` (novo), `packages/core/src/index.ts` (design §2, §7)
  - Verify: `packages/core/src/ru/menu-parser.test.ts` (design §8)
- [x] RU1.2 Banco e repository.
  - Covers: `ru-menu :: RU Menu Snapshot :: Semana anterior preservada`, `Refeição retirada`
  - Touch: `packages/core/src/db/migrations.ts` (M11), `packages/core/src/db/repositories/ru-meals.ts` (novo) (design §3)
  - Verify: `ru-meals.test.ts` e o teste de migrations existente com a versão 11
- [x] RU1.3 Busca agendada.
  - Covers: `ru-menu :: RU Menu Snapshot :: Falha não apaga`, `Sem credencial`, e a busca depois de "Sair e apagar dados"
  - Touch: `apps/server/src/config.ts`, `apps/server/src/ru-menu.ts` (novo), `apps/server/src/context.ts`, `apps/server/src/main.ts` (design §4)
  - Verify: `ru-menu.test.ts`, `config.test.ts` e o teste da limpeza, com e sem `start()` (design §8); `pnpm vitest run apps/server/src/routes/server-routes.test.ts` sem nenhuma requisição fora de 127.0.0.1
- [x] RU1.4 Contrato e consulta do calendário.
  - Covers: `ru-menu :: RU Menu In Calendar API` (os dois scenarios)
  - Touch: `packages/core/src/api-types.ts`, `packages/core/src/queries/calendar.ts`, `apps/server/src/routes/queries.test.ts`, `apps/web/src/lib/home.test.ts`, `apps/web/src/lib/note-done.test.ts` (design §5)
  - Verify: `calendar.test.ts`, `queries.test.ts`, `home.test.ts`, `note-done.test.ts` e `pnpm typecheck`
- [ ] RU1.5 Painel do dia.
  - Covers: `ru-menu :: RU Menu In Day Panel` (os quatro scenarios)
  - Touch: `apps/web/src/routes/app/CalendarPage.tsx`, `apps/web/e2e/support/global-setup.ts`, `apps/web/e2e/ru-menu.spec.ts` (novo), `apps/web/e2e/smoke.spec.ts` (as duas regex de `fase-` passam a aceitar `fase-(?:\d+|[a-z]+\d+)`, para a fase `ru1`), screenshots em `docs/phase-reports/fase-ru1/` (design §6, §8)
  - Verify: `FACULDOUG_PHASE=ru1 pnpm e2e ru-menu calendar google-calendar notes journey date-picker design-port smoke`

## 2. Validação

- [ ] 2.1 Testes focados de RU1.1 a RU1.5.
- [ ] 2.2 Gate completo das regras de execução.
- [ ] 2.3 `npx openspec validate add-ru-menu --strict --no-interactive`.

## RU1.O Verificação real (auditor, antes do merge)

- [ ] RU1.O.1 Rodar o servidor da branch na porta 4318 com o banco do aprovador, esperar a primeira busca e conferir no log `ru_menu_ok`. Abrir o calendário e conferir que o almoço e a janta de hoje batem com `https://guri.unipampa.edu.br/run/publico/` (RU - Alegrete). Página real fora do ar ou sem a tabela de Alegrete: registrar a saída e repetir mais tarde.
