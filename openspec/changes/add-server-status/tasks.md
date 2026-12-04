# Tasks: add-server-status

## Regras de execução

- **Leitura:** leia `design.md` inteiro antes da primeira task.
- **Branch:** etapa única S1, na branch `server-status`, criada a partir de `dev`. PR para a `dev`.
- **Gate:** `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm --filter @faculdoug/web check:chunks && pnpm e2e && pnpm check:secrets`, todos verdes, com `FACULDOUG_PHASE=s1`.
- **Dados:** nenhum teste acessa a VM, o Moodle, o GURI ou o Google reais. Nenhum host, IP, nome de rede Tailscale, e-mail ou segredo real entra no repositório.
- **Dependência:** nenhuma nova.
- **Bloqueio:** se algo prescrito não funcionar, escreva `PARKED: <task> — <saída literal>` no PR e pare.

---

## 0. Aprovação

- [x] 0.1 Obter aprovação explícita do aprovador para `proposal.md`, `design.md`, `tasks.md` e o delta spec, com o fingerprint registrado, antes de qualquer código.

## S1. Estado do servidor (branch `server-status`)

- [x] S1.1 Contrato, configuração e leitura.
  - Covers: `server-status :: Server Status Endpoint` (os oito scenarios)
  - Touch: `packages/core/src/api-types.ts`, `packages/core/src/domain/bytes.ts` (novo), `apps/web/src/lib/submission.ts`, `apps/server/src/config.ts`, `apps/server/src/server-status.ts` (novo), `apps/server/src/routes/server.ts` (novo), `apps/server/src/app.ts` (design §1 a §3)
  - Verify: `server-status.test.ts`, `config.test.ts`, `bytes.test.ts` e o teste da rota (design §10)
- [x] S1.2 Avisos no sino.
  - Covers: `server-status :: Server Alerts In Notifications` (os sete scenarios)
  - Touch: `packages/core/src/domain/notification-rules.ts`, `apps/server/src/server-status.ts`, `apps/server/src/context.ts`, `apps/server/src/main.ts`, `apps/web/src/routes/app/NotificationsPage.tsx` (design §4)
  - Verify: `notification-rules.test.ts` (novo), o teste de `checkServerAlerts` e o do vigia (design §10)
- [ ] S1.3 Seção "Servidor".
  - Covers: `server-status :: Server Section In Settings` (os três scenarios)
  - Touch: `apps/web/src/lib/api.ts`, `lib/queries.ts`, `lib/server-status.ts` (novo), `components/app/settings/ServerSection.tsx` (novo), `routes/app/SettingsPage.tsx`, `apps/web/e2e/support/global-setup.ts`, `apps/web/e2e/server-status.spec.ts` (novo) (design §5, §10)
  - Verify: `lib/server-status.test.ts` e `FACULDOUG_PHASE=s1 pnpm e2e server-status`
- [ ] S1.4 Unidades, auto-deploy e guia.
  - Covers: `server-status :: Readable Deploy State` (`Arquivo legível`, `Pasta legível`), `server-status :: Server Status Documentation :: Parágrafo presente`
  - Touch: `deploy/vps/faculdoug.service`, `deploy/vps/faculdoug-deploy.service`, `deploy/vps/auto-deploy.ts`, `scripts/deploy.test.ts`, `scripts/auto-deploy.test.ts`, `docs/guia-de-configuracao.md`, `scripts/guia.test.ts` (design §1, §6, §7)
  - Verify: `pnpm vitest run scripts/deploy.test.ts scripts/auto-deploy.test.ts scripts/guia.test.ts`; em `scripts/deploy.test.ts`, a asserção de `StateDirectoryMode` `0700` da unidade de deploy passa a `0755`

## 2. Validação

- [ ] 2.1 Testes focados de S1.1 a S1.4.
- [ ] 2.2 Gate completo das regras de execução.
- [ ] 2.3 `npx openspec validate add-server-status --strict --no-interactive`.

## S1.O Operação (com o aprovador, depois do merge na `main` e da implantação automática)

- [ ] S1.O.1 Copiar `faculdoug.service` e `faculdoug-deploy.service` para `/etc/systemd/system`, rodar `sudo systemctl daemon-reload`, `sudo chmod 0755 /var/lib/faculdoug-deploy` e, se existir, `sudo chmod 0644 /var/lib/faculdoug-deploy/state.json`.
- [ ] S1.O.2 `sudo systemctl restart faculdoug`.
- [ ] S1.O.3 Conferir a leitura como `faculdoug-app` (`sudo -u faculdoug-app test -r` na pasta e no `state.json`, se existir) e abrir Configurações pelo iPhone: a linha da atualização mostra "Em dia", "Falhou..." ou, só sem arquivo, "Sem registro ainda".
- [ ] S1.O.4 Conferir na VM que a RAM mostrada bate com a coluna `available` de `free -m`, que o disco bate com `df -h /`, e que a linha de reinícios aparece com "Nenhum desde o último início manual" (o `restart` da S1.O.2 zera o contador). Sem a linha, `PARKED` com a saída de `systemctl show faculdoug --property=NRestarts --property=LoadState`.
