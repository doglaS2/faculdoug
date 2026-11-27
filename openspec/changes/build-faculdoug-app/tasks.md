# Tasks — build-faculdoug-app

## Regras de execução

**Antes de cada task:**
- Leia `design.md` inteiro antes da primeira task e releia a seção citada em cada `Touch` antes de começar a task.

**Fluxo:**
- Execute **uma fase por vez**, na branch `fase-<n>-<slug>` criada a partir de `main`.
- Ao terminar a fase, rode o gate, escreva `docs/phase-reports/fase-<n>.md` (design.md §14) e **pare**.
- A fase seguinte só começa depois do veredito PASS do auditor.
- **A Fase 6 está ADIADA** por decisão do aprovador: depois da Fase 5 vem direto o Teste final de aceitação. A Fase 6 só é executada com ordem explícita do aprovador, e então roda depois do Teste final.

**Gate de toda fase:** `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm e2e && pnpm check:secrets`, todos verdes.

**Dados e credenciais:**
- Nenhum teste automático acessa Moodle ou GURI reais.
- Nenhum dado pessoal real entra no repositório.

**Testes:**
- `Verify:` indica o teste que **precisa existir e passar**. Arquivos de teste ficam ao lado do código (`*.test.ts`) ou em `apps/web/e2e/*.spec.ts`.
- Use TDD (teste vermelho antes da implementação) em parsers, regras de domínio e sync.

**Bloqueio:** algo prescrito não funciona? Registre `PARKED` (design.md §14) e pare. Nunca improvise.

---

## 0. Aprovação

- [x] 0.1 Obter aprovação explícita do aprovador para `proposal.md`, `design.md`, `tasks.md` e os delta specs, com o fingerprint registrado, antes de qualquer código.

---

## Fase 0 — Fundação (branch `fase-0-fundacao`)

**Ordem de execução desta fase:** F0.1, F0.2, F0.3, F0.4, F0.5, F0.6, **F0.10**, F0.7, F0.8, F0.9, F0.11, F0.12. A F0.10 (infraestrutura E2E) vem antes das telas porque F0.7–F0.9 são verificadas por E2E.

- [x] F0.1 Inicializar o repositório e o workspace.
  - Covers: `local-runtime :: Local Data Directory`
  - Touch: design.md §3, §4, §15
  - Passos:
    1. `git init -b main` e primeiro commit apenas com `openspec/`, `AGENTS.md` e `.claude/PROJECT-PROFILE.md`.
    2. Criar `pnpm-workspace.yaml` com `packages/*` e `apps/*`.
    3. Criar `package.json` raiz com `"packageManager": "pnpm@10.28.0"`, `"engines": {"node": ">=24"}` e os scripts `lint typecheck test build e2e check:secrets dev start mock smoke:live service:install service:uninstall service:status`.
    4. Criar `tsconfig.base.json` com `strict`, `noUncheckedIndexedAccess`, `module: "ESNext"`, `moduleResolution: "Bundler"` e `target: "ES2023"`.
    5. Criar `eslint.config.js` (typescript-eslint recommended-type-checked + react-hooks) e `.prettierrc` (`singleQuote`, `printWidth: 110`).
    6. Criar `.gitignore` com a lista de §15, `.secretlintrc.json` com o preset recommend, `README.md` (seção 0.12) e `LICENSE` MIT em nome de Douglas.
  - Verify: `pnpm install` sem erro; `pnpm lint` e `pnpm typecheck` verdes no repositório vazio.

- [x] F0.2 Criar `packages/core`: HttpClient, fetch-client com tough-cookie, throttle.
  - Covers: `local-runtime :: Polite Outbound Traffic`
  - Touch: design.md §6.1
  - Verify: `packages/core/src/http/*.test.ts`, com um servidor HTTP local de teste, cobrindo:
    - cookie gravado num 302 e reenviado no salto seguinte;
    - POST que vira GET após 303;
    - limite de 10 redirects;
    - timeout configurável por cliente e por requisição;
    - 1 retentativa só em GET com erro de rede ou timeout;
    - POST nunca repetido;
    - intervalo ≥ 400 ms entre 3 requisições ao mesmo host;
    - decodificação `iso-8859-1` de "Aulas lançadas".

- [x] F0.3 Criar `DbAdapter`, o runner de migrations e a migration M1.
  - Covers: `local-runtime :: Local Data Directory`
  - Touch: design.md §6.10
  - Verify: `packages/core/src/db/migrations.test.ts` com o adaptador better-sqlite3 em memória:
    - aplica M1;
    - `schema_version = 1`;
    - rodar de novo não reaplica;
    - fila do adaptador: com duas tarefas concorrentes (uma `transaction` lenta e um `get` externo), as operações não se intercalam e o `get` externo só roda depois do commit.

- [x] F0.4 Criar `packages/mock-unipampa`.
  - Covers: base de teste de todas as capabilities
  - Touch: design.md §9, Apêndice A
  - Passos:
    1. Servidor Hono em `127.0.0.1:4400`.
    2. Rotas Moodle de login (`/moodle/login/index.php` GET/POST, `/moodle/` com `"sesskey"` e `"userId"`), `/moodle/user/profile.php` com `<div id="page-header">…<h1>ALUNO TESTE</h1>` e `/moodle/lib/ajax/service.php` respondendo `core_course_get_enrolled_courses_by_timeline_classification` (lista vazia nesta fase) e `servicenotavailable` para métodos não implementados.
    3. Rotas GURI de login (`/guri/`, `/guri/ptl/sistema/login`, `/guri/pta/painel`).
    4. Cenários `default`, `invalid-credentials`, `captcha`, `expired-session` e `login-unexpected`, com a semântica exata de design.md §9 (inclusive a invalidação de sessões abertas), mais os endpoints `/__scenario`, `/__reset` e `/__clock`.
    5. As demais rotas entram nas fases seguintes.
  - Verify: `packages/mock-unipampa/src/server.test.ts`: login válido e inválido nos dois sistemas.

- [x] F0.5 Criar `MoodleClient.login`, `ajax` e `withSession`, e `GuriClient.login` com a detecção de sessão.
  - Covers: `moodle-integration :: Moodle Web Session Login`, `guri-integration :: GURI Login And Session Detection`
  - Touch: design.md §6.3, §6.6
  - Verify: testes de integração contra o mock cobrindo:
    - login válido;
    - `invalid_credentials`;
    - `captcha_required`;
    - `expired-session` (Moodle `servicerequireslogin` e GURI redirecionando para `mensagemNaoLogado`), com re-login único e repetição;
    - painel com título "GURI - Login" e sem input de senha tratado como logado;
    - página pós-login inesperada no Moodle gera `login_unexpected`, e não `invalid_credentials`.

- [x] F0.6 Criar `apps/server`: config, adaptador `db-node.ts`, middleware de segurança, credenciais, `GET /api/health` e `/api/session` (GET/POST/DELETE), servir estático do front, instância única e `--open`. Criar também a fixture versionada `apps/web/e2e/fixtures/blank/index.html`, com `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>faculdoug</title></head><body><main><h1>faculdoug</h1></main></body></html>`.
  - Covers: `local-runtime :: Loopback-Only Local Server`, `:: API Request Guarding`, `:: Credential Storage In OS Keyring`
  - Touch: design.md §4 (Execução e build), §5, §7.1–§7.4, §7.6 (instância única)
  - Servir estático: os arquivos de `FACULDOUG_WEB_DIST` (via `serveStatic` de `@hono/node-server/serve-static`) e o fallback de SPA para `index.html` em toda rota GET fora de `/api`. Se a pasta não existir no início, imprime "Rode `pnpm build` primeiro." e sai com código 1.
  - Verify: `apps/server/src/*.test.ts` com `app.request()` do Hono, cobrindo:
    - 403 para Host estranho, para falta de `X-Faculdoug`, para Origin estranho em POST e para POST sem Origin;
    - `POST /api/session` com `login_unexpected` retorna 502 `{error:'moodle_unexpected'}`;
    - `DELETE /api/session`, sem sincronização em curso, apaga a credencial, apaga `faculdoug.db`, `-wal` e `-shm` e recria o banco;
    - `POST /api/session` com matrícula diferente da gravada apaga os dados anteriores antes de gravar;
    - com `FACULDOUG_WEB_DIST` apontando para `apps/web/e2e/fixtures/blank`, `GET /` e `GET /app/qualquer` devolvem o `index.html` da fixture, e `GET /api/inexistente` devolve 404 (não o `index.html`);
    - função de inicialização com `FACULDOUG_WEB_DIST` inexistente: imprime "Rode `pnpm build` primeiro." e retorna o código 1;
    - nenhum header CORS em nenhuma resposta;
    - POST de sessão válido (mock) retorna 200 e grava no store `memory`;
    - inválido retorna 401;
    - DELETE apaga a credencial e recria o banco;
    - teste de redação de log: login com a senha `senha-teste` e busca de `senha-teste` em todo o log capturado retornam 0 ocorrências;
    - teste da lógica de fallback do chaveiro com `Entry` mockado lançando erro, que leva a `keyring:'unavailable'`.

- [x] F0.7 Criar `apps/web`: base, tokens, fontes, tema, shadcn e Magic UI.
  - Covers: `visual-system :: Dual Theme Tokens`, `:: Theme Selection Without Flash`, `:: Typography And Shape`
  - Touch: design.md §4, §8.3
  - Passos:
    1. Vite + React + Tailwind v4, com `server.proxy['/api'] = {target:'http://127.0.0.1:4317', changeOrigin:true}`.
    2. `tokens.ts` e `tokens.css` com a tabela de §8.3.
    3. `@theme` mapeando os tokens.
    4. Fontsource importado em `main.tsx`.
    5. Script inline anti-flash no `index.html`.
    6. Rodar `shadcn init` e adicionar os componentes shadcn e Magic UI da lista de §4.
  - Verify:
    - `apps/web/src/styles/tokens.test.ts`: contraste ≥ 4.5 em todos os pares de §8.3, paridade entre `tokens.css` e `tokens.ts` e contraste do texto do painel de vidro composto sobre cada cor do mesh, nos dois temas;
    - E2E `theme.spec.ts`: escolher Escuro, recarregar e conferir a classe `dark` antes do primeiro paint via `evalJs` (agent-browser) lendo `document.documentElement.classList` num script inline marcado no `index.html`, que registra a classe antes do primeiro paint em `window.__themeAtFirstPaint`.

- [x] F0.8 Criar `src/lib/api.ts`, o roteamento com guarda de sessão e o shell de §8.4 com páginas vazias de título.
  - Covers: `visual-system :: Application Shell`
  - Touch: design.md §8.1, §8.2, §8.4
  - Verify: E2E `shell.spec.ts`:
    - em 1440 px aparece a sidebar; em 390 px aparece a barra inferior com 4 itens (Início, Cadeiras, Calendário, Mais);
    - `/app` sem sessão redireciona para `/login`;
    - a pill de sincronização mostra o estado vindo de `/api/sync/status` (stub de servidor definido em design.md §7.5, criado nesta task, com o texto "Ainda não sincronizado");
    - screenshots do shell nos dois temas (helper `snap`) e axe sem violações `serious` ou `critical`.

- [x] F0.9 Criar a tela de Login de §8.5, com GSAP SplitText, `MeshGradient`, os cards flutuantes e o mapeamento de erros.
  - Covers: `visual-system :: Login Modal And Reauth Screen`, `:: Motion Discipline`
  - Touch: design.md §8.5 (Login), §8.3 (Movimento)
  - Verify: E2E `login.spec.ts` contra o mock:
    - login válido leva a `/app`;
    - inválido mostra "Matrícula ou senha incorretas." e preserva a matrícula;
    - com `reducedMotion()` (agent-browser `set media light reduced-motion`), nenhum elemento com `data-split-char` é criado;
    - usuário autenticado em `/login` é redirecionado para `/app`;
    - screenshots do login nos dois temas (helper `snap`) e axe sem violações `serious` ou `critical`.

- [x] F0.10 Criar `pnpm e2e` com agent-browser no WSL (design.md §10 e §10.1): `vitest.e2e.config.ts`, `global-setup.ts` e o helper `ab.ts` com `snap`, `axe` e `record`. **Sem Playwright.**
  - Touch: design.md §10, §10.1
  - Passos:
    0. Script raiz `"e2e": "node scripts/e2e.mjs"`. O `scripts/e2e.mjs` faz duas coisas: (a) se `apps/web/package.json` existe, roda `pnpm --filter @faculdoug/web build` e, se o build falhar, sai com o código dele; (b) roda `pnpm exec vitest run -c vitest.e2e.config.ts`, repassando os argumentos recebidos (ex.: `pnpm e2e smoke`). O `global-setup.ts` define o diretório servido sem variável manual: `apps/web/dist` se `apps/web/dist/index.html` existir, senão `apps/web/e2e/fixtures/blank`. Esse valor vai como `FACULDOUG_WEB_DIST` no ambiente do servidor que ele sobe. Antes de tudo, o script confere se o agent-browser responde, reaproveitando `resolveAgentBrowser()` do `ab.ts` (design.md §10.1) e chamando `--version` do jeito que o helper chama; se não responder, sai com código 3 e a mensagem "agent-browser não encontrado no WSL. Veja o README."
    1. `global-setup.ts` sobe `pnpm mock` e o servidor em modo mock (`FACULDOUG_MANUAL_SYNC_MIN_INTERVAL_MS=0`), e o `beforeEach`, antes de cada teste, chama `POST /__reset`, `DELETE /api/session` e o login via API, sempre com os headers `Origin: http://127.0.0.1:4317` e `X-Faculdoug: 1`. A espera pela sincronização ociosa (design.md §10) entra na fixture a partir da F1.5.
    2. Helper `snap(name)` salva `docs/phase-reports/fase-<n>/<name>-{light,dark}.png`, com a fase vinda de `FACULDOUG_PHASE`.
    3. Helper `axe()` (design.md §10.1, `axe-core` servido pelo mock em `/__axe.js`) falha com qualquer violação `serious` ou `critical`. O mock passa a servir `/__axe.js` nesta task.
  - Verify: `pnpm e2e smoke` roda o `smoke.spec.ts`. Nesta posição da fase, `apps/web` ainda não existe: o script pula o build e a config serve a fixture blank (criada na F0.6). O spec só faz asserções válidas nos dois modos (fixture ou front real), por isso continua verde depois da F0.7. Ele cobre:
    - a fixture de reset, logout e login via API funciona (login no mock retorna 200);
    - `GET /` responde 200 com HTML;
    - o helper `snap` grava `docs/phase-reports/fase-<n>/smoke-{light,dark}.png` da página servida em `/`;
    - o helper `axe` roda nessa página sem violações `serious` ou `critical`.

- [x] F0.11 Criar `pnpm smoke:live`, no modo Fase 0.
  - Touch: design.md §10
  - Passos:
    1. Ler a credencial do chaveiro. Sem credencial: imprimir "Sem credencial no chaveiro. Faça login no app primeiro." e sair com código 2.
    2. Fazer login no Moodle e no GURI.
    3. Imprimir só `moodle.login=ok|fail` e `guri.login=ok|fail`.
  - Verify: teste unitário garantindo que a função de saída só aceita chaves de uma allowlist e valores `number | boolean | 'ok' | 'fail'`.

- [x] F0.12 Escrever o README, versão Fase 0.
  - Conteúdo, em pt-BR:
    - o que é e o aviso de que não é oficial;
    - requisitos: Node 24 e pnpm 10;
    - instalação (`pnpm install`, `pnpm build`, `pnpm start`);
    - onde ficam os dados (§7.1) e onde fica a senha (§7.3).
  - Verify: o auditor lê e confere.

### Gate da Fase 0

- [x] F0.G1 Gate de toda fase verde. Relatório `docs/phase-reports/fase-0.md` escrito.
- [ ] F0.G2 Critérios de aceite (o auditor confere):
  - AC0.1 `pnpm start` abre o navegador em `http://127.0.0.1:4317`, com a tela de login nos dois temas fiel a §8.5 (screenshots).
  - AC0.2 Login real feito pelo aprovador grava a credencial no chaveiro do SO. `pnpm smoke:live` imprime `moodle.login=ok` e `guri.login=ok`.
  - AC0.3 `netstat -ano | findstr 4317` (Windows) mostra só `127.0.0.1:4317`.
  - AC0.4 `curl -H "Host: evil:4317" -H "X-Faculdoug: 1" http://127.0.0.1:4317/api/health` retorna 403.
  - AC0.5 Busca da senha real em `<dataDir>`, nos logs e no repositório: 0 ocorrências. O auditor faz essa busca em memória, sem gravar a senha.
  - AC0.6 A segunda execução de `pnpm start` imprime "faculdoug já está rodando…".

---

## Fase 1 — Moodle (branch `fase-1-moodle`)

- [x] F1.1 Criar `domain/text.ts` e `domain/semester.ts`.
  - Covers: `moodle-integration :: Semester Derived From Category`
  - Touch: design.md §6.2
  - Verify: tabela de casos em `semester.test.ts`:
    - "2. SEMESTRE - 2026" vira 2026/2;
    - "1. SEMESTRE - 2024" vira 2024/1;
    - "RP VI 2026.2" vira 2026/2;
    - "Algoritmos ES - 2024/1" vira 2024/1;
    - "BD 2024.2" vira 2024/2;
    - "Sem padrão" vira `null`;
    - `termFromDate`: 2026-07-31 vira 2026/1 e 2026-08-01 vira 2026/2.

    E também:
    - `displayCourseName("447686-METODOLOGIA DA PESQUISA ACADEMICA")` = "Metodologia da Pesquisa Academica";
    - `"RESOLUCAO DE PROBLEMAS VI"` mantém "VI".

- [x] F1.2 Criar os parsers Moodle (`parseCourses`, `parseActionEvents`, `parseCourseState`, `parseNotifications`, `parseUpdatesSince`) e o parser de perfil.
  - Covers: `moodle-integration :: Deadline Snapshot`, `:: Course Contents`, `:: Moodle Notifications Import`, `:: Student First Name`
  - Touch: design.md §6.3, §6.4, Apêndice A
  - Verify: testes com fixtures JSON e HTML do mock, incluindo:
    - `cmid` extraído da URL;
    - `label` filtrado;
    - `smallmessage` truncado em 200;
    - "ALUNO TESTE" vira firstName "Aluno".

- [x] F1.3 Criar o parser de status de tarefa.
  - Covers: `moodle-integration :: Assignment Status And Feedback`
  - Touch: design.md §6.5
  - Verify: três fixtures (rascunho sem feedback; enviado para avaliação com nota e comentário; rótulos em inglês). Para cada uma, conferir os campos, `submitted`, `feedbackHash` estável e `matchedLabels`.

- [x] F1.4 Criar a migration M2, os repositórios e `sync/moodle-sync.ts`, exatamente na ordem de §6.11, com as regras de notificação e os textos de §6.12.
  - Covers: `moodle-integration :: *`, `in-app-notifications :: Deterministic Notification Rules`
  - Touch: design.md §6.10–§6.12
  - Verify: testes de integração (core + mock + SQLite em memória) cobrindo:
    - primeira sincronização sem `new_activity`;
    - `deadline_24h` e `deadline_72h` corretos com relógio fixo;
    - prazo de 10 dias sem notificação;
    - filtro de `assign_due_soon`;
    - cenário `new-activity` gera `new_assignment`;
    - cenário `feedback` gera `feedback`;
    - segunda sincronização sem mudanças: zero notificações novas;
    - prazo removido some de `deadlines`;
    - limite de 30 leituras de tarefa respeitado (fixture com 40 assigns);
    - atividade removida do retrato é apagada e não é lida;
    - `isNew` falso para as atividades da primeira sincronização e verdadeiro para a nova;
    - tudo com `TZ=UTC` e relógio em America/Sao_Paulo via `domain/time.ts`.

- [x] F1.5 Criar o agendador, as rotas `sync/status`, `sync` e `sync/resume`, a pausa por fonte (`authProblem.{moodle,guri}`), a notificação `sync_error` e o cenário `slow` no mock (design.md §9).
  - Covers: `local-runtime :: Scheduled Synchronization`, `in-app-notifications :: Authentication Problem Notice`, `local-runtime :: Credential Storage In OS Keyring` (cenário Sair durante uma sincronização)
  - Touch: design.md §6.11 (erros de autenticação), §7.5
  - Verify: testes com fake timers cobrindo:
    - primeira execução em 5 s;
    - intervalo de 30 min;
    - 409 durante execução;
    - 429 abaixo de 60 s;
    - com `invalid-credentials`, nenhuma nova tentativa de login nos 3 ciclos seguintes (contar as requisições de login no mock);
    - novo POST de sessão limpa a pausa do Moodle;
    - `FACULDOUG_MANUAL_SYNC_MIN_INTERVAL_MS=0` desliga o 429;
    - `POST /api/sync` manual não tenta login numa fonte pausada (contar as requisições de login no mock);
    - pausa persistida: com `captcha_required` gravado em `meta.auth_problem_guri`, reiniciar o servidor não gera login no GURI;
    - `DELETE /api/session` durante uma sincronização (cenário `slow`) aborta sem gravar, apaga `faculdoug.db`, `-wal` e `-shm` e recria o banco;
    - a fixture E2E passa a esperar a sincronização ociosa (design.md §10).

- [x] F1.6 Criar as queries e rotas `dashboard`, `courses`, `courses/:id`, `calendar`, `notifications` e `settings` (o tema fica no cliente; `hourTargets` só a partir da Fase 2).
  - Covers: `academic-dashboard :: Home Screen`, `:: Courses Split By Term`, `:: Course Detail`, `:: Monthly Calendar`, `in-app-notifications :: Notification Surfaces`
  - Touch: design.md §7.4
  - Verify: testes de rota validando cada resposta contra o tipo de `api-types.ts` (schema zod espelho), mais:
    - `scope=current` retorna só o termo atual;
    - `past` em ordem decrescente, com `null` por último;
    - `calendar` com um item por dia do mês;
    - `nextDeadline` ignora `submitted`;
    - `pendingCount` conforme §7.4.

- [x] F1.7 Criar as telas Início, Cadeiras, Detalhe da cadeira, Calendário e Notificações, o sino, o toast e o aviso de `authProblem`.
  - Covers: `academic-dashboard :: Home Screen`, `:: Courses Split By Term`, `:: Course Detail`, `:: Monthly Calendar`, `in-app-notifications :: Notification Surfaces`, `:: Authentication Problem Notice`, `visual-system :: Motion Discipline`
  - Touch: design.md §8.4, §8.5
  - Verify: E2E `home.spec.ts`, `courses.spec.ts`, `calendar.spec.ts` e `notifications.spec.ts`, contra o mock `default`, cobrindo:
    - "Olá, Aluno";
    - "Vence primeiro" = prazo de 12 h;
    - 3 itens em "Próximos 14 dias";
    - abas com 4 atuais e 6 anteriores agrupadas, "RP VI 2026.2" em atual;
    - detalhe com seções e tarefa com feedback;
    - calendário com prazo no dia certo;
    - marcar como lida reduz o badge;
    - toast após `POST /__scenario new-activity` + `POST /api/sync`;
    - cenário `invalid-credentials` mostra o aviso; "Entrar de novo" leva a `/login?reauth=1`, que não redireciona, vem com a matrícula preenchida, e o novo login limpa o aviso;
    - axe nas 5 telas;
    - screenshots nos dois temas.

- [x] F1.8 Criar a tela Configurações, versão Fase 1 (tema, conta, sincronização).
  - Covers: `academic-dashboard :: Settings Screen`, `local-runtime :: Credential Storage In OS Keyring` (Sair e apagar dados)
  - Verify: E2E: "Sair e apagar dados" com confirmação leva a `/login`, e `GET /api/session` passa a `authenticated:false`.

- [x] F1.9 Criar `service:install`, `service:uninstall` e `service:status` para Windows e Linux.
  - Covers: `local-runtime :: Login Autostart Service`
  - Touch: design.md §7.6
  - Verify: testes unitários das funções que geram o VBS, o comando `reg add` da chave Run e a unit systemd (snapshot do conteúdo, sem executar). O auditor executa de verdade no Windows (AC1.6).

- [x] F1.10 `smoke:live`, modo Fase 1: imprime
  - `moodle.courses.all`, `moodle.courses.current`;
  - `moodle.deadlines`;
  - `moodle.notifications`;
  - `moodle.contents.current_with_sections`;
  - `moodle.assign.read`, `moodle.assign.with_submission_status`;
  - `moodle.assign.matchedLabels.<campo>=<n>`;
  - `moodle.firstName.found=true|false`.
  - Verify: teste da allowlist atualizado.

- [x] F1.11 Ajustes vindos da auditoria com dados reais (emenda de design.md §6.2, §6.4 e §6.5): palavras `ao aos na no nas nos` em minúsculas no `displayCourseName`; `name` do prazo a partir de `activityname` (ou sem o sufixo); fallback de `dueText` em `activity-dates`.
  - Covers: `moodle-integration :: Deadline Snapshot`, `moodle-integration :: Assignment Status And Feedback`, `academic-dashboard :: Courses Split By Term`
  - Touch: design.md §6.2, §6.4, §6.5
  - Verify: `semester.test.ts`/`text.test.ts`: `displayCourseName` de "INTRODUCAO AO PROCESSAMENTO DE IMAGENS DIGITAIS" dá "Introducao ao Processamento de Imagens Digitais"; `parsers.test.ts`: evento com `activityname` presente, vazio e ausente (com e sem o sufixo); fixture de assign com `activity-dates` (`Aberto:`/`Vencimento:`) e sem linha de data na tabela, com `dueText` preenchido e presente em `matchedLabels`.

### Gate da Fase 1

- [x] F1.G1 Gate verde. Relatório escrito.
- [ ] F1.G2 Critérios de aceite:
  - AC1.1 `smoke:live` real com:
    - `moodle.courses.current ≥ 1`;
    - `moodle.courses.all ≥ moodle.courses.current`;
    - `moodle.contents.current_with_sections = moodle.courses.current`;
    - `moodle.assign.with_submission_status ≥ 1`, se `moodle.assign.read ≥ 1`;
    - `moodle.firstName.found=true`.
  - AC1.2 Com os dados reais do aprovador, o auditor confere com ele, na tela:
    - a aba "Semestre atual" lista exatamente as cadeiras do semestre corrente;
    - nenhuma cadeira de 2024 ou 2025 aparece ali;
    - a cadeira com shortname livre aparece no semestre certo.
  - AC1.3 O prazo real mais próximo no Moodle é o mesmo do card "Vence primeiro", que mostra a mesma data e hora.
  - AC1.4 Duas sincronizações seguidas: a contagem de notificações não muda na segunda.
  - AC1.5 Screenshots de Início, Cadeiras, Detalhe, Calendário e Notificações nos dois temas, aprovados visualmente pelo aprovador.
  - AC1.6 `pnpm service:install` no Windows. Depois de logoff e logon, `GET /api/health` responde sem ninguém ter rodado `pnpm start`. `service:uninstall` remove o valor da chave Run e o launcher.

---

## Fase 2 — GURI (branch `fase-2-guri`)

- [x] F2.1 Criar os parsers GURI (`parseCurrentTerm`, `parseDiaryList`, `parseDiary`, `parseHours`).
  - Covers: `guri-integration :: Current Term From GURI`, `:: Attendance Per Class`, `:: Class History`, `:: Complementary Hours`
  - Touch: design.md §6.7, Apêndice A
  - Verify: fixtures ISO-8859-1 (bytes em latin1 no mock) cobrindo:
    - diário 59/51/8, com frequência 86.4;
    - diário com `Falta Justificada`;
    - diário 66/67 com 66 registros: frequência 100.0 e `warnings: []`;
    - divergência de contagem (cabeçalho com 10 lançadas e 8 presenças + justificadas, 9 registros): `warnings: ['count_mismatch']`, frequência 80.0, 2 faltas;
    - turma com período 0 resulta em `term = null`;
    - "Período Letivo Especial - Inverno" vira período 3;
    - texto com entidade combinante normalizado em NFC;
    - "60h" vira 60.

- [x] F2.2 Criar `domain/attendance.ts` e `domain/linking.ts`.
  - Covers: `guri-integration :: Attendance Per Class`, `:: GURI To Moodle Linking`
  - Touch: design.md §6.8, §6.9
  - Verify:
    - limites de status 85, 84.9, 75 e 74.9;
    - vínculo automático por nome normalizado;
    - abreviação sem vínculo;
    - dois candidatos sem vínculo;
    - manual preservado;
    - `none` preservado;
    - duas turmas com o mesmo nome ficam sem vínculo;
    - cadeira já vinculada não é candidata.

- [x] F2.3 Criar a migration M3 e `sync/guri-sync.ts` na ordem de §6.11, com as notificações `new_absence` e `attendance_risk`. A partir daqui, o termo atual vem do GURI.
  - Covers: `guri-integration :: *`, `in-app-notifications :: Deterministic Notification Rules`
  - Verify: integração contra o mock cobrindo:
    - falha do GURI não impede o Moodle, e o contrário também;
    - cenário `new-absence` gera `new_absence`;
    - a queda para risco gera `attendance_risk` uma vez só;
    - a primeira sincronização (faltas anteriores `null`) não gera `new_absence` nem `attendance_risk`;
    - o cenário `attendance-risk` leva `AL9003` de `atencao` a `risco` e gera `attendance_risk` uma vez;
    - `captcha` pausa só o GURI, e o Moodle segue;
    - novo POST de sessão não limpa o captcha;
    - `POST /api/sync/resume {source:'guri'}` limpa;
    - banner de captcha no E2E.

- [x] F2.4 Criar as rotas `hours`, `links` e `settings` (com `hourTargets`). Incluir a frequência em `dashboard`, `courses` e `courses/:id`. Cadeiras só do GURI com o selo `sem-moodle`.
  - Covers: `academic-dashboard :: Hours Screen`, `:: Settings Screen`, `:: Course Detail`, `:: Courses Split By Term`
  - Verify: testes de rota, incluindo:
    - `scope=past` lista a turma antiga só do GURI sem selo e sem frequência, e não duplica a homônima do Moodle do mesmo termo;
    - `courses/g<id>` retorna `sections`, `assignments` e `notes` vazios;
    - `PUT /api/links` com plano já ligado a outra cadeira retorna 409 `plano_already_linked`;
    - turma antiga com vínculo manual de nome divergente não duplica em `scope=past`.

- [x] F2.5 Interface:
  - seção "Frequência" no Início;
  - resumo de frequência nos cards de Cadeiras;
  - "Frequência" no Detalhe;
  - tela Horas;
  - Configurações → Vínculos e Metas de horas;
  - item Horas na navegação.
  - Covers: `academic-dashboard :: *`, `guri-integration :: GURI To Moodle Linking`
  - Verify: E2E `attendance.spec.ts`, `hours.spec.ts` e `links.spec.ts`, cobrindo:
    - anel com 86.4%;
    - vínculo manual faz a frequência aparecer no card;
    - meta de 120 h mostra a barra em 50%;
    - axe;
    - screenshots.

- [x] F2.6 `smoke:live`, modo Fase 2: acrescenta
  - `guri.term.found`;
  - `guri.classes.all`, `guri.classes.current`;
  - `guri.diary.parsed`, `guri.diary.count_mismatch`;
  - `guri.hours.groups`;
  - `links.auto`, `links.pending`.

- [x] F2.7 Ajustes vindos da auditoria (emenda de design.md §6.11, §6.12 e §7.4): rodar de novo o conteúdo do Moodle quando o GURI muda o termo na mesma execução; `{freq}` com vírgula; ordem cronológica de Inverno em `past`.
  - Covers: `guri-integration :: Current Term From GURI`, `moodle-integration :: Course Contents`, `in-app-notifications :: Deterministic Notification Rules`, `academic-dashboard :: Courses Split By Term`
  - Touch: design.md §6.11, §6.12, §7.4
  - Verify:
    - `engine.test.ts`: banco novo, relógio em 2027-03 e GURI em 2026/2. As cadeiras de 2026/2 têm conteúdo já na 1ª execução, sem `new_activity`.
    - `courses.test.ts`: `past` com 2025/2, Inverno de 2025 e 2025/1, nessa ordem.
    - `courses.spec.ts` passa com o relógio em 2027.

### Gate da Fase 2

- [x] F2.G1 Gate verde. Relatório escrito.
- [x] F2.G2 Critérios de aceite:
  - AC2.1 `smoke:live` real com:
    - `guri.term.found=true`;
    - `guri.classes.current ≥ 1`;
    - `guri.diary.parsed = guri.classes.current`;
    - `guri.hours.groups ≥ 1`.
  - AC2.2 Para cada cadeira atual, o auditor e o aprovador comparam lado a lado o app com a tela do diário no GURI: aulas lançadas, presenças + justificadas e faltas idênticas.
  - AC2.3 O semestre atual mostrado é o mesmo selecionado em "Horários" no GURI.
  - AC2.4 O vínculo manual da cadeira de nome abreviado funciona e sobrevive a uma nova sincronização.
  - AC2.5 A tela Horas mostra os mesmos grupos e cargas da tela ACGs/ACEEs do GURI.

---

## Fase 3 — Anotações (branch `fase-3-anotacoes`)

- [x] F3.1 Criar a migration M4, o repositório e as rotas de notas, com validação zod: texto ≤ 2000, cor do enum, `x`/`y` dentro de 0–2400 × 0–1600 e `dueDate` em `YYYY-MM-DD`.
  - Covers: `student-notes :: Note Editing`
  - Verify:
    - criar, editar, recolorir, fixar, mover e excluir;
    - 2001 caracteres retorna 400;
    - cor inválida retorna 400;
    - excluir uma cadeira (via teste direto no banco) zera o `course_id`.

- [x] F3.2 Criar o mural de §11 com dnd-kit, teclado, menu, cores e layout estreito.
  - Covers: `student-notes :: Sticky Note Board`, `:: Note Editing`
  - Touch: design.md §11
  - Verify: E2E `notes.spec.ts`, cobrindo:
    - `dragBy('[data-note-id="<id>"]', 300, 200)` sobre um post-it criado em (100,100) o leva a (400,300), e a posição persiste depois do `reload()`;
    - `focus` no post-it e `press Shift+ArrowRight` movem 64 px;
    - excluir pede confirmação;
    - em 390 px a barra inferior passa a ter 5 itens, com Anotações;
    - 390 px mostra coluna com os fixados primeiro;
    - contraste do texto de cada cor de papel ≥ 4.5 (teste unitário);
    - axe;
    - screenshots.

- [x] F3.3 Integrar as notas: Calendário (ícone + lista do dia), Detalhe da cadeira e Início (fixadas).
  - Covers: `student-notes :: Notes Linked To Course And Date`
  - Verify: E2E: nota com data 05/12 aparece no Calendário; nota ligada aparece no Detalhe; nota fixada aparece no Início.

### Gate da Fase 3

- [x] F3.G1 Gate verde. Relatório escrito.
- [x] F3.G2 Critérios de aceite:
  - AC3.1 O aprovador cria, arrasta, liga e fixa notas no próprio app. Tudo persiste depois de reiniciar o servidor.
  - AC3.2 Os screenshots do mural nos dois temas são aprovados.

---

## Fase 4 — Entrega de trabalho (branch `fase-4-entrega`)

- [x] F4.1 **Spike de leitura (primeira task da fase):**
  1. Criar `smoke:live --submission-form <cmid>`.
  2. O aprovador escolhe uma tarefa pendente real; o auditor roda o comando.
  3. Comparar a saída com §12 e com a fonte primária do Moodle (`repository/repository_ajax.php`, `repository/draftfiles_ajax.php` e `mod/assign/view.php` do branch estável).
  4. Divergiu? **PARKED**, com o diff.
  - Covers: `assignment-submission :: No Automated Real Submissions`
  - Verify: o comando faz apenas POST de login e GETs (teste unitário do script com transporte espião).

- [x] F4.2 Criar o parser `submission-form.ts` e `MoodleClient.submitFile`, mais o envio para avaliação, exatamente como em §12. Estender o mock com o cenário `submission` (upload, delete de rascunho, salvar, página de confirmação com `submissionstatement`, e uma variante `not-persisted`).
  - Covers: `assignment-submission :: Submission Form Discovery`, `:: Confirmed File Submission`, `:: Submit For Grading Gate`
  - Touch: design.md §12
  - Verify: integração cobrindo:
    - envio OK com o arquivo listado na releitura;
    - substituição com `maxfiles=1` chama o delete;
    - `.zip` recusado antes de qualquer requisição de escrita;
    - `not_persisted` detectado;
    - envio para avaliação com declaração leva a `submitted:true`;
    - tarefa só com texto online retorna `supported:false`.

- [x] F4.3 Criar as rotas de §12. `confirm=true` é obrigatório (sem ele, 400 e zero requisições de escrita ao mock, contadas). Limite de upload `min(maxBytes, 100 MB)`.
  - Verify: testes de rota.

- [x] F4.4 Criar a interface: botão "Entregar" e `dialog` de 4 passos, conforme §12.
  - Covers: `assignment-submission :: Confirmed File Submission`, `:: Submit For Grading Gate`
  - Verify: E2E `submission.spec.ts` contra o mock, cobrindo:
    - fluxo completo;
    - tipo recusado com a mensagem exata;
    - aviso de substituição;
    - passo 4 exige o checkbox;
    - axe;
    - screenshots de cada passo.

- [x] F4.5 Ajustes vindos do spike F4.1 (emenda de design.md §12): `accepted_types` vazio aceita qualquer tipo; arquivos do rascunho em `options.list`; `maxfiles > 1` adiciona, ou substitui o de mesmo nome; declaração no formulário de edição (`statementOnSave`). Estender o mock com as variantes `no-drafts` (declaração no formulário de edição, sem botão de envio para avaliação) e `multi` (`maxfiles=20`, `accepted_types` vazio).
  - Covers: `assignment-submission :: Submission Form Discovery`, `:: Confirmed File Submission`
  - Touch: design.md §12
  - Verify:
    - integração: `accepted_types` vazio aceita qualquer extensão;
    - integração: com `maxfiles > 1`, nome novo não chama o delete, mesmo nome chama o delete só desse arquivo, e rascunho cheio sem mesmo nome dá `too_many_files` antes de qualquer escrita;
    - integração: com `statementOnSave`, o POST de salvar leva `submissionstatement=1`;
    - rota: com `statementOnSave` e sem `acceptStatement=true`, 400 e zero requisições de escrita ao mock, contadas;
    - parser: os arquivos do rascunho vêm de `options.list` (array), e o fixture do smoke usa esse formato;
    - E2E em `submission.spec.ts`: na variante `no-drafts`, "Enviar" desabilitado até marcar a declaração; os avisos de substituição e de adição da variante `multi`.

- [x] F4.6 Ajuste vindo da revisão da Fase 4 (emenda de design.md §12): ler a declaração do formulário de confirmação (`action=submit`) antes do passo 4 da interface, pela rota `GET /api/assignments/:cmid/submit-for-grading-form`, e mostrar o texto real no passo 4.
  - Covers: `assignment-submission :: Submit For Grading Gate`
  - Touch: design.md §12
  - Verify:
    - rota: `GET /api/assignments/:cmid/submit-for-grading-form` devolve `requiresStatement` e o `statementText` do mock, com zero requisições de escrita ao mock, contadas;
    - E2E em `submission.spec.ts`: na tarefa com rascunhos, o passo 4 mostra o texto da declaração do mock, e "Enviar para avaliação" fica desabilitado até marcar o checkbox.

### Gate da Fase 4

- [x] F4.G1 Gate verde. Relatório escrito.
- [ ] F4.G2 Critérios de aceite:
  - AC4.1 O spike F4.1 foi registrado no relatório, sem divergência ou com PARKED resolvido por nova aprovação.
  - AC4.2 **Envio real** com o aprovador presente, numa tarefa escolhida e autorizada por ele, no momento:
    - o app mostra o arquivo no status relido;
    - o aprovador confirma o mesmo arquivo na página da tarefa no Moodle;
    - o envio para avaliação só é feito se o aprovador autorizar explicitamente.

---

## Fase 5 — Port dos designs: landing, login e telas (branch `fase-5-designs`)

> Emenda do aprovador: esta fase porta o código pronto de `docs/designs/` (design.md §13.4). A regra é copiar e ligar aos dados, nunca redesenhar.

- [x] F5.1 Tokens e base visual: `tokens.ts`/`tokens.css` com os valores de `docs/designs/inicio/tokens.css` (§13.4 item 2), fontes Fontsource de §4 e `components/app/Glass.tsx` (§13.4 item 4).
  - Covers: `visual-system :: Dual Theme Tokens`, `visual-system :: Typography And Shape`, `visual-system :: Design Port Fidelity`
  - Touch: design.md §4, §8.3, §13.4
  - Verify: `tokens.test.ts` atualizado: cada par de §13.4 item 2 ≥ 4.5:1 nos dois temas e `tokens.css` igual a `tokens.ts`; teste que falha se algum arquivo de `apps/web/src` contiver `feDisplacementMap` sem o aviso de licença do React Bits (§4) no topo ou se `apps/web/src/components/app/LICENSE-react-bits.md` não existir; os exports de mesh e `glassPanel` continuam até a F5.5.

- [x] F5.2 `AppShell` com o visual do design (§13.4 item 3), mantendo todos os comportamentos de §8.4.
  - Covers: `visual-system :: Application Shell`, `visual-system :: Theme Selection Without Flash`
  - Touch: design.md §8.4, §13.4
  - Verify: os E2E existentes de shell, tema, sincronização, notificações e avisos continuam verdes (seletores podem ser atualizados, as asserções não); axe e screenshots nos dois temas, em 1440 e 390 px.

- [x] F5.3 Port das telas Início, Cadeiras, Calendário e Horas (§13.4 itens 1, 6).
  - Covers: `visual-system :: Design Port Fidelity`, `academic-dashboard :: Home Screen`, `academic-dashboard :: Courses Split By Term`, `academic-dashboard :: Monthly Calendar`, `academic-dashboard :: Hours Screen`
  - Touch: design.md §8.5, §13.4; `docs/designs/{inicio,cadeiras,calendario,horas}/`
  - Verify: os E2E existentes dessas telas continuam verdes, com seletores trocados por `data-*` nos elementos portados e as asserções de texto atualizadas onde o design muda o texto (a saudação vira "Bom dia/Boa tarde/Boa noite, {firstName}"); E2E novo confirma que nenhum texto de exemplo do design ("Ana") aparece em `/app` com o mock; teste de unidade do mapeamento de Horas (§13.4 item 1); axe e screenshots nos dois temas, em 1440 e 390 px.

- [x] F5.4 Port de Anotações (§13.4 item 5).
  - Covers: `visual-system :: Design Port Fidelity`, `student-notes :: Sticky Note Board`, `student-notes :: Note Editing`, `student-notes :: Notes Linked To Course And Date`
  - Touch: design.md §11, §13.4; `docs/designs/anotacoes/`
  - Verify: os E2E e testes existentes de Anotações (teclado, persistência da posição, ligar cadeira, data, exclusão com confirmação) continuam verdes, com seletores `data-*` atualizados; axe e screenshots nos dois temas.

- [x] F5.5 Landing e login a partir de `docs/designs/landing/landingpage.html` (§13.4 itens 7, 8), `demo-data.ts`, rota `/` condicional e `/sobre`; remoção de GSAP, Lenis e Paper Shaders.
  - Covers: `landing-page :: Local Landing Route`, `landing-page :: Landing Sections`, `landing-page :: Landing Performance Isolation`, `visual-system :: Login Modal And Reauth Screen`, `visual-system :: Motion Discipline`
  - Touch: design.md §8.1, §8.5 (mensagens de erro), §13.4
  - Verify:
    - E2E: visitante em `/` vê a landing; autenticado em `/` vai para `/app`; `/sobre` sempre mostra a landing;
    - E2E: "Entrar no sistema" abre o modal; login válido leva a `/app`; 401 mostra "Matrícula ou senha incorretas." e mantém a matrícula; `/login?reauth=1` mostra o formulário com a matrícula preenchida;
    - E2E: a prévia não contém "Nota", "Já feitas", "A cursar" nem "Progresso"; o rodapé mostra o aviso não oficial;
    - E2E com `reducedMotion()`: `data-shader-speed="0"` no shader;
    - `scripts/check-chunks.mjs` criado e `pnpm --filter web check:chunks` verde (nenhum chunk de `/app/*` alcança o chunk da landing), com teste do próprio script usando um manifest falso;
    - `login.spec.ts` reescrito para o modal e para `/login` (sai o que testava shader, cards flutuantes e SplitText);
    - `apps/web/package.json` sem `gsap`, `@gsap/react`, `lenis` e `@paper-design/shaders-react`;
    - axe e screenshots nos dois temas, em 1440 e 390 px.

- [x] F5.6 Fidelidade visual aos `.html` (emenda do aprovador, design.md §13.4 "Duas fontes por tela" e itens 2, 4 e 9): a marcação e o visual das cinco telas e do `AppShell` passam a ser copiados dos `.html` de `docs/designs/` (tags, classes, estilos inline, vidro, tintas, sombras, botões, cores de texto, espaçamentos e fundo), com os dados da API e o `CloudBackdrop`; nas rotas portadas, o axe roda com `axe({ skipContrast: true })`, o que fecha o PARKED de contraste da landing.
  - Covers: `visual-system :: Design Port Fidelity`, `visual-system :: Dual Theme Tokens`
  - Touch: design.md §13.4; `docs/designs/{inicio,cadeiras,calendario,horas,anotacoes}/*.html`
  - Verify:
    - `tokens.test.ts` lê o `<style>` de cada um dos cinco `.html` e confere, nos dois temas, que as variáveis `--glass-*` e `--*-tint` globais de `tokens.css` são iguais às de `inicio.html` e que, para cada outra tela, o valor efetivo (global mais override `[data-screen]`) é igual ao do `.html` dela, para as variáveis que esse `.html` define;
    - o teste de licença do React Bits da F5.1 continua verde, com `LiquidGlassFilters.tsx` (§13.4 item 4);
    - E2E: o `<canvas>` do `CloudBackdrop` existe em `/app`, `/app/cadeiras`, `/app/calendario` e `/app/horas` e não existe em `/app/anotacoes`, `/app/notificacoes` e `/app/configuracoes` (até a F5.9; a partir dela, existe em todas as rotas `/app/*`); com `reducedMotion()`, ele tem `data-shader-speed="0"`;
    - relatório com, para cada uma das cinco telas, nos dois temas e em 1440 px, o par de screenshots lado a lado: o `.html` aberto pelo agent-browser em `file:///mnt/c/faculdoug/docs/designs/<tela>/<tela>.html` (precisa de rede, pelos CDNs do Tailwind, do lucide e das fontes) e a tela do app com o mock; o relatório lista também os elementos que o `.html` não tem e entraram por §8.4, §11 ou §12 (§13.4 "Duas fontes por tela");
    - os E2E existentes continuam verdes e `pnpm --filter web check:chunks` continua verde.

- [x] F5.7 Port de Notificações e Configurações (emenda do aprovador, design.md §13.4 item 10), copiando `notificacoes.html` e `configuracoes.html` como as outras telas.
  - Covers: `visual-system :: Design Port Fidelity`, `in-app-notifications :: Notification Surfaces`, `academic-dashboard :: Settings Screen`
  - Touch: design.md §8.5, §13.4; `docs/designs/{notificacoes,configuracoes}/`
  - Verify: os E2E existentes de Notificações (filtro, marcar todas, clique abre o destino) e de Configurações (logout com confirmação, vínculo manual, metas, sincronização) continuam verdes, com seletores `data-*` atualizados; E2E confirma que "Marcar como não lida" não aparece e que nenhum texto de exemplo do design aparece com o mock; `tokens.test.ts` cobre os overrides `[data-screen]` das duas telas; axe com `axe({ skipContrast: true })` e pares de screenshot `.html` x app nos dois temas em 1440 px, no relatório.

- [x] F5.8 Port do Detalhe da cadeira e da Grade curricular (emenda do aprovador, design.md §13.4 item 11), copiando `cadeira_detalhe.html` e `grade_curricular.html` como as outras telas; rota `/app/grade` e item "Grade" na navegação.
  - Covers: `visual-system :: Design Port Fidelity`, `academic-dashboard :: Course Detail`, `academic-dashboard :: Curriculum Grid`, `visual-system :: Application Shell`
  - Touch: design.md §8.1, §8.4, §8.5, §12, §13.4; `docs/designs/{cadeira-detalhe,grade-curricular}/`
  - Verify:
    - os E2E existentes do Detalhe (tarefas, conteúdo, frequência com e sem registros, cadeira sem Moodle, botão Entregar abrindo o `SubmissionDialog`) continuam verdes, com seletores `data-*` atualizados; a asserção de anotações dentro do Detalhe sai, e um E2E confirma que o Detalhe não tem seção de anotações;
    - teste de unidade do mapeamento de §13.4 item 11 (estado da tarefa nos quatro casos, tipo do recurso por `modname`, status e data dos registros, status da frequência, margem e `frequencia` nulo);
    - E2E da Grade: a rota abre pela sidebar e pela sheet "Mais" em 390 px; o cenário "Cadeira selecionada" passa; "Limpar" desfaz a seleção; abrir a Grade não dispara requisição a `/api/courses*`, `/api/dashboard` nem `/api/calendar`;
    - nenhum texto de exemplo do Detalhe aparece com o mock; `tokens.test.ts` cobre os overrides `[data-screen]` das duas telas, incluindo as variáveis que só esses `.html` definem;
    - axe com `axe({ skipContrast: true })` e pares de screenshot `.html` x app nos dois temas em 1440 px, no relatório;
    - `pnpm --filter web check:chunks` continua verde.

- [ ] F5.9 Novo Início, sidebar recolhível e fundo em todas as telas (emenda do aprovador, design.md §13.4 itens 9 e 12), copiando `docs/designs/inicio-v2/inicio.html` como as outras telas; migration M5 com `notes.done`; seletor de data estilizado no dialog "Definir data" das Anotações (§13.4 item 5).
  - Covers: `visual-system :: Design Port Fidelity`, `visual-system :: Application Shell`, `academic-dashboard :: Home Screen`, `student-notes :: Notes Linked To Course And Date`
  - Touch: design.md §6.10, §7.4, §8.4, §8.5, §11, §13.4; `docs/designs/inicio-v2/`
  - Verify:
    - teste de migration: banco na versão M4 com post-its sobe para M5 com `done = 0` em todos; `PATCH /api/notes/:id {done:true}` grava e `GET /api/notes` devolve `done: true`; `done` fora de booleano dá 400; os testes de migration existentes passam a esperar a versão 5;
    - teste de unidade do mapeamento de §13.4 item 12: escolha da semana (dia útil e fim de semana), itens do dia (prazo enviado e não enviado, post-it com e sem cadeira, ordem), medidor de blocos (incluindo `frequencia` nulo e cadeira sem `attendance`) e arco das horas (com meta, sem meta, denominador 0, limite de 100%);
    - E2E do Início: os cinco blocos (faixa, cadeiras, horas, calendário e novidades) com o mock; clicar num post-it do "Calendário da Semana" marca, e a marcação sobrevive a um reload; clicar numa linha de "Cadeiras do semestre" abre o Detalhe; sem prazo, a faixa mostra "Nada vencendo nos próximos 14 dias."; os E2E antigos do Início que testavam "Próximos 14 dias", a grade de frequência e as anotações fixadas são reescritos para o novo layout;
    - E2E da sidebar em 1440 px: depois de rolar até o fim de `/app/cadeiras/:id`, o trilho e o ícone de Configurações continuam visíveis e Configurações vem logo depois de Notificações; "Abrir menu" mostra a sidebar com a camada de desfoque (`backdrop-filter` com `blur`); `Esc`, o clique na camada e a navegação fecham; o foco volta ao botão; com `reducedMotion()`, abre sem transição; em 390 px, nada muda na barra inferior;
    - E2E: o `<canvas>` do `CloudBackdrop` existe nas nove rotas `/app/*` portadas; com `reducedMotion()`, `data-shader-speed="0"`; teste confere a linha `colLight` nova no shader;
    - `tokens.test.ts` cobre os overrides `[data-screen="inicio"]` do novo `.html` (toda variável que ele define, com o valor efetivo igual ao do `.html` nos dois temas), e os globais continuam iguais aos de `docs/designs/inicio/inicio.html`;
    - nenhum texto de exemplo do novo Início aparece com o mock; axe com `axe({ skipContrast: true })`; pares de screenshot `.html` x app do novo Início nos dois temas em 1440 px, e screenshots da sidebar aberta e fechada nos dois temas, no relatório;
    - seletor de data das Anotações: nenhum `input type="date"` em `apps/web/src`; teste de unidade da grade do mês (6 semanas, começo no domingo, virada de ano) e da data gravada (`YYYY-MM-DD` de "Hoje" no fuso de §6); E2E: abrir "Definir data", navegar para o mês seguinte pelo botão e por `PageDown`, escolher um dia pelo teclado, salvar, e o post-it mostra a data `dd/MM/yyyy` e aparece nesse dia do Calendário; "Limpar" e "Hoje" funcionam; `Esc` com o painel aberto fecha só o painel, sem mudar o valor, e o dialog continua aberto; axe com `skipContrast` com o painel aberto; screenshots do painel nos dois temas no relatório;
    - `pnpm --filter web check:chunks` continua verde.

### Gate da Fase 5

- [x] F5.G1 Gate verde. Relatório escrito, com screenshots de cada tela portada nos dois temas e os pares de comparação da F5.6.
- [ ] F5.G2 Critérios de aceite:
  - AC5.1 O aprovador abre a landing, o login e as telas Início, Cadeiras, Detalhe da cadeira, Grade, Calendário, Horas, Anotações, Notificações e Configurações nos dois temas e confirma que estão iguais aos designs dele (para as telas internas, os `.html`; para o Início, `inicio-v2/inicio.html`), agora com os dados reais. Confirma também a sidebar recolhível (trilho fixo, Configurações abaixo de Notificações, fundo desfocado com ela aberta) e o fundo animado em todas as telas, com o tom rosa-lilás no tema claro.
  - AC5.2 Vídeo da rolagem completa da landing gravado com o helper `record` (agent-browser `record start`/`record stop`, WebM), em passos de 200 px do topo ao rodapé, anexado ao relatório. O teste que grava o vídeo declara `timeout: 300000` no próprio `it`.
  - AC5.3 Nenhuma marca da Unipampa; nenhum dado pessoal real no repositório (o auditor busca em `docs/designs/`, `demo-data.ts` e fixtures); todo código derivado do React Bits em `apps/web/src` traz o aviso de licença de §4 e o texto da licença está versionado; a prévia da landing só mostra recursos que o app tem.

---

## Fase 6 — WhatsApp + Android (branch `fase-6-whatsapp-android`) — ADIADA

> **Adiada.** Não execute esta fase sem ordem explícita do aprovador. Até lá, nenhum código, dependência ou rota da Fase 6 entra no repositório (Baileys, `qrcode`, `apps/mobile`, rotas `/api/whatsapp`, `FACULDOUG_WHATSAPP`). As referências de design.md e dos delta specs marcadas "Fase 6", "na Fase 6" ou "a partir da Fase 6" ficam sem efeito até lá. Exceções, que entram normalmente porque são schema e higiene: a coluna `notifications.whatsapp_sent_at` e a entrada `whatsapp-auth/` no `.gitignore`.

### 6A WhatsApp

- [ ] F6.1 Criar o módulo `whatsapp/` com Baileys, `useMultiFileAuthState` em `<dataDir>/whatsapp-auth` (`chmod 700` no Linux), estados, QR via `qrcode` e as rotas de §13.2.
  - Covers: `whatsapp-reminders :: Secondary Number Connection`
  - Touch: design.md §13.2
  - Verify: testes com o socket Baileys mockado, cobrindo:
    - as transições de estado;
    - o QR vira `qrDataUrl`;
    - `DELETE` apaga o diretório;
    - destino fora de E.164 retorna 400;
    - `DELETE /api/session` com o WhatsApp conectado faz logout e apaga `whatsapp-auth/`.

- [ ] F6.2 Criar a política de envio de §13.2 (imediatos, resumo às 08:00, silêncio 22–07, limite de 20 por dia, `whatsapp_sent_at`).
  - Covers: `whatsapp-reminders :: Reminder Delivery Policy`
  - Verify: testes com relógio falso, cobrindo:
    - 23:10 sai às 07:00;
    - a 21ª mensagem do dia não sai;
    - resumo só com prazos;
    - nunca reenvia;
    - notificações anteriores a `whatsapp_enabled_at` não saem;
    - reinício às 02:00 não perde a mensagem das 23:00;
    - o excedente do limite sai no dia seguinte às 07:00;
    - o resumo conta no limite e a mensagem de teste não conta;
    - servidor iniciado às 09:00 envia o resumo do dia às 09:00, uma vez só;
    - sem prazos às 08:00 nada é gravado, e um prazo surgido às 15:00 gera o resumo às 15:00;
    - com o limite do dia atingido, o resumo é suprimido;
    - texto do resumo exatamente no formato de design.md §13.2;
    - desconexão gera a notificação interna.

- [ ] F6.3 Criar Configurações → WhatsApp: QR, destino, habilitar, teste, desconectar e o aviso fixo.
  - Verify: E2E com o módulo WhatsApp em modo fake (`FACULDOUG_WHATSAPP=fake`, socket simulado), mais axe e screenshots.

### 6B Android

- [ ] F6.4 **Spike (primeira task de 6B):**
  1. Criar `apps/mobile` com Capacitor 7.
  2. Criar o `CapacitorHttpClient` e uma tela de diagnóstico temporária com as três checagens de design.md §13.3 (login e contagens; URL final `mensagemNaoLogado` sem cookie; "Aulas lançadas" decodificado de ISO-8859-1), mostrando só `ok/fail` e contagens.
  3. O aprovador instala o APK de debug e roda o diagnóstico.
  4. Falhou? **PARKED**.
  - Covers: `android-app :: Android Build From Shared Core`
  - Verify: o relatório do spike registra o resultado. A tela de diagnóstico é removida antes do gate.

- [ ] F6.5 Criar o `CapacitorDbAdapter` (mesmas migrations), o `SecureCredentialStore`, o `api.mobile.ts` (mesmas assinaturas de `api.ts`), o build `VITE_RUNTIME=mobile` e as rotas sem landing, WhatsApp e autostart.
  - Covers: `android-app :: Android Build From Shared Core`, `:: Mobile Scope Limits`
  - Verify:
    - teste de tipo garantindo que `api.mobile.ts` satisfaz a mesma interface de `api.ts`;
    - `getSubmissionForm` no mobile retorna `supported:false`;
    - testes do `api.mobile.ts` em Node com o adaptador better-sqlite3 e o fetch-client contra o mock.

- [ ] F6.6 Criar a sincronização ao abrir, ao retomar e por pull-to-refresh, e as notificações locais de §13.3.
  - Covers: `android-app :: Mobile Sync And Local Reminders`
  - Inclui o pedido de `POST_NOTIFICATIONS` e o agendamento inexato (`allowWhileIdle`).
  - Inclui o logout do mobile (design.md §13.3, "Sair no mobile"), com teste unitário: cancela os agendamentos e apaga o banco e a credencial.
  - Verify: teste unitário da função que calcula os agendamentos: prazo em 30 h agenda só o de 24 h; prazo em 100 h agenda o de 72 h e o de 24 h; máximo de 50; kinds imediatos corretos.

- [ ] F6.7 Criar `build:apk` e o README da seção Android (JDK 21, Android SDK, instalação manual do APK).
  - Verify: o APK de debug é gerado no caminho de §13.3.

### Gate da Fase 6

- [ ] F6.G1 Gate verde. Relatório escrito.
- [ ] F6.G2 Critérios de aceite:
  - AC6.1 O aprovador conecta o número secundário e recebe o teste no número pessoal.
  - AC6.2 Com o WhatsApp habilitado e o servidor em modo mock: `POST /__scenario new-activity` e `POST /api/sync`. A tarefa nova gera `new_assignment` depois da habilitação, e o número pessoal recebe essa mensagem.
  - AC6.3 O APK instalado no celular do aprovador faz login real e mostra as cadeiras do semestre atual e o próximo prazo, iguais aos do desktop.
  - AC6.4 O lembrete local de 24 h aparece com o app fechado (prazo real ou de teste), com até 15 minutos de tolerância.

---

## Teste final de aceitação (branch `aceitacao-final`, depois do merge da Fase 5, com a Fase 6 adiada)

- [ ] FINAL.1 Suite E2E completa (`pnpm e2e`), com todos os specs de todas as fases verdes numa só execução, mais axe em todas as rotas, nos dois temas.
- [ ] FINAL.2 Jornada E2E ponta a ponta `journey.spec.ts` (nova, contra o mock):
  1. Visitante abre `/`, rola a landing e clica Entrar.
  2. Faz login.
  3. Vê "Vence primeiro".
  4. Abre a cadeira, vê frequência e conteúdo.
  5. Cria uma nota com data e a encontra no Calendário.
  6. Recebe o toast após `new-activity`.
  7. Entrega um PDF.
  8. Marca as notificações como lidas.
  9. Troca o tema.
  10. Sai e apaga os dados, e volta a `/login`.
- [ ] FINAL.3 `pnpm smoke:live` completo (todas as chaves das Fases 0, 1 e 2) verde com a conta real.
- [ ] FINAL.4 Instalação limpa: clone novo num diretório vazio seguindo só o README (`pnpm install && pnpm build && pnpm start`), login real e primeira sincronização concluída. Executar no Windows e, se o aprovador tiver acesso, numa máquina ou VM Linux, onde `service:install` também é verificado.
- [ ] FINAL.5 Varredura de segredos e de dados pessoais:
  - `pnpm check:secrets` verde;
  - `git log -p` sem a senha, sem matrícula real e sem nomes reais (o auditor busca em memória);
  - fixtures só com "ALUNO TESTE".
- [ ] FINAL.6 Revisão independente do repositório inteiro (`readonly-checker`) contra os delta specs: cada requirement com cenário coberto por teste ou AC registrado. Com a Fase 6 adiada, os requirements de `whatsapp-reminders` e `android-app` ficam fora desta conferência.
- [ ] FINAL.7 `npx openspec validate build-faculdoug-app --strict --no-interactive` verde e todas as tasks marcadas, exceto as da Fase 6 adiada.

## Validação da spec

- [ ] V.1 `npx openspec validate build-faculdoug-app --strict --no-interactive` verde.
- [ ] V.2 Checker independente (`readonly-checker`, modo CHECKER de `$reflita`) sem findings BLOCKING antes da aprovação.

## Cobertura (requirement → tasks)

| Capability | Requirements | Tasks |
|---|---|---|
| local-runtime | Loopback, Guarding, Keyring, Scheduled Sync, Polite Traffic, Autostart, Data Dir | F0.1–F0.3, F0.6, F1.5, F1.9 |
| visual-system | Tokens, Theme, Typography, Motion, Shell, Login, Design Port, A11y | F0.7–F0.10, F1.7, F5.1–F5.9 |
| moodle-integration | Login, Semester, Deadlines, Contents, Assign Status, Notifications, First Name | F0.5, F1.1–F1.4 |
| guri-integration | Login/Session, Current Term, Attendance, History, Hours, Linking | F0.5, F2.1–F2.5 |
| academic-dashboard | Home, Courses, Detail, Curriculum Grid, Calendar, Hours, Settings | F1.6–F1.8, F2.4–F2.5, F5.3, F5.7, F5.8, F5.9 |
| in-app-notifications | Rules, Surfaces, Auth Notice | F1.4, F1.5, F1.7, F2.3, F5.7 |
| student-notes | Board, Editing, Linked | F3.1–F3.3, F5.4, F5.9 |
| assignment-submission | Discovery, Confirmed Submission, Submit Gate, No Automated Real | F4.1–F4.4 |
| landing-page | Route, Sections, Performance | F5.5 |
| whatsapp-reminders | Connection, Delivery Policy | F6.1–F6.3 |
| android-app | Build, Sync & Reminders, Scope Limits | F6.4–F6.7 |
