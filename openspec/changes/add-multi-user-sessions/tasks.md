## 0. Aprovação e branch

- [x] 0.1 Obter aprovação explícita do operador para proposal, design e delta specs antes de qualquer código.
- [x] 0.2 Criar a branch `feat-multi-user` a partir de `origin/dev` (design §2).

Regra do executor: se algo do design não puder ser feito como escrito, pare e registre `PARKED_SPEC_DRIFT` com arquivo, linha e motivo. Não escolha alternativa por conta própria.

## 1. Servidor multiusuário (unidade)

Dois gates são usados nas tasks:

- **gate do servidor**: `pnpm exec tsc --noEmit -p . && pnpm -r --filter "!@faculdoug/web" --if-present run typecheck` e `pnpm vitest run packages apps/server scripts`. Ele deixa de fora `apps/web`, cujos tipos (`GoogleStatus`, `ServerStatus`, `SessionResponse`) só são ajustados nas tasks 4.x.
- **gate completo**: `pnpm typecheck` e `pnpm test`.

As tasks 1.1 a 1.15 formam uma unidade. Durante elas, rode só os testes novos citados em cada `Verify` (`pnpm vitest run <arquivo>`); o gate do servidor pode ficar vermelho. Ao fim da 1.15, o gate do servidor precisa estar verde. As tasks 2.1, 3.1 e 4.1 a 4.3 terminam com o gate do servidor verde. Da 4.4 em diante, toda task termina com o gate completo verde.

- [x] 1.1 `apps/server/src/master-key.ts` com `loadMasterKey`, `deriveKey` e `readMasterKeyForCli` (design §4.2).
  - Covers: `server-operations :: Master Key Outside Data`
  - Touch: `apps/server/src/master-key.ts`, `master-key.test.ts` (novos)
  - Verify: `pnpm vitest run apps/server/src/master-key.test.ts` com os 4 casos de §4.2
- [x] 1.2 `file-vault.ts`: `createVault`, `sealString`, `openString` e `secureDeleteTree`; sai `fileEntryFactory`/`readKey` (design §4.3).
  - Covers: `student-accounts :: Encrypted Per-Student Vault`
  - Touch: `apps/server/src/file-vault.ts`, `file-vault.test.ts`
  - Verify: `pnpm vitest run apps/server/src/file-vault.test.ts` com os casos de §4.3
- [x] 1.3 Registro: `registry/migrations.ts`, `db.ts` e as funções de `users`, `app-sessions`, `login-attempts`, `admins` e `server-alerts` (design §5).
  - Covers: `student-accounts :: One Account Per Matrícula`, `App Session Cookie`, `Login Rate Limit`
  - Touch: `apps/server/src/registry/*` (novos)
  - Verify: `pnpm vitest run apps/server/src/registry/registry.test.ts` com os casos de §5.3
- [x] 1.4 `semaphore.ts` e `Scheduler.start(firstRunDelayMs)` (design §6.4, §6.6).
  - Covers: `server-operations :: Shared Sync Concurrency`
  - Touch: `apps/server/src/semaphore.ts`, `semaphore.test.ts` (novos), `scheduler.ts`
  - Verify: `pnpm vitest run apps/server/src/semaphore.test.ts`
- [x] 1.5 Termos no core; TOTP e contas de admin (design §8.3, §9.1 sem a CLI, §9.2, §19).
  - Covers: `student-accounts :: Terms Accepted Before Any Data`, `admin-console :: Admin Account Created By CLI`
  - Touch: `packages/core/src/terms.ts` (novo), `packages/core/src/index.ts`, `apps/server/src/admin/totp.ts`, `admin/accounts.ts` e testes (novos)
  - Verify: `pnpm vitest run apps/server/src/admin` com os vetores SHA1 da RFC 6238 e os casos de `accounts.test.ts` de §16.3
- [x] 1.6 Cofre sem chaveiro: `credentials.ts` (§4.4), `google/credentials.ts` com `JsonSlot`, `clientSlot`, `tokenSlot` e `parseClientJson` Web (§4.6), `config.ts` sem `credentials`, `credentialsKeyFile` e `backupDir` (§4.1), remoção de `@napi-rs/keyring`, `keyring-guard` e `removeLegacyPassword` (§4.5).
  - Covers: `server-operations :: Server Only Installation`, `google-connection :: Single Web OAuth Client`
  - Touch: `apps/server/src/credentials.ts`, `google/credentials.ts`, `config.ts`, `config.test.ts`, `credentials.test.ts` (novo), `apps/server/package.json`, `pnpm-lock.yaml` (pelo `pnpm remove`), `test-support/keyring-guard.ts` (removido), `vitest.config.ts`
  - Verify: `pnpm vitest run apps/server/src/config.test.ts apps/server/src/credentials.test.ts`; `pnpm why @napi-rs/keyring` sem resultado
- [x] 1.7 `GoogleAccount` com cliente global, token por aluno, semáforo, `startConnect`/`finishConnect`; remoção de loopback, colar e cancelar; `GoogleStatus` sem `connecting`, `connectError`, `connectMode` e `keyring`; rotas de aluno do Google e `redirectUriFor` (design §10.2, §10.3 sem o callback global).
  - Covers: `google-connection :: One-Click Student Connection`
  - Touch: `apps/server/src/google/account.ts`, `google/redirect.ts` (novo), `google/loopback.ts` e `loopback.test.ts` (removidos), `routes/google.ts`, `packages/core/src/api-types.ts`
  - Verify: coberto pelos testes de Google da 1.15
- [x] 1.8 `ServerContext`, `openStudentContext`, `closeStudentContext`, `AppContext` novo, `Students` e `performSync` com vaga (design §6.1–§6.4, §6.6); remoção de `createContext`, `wipeData` e companhia (§6.2).
  - Covers: `student-accounts :: One Account Per Matrícula`, `server-operations :: Shared Sync Concurrency`
  - Touch: `apps/server/src/server-context.ts`, `students.ts` (novos), `context.ts`
  - Verify: coberto pelos testes da 1.15
- [x] 1.9 App raiz, `createStudentApp`, `studentDispatch`, `cookies.ts`, `client-ip.ts` e isenção do callback no `securityMiddleware`; remoção de `routes/server.ts` (design §7, §8.1, §10.3).
  - Covers: `student-accounts :: App Session Cookie`, `One Account Per Matrícula`
  - Touch: `apps/server/src/app.ts`, `student-app.ts`, `cookies.ts`, `client-ip.ts`, `dispatch.ts` (novos), `security.ts`, `routes/server.ts` (removido)
  - Verify: `dispatch.test.ts` da 1.15
- [x] 1.10 Rotas globais: `GET`/`POST /api/session` com termos, limite e cookie; `POST /api/session/logout` e `DELETE /api/session` (design §8.2, §8.4–§8.6); `POST /api/terms/accept` (§8.3); `GET /api/google/callback` (§10.3); `deleteStudent` (§8.8); trabalho diário (§8.7); `signOutStudent` em `context.ts`; `SessionResponse` novo; eventos de log e `LOG_REDACT` (§18.2).
  - Covers: `student-accounts :: Terms Accepted Before Any Data`, `Login Rate Limit`, `Self Deletion`, `Inactive Accounts Deleted`, `google-connection :: One-Click Student Connection`
  - Touch: `apps/server/src/routes/session.ts`, `routes/terms.ts`, `routes/google-callback.ts` (novos), `students.ts`, `registry/daily.ts` (novo), `context.ts`, `security.ts`, `packages/core/src/api-types.ts`
  - Verify: testes da 1.15
- [x] 1.11 Avisos do servidor no registro; backup removido do status, dos tipos, das regras de aviso, do código e das unidades; `isServerStatusActive` (design §13.1, §13.2).
  - Covers: `admin-console :: Server Status Only For Admin`, `server-operations :: No Student Data Backup`
  - Touch: `apps/server/src/server-status.ts`, `server-status.test.ts`, `server-context.ts`, `backup.ts` e `backup.test.ts` (removidos), `packages/core/src/api-types.ts`, `packages/core/src/domain/notification-rules.ts` e teste, `deploy/vps/faculdoug-backup.service` e `.timer` (removidos), `scripts/deploy.test.ts` (só as asserções de backup)
  - Verify: teste novo em `server-status.test.ts`: deploy falho gera linha em `server_alerts` e nenhuma notificação em base de aluno; status sem `backup`
- [x] 1.12 RU global e biblioteca compartilhada; contador `ruMenuRequests` no mock (design §11).
  - Covers: `student-accounts :: Shared Public Data`
  - Touch: `apps/server/src/ru-menu.ts`, `ru-menu.test.ts`, `server-context.ts`, `context.ts`, `packages/mock-unipampa/src/scenarios.ts`, `server.ts`
  - Verify: `ru-menu.test.ts` da 1.15, com o teste de dois alunos e uma busca
- [x] 1.13 `main.ts` (chave mestra, `migrateLegacy`, `ServerContext`, `openAllAtStartup`, trabalho diário, sinais), `dev.ts` com chave temporária, `legacy.ts` (design §6.5, §13.3 último parágrafo, §13.5).
  - Covers: `server-operations :: Master Key Outside Data`, `Legacy Installation Migrated`, `Graceful Shutdown`
  - Touch: `apps/server/src/main.ts`, `dev.ts`, `legacy.ts` (novo)
  - Verify: `legacy.test.ts` e `shutdown.test.ts` da 1.15
- [x] 1.14 `smoke:live --user` e `smoke:google --user` sobre o registro e os cofres (design §15).
  - Touch: `apps/server/scripts/smoke-live.ts`, `smoke-output.test.ts`, `smoke-submission-form.test.ts`, `scripts/smoke-google.ts`, `scripts/smoke-google.test.ts`
  - Verify: `pnpm vitest run apps/server/scripts scripts/smoke-google.test.ts`
- [x] 1.15 Helper `createTestApp` (design §16.1); migração dos testes existentes (§16.2, incluindo `ru-menu.test.ts`; `routes/server-routes.test.ts` sai); testes novos de §16.3: `session-routes`, `dispatch`, `isolation` (sem os passos 5, 6 e 7, que entram na 2.1), Google (em `routes/google-routes.test.ts`, com o cliente salvo por `t.server.googleClient.save`), `daily`, `legacy`, `shutdown`, `students` (§6.4) e `no-password` com dois alunos. O mock aceita `TEST_STUDENT_2` (§14) e o novo `redirect_uri` (§10.4, com `google-mock.test.ts`).
  - Covers: `student-accounts :: One Account Per Matrícula`, `App Session Cookie`, `Terms Accepted Before Any Data`, `Login Rate Limit`, `Inactive Accounts Deleted`, `Self Deletion`, `Encrypted Per-Student Vault`, `Shared Public Data`, `google-connection :: One-Click Student Connection`, `server-operations :: Legacy Installation Migrated`, `Graceful Shutdown`
  - Touch: `apps/server/src/test-support/context.ts` (novo), os arquivos de teste de §16.2, os novos de §16.3, `packages/mock-unipampa/src/scenarios.ts`, `server.ts`, `google-mock.test.ts`
  - Verify: gate do servidor verde

## 2. Admin

- [x] 2.1 Rotas de admin, login com TOTP, CLI `admin` (com `askHidden`) e o `accessLog` com `:id`; passos 5, 6 e 7 do teste de isolamento; `routes/admin-routes.test.ts` (design §9, §16.2, §16.3).
  - Covers: `admin-console :: Admin Account Created By CLI`, `Admin Login With TOTP`, `Admin Sees No Student Data`, `Server Status Only For Admin`, `google-connection :: Single Web OAuth Client`
  - Touch: `apps/server/src/routes/admin.ts`, `apps/server/scripts/admin.ts`, `routes/admin-routes.test.ts` (novos), `admin/accounts.ts` (`authenticateAdmin`), `apps/server/package.json`, `app.ts`, `security.ts`, `isolation.test.ts`
  - Verify: `pnpm vitest run apps/server/src/routes/admin-routes.test.ts apps/server/src/isolation.test.ts`; gate do servidor

## 3. Operação

- [x] 3.1 Unidade systemd com a chave mestra e `TimeoutStopSec=30`; instalação local removida (design §13.3, §13.4).
  - Covers: `server-operations :: Server Only Installation`
  - Touch: `deploy/vps/faculdoug.service`, `scripts/deploy.test.ts`, `apps/server/src/service/` e `apps/server/scripts/service.ts` (removidos), `apps/server/package.json`, `package.json` (raiz)
  - Verify: `pnpm vitest run scripts/deploy.test.ts`; gate do servidor

## 4. Front

- [x] 4.1 API: `login` com `acceptTerms`, `acceptTerms()`, remoções, `onAuthFailure`, `query-client.ts` e `admin-api.ts` (design §12.1).
  - Covers: `student-accounts :: App Session Cookie`
  - Touch: `apps/web/src/lib/api.ts`, `lib/query-client.ts`, `lib/admin-api.ts` (novos), `main.tsx`
  - Verify: teste unitário de `onAuthFailure` (401 `not_authenticated` e 403 `terms_required` invalidam `queryKeys.session`; 401 `invalid_credentials` não invalida); gate do servidor
- [x] 4.2 Termos: diálogo no `LoginPanel`, página `/termos`, `RequireSession`, texto de 429 e link do rodapé (design §12.2).
  - Covers: `student-accounts :: Terms Accepted Before Any Data`, `Login Rate Limit`
  - Touch: `apps/web/src/routes/landing/LoginPanel.tsx`, `lib/login-error.ts` e teste, `routes/terms/TermsPage.tsx` (novo), `components/app/RequireSession.tsx`, `router.tsx`
  - Verify: teste unitário de `login-error` com 429; E2E da 5.2
- [x] 4.3 Configurações sem `Servidor`, texto de apagar, `GoogleSection` de um clique com `?google=` (design §12.3).
  - Covers: `google-connection :: One-Click Student Connection`, `No client configured`
  - Touch: `apps/web/src/routes/app/SettingsPage.tsx`, `components/app/settings/GoogleSection.tsx`, `lib/queries.ts`, `lib/google.ts`, `lib/server-status.ts` e os testes deles
  - Verify: testes unitários atualizados; E2E da 5.2
- [x] 4.4 Área `/admin` com login, alunos, servidor, avisos e Google (design §12.4).
  - Covers: `admin-console :: Admin Login With TOTP`, `Admin Sees No Student Data`, `Server Status Only For Admin`
  - Touch: `apps/web/src/routes/admin/AdminPage.tsx` (novo), `routes/admin/ServerSection.tsx` (movido de `components/app/settings/`), `router.tsx`
  - Verify: E2E da 5.2; gate completo; `pnpm build`

## 5. E2E

- [ ] 5.1 Infraestrutura: chave mestra e admin no `global-setup`, `admin.ts`, cookie na fixture, `apiFetch`, os 24 `fetch` dos specs e as 7 chamadas com host literal (`attendance`, `home`, `mail`), `support/registry.ts`, `MOCK_CLIENT_JSON` Web e `connectGoogle` novo (design §17.1).
  - Touch: `apps/web/e2e/support/global-setup.ts`, `support/fixture.ts`, `support/admin.ts` e `support/registry.ts` (novos), os 9 specs citados em §17.1, `attendance.spec.ts`, `home.spec.ts`, `mail.spec.ts` e os specs que entram pela tela (chamada a `captureBrowserCookie`)
  - Verify: `FACULDOUG_PHASE=m1 pnpm e2e login settings`
- [ ] 5.2 Specs novos `terms`, `admin` e `multi-user`; ajustes em `login`, `settings`, `google-account`, `journey`, `shell` e `landing`; `server-status.spec.ts` removido (design §17.2).
  - Covers: cenários de interface de `student-accounts`, `admin-console` e `google-connection`
  - Touch: `apps/web/e2e/*.spec.ts`
  - Verify: `FACULDOUG_PHASE=m1 pnpm e2e terms admin multi-user login settings google-account journey shell landing`

## 6. Documentação

- [ ] 6.1 `docs/arquitetura.md`, guia, `scripts/guia.test.ts`, `README.md`, `openspec/project.md` e `.claude/PROJECT-PROFILE.md` (design §18.1).
  - Verify: `pnpm vitest run scripts/guia.test.ts`

## 7. Validação

- [ ] 7.1 `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` e `pnpm check:secrets` verdes.
- [ ] 7.2 E2E completo: `FACULDOUG_PHASE=m1 pnpm e2e`.
- [ ] 7.3 `npx openspec validate add-multi-user-sessions --strict --no-interactive`.
- [ ] 7.4 `grep -rn "napi-rs/keyring\|FACULDOUG_CREDENTIALS\|FACULDOUG_BACKUP_DIR\|fileEntryFactory\|createContext(" apps packages scripts deploy docs --include=* -l` sem resultado fora de `openspec/` e de `node_modules`.

## 8. Entrega

- [ ] 8.1 Abrir o PR de `feat-multi-user` para `dev`, com corpo na primeira pessoa do singular e sem atribuição a ferramenta. Não mergear.

## 9. Deploy (operador presente)

- [ ] 9.1 Com a ordem do operador, executar o roteiro da design §13.6, passos 1 a 12; em falha nos passos 8 a 10, o rollback da mesma seção.

## 10. Homologação

- [ ] 10.1 Compartilhar o nó com os 4 alunos (design §13.7) e confirmar que cada um abre o endereço.
- [ ] 10.2 Acompanhar 7 dias e registrar no PR o resultado de cada critério da design §13.7.
- [ ] 10.3 Com todos os critérios cumpridos, informar o operador de que a homologação passou e de que a change do campus pode começar.

## Cobertura

| Capability | Requirement | Tasks |
|---|---|---|
| student-accounts | One Account Per Matrícula | 1.3, 1.8, 1.9, 1.15 |
| student-accounts | App Session Cookie | 1.3, 1.9, 1.10, 1.15, 4.1 |
| student-accounts | Terms Accepted Before Any Data | 1.5, 1.10, 1.15, 4.2, 5.2 |
| student-accounts | Login Rate Limit | 1.3, 1.10, 1.15, 4.2 |
| student-accounts | Inactive Accounts Deleted | 1.10, 1.15 |
| student-accounts | Self Deletion | 1.10, 1.15 |
| student-accounts | Shared Public Data | 1.12, 1.15 |
| student-accounts | Encrypted Per-Student Vault | 1.2, 1.15 |
| admin-console | Admin Account Created By CLI | 1.5, 2.1 |
| admin-console | Admin Login With TOTP | 2.1, 4.4, 5.2 |
| admin-console | Admin Sees No Student Data | 2.1, 4.4, 5.2 |
| admin-console | Server Status Only For Admin | 1.11, 2.1, 4.4 |
| google-connection | Single Web OAuth Client | 1.6, 2.1 |
| google-connection | One-Click Student Connection | 1.7, 1.10, 1.15, 4.3, 5.2 |
| server-operations | Master Key Outside Data | 1.1, 1.13 |
| server-operations | Legacy Installation Migrated | 1.13, 1.15 |
| server-operations | No Student Data Backup | 1.11 |
| server-operations | Server Only Installation | 1.6, 3.1 |
| server-operations | Graceful Shutdown | 1.13, 1.15 |
| server-operations | Shared Sync Concurrency | 1.4, 1.8 |
