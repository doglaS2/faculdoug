## 0. Aprovação e preparo

- [x] 0.1 Obter aprovação explícita do operador para proposal, design e spec antes de qualquer código.
- [x] 0.2 Criar a branch `session-only` a partir da `dev` atualizada. Todo o trabalho desta change vai nela.

Regras para todas as tasks: o comando de teste focado é `pnpm exec vitest run <arquivos>` na raiz do repositório. Cada task termina com o `Verify` dela verde e com `pnpm typecheck` verde, exceto onde a task diz o contrário. Commits em Conventional Commits, um por task, sem atribuição a ferramenta.

## 1. Core

- [x] 1.1 HTTP: `exportCookies` e `importCookies` (design §2).
  - Covers: `unipampa-session :: Sessions Survive Restart`
  - Touch: `packages/core/src/http/types.ts`, `http/fetch-client.ts`, `http/throttle.ts`, os testes listados em design §2.2
  - Verify: `pnpm exec vitest run packages/core/src/http` com os dois testes novos de design §9.1; `pnpm typecheck`
- [x] 1.2 Mock: `/moodle/my/`, `logout.php`, `ptl/sistema/logout`, `showLoginAluno`, contadores `moodleLogouts`/`guriLogouts`, cenários `guri-down`, `moodle-down`, `moodle-ajax-reject-once` e `moodle-ajax-502-once` (design §8).
  - Covers: suporte aos cenários de `unipampa-session`
  - Touch: `packages/mock-unipampa/src/server.ts`, `scenarios.ts`, `server.test.ts`
  - Verify: testes novos em `packages/mock-unipampa/src/server.test.ts`: `GET /moodle/my/` logado devolve o dashboard e deslogado redireciona para o login; `logout.php` com o `sesskey` certo apaga a sessão e conta 1; `ptl/sistema/logout` desloga e conta 1; `guri-down` e `moodle-down` respondem 503 no POST de login; `moodle-ajax-reject-once` responde `servicerequireslogin` uma vez e a chamada seguinte com o mesmo cookie funciona; `moodle-ajax-502-once` responde 502 HTML uma vez. `pnpm exec vitest run packages/mock-unipampa`
- [x] 1.3 `MoodleClient` sem senha: `parseMoodleSession`, `restore`, `ajax`/`page` com `HttpTransportError`, `withSession`, `logout`, `forget` (design §3).
  - Covers: `unipampa-session :: No Background Login`, `Sessions Survive Restart`, `Sign Out Keeps Data`
  - Touch: `packages/core/src/moodle/client.ts`, `moodle/client.test.ts`
  - Verify: `pnpm exec vitest run packages/core/src/moodle/client.test.ts` com os testes listados em design §9.1 (precisa dos cenários do mock da task 1.2, inclusive `moodle-ajax-reject-once` e `moodle-ajax-502-once`). O typecheck pode ficar vermelho só nos chamadores de `credentials` em `sync/` e em `apps/server`, corrigidos nas tasks 1.5 e 2.x.
- [x] 1.4 `GuriClient` sem senha: `hasSession`, `withSessionCheck`, `restore`, `logout`, `forget` (design §4).
  - Covers: `unipampa-session :: No Background Login`, `Sessions Survive Restart`
  - Touch: `packages/core/src/guri/client.ts`, `guri/client.test.ts`, `guri/reports.test.ts`
  - Verify: `pnpm exec vitest run packages/core/src/guri` com os testes de design §9.1. O typecheck pode ficar vermelho só nos chamadores em `sync/` e em `apps/server` (por exemplo `sync/guri-sync.ts:79`), corrigidos nas tasks 1.5 e 2.x.
- [x] 1.5 `AuthCode` com `session_expired`, engine, passos 1 de Moodle e GURI, notificação, `atStep`, tipos da API (design §5).
  - Covers: `unipampa-session :: No Background Login`, `Submission Re-login Keeps The File`
  - Touch: `packages/core/src/errors.ts`, `sync/engine.ts`, `sync/moodle-sync.ts`, `sync/guri-sync.ts`, `domain/notification-rules.ts`, `moodle/submission.ts`, `api-types.ts`, `index.ts` (exportar `SourceResult` e `RunSyncResult` se faltar), testes de `sync/`, `moodle/submission.test.ts` e o teste de `syncErrorNotification`
  - Verify: `pnpm exec vitest run packages/core` verde com os testes de design §9.1. O typecheck pode ficar vermelho só em `apps/server` e `apps/web` até a task 3.4.

## 2. Servidor

- [x] 2.1 Servidor sem senha, numa task só (design §6.1 a §6.4): `credentials.ts` com `UnipampaSessions`, `SessionStore` e `removeLegacyPassword`; `secureDelete` em `file-vault.ts`; contexto com `sessions`, `createGuriClient`, `sessionEntryFactory`, `restoreSessions`, `persistSessions`, `performSync`, `hasCredential` e `wipeLocked` com logout remoto; agendador sem `pending`/`triggerOrQueue`; `/api/sync/resume` removida; rotas `GET`/`POST`/`DELETE /api/session` e `POST /api/session/logout`. Durante esta task, `pnpm typecheck` pode ficar vermelho; ao fim dela, só `apps/server/src/routes/assignments.ts`, `apps/server/scripts/` e `apps/web` podem ter erros de tipo.
  - Covers: `unipampa-session :: Password Never Persisted`, `Login Opens Both Sessions`, `Sessions Survive Restart`, `No Background Login`, `Sign Out Keeps Data`
  - Touch: `apps/server/src/credentials.ts`, `file-vault.ts`, `context.ts`, `main.ts`, `scheduler.ts`, `routes/session.ts`, `routes/sync.ts`, `app.test.ts`, `sync.test.ts`, `file-vault.test.ts`, `moodle-proxy.test.ts`, `ru-menu.test.ts`
  - Verify: `pnpm exec vitest run apps/server/src/app.test.ts apps/server/src/sync.test.ts apps/server/src/file-vault.test.ts apps/server/src/moodle-proxy.test.ts apps/server/src/ru-menu.test.ts`, com os testes de design §9.2 para esses arquivos
- [x] 2.2 Entrega: `ensureMoodle` com `restore`, `failure` com 401 `session_expired` e pausa (design §6.5).
  - Covers: `unipampa-session :: Submission Re-login Keeps The File`
  - Touch: `apps/server/src/routes/assignments.ts`, `routes/assignments.test.ts`
  - Verify: `pnpm exec vitest run apps/server/src/routes/assignments.test.ts` com o teste novo de design §9.2
- [x] 2.3 Teste "sem senha em disco" (design §9.2).
  - Covers: `unipampa-session :: Password Never Persisted`
  - Touch: `apps/server/src/no-password.test.ts` (novo)
  - Verify: `pnpm exec vitest run apps/server/src/no-password.test.ts`
- [x] 2.4 `smoke:live` com sessões salvas, proxy do Moodle, chaves `moodle.session`/`guri.session` (design §6.6).
  - Touch: `apps/server/scripts/smoke-live.ts`, `smoke-output.ts`, `smoke-output.test.ts`, `smoke-submission-form.test.ts`
  - Verify: `pnpm exec vitest run apps/server/scripts`; ao fim, `pnpm typecheck` só pode acusar erros em `apps/web`

## 3. Front

- [x] 3.1 `api.ts` (`logoutKeep`, sem `resumeSync`) e `login-error.ts` (`loginErrorMessage`, `partialLoginMessage`) (design §7.1, §7.2).
  - Covers: `unipampa-session :: Login Opens Both Sessions`
  - Touch: `apps/web/src/lib/api.ts`, `lib/login-error.ts`, `lib/login-error.test.ts`
  - Verify: `login-error.test.ts` cobre os três códigos, o genérico e os quatro textos de `partialLoginMessage` mais o caso `null`
- [ ] 3.2 Painel de login com aviso parcial e nova nota da senha (design §7.3).
  - Covers: `unipampa-session :: Login Opens Both Sessions`
  - Touch: `apps/web/src/routes/landing/LoginPanel.tsx`
  - Verify: E2E da task 3.6 (`login`)
- [ ] 3.3 Banners `expired-*`, `invalid-*` e `captcha-guri` novos; banner `keyring` removido (design §7.4).
  - Covers: `unipampa-session :: No Background Login`
  - Touch: `apps/web/src/components/app/ShellBanners.tsx`
  - Verify: E2E da task 3.6 (`home`, `attendance`)
- [ ] 3.4 Entrega com re-login no diálogo; `errorMessage` com `session_expired` (design §7.5).
  - Covers: `unipampa-session :: Submission Re-login Keeps The File`
  - Touch: `apps/web/src/components/app/SubmissionDialog.tsx`, `lib/submission.ts`, `lib/submission.test.ts`
  - Verify: `submission.test.ts` com o caso `session_expired`; `pnpm typecheck` verde a partir daqui; E2E da task 3.6 (`submission`)
- [ ] 3.5 Configurações: botão `Sair`, estado `failed` por ação, novo texto do diálogo (design §7.6).
  - Covers: `unipampa-session :: Sign Out Keeps Data`
  - Touch: `apps/web/src/routes/app/SettingsPage.tsx`
  - Verify: E2E da task 3.6 (`settings`)
- [ ] 3.6 E2E da Fase S (design §9.3).
  - Touch: `apps/web/e2e/login.spec.ts`, `home.spec.ts`, `attendance.spec.ts`, `settings.spec.ts`, `submission.spec.ts`
  - Verify: `FACULDOUG_PHASE=s1 pnpm e2e login home attendance settings submission journey`

## 4. Documentação

- [ ] 4.1 Guia, `guia.test.ts`, README, `docs/arquitetura.md`, `docs/design-system.md`, `.claude/PROJECT-PROFILE.md`, `openspec/project.md` (design §10).
  - Touch: os arquivos citados em design §10
  - Verify: `pnpm exec vitest run scripts/guia.test.ts`; `git grep -n -e 'sync/resume' -e 'CredentialStore' -e 'GURI, com o botão "Tentar de novo"' -e 'credenciais atuais' -- docs README.md` não encontra nada

## 5. Gate e entrega

- [ ] 5.1 `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm check:secrets`, todos verdes.
- [ ] 5.2 `FACULDOUG_PHASE=s1 pnpm e2e` completo, verde.
- [ ] 5.3 `npx openspec validate add-session-only-auth --strict --no-interactive` verde.
- [ ] 5.4 Push da branch `session-only` e PR para `dev`, com corpo na primeira pessoa do singular listando o que mudou e os comandos de teste rodados. Não fazer merge.

## 6. Verificação real (auditor com o operador)

- [ ] 6.1 Depois do merge na `dev` e da release na `main` por ordem do operador, executar a design §11 e registrar o resultado no PR.

## Cobertura

| Requirement | Tasks |
|---|---|
| Password Never Persisted | 2.1, 2.3 |
| Login Opens Both Sessions | 2.1, 3.1, 3.2, 3.6 |
| Sessions Survive Restart | 1.1, 1.3, 1.4, 2.1 |
| No Background Login | 1.3, 1.4, 1.5, 2.1, 3.3, 3.6 |
| Submission Re-login Keeps The File | 1.5, 2.2, 3.4, 3.6 |
| Sign Out Keeps Data | 1.3, 2.1, 3.5, 3.6 |
