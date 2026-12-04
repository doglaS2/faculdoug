# Tasks: add-vps-auto-deploy

## Regras de execução

- **Leitura:** leia `design.md` inteiro antes da primeira task.
- **Branch:** etapa única D1, na branch `vps-auto-deploy`, criada a partir de `dev`. PR para a `dev`.
- **Gate:** `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm check:secrets`, todos verdes. Sem E2E: nenhuma tela muda.
- **Dados:** nenhum teste acessa o GitHub, a VM ou o `systemctl` reais. Nenhum host, IP, nome de rede Tailscale, e-mail ou segredo real entra no repositório.
- **Dependência:** nenhuma. Só `node:*` no script.
- **Bloqueio:** se algo prescrito não funcionar, escreva `PARKED: <task> — <saída literal>` no PR e pare.

---

## 0. Aprovação

- [x] 0.1 Obter aprovação explícita do aprovador para `proposal.md`, `design.md`, `tasks.md` e o delta spec, com o fingerprint registrado, antes de qualquer código.

## D1. Atualização automática (branch `vps-auto-deploy`)

- [x] D1.1 Script `auto-deploy.ts`.
  - Covers: `vps-auto-deploy :: Pull-Based Deploy Of Main`, `Green CI Gate`, `Health Check And Automatic Rollback` (todos os scenarios)
  - Touch: `deploy/vps/auto-deploy.ts` (novo), `scripts/auto-deploy.test.ts` (novo) (design §2)
  - Restrições: tipos sempre com `import type`; `execFileSync` com `stdio: 'inherit'` para a saída do `pnpm` ir ao journal sem estourar `maxBuffer`; nenhum literal de remoto SSH (`usuário@host`) no arquivo, nem em comentário, porque o guard de `scripts/deploy.test.ts:88-97` recusa qualquer coisa com cara de e-mail em `deploy/vps/` (no parser, escape o ponto: `/^git@github\.com:/`)
  - Verify: `scripts/auto-deploy.test.ts` com os casos do design §7, incluindo o carregamento com `node` puro
- [ ] D1.2 Unidades systemd.
  - Covers: `vps-auto-deploy :: Pull-Based Deploy Of Main` (intervalo e usuário)
  - Touch: `deploy/vps/faculdoug-deploy.service`, `deploy/vps/faculdoug-deploy.timer` (novos), `scripts/deploy.test.ts` (design §3)
  - Verify: `scripts/deploy.test.ts` confere as diretivas do design §3
- [ ] D1.3 Guia.
  - Covers: `vps-auto-deploy :: Auto-Deploy Documentation :: Subseção presente`
  - Touch: `docs/guia-de-configuracao.md`, `scripts/guia.test.ts` (design §4)
  - Verify: `scripts/guia.test.ts`

## 2. Validação

- [ ] 2.1 `pnpm vitest run scripts/auto-deploy.test.ts scripts/deploy.test.ts scripts/guia.test.ts`.
- [ ] 2.2 Gate completo das regras de execução.
- [ ] 2.3 `npx openspec validate add-vps-auto-deploy --strict --no-interactive`.

## D1.O Operação (com o aprovador, depois do merge na `main`)

- [ ] D1.O.1 Atualizar a VM com `update.sh`, uma última vez à mão.
- [ ] D1.O.2 Conferir, antes de ativar: `sudo systemd-run --uid=faculdoug --wait --pipe --working-directory=/opt/faculdoug pnpm --version` responde, e `faculdoug.service` usa `FACULDOUG_PORT=4317`, que é a porta do default de `FACULDOUG_HEALTH_URL`.
- [ ] D1.O.3 Instalar e ativar `faculdoug-deploy.timer` (design §4).
- [ ] D1.O.4 `sudo systemctl start faculdoug-deploy` e conferir no journal que ele sai em silêncio com a VM em dia.
- [ ] D1.O.5 No próximo merge real na `main`, conferir no journal a implantação e a saúde.
