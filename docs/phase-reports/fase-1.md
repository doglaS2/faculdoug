# Relatório da Fase 1 — Moodle

- **Branch:** `fase-1-moodle`, criada a partir de `main` (`3485681`).
- **Change:** `build-faculdoug-app`.
- **Fingerprint aprovado vigente:** `sha256:465d3ffc00a03672f007833921157b4ecdf3d55b2fd4ff3aba9e35fec4712f2a`.
  - Recalculei sobre o working tree antes de começar e antes do commit final, com resultado idêntico. O método é o do contrato: arquivos do diretório da change em ordem, caminho **relativo ao diretório da change**, `[x]` normalizado para `[ ]` no `tasks.md`, manifesto `<sha>  <path>\n`.
  - `npx openspec validate build-faculdoug-app --strict --no-interactive` responde "Change 'build-faculdoug-app' is valid".
- **Status:** tasks F1.1–F1.10 concluídas e gate verde (F1.G1). F1.G2 (critérios de aceite) fica para o auditor e o aprovador.

## Tasks concluídas

Executei na ordem prescrita, com TDD em parsers, regras de domínio e sincronização.

| Task | Entrega principal | Verify |
|---|---|---|
| F1.1 | `domain/text.ts` (`normalizeName`, `displayCourseName`), `domain/semester.ts` (`termFromMoodle`, `termFromDate`, termo atual, rótulos) e `domain/time.ts` (`TZ`, `nowInTz`, `formatTz`, `startOfDayTz`) | `semester.test.ts` com toda a tabela da task, mais casos de fuso; `time.test.ts` |
| F1.2 | parsers `courses`, `action-events`, `course-state`, `notifications`, `updates-since` e `profile`; fixtures do mock em `fixtures/moodle/` e `src/moodle-data.ts` | `parsers.test.ts`: `cmid` da URL, `label` filtrado, `smallmessage` truncado em 200, "ALUNO TESTE" vira "Aluno" |
| F1.3 | `moodle/parsers/assign-view.ts` | três fixtures (rascunho sem feedback; enviado com nota e comentário; rótulos em inglês), com `submitted`, `feedbackHash` estável e `matchedLabels` |
| F1.4 | migration M2, repositórios, `sync/moodle-sync.ts` (passos 1–10 de §6.11), `sync/engine.ts`, `domain/notification-rules.ts` (textos de §6.12) | `moodle-sync.test.ts` (core + mock + SQLite em memória, `TZ=UTC`), cobrindo os 12 itens do Verify |
| F1.5 | `apps/server/src/scheduler.ts`, rotas `sync/status`, `sync` e `sync/resume`, pausa por fonte, `sync_error`, cenário `slow` no mock; fixture E2E espera a sincronização ociosa | `sync.test.ts` com fake timers, cobrindo os 11 itens do Verify |
| F1.6 | `core/queries/{dashboard,courses,calendar,notifications,activities}.ts` e rotas `dashboard`, `courses`, `courses/:id`, `calendar`, `notifications`, `notifications/read`, `settings` | `routes/queries.test.ts`: cada resposta validada por um espelho zod de `api-types.ts`, mais os 5 itens do Verify |
| F1.7 | telas Início, Cadeiras, Detalhe da cadeira, Calendário e Notificações; sino com badge; toast; aviso de `authProblem` | E2E `home.spec.ts`, `courses.spec.ts`, `calendar.spec.ts`, `notifications.spec.ts` |
| F1.8 | tela Configurações (tema, conta com "Sair e apagar dados" em `alert-dialog`, sincronização) | E2E `settings.spec.ts` |
| F1.9 | `apps/server/src/service/{windows,linux,types}.ts` e `scripts/service.ts` | `service.test.ts`: conteúdo exato do VBS, do `reg add` e da unidade systemd, e os comandos de install/uninstall/status com executor simulado |
| F1.10 | `smoke:live` modo Fase 1, só leitura | `smoke-output.test.ts`: allowlist nova e `runSmoke` contra o mock |

## Comandos e resultados

Gate completo, rodado no estado final da branch:

```
pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm e2e && pnpm check:secrets
```

O comando inteiro saiu com código 0 (rodado sobre `a61be67`, depois das correções da revisão).

| Comando | Resultado |
|---|---|
| `pnpm lint` | 0 erro, 0 aviso |
| `pnpm typecheck` | raiz, `core`, `mock-unipampa`, `server` e `web` sem erro |
| `pnpm test` | **17 arquivos, 249 testes, todos passaram**. Cobertura de `packages/core`: 98,83% de linhas e 91,86% de branches (mínimo: 85% e 80%) |
| `pnpm build` | `apps/web/dist` gerado; `LoginPage-*.js` (GSAP, Paper Shaders) segue em chunk separado; o Vite avisa que `index-*.js` passa de 500 kB (739 kB, sem `cheerio`) |
| `pnpm e2e` | **9 specs, 44 testes, todos passaram** (554 s): `home` 7, `courses` 4, `calendar` 3, `notifications` 4, `settings` 3, `login` 8, `shell` 6, `theme` 5, `smoke` 4. Axe sem violação `serious` nem `critical` nas 5 telas da task e em Configurações, nos dois temas |
| `pnpm check:secrets` | secretlint sem achados |

## Screenshots

Todos em `docs/phase-reports/fase-1/`, nos dois temas (`-light` e `-dark`):

- `inicio`, `inicio-390`, `cadeiras`, `detalhe`, `calendario`, `notificacoes`, `configuracoes`;
- regenerados pelos specs da Fase 0 com `FACULDOUG_PHASE=1`: `login`, `login-390`, `shell`, `shell-390`, `smoke`.

O aviso "Sem chaveiro do sistema…" aparece nos screenshots porque o E2E roda com `FACULDOUG_CREDENTIALS=memory`, como na Fase 0.

## Dependências

Nenhuma dependência nova. Tudo o que a fase usa já estava em §4: `cheerio`, `date-fns` e `@date-fns/tz` no core; `zod` no servidor; `motion`, `sonner`, `lucide-react` e os componentes shadcn no web.

## Desvios

Nenhum desvio de contrato, esquema, rota, token, texto prescrito ou ordem de fases. Seguem as decisões tomadas dentro de §14 e os pontos para o auditor:

1. **Desvio 4 da Fase 0 resolvido:** o padrão de `FACULDOUG_PHASE` em `vitest.e2e.config.ts` passou a `'1'`.
2. **`"sideEffects": false` em `packages/core/package.json`.** Sem isso, o Vite empacotava `cheerio` no front só porque o web importa `formatTz` do core (o bundle ia a 957 kB). Não é dependência nova; é metadado de build. Com ele, nenhum chunk do web contém `cheerio`, `parse5` ou `tough-cookie`.
3. **Arquivos auxiliares dentro das pastas prescritas** (§14):
   - core: `errors.ts` ganhou `ParseError`; `moodle/parsers/util.ts`; `queries/common.ts` e `queries/activities.ts` (o `isNew` de §7.4, usado também pelo teste da F1.4); `db/repositories/{courses,contents,deadlines,assignment-status,notifications,sync-runs}.ts`;
   - `api-types.ts` ganhou `DashboardResponse`, `CourseDetail`, `AttendanceRecord` e `CalendarResponse`, com os shapes exatos da tabela de §7.4;
   - mock: `src/moodle-data.ts` monta as respostas a partir das fixtures; `state.moodle.{hiddenEvents,removedCms,bulkAssigns,submittedCms}` são ganchos usados só pelos testes de integração (prazo removido, atividade removida, 40 assigns, tarefa enviada);
   - servidor: `routes/{dashboard,courses,calendar,notifications,settings}.ts`, `service/types.ts`;
   - web: `lib/format.ts` (+ teste), `components/app/{CourseDot,Stagger,NotificationItem,NotificationToaster,useOpenNotification}`, `routes/app/*Page.tsx`. `routes/app/EmptyPage.tsx` da Fase 0 saiu.
4. **`GET /api/settings`** devolve `{hourTargets: {}}`. Não implementei `PUT /api/settings` porque a task diz "`hourTargets` só a partir da Fase 2" e o tema fica no cliente; o `PUT` entra com as metas na Fase 2.
5. **Nome exibido da cadeira = `displayCourseName`.** Por §6.2, "RP VI 2026.2" aparece como "Rp VI 2026.2" ("RP" não é numeral romano). O E2E confere a cadeira pelo id `m104` na aba atual e o nome sem diferenciar maiúsculas.
6. **`created_at` das notificações** é o instante da inserção (`now` da sincronização), para todos os `kind`, inclusive `moodle_notification`. A spec não fixa a origem do carimbo.
7. **Erro de parser numa tarefa** (`.submissionstatustable` ausente) pula só aquela tarefa, mantém o dado anterior dela e fecha a execução com `ok=0`, `error_code='parse_assign_view'`; o resto da sincronização é gravado (§16).
8. **`POST /api/sync` sem credencial** responde 409 `already_running`, sem iniciar nada e sem consumir o intervalo manual (§7.4 só lista 202/409/429).
9. **`POST /api/session`** aborta e espera a sincronização em curso (mesmo gate do `DELETE`) antes de gravar a credencial nova; depois dispara a execução imediata. Sem isso, uma execução com a senha antiga podia regravar a pausa logo após o login.
10. **Ordem das atividades dentro da seção** é por `cmid`; o esquema M2 não guarda a posição do Moodle.
11. **Dependência de data no E2E:** os specs usam o relógio real, e o termo atual vem da data (Fase 1). As fixtures do mock estão em 2026/2; a partir de janeiro de 2027 a aba "Semestre atual" do E2E ficaria vazia. Os testes de unidade e de rota fixam o termo e não dependem da data.
12. **Tempo do E2E:** a partir da F1.5 cada teste espera a sincronização disparada pelo login, com o throttle real de 400 ms do cliente Moodle. O `pnpm e2e` completo leva cerca de 9 minutos.

## PARKED

Nenhum.

## Revisão adversarial

Rodei um `readonly-checker` fresco e read-only sobre o diff da fase, contra §6–§9 e as tasks F1.1–F1.10. Veredito **PASS**, sem BLOCKING e sem MAJOR; 5 MINOR. Corrigi 4 em `a61be67`, cada um com teste quando cabia:

1. **Aviso persistente usava a sessão em cache** quando `sync/status` já dizia que a pausa tinha acabado. Agora o status da sincronização vence quando existe.
2. **Faltava o badge de não lidas no item "Notificações" da sidebar** (§8.4). Adicionado.
3. **Corrida entre `POST /api/session` e uma sincronização em curso** (desvio 9). Teste novo em `sync.test.ts`: login durante uma execução lenta com a senha velha termina sem pausa e sem `sync_error`.
4. **`POST /api/sync` respondia 202 sem credencial** e consumia o intervalo manual (desvio 8). Teste novo no `Scheduler`.

**Não corrigido:** o revisor sugeriu fechar a linha de `sync_runs` como `aborted` quando a execução é abortada. Não fiz porque §7.4 manda a sincronização abortada "parar sem gravar". O efeito é que, depois de um `stop()` no encerramento do servidor, a última execução pode aparecer sem `finishedAt` até a próxima rodar.

## Critérios de aceite (F1.G2), para o auditor

| AC | Situação |
|---|---|
| AC1.1 | `pnpm smoke:live` com a credencial do aprovador no chaveiro. Imprime só as chaves da allowlist e sai com código ≠ 0 se uma asserção de AC1.1 falhar |
| AC1.2, AC1.3, AC1.5 | conferência na tela com o aprovador; screenshots acima |
| AC1.4 | duas sincronizações seguidas (botão "Sincronizar"; o intervalo manual mínimo é 60 s) e comparar a contagem em Notificações |
| AC1.6 | `pnpm service:install` no Windows, logoff/logon, `GET /api/health`; depois `pnpm service:uninstall`. Não executei para não mexer no registro do aprovador |

Não houve verificação contra o Moodle real nesta fase: testes automáticos só usam o mock, e o `smoke:live` é do auditor.

## Diff stat

`git diff --stat main..HEAD`:
- 126 arquivos alterados, 5995 inserções e 115 remoções, sem contar o `pnpm-lock.yaml` (que não mudou) e os 24 screenshots binários de `docs/phase-reports/fase-1/`.

Commits da branch, em Conventional Commits e sem atribuição a ferramenta:

```
6aee02f docs(openspec): mark F1.1-F1.10 and F1.G1 as done
a61be67 fix: address review findings on sidebar badge, banner source, login race and manual sync without credential
d346089 docs: document sync schedule and autostart commands in readme
ad1cbac feat(server): extend smoke:live with phase 1 read-only moodle counts
8cb42a0 fix(server): make linux service status synchronous for lint
fd808f5 feat(server): add login autostart service for windows and linux
b0a177e feat(web): add home, courses, detail, calendar, notifications and settings screens
8d9e7fe feat: add dashboard, courses, calendar, notifications and settings queries and routes
e5774f2 feat(server): add sync scheduler, sync routes and per-source auth pause
2dfc66e feat(core): add migration M2, repositories and moodle sync with notification rules
b2c7d43 feat(core): add moodle json and html parsers with phase 1 mock fixtures
2ae90c7 feat(core): add course name normalization, term derivation and timezone helpers
<este commit> docs: add fase 1 phase report
```

Sem push e sem merge. Marquei F1.1–F1.10 e F1.G1; F1.G2 fica para o auditor.
