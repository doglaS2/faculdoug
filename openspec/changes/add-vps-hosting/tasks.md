# Tasks: add-vps-hosting

## Regras de execução

- **Leitura:** leia `design.md` inteiro antes da primeira task, e a seção citada em cada `Touch` antes de começar a task.
- **Branch:** etapa única V1, na branch `vps-hosting`, criada a partir de `main`.
- **Gate:** `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm --filter @faculdoug/web check:chunks && pnpm e2e && pnpm check:secrets`, todos verdes, com `FACULDOUG_PHASE=v1`.
- **Entrega:** relatório em `docs/phase-reports/vps-hosting.md`, screenshots em `fase-v1/`. Push da branch, sem abrir PR. Depois disso, **pare**.
- **Dados:** nenhum teste acessa Moodle, GURI ou Google reais. Nenhum teste usa o chaveiro real. Nenhum host, IP, nome de rede Tailscale, e-mail ou segredo real entra no repositório. Nos exemplos, o host é `faculdoug.exemplo.ts.net`.
- **Testes:** `Verify:` indica o teste que precisa existir e passar.
- **Bloqueio:** se algo prescrito não funcionar, escreva `PARKED: <task> — <saída literal>` no relatório e pare.
- **Dependência:** só `undici` em `apps/server`, na versão do lockfile.

---

## 0. Aprovação

- [x] 0.1 Obter aprovação explícita do aprovador para `proposal.md`, `design.md`, `tasks.md` e o delta spec, com o fingerprint registrado, antes de qualquer código.

## V1. VPS (branch `vps-hosting`)

- [x] V1.1 Configuração e origem pública.
  - Covers: `remote-hosting :: Public Origin Over Tailscale` (os quatro scenarios)
  - Touch: `apps/server/src/config.ts`, `security.ts`, `app.ts` (design §2, §3)
  - Verify: `config.test.ts` (variáveis válidas, inválidas sem o valor na mensagem, `file` sem chave); teste do middleware com e sem `publicOrigin` (host, `Origin` em POST, outro host 403)
- [x] V1.2 Proxy do Moodle.
  - Covers: `remote-hosting :: Moodle-Only Proxy` (os três scenarios)
  - Touch: `packages/core/src/http/fetch-client.ts`, `apps/server/src/moodle-proxy.ts` (novo), `context.ts`, `apps/server/package.json`, `pnpm-lock.yaml` (design §4)
  - Verify: `fetch-client.test.ts` (opção `fetch` usada também nos redirects); `moodle-proxy.test.ts` (proxy de teste com `CONNECT` contado recebe o Moodle e não o GURI; `submitFile` com `FormData` chega inteiro ao mock; um `ProxyAgent` por contexto; sem configuração, nada passa; proxy fora do ar dá `network` e `moodle_proxy_error` sem a URL); `pnpm install --frozen-lockfile` passa
- [x] V1.3 Cofre em arquivo.
  - Covers: `remote-hosting :: Encrypted File Credential Vault` (os três scenarios)
  - Touch: `apps/server/src/file-vault.ts` (novo), `credentials.ts`, `google/credentials.ts`, `context.ts`, `google/account.ts` (design §5)
  - Verify: `file-vault.test.ts` com todos os itens de design §12; teste de `createContext` reiniciado no modo `file`; "Sair e apagar dados" e apagar dados Google removem os três arquivos
- [ ] V1.4 Conexão Google colando o endereço (servidor).
  - Covers: `remote-hosting :: Google Connect By Pasting The Callback Address` (servidor: os quatro scenarios)
  - Touch: `apps/server/src/google/loopback.ts`, `google/account.ts`, `routes/google.ts`, `packages/core/src/api-types.ts` (design §6)
  - Verify: `loopback.test.ts` (`deliver` nos quatro estados, e só resolve depois do `onCallback`); `google-routes.test.ts` (conecta colando com `connected: true` logo depois do 204; 400 nos quatro formatos errados sem encerrar a conexão; 409 sem conexão e depois do uso; `state_mismatch`; `connectMode` com e sem `publicOrigin`; nada da URL no log)
- [ ] V1.5 Conexão Google colando o endereço (tela).
  - Covers: `remote-hosting :: Google Connect By Pasting The Callback Address` (tela)
  - Touch: `apps/web/src/components/app/settings/GoogleSection.tsx`, `apps/web/src/lib/api.ts` (design §6)
  - Touch extra: `apps/web/e2e/support/global-setup.ts` (design §12)
  - Verify: `google-account.spec.ts` com `FACULDOUG_PUBLIC_ORIGIN` definido em `global-setup.ts` (conecta colando; os dois textos de erro), com axe e screenshots dos dois temas; teste unitário de `showPasteField` (`false` em `loopback`)
- [ ] V1.6 Backup.
  - Covers: `remote-hosting :: Daily Database Backup`
  - Touch: `apps/server/src/backup.ts` (novo) (design §7)
  - Verify: `backup.test.ts` (cópia legível, gravação em WAL durante a cópia, `.tmp` antigo, substituição no mesmo dia, poda para 7, `0600` no POSIX)
- [ ] V1.7 Arquivos de implantação e README.
  - Covers: `remote-hosting :: Optional VPS Documentation`
  - Touch: `deploy/vps/faculdoug.service`, `faculdoug-backup.service`, `faculdoug-backup.timer`, `update.sh`, `README.md` (design §8, §9)
  - Touch extra: os comentários de `apps/server/src/credentials.ts` e `google/credentials.ts` (design §9)
  - Verify: `readme.test.ts` (seção depois de "Onde fica a sua senha", "opcional", `MOODLE_PROXY_URL`, aviso de que o app não tem login, risco residual com a rede Tailscale); `pnpm check:secrets` cobre `deploy/`; `scripts/deploy.test.ts` lê as duas unidades e confere `StateDirectoryMode=0700` nas duas e `ExecStart` sem `--open`
- [ ] V1.G Gate e relatório.
  - Verify: gate completo verde com `FACULDOUG_PHASE=v1`; relatório com tasks, desvios, residuais e screenshots
- [ ] V1.O Operação (auditor, depois do merge, com o aprovador presente).
  - Verify: os passos de design §13. O app abre pelo iPhone e pelo PC em `https://<máquina>.<tailnet>.ts.net`; Moodle, GURI e Google sincronizam pela VPS; o backup manual existe; e só então, com confirmação explícita, o app local, o diretório de dados local e as entradas do chaveiro são removidos

## Cobertura

| Scenario | Task |
|---|---|
| Public Origin Over Tailscale :: Host público aceito | V1.1 |
| Public Origin Over Tailscale :: Outro host recusado | V1.1 |
| Public Origin Over Tailscale :: Modo local inalterado | V1.1 |
| Public Origin Over Tailscale :: Configuração inválida | V1.1 |
| Moodle-Only Proxy :: Moodle pelo proxy | V1.2 |
| Moodle-Only Proxy :: Upload de entrega pelo proxy | V1.2 |
| Moodle-Only Proxy :: Proxy fora do ar | V1.2 |
| Encrypted File Credential Vault :: Senha sobrevive ao reinício | V1.3 |
| Encrypted File Credential Vault :: Chave errada | V1.3 |
| Encrypted File Credential Vault :: Sair e apagar dados | V1.3 |
| Google Connect By Pasting :: Conectar colando | V1.4, V1.5 |
| Google Connect By Pasting :: Endereço errado | V1.4, V1.5 |
| Google Connect By Pasting :: Conexão expirada | V1.4, V1.5 |
| Google Connect By Pasting :: Callback usado uma vez só | V1.4 |
| Daily Database Backup :: Poda | V1.6 |
| Optional VPS Documentation :: Seção presente | V1.7 |
