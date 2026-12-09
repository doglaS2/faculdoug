# Tasks: remove-manual-hour-targets

## Regras de execução

- **Leitura:** leia `design.md` inteiro antes da primeira task.
- **Branch:** etapa única H1, na branch `hour-goals`, criada a partir de `dev`. PR para a `dev`.
- **Gate:** `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm --filter @faculdoug/web check:chunks && pnpm e2e && pnpm check:secrets`, todos verdes, com `FACULDOUG_PHASE=h1`.
- **Dados:** nenhum teste acessa o GURI, o Moodle ou o Google reais. Sem dado real em fixture, log ou screenshot.
- **Dependência:** nenhuma nova. Sem migration.
- **Bloqueio:** se algo prescrito não funcionar, escreva `PARKED: <task> — <saída literal>` no PR e pare.

---

## 0. Aprovação

- [ ] 0.1 Obter aprovação explícita do aprovador para `proposal.md`, `design.md`, `tasks.md` e o delta spec, com o fingerprint registrado, antes de qualquer código.

## H1. Metas do GURI (branch `hour-goals`)

- [x] H1.1 Remover as metas do core e do servidor.
  - Covers: `hour-goals :: No Manual Hour Goals Setting :: Rota de configurações removida`
  - Touch: `packages/core/src/queries/hours.ts`, `packages/core/src/api-types.ts`, `apps/server/src/routes/settings.ts` (apagar), `apps/server/src/app.ts` (design §2 a §4)
  - Verify: `apps/server/src/routes/queries.test.ts` com os itens 7 e 8 do design §8; `pnpm test`.
- [x] H1.2 Aba Horas sem meta.
  - Covers: `hour-goals :: Hours Screen Without Manual Goals :: Grupos do GURI`
  - Touch: `apps/web/src/lib/hours.ts`, `apps/web/src/routes/app/HoursPage.tsx` (design §5)
  - Verify: `apps/web/src/lib/hours.test.ts` com os itens 5 e 6; `apps/web/e2e/hours.spec.ts` com o item 9.
- [x] H1.3 Anel da Home pela Integralização.
  - Covers: `hour-goals :: Home Hours Ring From GURI Requirements :: Totais da Integralização presentes`, `:: Sem totais da Integralização`
  - Touch: `apps/web/src/lib/home.ts`, `apps/web/src/lib/queries.ts` (`useAcademic`), `apps/web/src/routes/app/HomePage.tsx`, `apps/web/src/routes/app/HoursPage.tsx` (design §6)
  - Verify: `apps/web/src/lib/home.test.ts` com os itens 1 a 4; `apps/web/e2e/hours.spec.ts` com o item 11.
- [x] H1.4 Configurações sem o card de metas e limpeza do cliente.
  - Covers: `hour-goals :: No Manual Hour Goals Setting :: Configurações sem metas`
  - Touch: `apps/web/src/routes/app/SettingsPage.tsx`, `apps/web/src/lib/api.ts`, `apps/web/src/lib/queries.ts` (design §2 e §7)
  - Verify: `apps/web/e2e/hours.spec.ts` com os itens 10 e 12; a busca do design §2 sem resultado fora dos testes.

## 2. Validação

- [x] 2.1 Rodar os testes focados de H1.1 a H1.4 e `FACULDOUG_PHASE=h1 pnpm e2e hours settings`.
- [ ] 2.2 Rodar o gate completo com `FACULDOUG_PHASE=h1`, uma vez, no fim.
- [x] 2.3 Rodar `npx openspec validate remove-manual-hour-targets --strict --no-interactive`.

## H1.O Verificação real (auditor, antes do merge)

- [ ] H1.O.1 Rodar o servidor da branch na porta 4318 com uma cópia do banco do aprovador e conferir que a Home mostra o arco com as horas aprovadas sobre ACG + ACEE exigidas, que a aba Horas não mostra meta e que Configurações não tem o card.
