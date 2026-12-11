## 0. Aprovação

- [ ] 0.1 Obter aprovação explícita do operador para proposal, design e delta specs antes de qualquer código.

## S. Fase S — sessão sem senha (branch `session-only`, `FACULDOUG_PHASE=s1`)

- [ ] S.1 Exportar e importar cookies no `HttpClient` (design §4.1).
  - Covers: `unipampa-session :: Sessions Survive Restart`
  - Touch: `packages/core/src/http/types.ts`, `http/fetch-client.ts`, `http/throttle.ts`, implementações de teste de `HttpClient`
  - Verify: teste novo em `http/fetch-client.test.ts`: cookie gravado, exportado, importado num cliente novo e enviado; JSON inválido lança `SessionExpired`
- [ ] S.2 `MoodleClient` sem senha: `parseSession`, `restore`, `withSession` sem login, `logout`, `forget` (design §4.2).
  - Covers: `unipampa-session :: No Background Login`, `Sessions Survive Restart`, `Sign Out Keeps Data`
  - Touch: `packages/core/src/moodle/client.ts`, `client.test.ts`
  - Verify: testes: `restore` com cookie válido devolve `sesskey`/`userId`; sem cookie lança `SessionExpired`; `withSession` restaura uma vez e nunca chama o POST de login (contador do mock); `ajax` com resposta HTML 502 lança `HttpTransportError`, não `SessionExpired`; `logout` sem sessão em memória restaura e chama `logout.php`
- [ ] S.3 `GuriClient` sem senha: `hasSession`, `restore`, `withSessionCheck`, `logout` (design §4.3).
  - Covers: `unipampa-session :: No Background Login`, `Sessions Survive Restart`
  - Touch: `packages/core/src/guri/client.ts`, `guri/reports.ts`, testes de `guri/`
  - Verify: sessão expirada lança `SessionExpired` sem login; página com status 503 lança `HttpTransportError`; `restore` + página funciona; `logout` chama `ptl/sistema/logout`
- [ ] S.4 `AuthCode` `session_expired`, `runSync` sem `credentials`, passos 1 de Moodle e GURI, notificação (design §4.4).
  - Covers: `unipampa-session :: No Background Login`
  - Touch: `packages/core/src/errors.ts`, `sync/engine.ts`, `sync/moodle-sync.ts`, `sync/guri-sync.ts`, `domain/notification-rules.ts`, testes de `sync/`
  - Verify: `expired-session` pausa a fonte com `session_expired`, cria a notificação com o título da §4.4 e não aumenta os contadores de login; um 502 HTML no meio do sync do Moodle termina em `network` sem pausa
- [ ] S.5 Entrega repassa `SessionExpired` (design §4.5).
  - Covers: `unipampa-session :: Submission Re-login Keeps The File`
  - Touch: `packages/core/src/moodle/submission.ts`, `submission.test.ts`
  - Verify: sessão expirada em cada passo de `submitFile` e `submitForGrading` sai como `SessionExpired`
- [ ] S.6 Mock: `/moodle/my/`, `logout.php`, `ptl/sistema/logout`, cenários `guri-down` e `moodle-down` (design §14.1, sem o segundo aluno).
  - Covers: suporte aos cenários de `unipampa-session`
  - Touch: `packages/mock-unipampa/src/server.ts`, `scenarios.ts`, `server.test.ts`
  - Verify: testes do mock para cada rota e cenário novos
- [ ] S.7 `vault-entry.ts` com `KeyringEntry`, `EntryFactory` por nome e `defaultEntryFactory(name)`; `SessionStore` sobre a entrada `unipampa-sessions` com a política de fallback e `clear` do `CredentialStore`; remoção de `credentials.ts` e da entrada `unipampa` antiga (design §5.1, §5.4).
  - Covers: `unipampa-session :: Password Never Persisted`, `Sessions Survive Restart`
  - Touch: `apps/server/src/vault-entry.ts`, `unipampa-sessions.ts` (novos), `credentials.ts` (removido), `file-vault.ts` (`secureDelete`, import), `google/credentials.ts` (import), `context.ts`
  - Verify: teste com cofre em arquivo: entrada antiga sobrescrita e apagada, log `legacy_password_removed`; testes de fallback e `clear` portados de `app.test.ts` (bloco chaveiro)
- [ ] S.8 Login nos dois sistemas, desfechos por fonte, pausas, persistência e restauração no contexto (design §6.1, §6.2, §6.3).
  - Covers: `unipampa-session :: Login Opens Both Sessions`, `Sessions Survive Restart`, `No Background Login`
  - Touch: `apps/server/src/routes/session.ts`, `context.ts` (`performSync` sem credencial, gravação das sessões depois do sync, restauração ao criar), `scheduler.ts` (`hasCredential` = sessões salvas), `routes/sync.ts` (remove `resume`), `packages/core/src/api-types.ts`
  - Verify: testes em `app.test.ts`/`sync.test.ts`: os quatro cenários de login da spec, mais Moodle `invalid_credentials` com GURI `ok` → 401; login durante um sync em voo não deixa o sync regravar sessões nem pausa; reinício do contexto com sessões salvas sincroniza sem POST de login; `POST /api/sync/resume` responde 404
- [ ] S.9 Entrega no servidor: `ensureMoodle` com `restore`, 401 `session_expired` com pausa (design §6.4).
  - Covers: `unipampa-session :: Submission Re-login Keeps The File`
  - Touch: `apps/server/src/routes/assignments.ts`, `assignments.test.ts`
  - Verify: teste: sessão expirada no mock → 401 `session_expired` e `authProblem.moodle = 'session_expired'`
- [ ] S.10 "Sair" e "Sair e apagar dados" com logout remoto (design §6.5, §6.6).
  - Covers: `unipampa-session :: Sign Out Keeps Data`
  - Touch: `apps/server/src/routes/session.ts`, `context.ts`
  - Verify: teste: logout chama as rotas de logout do mock, apaga a entrada, mantém a base; login seguinte com a mesma matrícula vê os mesmos dados
- [ ] S.11 Teste "sem senha em disco" (design §14.2).
  - Covers: `unipampa-session :: Password Never Persisted`
  - Touch: `apps/server/src/no-password.test.ts` (novo)
  - Verify: o próprio teste, rodando no modo `file` com cofre temporário
- [ ] S.12 Front da Fase S: aviso de login parcial, mensagens, texto da senha, banners `expired-*` e captcha, remoção de `resumeSync` e do banner de chaveiro, `Sair`, texto de apagar, re-login no diálogo de entrega (design §6.1, §6.3–§6.6).
  - Covers: `unipampa-session :: Login Opens Both Sessions`, `No Background Login`, `Submission Re-login Keeps The File`, `Sign Out Keeps Data`
  - Touch: `apps/web/src/routes/landing/LoginPanel.tsx`, `lib/login-error.ts`, `lib/api.ts`, `components/app/ShellBanners.tsx`, `components/app/SubmissionDialog.tsx`, `lib/submission.ts`, `routes/app/SettingsPage.tsx`
  - Verify: testes unitários de `login-error` e `submission`; E2E da S.13
- [ ] S.13 E2E da Fase S: `login` (parcial e erros), `home` (banner `expired-moodle` e re-login), `attendance` (captcha), `settings` (`Sair` e `Sair e apagar dados`), `submission` (re-login sem perder o arquivo), `journey`.
  - Covers: cenários de interface de `unipampa-session`
  - Touch: `apps/web/e2e/*.spec.ts`, `e2e/support/fixture.ts`
  - Verify: `FACULDOUG_PHASE=s1 pnpm e2e login home attendance settings submission journey`
- [ ] S.14 `smoke:live` sem senha: lê `unipampa-sessions` do cofre configurado por `FACULDOUG_CREDENTIALS`/`FACULDOUG_CREDENTIALS_KEY_FILE`, restaura e faz só leituras.
  - Touch: `apps/server/scripts/smoke-live.ts`, `smoke-output.ts`, testes
  - Verify: `smoke-output.test.ts` atualizado
- [ ] S.15 Docs da Fase S: guia (seção da senha vira "O que fica guardado"), README, `docs/arquitetura.md` (§ credenciais), `scripts/guia.test.ts`.
  - Verify: `pnpm test` (guia.test)
- [ ] S.G Gate da Fase S: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm check:secrets`, `FACULDOUG_PHASE=s1 pnpm e2e` completo. PR para `dev`.
- [ ] S.O Verificação real (auditor com o operador): deploy automático da release; o operador entra; log `legacy_password_removed`; reinício manual do serviço sem pedir login; uma sincronização completa de cada fonte; nenhum POST de login no log de acesso fora do login.

## M. Fase M — multiusuário (branch `multi-user`, `FACULDOUG_PHASE=m1`)

As tasks M.3 a M.5 formam uma unidade: durante elas, só os testes novos citados em cada `Verify` rodam, e os testes de servidor existentes são migrados para `createTestServer` dentro da M.3. Ao fim da M.5, `pnpm typecheck` e `pnpm test` ficam verdes; da M.6 em diante, cada task termina com os dois verdes.

- [ ] M.1 Chave mestra, `deriveKey`, `createVault`, `sealString`/`openString`; config sem `FACULDOUG_CREDENTIALS*`; `GoogleAccount` com `client()` e `tokenEntry` (design §10.1, ainda com o cliente atual); até a M.3, o contexto único guarda `google-client` em `createVault({dir: <dataDir>/vault, key: deriveKey(master, 'global')})` e `google-token` em `createVault({dir: <dataDir>/vault, key: deriveKey(master, 'user:single')})`, e a M.3 troca o segundo pelo cofre do aluno; remoção de `@napi-rs/keyring`, `defaultEntryFactory`, `google/credentials.ts` (parse vai para `google/client-json.ts`), `keyring-guard` (design §5.2, §5.3). Ao fim, `pnpm typecheck` e `pnpm test` verdes.
  - Covers: `server-operations :: Master Key Outside Data`, `Server Only Installation`
  - Touch: `apps/server/src/master-key.ts` (novo), `file-vault.ts`, `vault-entry.ts`, `config.ts`, `google/account.ts`, `context.ts`, `package.json`, `vitest.config.ts`, `test-support/`, testes de servidor que montam o contexto
  - Verify: testes de `config`, `master-key` e `file-vault`; `pnpm why @napi-rs/keyring` vazio
- [ ] M.2 Registro: migrações R1, repositório de usuários, sessões do app, tentativas, admins, alertas (design §7.2).
  - Covers: `student-accounts :: One Account Per Matrícula`, `App Session Cookie`
  - Touch: `apps/server/src/registry/*` (novo)
  - Verify: `registry/*.test.ts`
- [ ] M.3 Mock com segundo aluno e dados por sessão (design §14.1); `ServerContext`, `StudentContext`, `Students` (abrir, lock por aluno, fechar), semáforos, espalhamento da primeira execução, SIGTERM/SIGINT (design §7.1, §7.4, §7.5); helper `createTestServer` (design §14.2) e migração dos testes de servidor existentes para ele.
  - Covers: `server-operations :: Graceful Shutdown`
  - Touch: `packages/mock-unipampa/*`, `apps/server/src/server-context.ts`, `student-context.ts`, `students.ts`, `semaphore.ts`, `test-support/context.ts` (novos), `context.ts` (removido; `openDatabase` e `performSync` vão para `student-context.ts`), `main.ts`, testes de servidor
  - Verify: testes de `students` e `semaphore`; teste de desligamento que envia `SIGTERM` a um processo filho e espera saída 0
- [ ] M.4 App raiz, despacho por aluno, `createStudentApp` com as rotas de aluno atuais (design §7.1, §7.3).
  - Covers: `student-accounts :: One Account Per Matrícula`, `App Session Cookie`
  - Touch: `apps/server/src/app.ts`, `student-app.ts` (novo), rotas
  - Verify: testes de despacho: 401 sem cookie, 403 `terms_required` (com `logout` e `DELETE /api/session` liberados), conta excluída entre cookie e abertura → 401 sem recriar `users/<id>/`, renovação do cookie depois de 1 h; rota de aluno que lança devolve `500 {error:'internal'}` em JSON sem `console.error`
- [ ] M.5 Cookie do app, `GET`/`POST /api/session` da Fase M, `POST /api/terms/accept`, termos em `packages/core/src/terms.ts`, limite de tentativas (design §8.1–§8.4, §18).
  - Covers: `student-accounts :: App Session Cookie`, `Terms Accepted Before Any Data`, `Login Rate Limit`
  - Touch: `apps/server/src/routes/session.ts`, `routes/terms.ts` (novo), `packages/core/src/terms.ts` (novo), `packages/core/src/api-types.ts`
  - Verify: testes dos cenários da spec, inclusive "409 sem contatar o mock", "sexta tentativa 429 sem contatar o mock", "10 logins simultâneos com senha errada contatam o mock no máximo 5 vezes" e "chave de IP é o último valor de `X-Forwarded-For` vindo de loopback"; a ordem da design §8.4.1
- [ ] M.6 Trabalho diário e `deleteStudent` (design §8.5, §8.6), "Sair" e "Sair e apagar dados" na Fase M.
  - Covers: `student-accounts :: Inactive Accounts Deleted`, `Self Deletion`
  - Touch: `apps/server/src/registry/daily.ts`, `students.ts`, `routes/session.ts`
  - Verify: testes com relógio injetado: conta de 181 dias apagada; conta de 179 dias que faz login sobrevive ao job; diretório órfão em `users/` apagado; exclusão própria não afeta o outro aluno
- [ ] M.7 Admin: CLI (`create`, `reset-totp`, `reset-password`, `delete`, `list`, `--key-stdin`), scrypt, TOTP, rotas `/api/admin/*` (design §9).
  - Covers: `admin-console :: Admin Account Created By CLI`, `Admin Login With TOTP`, `Admin Sees No Student Data`
  - Touch: `apps/server/scripts/admin.ts`, `apps/server/src/admin/*` (novos), `apps/server/package.json`
  - Verify: `admin/totp.test.ts` com os vetores SHA1 da RFC 6238; testes de rota, anti-reuso e limite
- [ ] M.8 Estado do servidor e avisos só no admin; backup removido (design §12.1, §12.2).
  - Covers: `admin-console :: Server Status Only For Admin`, `server-operations :: No Student Data Backup`
  - Touch: `apps/server/src/server-status.ts`, `routes/server.ts` (movida para admin), `backup.ts` e unidades (removidos), `packages/core/src/domain/notification-rules.ts`
  - Verify: teste: deploy falho gera linha em `server_alerts` e nenhuma notificação de aluno; status sem backup
- [ ] M.9 Google com cliente Web global, `connect` com `state` por aluno, `GET /api/google/callback`, remoção de loopback e colar, mock aceitando o novo `redirect_uri` (design §10).
  - Covers: `google-connection :: Single Web OAuth Client`, `One-Click Student Connection`
  - Touch: `apps/server/src/google/*`, `routes/google.ts`, `security.ts` (isenção do callback), `packages/mock-unipampa/src/server.ts`
  - Verify: testes: `installed` recusado; callback com `state` de outro aluno não grava token; fluxo completo contra o mock
- [ ] M.10 RU global e biblioteca compartilhada (design §11).
  - Covers: `student-accounts :: Shared Public Data`
  - Touch: `apps/server/src/ru-menu.ts`, `library.ts`, `routes/library.ts`
  - Verify: teste: dois contextos, uma busca do RU no mock, mesma semana nos dois
- [ ] M.11 Migração da instalação atual (design §12.5).
  - Covers: `server-operations :: Legacy Installation Migrated`
  - Touch: `apps/server/src/legacy.ts` (novo), `main.ts`
  - Verify: teste com `faculdoug.db` e `credentials/` de fixture; retomada com `legacy-migration.json` e só o `.db` movido (o `-wal` ainda na origem); base sem `meta.username` apagada com `empty:true`
- [ ] M.12 Instalação local removida; unidade systemd nova (design §12.3, §12.4).
  - Covers: `server-operations :: Server Only Installation`
  - Touch: `apps/server/src/service/`, `scripts/service.ts`, `package.json`, `deploy/vps/faculdoug.service`, `scripts/deploy.test.ts`
  - Verify: `scripts/deploy.test.ts`
- [ ] M.13 Teste de isolamento e "sem login em segundo plano" na Fase M (design §14.2).
  - Covers: `student-accounts :: One Account Per Matrícula`, `admin-console :: Admin Sees No Student Data`, `unipampa-session :: No Background Login`
  - Touch: `apps/server/src/isolation.test.ts` (novo), `no-password.test.ts`
  - Verify: `pnpm test`
- [ ] M.14 Front da Fase M: diálogo e página de termos (com `Recusar e apagar meus dados`), `RequireSession`, 401/403 globais, Google de um clique com `?google=`, área `/admin`, Configurações sem `Servidor` (design §8.3, §10.2, §13).
  - Covers: interface de `student-accounts`, `google-connection`, `admin-console`
  - Touch: `apps/web/src/routes/login/`, `routes/landing/LoginPanel.tsx`, `routes/terms/` (novo), `routes/admin/` (novo), `components/app/RequireSession.tsx`, `components/app/settings/GoogleSection.tsx`, `lib/api.ts`, `lib/admin-api.ts` (novo), `router.tsx`
  - Verify: testes unitários dos componentes novos; E2E da M.15
- [ ] M.15 E2E da Fase M: fixture com cookie injetado e admin de teste; specs `terms`, `admin`, `session-expiry`, `multi-user`; demais specs ajustadas (design §14.3).
  - Verify: `FACULDOUG_PHASE=m1 pnpm e2e` completo
- [ ] M.16 `smoke:live --user <matrícula>` sobre o registro e o cofre do aluno; `smoke:google` sobre o cofre do aluno.
  - Touch: `apps/server/scripts/smoke-live.ts`, `scripts/smoke-google.ts`, testes
  - Verify: testes dos scripts
- [ ] M.17 Docs da Fase M: `docs/arquitetura.md`, guia (VPS multiusuário, admin, chave mestra, homologação), README, `openspec/project.md` (regra de senha e instalação), `.claude/PROJECT-PROFILE.md` (smoke).
  - Verify: `pnpm test` (guia.test)
- [ ] M.G Gate da Fase M: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm check:secrets`, `FACULDOUG_PHASE=m1 pnpm e2e` completo, `npx openspec validate add-multi-user-sessions --strict --no-interactive`. PR para `dev`.
- [ ] M.O Deploy da Fase M pelo roteiro da design §12.6 (auditor com o operador).

## H. Homologação

- [ ] H.1 Compartilhar o nó com os 4 alunos (design §12.7) e confirmar que cada um abre o endereço.
- [ ] H.2 Acompanhar 7 dias e registrar no PR da Fase M o resultado de cada critério da design §12.7.
- [ ] H.3 Com todos os critérios cumpridos, informar o operador que a homologação passou e que a change do campus pode começar.

## Cobertura

| Capability | Requirements | Tasks |
|---|---|---|
| unipampa-session | 6 | S.1–S.14, M.3, M.13 |
| student-accounts | 7 | M.2–M.6, M.10, M.13–M.15 |
| admin-console | 4 | M.7, M.8, M.13–M.15 |
| google-connection | 2 | M.9, M.14, M.15 |
| server-operations | 5 | M.1, M.3, M.8, M.11, M.12 |
