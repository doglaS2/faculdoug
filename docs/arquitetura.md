# Arquitetura do FaculDoug

Comentários no código que citam "design §X da change Y" se referem a changes do OpenSpec removidas do repositório e mantidas no histórico do git.

Este documento descreve o sistema como ele é hoje. Para instalar e configurar, veja `docs/guia-de-configuracao.md`. Para a visão do produto, veja `README.md`.

## 1. Visão geral

FaculDoug reúne em uma interface só os sistemas acadêmicos da Unipampa: Moodle, GURI, Pergamum (biblioteca) e o cardápio do RU. Opcionalmente, também lê a conta Google do aluno (Agenda, Gmail, Chat).

O app roda como servidor numa VM e atende vários alunos: cada um entra com a própria matrícula, aceita os termos de uso e só vê os próprios dados. Um administrador cuida do servidor sem acesso aos dados dos alunos. O projeto não é um sistema oficial da universidade.

Princípios:

- O core é TypeScript puro e portátil. Não depende de Node, exceto onde o código diz o contrário.
- O servidor é fino: autentica, despacha cada requisição para o contexto do aluno, agenda sincronizações, expõe a API e serve o front.
- O front acessa dados por um único módulo, `apps/web/src/lib/api.ts`.
- Os sistemas da universidade são tratados com educação: requisições sequenciais, pausa mínima entre elas e sincronização a cada 30 minutos.
- Testes automáticos nunca escrevem nos sistemas reais.

## 2. Componentes

```
                         Navegador (SPA React)
                                 |
                  HTTP 127.0.0.1:4317 (ou tailscale serve na VPS)
                                 |
        +------------------------v-------------------------+
        |  apps/server  (Hono + @hono/node-server)         |
        |   security: Host, X-Faculdoug, Origin, log       |
        |   routes /api/*  +  front estático (apps/web/dist)|
        |   ServerContext (registro, chave mestra, RU,      |
        |     biblioteca, vigia, semáforos, job diário)    |
        |   studentDispatch --> AppContext de cada aluno   |
        |    +-- Scheduler Unipampa (30 min) --> core sync  |
        |    +-- GoogleAccount + Scheduler (5 min)          |
        |    +-- SessionStore (cofre do aluno)              |
        |    +-- NodeDb (better-sqlite3, WAL)               |
        +----+--------+---------+---------+-----------------+
             |        |         |         |
             v        v         v         v
        packages/core: clientes HTTP, parsers, sync, queries, repositórios
             |        |         |         |
             v        v         v         v
          Moodle    GURI    Pergamum   APIs Google
        (opcional: proxy HTTP só para o Moodle)

   Na VPS, ao lado do app: systemd (faculdoug, deploy timer),
   tailscale serve na frente, auto-deploy lendo a main e a CI do GitHub.
```

## 3. Monorepo

Gerenciado por pnpm workspaces (`pnpm-workspace.yaml`), Node 24 ou mais novo, TypeScript estrito. A base de tipos está em `tsconfig.base.json`.

- `packages/core`: regra de negócio e acesso aos sistemas externos. Pacote `@faculdoug/core`.
- `packages/mock-unipampa`: servidor que imita Moodle, GURI, Pergamum e Google com dados fictícios.
- `apps/server`: servidor local. Roda com `tsx`, sem etapa de build.
- `apps/web`: front em Vite, React 19, Tailwind CSS v4, shadcn/ui, React Query e React Router.
- `deploy/vps`: unidades systemd e script de atualização automática.
- `scripts/`: smoke do Google, runner do E2E e testes dos scripts de deploy.
- `docs/`: guia de configuração, arquitetura, sistema de design e, em `docs/designs/`, licenças de código derivado e o template da imagem de prévia de link.
- `.github/workflows/checks.yml`: CI com lint, typecheck, testes, build e verificação de segredos.

Comandos principais (`package.json`): `pnpm dev`, `pnpm start`, `pnpm build`, `pnpm test`, `pnpm e2e`, `pnpm mock`, `pnpm smoke:live`, `pnpm smoke:google` e, no servidor, `pnpm --filter @faculdoug/server admin`.

## 4. Core (`packages/core/src`)

O ponto de entrada é `index.ts`, que reexporta tudo. Tipos compartilhados entre servidor e front ficam em `api-types.ts`.

### 4.1 HTTP (`http/`)

- `types.ts`: interface `HttpClient` (`send`, `clearCookies`) e `HttpTransportError`.
- `fetch-client.ts`: implementação sobre `fetch` com cookie jar (`tough-cookie`), redirects manuais (até 10), timeout por requisição e `User-Agent` próprio. Aceita um `fetch` injetado, usado pelo proxy do Moodle.
- `throttle.ts`: `withThrottle` serializa as requisições por host e garante um intervalo mínimo entre o fim de uma e o começo da próxima.
- `test-server.ts`: servidor HTTP auxiliar dos testes.

### 4.2 Moodle (`moodle/`)

A API mobile do Moodle da Unipampa está desligada. O cliente usa a sessão web:

- `client.ts`: `MoodleClient`. Login em `/login/index.php` com `logintoken`, leitura do `sesskey`, `ajax(método, args)` em `/lib/ajax/service.php`, `page(path)` para HTML e `withSession`, que refaz o login uma vez se a sessão expirar.
- `parsers/`: um parser por página ou resposta (cursos, eventos de prazo, notificações, estado do curso, novidades desde a última sincronização, tela da tarefa, formulário de entrega, perfil).
- `submission.ts`: fluxo de entrega de trabalho (validar, apagar rascunho, enviar arquivo, salvar, conferir, enviar para avaliação). Upload e salvamento usam timeout de 300 s. Cada falha informa o passo (`SubmissionStep`).

### 4.3 GURI (`guri/`)

O GURI devolve HTML renderizado no servidor em ISO-8859-1.

- `client.ts`: `GuriClient`. Login por POST em `/ptl/sistema/login`, leitura do corpo com `iso-8859-1`, detecção de sessão expirada pela URL `mensagemNaoLogado` ou pelo campo `senha` na página. Timeout de 45 s.
- `parsers/`: termo atual, lista de diários, diário (frequência), horas ACG/ACEE, histórico escolar e integralização.
- Meus Horários (`/pta/painel/meusHorarios/`) dá o termo atual e a grade semanal (`parseSchedule`, entradas `mh_*` com dia, horário, disciplina, sala, tipo e período De/Até; "Extensao sem Horario" é descartada). O termo e a grade são lidos de forma independente: grade com estrutura desconhecida mantém o retrato anterior e registra o parcial `parse_meus_horarios_grade`.
- O histórico escolar dá também os docentes de cada tentativa (linha "Docente (Titulação)", sem a titulação).
- `reports.ts`: gera os relatórios 4 (histórico) e 5 (integralização). O servidor demora de 85 s a 95 s para gerar, por isso o GET usa timeout de 180 s. O redirect só é seguido dentro do caminho de visualização de relatórios e nunca entra em log.

### 4.4 Pergamum e RU

- `pergamum/client.ts`: cliente da biblioteca pública, com busca, exemplares e bibliografia de uma cadeira. Não usa credencial.
- `pergamum/library.ts`: converte registros em títulos de biblioteca e resume exemplares do campus Alegrete (`LIBRARY_CAMPUS`).
- `pergamum/account.ts`: `PergamumAccountClient` do Meu Pergamum (login, refresh rotativo, empréstimos pendentes e renovação), com `PergamumAuthError` e `PergamumApiError`.
- `ru/menu-parser.ts`: `parseRuMenu` lê a tabela pública de cardápio do GURI (`run/publico/`) e devolve a semana do campus, com almoço e jantar. Sem login.

### 4.5 Google (`google/`)

- `oauth.ts`: PKCE S256, URL de autorização, troca de código, refresh, revogação e leitura do `id_token`. Define as funcionalidades e seus escopos: `agenda`, `email`, `chat`, `pessoas`, `conversas` e `leitura`.
- `client.ts`: `GoogleClient` com um `HttpClient` por serviço, cada um com seu throttle (Gmail 250 ms; Agenda, Chat, People e fotos 100 ms) e timeout de 30 s.
- `calendar.ts`, `gmail.ts`, `chat.ts`, `people.ts`: leitura de cada API e gravação no banco. Gmail e Chat também enviam mensagens.
- `pessoas` também procura o e-mail dos docentes no diretório do domínio (`people:searchDirectoryPeople`), até 30 nomes por execução. O e-mail só vale com resultado único, nome normalizado igual e domínio `unipampa.edu.br`. Todo resultado fica guardado por 30 dias. Sem `pessoas` rodando, os e-mails guardados são apagados.
- `chat-directory.ts`: busca de pessoas da Unipampa para o Chat (`people:searchDirectoryPeople`, até 8 pessoas do domínio, sem o próprio aluno, foto só do cache), `findDirectMessage` (`spaces:findDirectMessage`), `setupDirectMessage` (`spaces:setup` com `requestId`) e adoção da DM no banco, com o participante e o nome. Nome, e-mail e consulta nunca vão para log.
- `chat-read-state.ts`: estado de leitura do próprio aluno no Google Chat (bloco `leitura`, escopo `chat.users.readstate`). O `POST /api/chat/spaces/:id/seen` grava o visto local, responde 204 e dispara um `updateSpaceReadState` (`users/me`) até a mensagem mais nova guardada, com a chave "Marcar como lida no Google" ligada (`meta.chat_mark_read_google`). A coluna `chat_spaces.google_read_at` guarda o último horário que o Google conhece e evita PATCH repetido. Na sincronização, o espaço que trouxe mensagem nova de outra pessoa faz um `getSpaceReadState`. O `seen_at` local fica com o maior valor, e a mensagem já lida no Google não conta, não notifica e não vira push. Falha do Google aqui nunca quebra o `/seen` nem a sincronização.
- `classify.ts`: classifica e-mails por uma lista ordenada de regras. A primeira que casa vence.
- `mime.ts`: decodificação e montagem de mensagens MIME.
- `sync.ts`: `runGoogleSync` roda as funcionalidades concedidas na ordem agenda, e-mail, chat, pessoas e grava uma linha em `sync_runs` com `source = 'google'`.
- `errors.ts`: `GoogleAuthError`, `GoogleApiError`, `GoogleOAuthError`, `GoogleParseError`.

### 4.6 Sincronização (`sync/`)

- `engine.ts`: `runSync` executa Moodle e depois GURI. As fontes são independentes: a falha de uma não impede a outra, e cada uma grava a própria linha em `sync_runs`. Fonte pausada é pulada sem tentar login.
- `moodle-sync.ts`: sessão, cursos (upsert, nunca apagados), primeiro nome, prazos (substitui o retrato), notificações, conteúdo das cadeiras do termo atual, novidades desde a última sincronização (`core_course_get_updates_since`), o quadro de tarefas (`syncBoard`) e lembretes de prazo (24 h e 72 h). Tarefa ou questionário já entregue no quadro não gera lembrete.
- `board-sync.ts` (change add-task-board): por cadeira do termo atual, lê a visão geral das tarefas (o 303 de `mod/assign/index.php` para `course/overview.php` conta como 1 pedido) e o índice de questionários. Páginas de atividade só são lidas por gatilho (sem leitura, prazo, data de abertura ou estado mudou), no máximo 10 por ciclo (`MAX_PAGE_READS`), na ordem prazo futuro crescente, sem prazo (nunca lidas primeiro) e prazo passado decrescente. Página que falha no parser espera 24 h. Custo por ciclo = 3 + 2N + A + Q pedidos ao Moodle (N cadeiras, A e Q páginas lidas). `MoodleClient.requestCount` conta os pedidos, e o log `sync_finished` leva `moodleRequests`. Item ausente em duas leituras boas seguidas de `core_course_get_contents` (com pelo menos uma seção) ganha `removed_at`; leitura com falha ou sem seções nunca conta. Na troca de termo, os cartões ficam congelados em Semestres anteriores.
- `guri-sync.ts`: sessão, termo atual, turmas de todos os semestres, frequência das turmas do termo atual, horas ACG/ACEE, histórico e integralização, vínculos automáticos entre turma e cadeira.

Códigos de erro gravados em `sync_runs.error_code` (`errorCodeFor` em `engine.ts` e `googleErrorCode` em `google/sync.ts`): `invalid_credentials`, `captcha_required`, `login_unexpected`, `network`, `session_expired`, `parse_<página>`, `ajax_<código>`, `google_rate_limited`, `scope_missing:<função>`, `api_disabled:<função>`, `parse_google_<função>`, `internal`.

### 4.7 Domínio (`domain/`)

Funções puras, sem I/O:

- `semester.ts`: termo ("1. SEMESTRE - 2026"), termo atual e comparação.
- `attendance.ts`: frequência e situação (limite de 75%).
- `linking.ts`: vínculo automático entre turma do GURI e cadeira do Moodle.
- `academic-status.ts`: situação das disciplinas do histórico (cursando, concluída, reprovada, não cursada).
- `notification-rules.ts`: texto, tipo e chave de deduplicação de cada notificação.
- `text.ts`, `time.ts`, `bytes.ts`: normalização de nomes, fuso e formatação.

### 4.8 Consultas e banco

- `queries/`: uma função por tela (dashboard, cadeiras, calendário, horas, histórico, notas, links, notificações, e-mail, tarefas, atividades). O servidor só chama a consulta e devolve o JSON.
- `db/adapter.ts`: interface `DbAdapter` (`all`, `get`, `run`, `transaction`), `createLock` e `createSerializedAdapter`. Toda operação passa por uma fila única por conexão.
- `db/migrations.ts`: lista ordenada de migrações SQL. O índice mais um é a versão gravada em `meta.schema_version`. `runMigrations` aplica as pendentes, cada uma em transação.
- `db/repositories/`: um arquivo por grupo de tabelas, com SQL cru e sem ORM.
- `errors.ts`: `AuthError`, `SessionExpired`, `ParseError`, `MoodleAjaxError`, `SubmissionError` e `isAuthCode`.

## 5. Servidor (`apps/server/src`)

### 5.1 Inicialização

- `main.ts`: `startServer` confere se o front foi buildado, detecta outra instância pela rota de saúde, lê a chave mestra, migra a base legada de um aluno só (`legacy.ts`), cria o `ServerContext`, abre os contextos dos alunos, abre o socket em `127.0.0.1` e liga os agendadores, o vigia e o job diário. `SIGTERM` e `SIGINT` fecham tudo em ordem.
- `dev.ts`: modo `pnpm dev`, que libera a origem do Vite e usa uma chave mestra temporária de desenvolvimento.
- `config.ts`: `loadConfig` lê o ambiente. Variável fora da regra faz o processo falhar na subida, sem imprimir o valor.
- `server-context.ts`: o `ServerContext` (registro, chave mestra, RU, biblioteca, vigia, semáforos e `Students`).
- `context.ts`: monta o `AppContext` de um aluno e define `performSync`.

Variáveis de ambiente relevantes:

| Variável | Efeito |
|---|---|
| `FACULDOUG_PORT` | porta local (padrão 4317) |
| `FACULDOUG_DATA_DIR` | pasta do registro, das bases e dos cofres dos alunos |
| `FACULDOUG_MASTER_KEY_FILE` | chave mestra (32 bytes em hexadecimal); o servidor não sobe sem ela |
| `FACULDOUG_PUBLIC_ORIGIN` | origem `https://` publicada pelo `tailscale serve` |
| `FACULDOUG_TRUSTED_PROXY_HOPS` | número de proxies na frente que escrevem `X-Forwarded-For` (0 a 3; padrão 0, que ignora o cabeçalho); a VPS com `tailscale serve` usa 1 |
| `MOODLE_PROXY_URL` | proxy HTTP usado só pelo Moodle |
| `MOODLE_BASE_URL`, `GURI_BASE_URL`, `PERGAMUM_BASE_URL`, `GOOGLE_BASE_URL` | trocam os destinos (mock e testes) |
| `FACULDOUG_GOOGLE_SYNC_INTERVAL_MS`, `FACULDOUG_RU_MENU_SYNC_INTERVAL_MS` | intervalos dos agendadores |
| `FACULDOUG_DEPLOY_STATE`, `FACULDOUG_SYSTEMD_UNIT` | ativam o estado do servidor na área do admin |
| `FACULDOUG_SERVER_WATCH=off` | desliga o vigia (só o E2E usa) |

### 5.2 Aplicação Hono (`app.ts`)

Ordem dos middlewares: log de acesso, segurança, rotas, `404` JSON para `/api/*`, arquivos estáticos de `apps/web/dist` e, por fim, fallback de SPA para `index.html`. Erro não tratado vira `500` com `{ error: 'internal' }` e é logado só com nome e mensagem.

O app raiz (`app.ts`) monta só as rotas globais (`health`, `session`, `terms`, `google/callback` e `admin`) e despacha o resto de `/api/*` por `studentDispatch` (`dispatch.ts`): o cookie `faculdoug_session` identifica o aluno, e a requisição segue para o app Hono dele (`student-app.ts`), que não lê cookie nem acessa o registro.

Rotas (`routes/`, todas sob `/api`):

| Arquivo | Rotas |
|---|---|
| `health.ts` | `GET /health` |
| `session.ts` | `GET`, `POST`, `DELETE /session`, `POST /session/logout` (globais) |
| `terms.ts` | `POST /terms/accept` (global) |
| `google-callback.ts` | `GET /google/callback` (global) |
| `admin.ts` | `/admin/session`, `/admin/students`, `/admin/server/status`, `/admin/server/alerts`, `/admin/google/client` (globais) |
| `sync.ts` | `GET /sync/status`, `POST /sync` |
| `dashboard.ts` | `GET /dashboard` |
| `courses.ts` | `GET /courses`, `GET /courses/:id` |
| `calendar.ts` | `GET /calendar` |
| `notifications.ts` | `GET /notifications`, `POST /notifications/read` |
| `hours.ts` | `GET /hours` |
| `academic.ts` | `GET /academic` |
| `links.ts` | `GET`, `PUT /links` |
| `notes.ts` | `GET`, `POST /notes`, `PATCH`, `DELETE /notes/:id` |
| `assignments.ts` | formulário de entrega, envio de arquivo e envio para avaliação, por `cmid` |
| `google.ts` | `/google/status`, `/google/connect`, `/google/connection`, `/google/sync` |
| `mail.ts` | `/mail/messages`, leitura, anexos, marcar como lido, `/mail/send`, envio com anexos (multipart), `/mail/rules` |
| `chat.ts` | `/chat/spaces`, mensagens de um espaço, envio, marcar como visto, upload e download de anexo, `/chat/people`, `/chat/direct-messages/lookup` e `/chat/direct-messages` (pessoas emitidas por aluno, 1 h) |
| `library.ts` | `/library/search`, `/library/titles/:id/copies`, `/library/bibliography` |

As transferências de anexo usam o `requestTimeout` de 1 hora do servidor e vagas globais próprias, fora das de sincronização: `chatTransferSlots` (4) para upload e download do Chat e `gmailAttachmentSlots` (1) para o envio com anexos e o download de anexo do Gmail. Cada aluno tem no máximo uma transferência do Chat por vez (a segunda recebe 429), e o corpo de um upload que fica 60 s sem byte é encerrado com 400.

### 5.3 Segurança (`security.ts`)

O servidor escuta só em `127.0.0.1`. Mesmo assim, valida cada requisição:

- Host: precisa estar na lista fechada (`127.0.0.1:<porta>`, `localhost:<porta>` e o host de `FACULDOUG_PUBLIC_ORIGIN`, se houver). Protege contra DNS rebinding.
- Header `X-Faculdoug: 1`: obrigatório em toda rota `/api/*`.
- Origin: requisição que muda estado (`POST`, `PUT`, `PATCH`, `DELETE`) precisa de `Origin` na lista (a origem local, a pública e, em desenvolvimento, `http://localhost:5173`).
- Nenhum header CORS é emitido.
- Falha em qualquer checagem devolve `403 { error: 'forbidden' }`.
- Toda resposta sai com os cabeçalhos de `public-headers.ts`: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, COOP e CORP `same-origin` e `Permissions-Policy: camera=(), microphone=(self), geolocation=()` (o microfone é do gravador de áudio).
- A página do app (`/`, `/index.html` e o fallback da SPA) tem CSP própria. Os scripts inline do tema entram por hash SHA-256, calculado sobre o `index.html` servido; `blob:` (prévias de anexo e PDF) e `cid:` (imagens embutidas do e-mail) estão liberados só onde a página precisa. As outras respostas usam `default-src 'none'; frame-ancestors 'none'`.
- `Strict-Transport-Security: max-age=31536000` só sai quando o `Host` é o de `FACULDOUG_PUBLIC_ORIGIN`; sem a variável, nunca sai.
- Com `FACULDOUG_PUBLIC_ORIGIN`, os cookies `faculdoug_session` e `faculdoug_admin` saem sempre com `Secure`.
- Toda resposta de `/api/*` sai com `Cache-Control: no-store`. Caminhos com segmento iniciado por ponto e arquivos ausentes em `/assets/` respondem 404. `GET /api/health` não informa a versão.
- Fora das rotas de upload, corpo acima de 256 KiB recebe 413, corpo sem `Content-Length` recebe 411, e corpo que não chega em 30 s tem a conexão encerrada. Nas rotas de upload, o prazo longo vale só para aluno autenticado.
- Cada aluno tem 300 requisições nas rotas despachadas, repostas a 5 por segundo. Acima disso, a resposta é 429 `rate_limited` com `Retry-After`.
- Com `FACULDOUG_PUBLIC_ORIGIN`, o servidor injeta `og:url`, `og:image` e `twitter:image` absolutos e as tags `og:image:*` no `index.html`.
- O log é `pino` com redação de `password`, `senha`, cookies (inclusive `set-cookie` da resposta), `authorization` e campos de token e segredo do Google. O log de acesso grava só método, caminho (com ids trocados por `:id`) e status. Nenhum log contém matrícula, `userId`, e-mail ou nome.
- Nenhum corpo, HTML, URL de relatório ou URL de foto é logado.

### 5.4 Contextos e ciclo de vida (`server-context.ts`, `students.ts`, `context.ts`)

`ServerContext` reúne o que é do servidor: config, logger, chave mestra, registro, agendador do RU, `LibraryService`, vigia, os semáforos de sincronização (dois por vez para a Unipampa e dois para o Google) e `Students`.

`Students` abre, guarda e fecha o `AppContext` de cada aluno, sempre sob o lock do aluno. `AppContext` reúne o `userId`, a pasta do aluno, o `SessionStore` do cofre dele, o banco dele, os clientes Moodle e GURI, a pausa de autenticação, o `Scheduler` principal e a `GoogleAccount`. Os agendadores do aluno só rodam com os termos aceitos na versão atual.

`DELETE /api/session` (e a exclusão pelo admin ou pelo job diário) chama `deleteStudent`: sob o lock, para os agendadores, encerra as sessões no Moodle e no GURI, revoga o token Google (melhor esforço), fecha o banco, apaga a linha do registro e as sessões do app e remove a pasta do aluno. O RU e a biblioteca são compartilhados e não são apagados.

O job diário (`registry/daily.ts`) apaga contas sem acesso há 180 dias, sessões e tentativas de login vencidas e avisos antigos.

- A sessão do app do aluno dura 30 dias desde o último uso e no máximo 90 dias desde o login. "Sair de todos os aparelhos" (`POST /api/session/logout-all`) encerra as sessões da Unipampa e apaga todas as sessões do app do aluno.

### 5.5 Agendador e sincronização (`scheduler.ts`)

`Scheduler` é genérico e serve a três usos (Unipampa e Google, por aluno, e o RU, do servidor):

- Primeira execução depois de um atraso configurável (logo depois do login ou, na subida do servidor, espalhada entre os alunos), depois a cada `intervalMs` (padrão 30 min).
- Uma execução por vez. Pedido durante uma execução é descartado; o manual responde `already_running`.
- Sincronização manual tem intervalo mínimo (60 s por padrão) e responde `409` (`already_running`) ou `429` (`too_soon`).
- `lockAndWait` trava, aborta a execução em curso e espera. É contado, então quem trava solta só a própria trava.
- Sem credencial, o ciclo não faz nada.

`performSync` ocupa uma vaga do semáforo da Unipampa e roda `runSync` do core com as sessões salvas. Depois do Moodle, reclassifica os e-mails guardados, sem rede. Quando há proxy e o Moodle falha por rede, registra um evento sem a URL do proxy.

Pausa de autenticação (`authProblem`):

- Códigos: `invalid_credentials`, `captcha_required` e `session_expired`, por fonte (`moodle`, `guri`).
- Ficam em `meta` (`auth_problem_moodle`, `auth_problem_guri`) e sobrevivem a reinício.
- Fonte pausada é pulada até um login novo aceito para ela.
- Login novo aceito para a fonte limpa a pausa dela.
- `login_unexpected` não pausa: conta como erro de rede.
- Cada execução grava `sync_runs` (fonte, início, fim, ok, `error_code`). Falha cria notificação `sync_error`.

### 5.6 Conta Google (`google/`)

- `account.ts`: `GoogleAccount` cuida da conexão, da sincronização, da desconexão e do status de um aluno. Tem `Scheduler` próprio (padrão 5 min) e ocupa uma vaga do semáforo do Google em cada sincronização. Uma trava serializa conectar, adotar token, desconectar e apagar.
- Conexão Web de um clique: `POST /api/google/connect` devolve o `authUrl` com o `state` do aluno; o Google volta para `GET /api/google/callback` (`routes/google-callback.ts`, global), que adota o token só para o aluno do cookie e com o `state` do fluxo dele, e redireciona para `/app/configuracoes?google=<resultado>`. O endereço de retorno vem de `redirect.ts`.
- `credentials.ts`: o cliente OAuth Web do servidor (`vault/google-client.enc`, enviado pelo admin) e o token de cada aluno (`users/<userId>/vault/google-token.enc`: refresh token, escopos, e-mail, `sub`).
- O repositório não traz cliente OAuth: o admin cria um projeto Interno no Google Cloud (ver o guia).
- Escopos pedidos por funcionalidade: Agenda somente leitura; Gmail com `gmail.modify` (ler, marcar como lido e enviar); Chat com leitura de espaços e mensagens e criação de mensagens; Pessoas com participantes de espaços e diretório. Conversas novas: `chat.spaces.create`, só para criar DM no primeiro envio. Leitura: `chat.users.readstate`, para ler e marcar o estado de leitura do próprio aluno.
- Concessão parcial é aceita: só as funcionalidades com todos os escopos sincronizam.
- `invalid_grant` ou token revogado grava `meta.google_auth_problem = reconnect_required` e pausa o Google até nova conexão.
- Agenda: retrato de janela fixa, com substituição completa a cada ciclo.
- Gmail: retrato dos 200 ids mais novos da caixa de entrada e dos não lidos, com metadata só dos ids novos. O corpo completo é lido ao abrir a mensagem. Anexos recebidos são servidos como `application/octet-stream` com `nosniff` e `no-store`, até 25 MB; imagens `cid:` viram `data:` no front. O envio com anexos usa o upload `multipart` do Gmail, até 25 MB somados (o teto de download continua 25 MB).
- Chat: espaços e mensagens dos espaços com atividade nova. Primeira vez, as 50 mais novas; depois incremental por `createTime`; até 500 por espaço. Uma notificação por conversa e por execução. Anexos: um por mensagem, até 200 MB, com upload retomável em blocos de 8 MiB e download por faixas de 8 MiB; os metadados ficam em `chat_messages.attachments_json`, anexo do Drive vira link e nada é gravado em disco.
- Pessoas: participantes das DMs e dos grupos sem nome, e foto pela People API. A foto é baixada por um `HttpClient` sem `Authorization` e sem seguir redirect, e validada antes de guardar uma cópia local.

### 5.7 Biblioteca e RU

- `library.ts`: `LibraryService`, do servidor e compartilhado entre os alunos, envolve o `PergamumClient` com cache em memória (busca 10 min, exemplares 3 min, bibliografia de cadeira 6 h, até 300 entradas) e compartilhamento de promessa em andamento. Cliente HTTP com throttle de 300 ms.
- `ru-menu.ts`: o agendador do RU, do servidor, baixa `run/publico/` sem sessão a cada 6 h, lê só o campus Alegrete e guarda a semana para todos os alunos. Nunca lança e nunca loga o HTML. O cardápio é público: não depende de login nem de pausa de autenticação.

### 5.8 Estado do servidor e avisos (`server-status.ts`)

Ativo só quando ao menos uma das variáveis `FACULDOUG_DEPLOY_STATE` ou `FACULDOUG_SYSTEMD_UNIT` está definida; sem elas, `GET /api/admin/server/status` responde `enabled: false`. Só o admin lê o estado e os avisos.

`readServerStatus` lê, a cada chamada e sem cache:

- Deploy: `state.json` do auto-deploy (`ok`, `deploying`, `failed`, `unknown`).
- Recursos: carga de CPU, memória e disco do banco.
- App: número de reinícios automáticos (`NRestarts` do `systemctl show`, sem shell).

O vigia (`createServerWatch`) roda em intervalo, sem sobreposição, e grava avisos em `server_alerts` do registro, com chave de deduplicação: falha de deploy, disco com 90% ou mais (um aviso por dia) e reinício do app. As leituras são injetáveis, e nenhum caminho nem mensagem de erro do sistema chega ao cliente.

### 5.9 Avisos no celular (`push/`, change add-push-notifications)

Web Push (RFC 8291 e RFC 8292) feito com WebCrypto no core (`packages/core/src/push/`), sem dependência nova. Ligado só com `FACULDOUG_VAPID_KEY_FILE` (PEM EC P-256 lido uma vez na subida, exige `FACULDOUG_PUBLIC_ORIGIN`); sem a chave, `GET /api/push/config` responde `enabled: false` e nada roda.

- Eventos nascem nas sincronizações que já existem (Moodle, GURI, Chat) e vão para `push_events`; avisos por horário (prazos de 24 h e 2 h, resumo da manhã, biblioteca, conexão parada) saem do `planner`. `push_marks` guarda o que já foi avisado.
- `PushDispatcher`: uma rodada por aluno de cada vez e no máximo 2 rodadas no servidor (`pushSlots`). `PushSender` envia para até 4 aparelhos por vez, timeout de 5 s, uma tentativa; 404 e 410 apagam a inscrição. O destino só aceita a lista fechada de serviços de push (FCM, Mozilla, Apple, Windows) em https.
- `ServerPush`: conjunto ativo (alunos com inscrição e algum tipo ligado), reconciliado ao abrir o contexto, e um único relógio de 5 min para o servidor inteiro. Fora do conjunto não há evento, rodada nem timer.
- Rotas: `GET /api/push/config`, `GET` e `PUT /api/push/settings`, `POST /api/push/subscriptions`, `DELETE /api/push/subscriptions/:id`, `POST /api/push/test` (no máximo a cada 30 s) e `POST /api/push/presence` (o app aberto, a cada 60 s, segura o aviso de mensagem direta).
- `/sw.js` sai com CSP própria (`default-src 'none'`) e a página do app ganha `worker-src 'self'`. O service worker só mostra o aviso e trata o toque; não tem handler de `fetch` nem cache.
- Meu Pergamum (`pergamum-loans.ts`): o login no app guarda o refresh token no cofre (`pergamum-token`); a leitura de empréstimos pega carona no fim da sincronização da Unipampa (no máximo a cada 6 h) e grava `library_loans`. `GET /api/library/loans` e `POST /api/library/loans/renew` (só itens renováveis do retrato, sempre a pedido do aluno).

### 5.10 Proxy do Moodle (`moodle-proxy.ts`)

Com `MOODLE_PROXY_URL`, o cliente Moodle usa um `fetch` do pacote `undici` com `ProxyAgent`. Só o Moodle usa o proxy. O corpo `FormData` do upload é serializado antes, porque o `fetch` do undici não reconhece o `FormData` global do Node. GURI, Pergamum e Google saem direto.

## 6. Sessões da Unipampa

- A senha da Unipampa existe só durante `POST /api/session` (`routes/session.ts`), numa variável local. O login entra no Moodle e no GURI em paralelo e é aceito quando o Moodle não recusa a senha e pelo menos uma fonte responde. Tentativas são limitadas por matrícula e por IP (`login_attempts`, 429).
- Matrícula nova precisa aceitar os termos (`409 terms_required`, reenvio com `acceptTerms`). O login aceito cria a conta no registro, se preciso, e a sessão do app: cookie `faculdoug_session` (HttpOnly, SameSite Lax, 30 dias; `Secure` na origem pública), com só o hash do token no registro.
- `credentials.ts`: `SessionStore` guarda `UnipampaSessions` (os cookies do Moodle e do GURI no formato compacto de `HttpClient.exportCookies()` e `savedAt`) em `users/<userId>/vault/unipampa-sessions.enc`, com o cofre de `file-vault.ts` (AES-256-GCM, prefixo `v1:`) e uma chave derivada da chave mestra por HKDF para cada aluno (`master-key.ts`).
- `context.ts`: `restoreSessions` devolve os cookies aos clientes na inicialização; `persistSessions` regrava as sessões depois de cada sincronização não abortada.
- Não há login em segundo plano. Sessão recusada pelo servidor pausa a fonte com `session_expired` até um novo login aceito para ela; falha de transporte vira `network` e não pausa.
- `POST /api/session/logout` encerra a sessão do app e as sessões nos dois sistemas e mantém os dados e a conta; `DELETE /api/session` apaga a conta.

## 7. Banco de dados

SQLite via `better-sqlite3` (`apps/server/src/db-node.ts`), arquivo `faculdoug.db` em `FACULDOUG_DATA_DIR`, modo WAL e chaves estrangeiras ligadas. O core só enxerga o `DbAdapter`, o que permite trocar o motor sem mexer em regra de negócio.

Migrações em `packages/core/src/db/migrations.ts`. Para mudar o esquema, acrescente uma migração ao fim da lista; nunca edite uma antiga.

Tabelas principais:

| Tabela | Conteúdo |
|---|---|
| `meta` | chave e valor: versão do esquema, matrícula, primeiro nome, pausas de autenticação, carimbos de sincronização |
| `sync_runs` | uma linha por execução de fonte (`moodle`, `guri`, `google`) |
| `courses`, `sections`, `activities` | cadeiras do Moodle e seu conteúdo |
| `deadlines` | prazos do Moodle (retrato substituído a cada ciclo) |
| `assignment_status` | estado de entrega e correção de cada tarefa |
| `notifications` | notificações internas, com chave de deduplicação |
| `guri_classes`, `guri_attendance` | turmas do GURI e frequência por aula |
| `course_links` | vínculo entre cadeira do Moodle e turma do GURI |
| `hour_groups`, `hour_requests` | horas ACG/ACEE por grupo e solicitações |
| `academic_components`, `academic_attempts`, `academic_totals` | histórico e integralização |
| `notes` | anotações do aluno (até 2000 caracteres) |
| `google_events` | eventos da Agenda |
| `mail_messages`, `mail_rules` | e-mails da caixa de entrada e regras de categoria |
| `chat_spaces`, `chat_messages` | espaços e mensagens do Chat |
| `chat_space_members`, `google_people` | participantes dos espaços e status das fotos |
| `ru_meals` | refeições da semana publicada |
| `guri_schedule_slots` | grade semanal de Meus Horários (retrato substituído a cada leitura boa; carimbo `guri_schedule_synced_at` em `meta`) |
| `google_directory_emails` | e-mail dos docentes pelo diretório Google, por nome normalizado, com status `found`, `not_found` ou `ambiguous` |
| `push_events`, `push_marks` | eventos do push a avisar e marcas do que já foi avisado (apagados com 30 dias) |
| `library_loans` | retrato dos empréstimos do Meu Pergamum |
| `board_moodle_items` | fatos do Moodle de cada tarefa e questionário do quadro (prazo, entrega, nota, aceita envio, texto do professor em blocos, `missing_count`, `removed_at`) |
| `board_cards` | cartões do quadro: coluna, posição, oculto, coluna antes da entrega, anotações e os campos da tarefa própria |

No registro do servidor, `push_subscriptions` guarda as inscrições de push de cada aparelho (endpoint único, até 10 por aluno, apagadas junto com o aluno e depois de 90 dias sem envio bem-sucedido).

`academic_attempts.teachers_json` guarda os docentes de cada tentativa do histórico.

Regras de acesso:

- Escrita que depende de rede busca tudo antes e só então abre a transação. Transação não faz I/O de rede.
- Sincronização grava o retrato dentro de uma transação.
- Notificações usam chave de deduplicação: repetir o evento não duplica o aviso.
- A senha nunca entra no banco.

## 8. Front (`apps/web`)

- `src/main.tsx`: `QueryClientProvider` (`staleTime` de 30 s, uma nova tentativa) e `RouterProvider`.
- `src/router.tsx`: rotas. Landing e login são carregados com `React.lazy`.
- `src/lib/api.ts`: único módulo que chama a API do aluno (`src/lib/admin-api.ts` chama a do admin). Toda chamada leva `X-Faculdoug: 1`. Erros viram `ApiError` com status, código e, na entrega, o passo. Um `401` de sessão do app invalida a sessão no cache, e o `RequireSession` leva a `/login`.
- `src/lib/queries.ts`: hooks do React Query (chaves, intervalos de atualização). A sincronização atualiza a cada 1 s enquanto roda e a cada 60 s fora disso. Notificações, o status Google e o estado do servidor atualizam a cada 60 s. O Chat tem intervalo próprio e só atualiza com a aba visível.
- `src/lib/*.ts`: lógica de apresentação testável sem DOM (formatação, e-mail, chat, horas, biblioteca, tema, URL, entrega).
- `src/components/ui` e `src/components/magicui`: componentes base. `src/components/app`: shell, banners, sino de notificações, pílula de sincronização, diálogo de entrega.
- `src/styles`: tokens de design (`tokens.ts`, `tokens.css`, `globals.css`), vidro (`design-glass.css`) e overrides por tela (`design-screens.css`, `screen-fallback.css`). O sistema está em `docs/design-system.md`.

Rotas:

| Caminho | Página |
|---|---|
| `/`, `/sobre` | landing (ScrollCraft v14; os dois "Entrar" levam a `/login`) |
| `/login` | login |
| `/app` | início |
| `/app/tarefas` | quadro de tarefas (`?cartao=`, `?cmid=`, `?coluna=`); API em `/api/board` e `/api/board/cards/:id` |
| `/app/cadeiras`, `/app/cadeiras/:id` | cadeiras e detalhe |
| `/app/grade` | grade curricular e histórico |
| `/app/calendario` | calendário (Moodle, Google, aulas e RU) |
| `/app/caixa/email`, `/app/caixa/chat` | caixa de entrada |
| `/app/horas` | horas ACG/ACEE |
| `/app/anotacoes` | anotações |
| `/app/biblioteca` | biblioteca e cardápio |
| `/app/notificacoes` | notificações |
| `/app/configuracoes` | configurações e Conta Google |
| `/termos` | termos de uso (e o aceite de termos novos) |
| `/admin` | área do administrador: alunos, servidor e avisos, cliente Google |

No calendário, a partir de 1024 px, um painel lateral fixo mostra o dia selecionado (começa em hoje) com as aulas da grade semanal e o RU; o pop-up do dia abre só com prazo, evento da Agenda ou anotação. Abaixo de 1024 px, aulas e RU entram no pop-up, que segue a ordem Aulas, Prazos, Agenda, Restaurante Universitário, Anotações; ali Aulas, Agenda e RU são gavetas com um resumo no cabeçalho (Aulas abre aberta, Agenda e RU fechadas, e o último estado fica em `localStorage['faculdoug-day-sections']`). No desktop as seções ficam sempre abertas, como antes.

A grade vem da Integralização do aluno; pré-requisitos, vagas de CCCG e atalhos vêm de `packages/core/src/curricula/`, um arquivo por curso de Alegrete. Atualizar quando o PPC mudar = editar o arquivo do curso citando a página do PPC.

`RequireSession` protege `/app` e `RootGate` decide entre landing e app. Os arquivos de página ficam em `src/routes/app`, `src/routes/landing` (a landing e o motor `scrollcraft`) e `src/routes/login` (o painel de login e a folha `login.css`). A seção da conta Google fica em `src/components/app/settings`; a área do admin, em `src/routes/admin`.

O build (`vite build`) gera `apps/web/dist`, servido pelo próprio servidor Hono. Em desenvolvimento, o Vite roda em `:5173` e faz proxy de `/api` para `127.0.0.1:4317`. `apps/web/scripts/check-chunks.mjs` garante que nenhum chunk de `/app/*` alcança a landing nem `gsap`, `lenis`, `@paper-design` ou `scrollcraft`, e que o CSS da landing sai num arquivo só.

## 9. Testes

- Unidade e integração: Vitest (`vitest.config.ts`), com cobertura mínima de 85% de linhas e 80% de ramos sobre `packages/core`. O fuso de teste é UTC.
- `apps/server/src/test-support/context.ts` monta o app com um registro, uma chave mestra de teste e alunos fictícios; o teste de isolamento (`isolation.test.ts`) confere que um aluno nunca alcança os dados de outro.
- `packages/mock-unipampa`: servidor Hono (`src/server.ts`) que imita Moodle (login, ajax, entrega), GURI, Pergamum e Google (OAuth, Agenda, Gmail, Chat, People) com fixtures fictícias em `fixtures/` e `src/*-data.ts`. Cenários (`src/scenarios.ts`) simulam credencial inválida, captcha, sessão expirada, novas atividades, faltas, entrega e variações do Google.
- E2E: Vitest com `vitest.e2e.config.ts`, arquivos `apps/web/e2e/*.spec.ts`, execução serial. `scripts/e2e.mjs` confere o `agent-browser`, builda o front e roda a suíte. O `global-setup.ts` sobe o mock (porta 4400) e o servidor em modo mock (porta 4317), com `GOOGLE_BASE_URL` apontando para o mock.
- O navegador é dirigido pelo `agent-browser` (Chromium headless) dentro do WSL, por `apps/web/e2e/support/ab.ts`. O projeto não usa Playwright. A acessibilidade é conferida com `axe-core`.
- `pnpm smoke:live` (`apps/server/scripts/smoke-live.ts`): auditoria manual contra Moodle e GURI reais, somente leitura. Imprime só contagens e booleanos de uma lista permitida (`smoke-output.ts`).
- `pnpm smoke:google` (`scripts/smoke-google.ts`): auditoria manual da conta Google, somente leitura (refresh, Agenda, metadata de e-mail, listagem de espaços). Imprime só contagens e booleanos.
- Testes automáticos nunca acessam sistemas reais nem escrevem neles.
- CI (`.github/workflows/checks.yml`): lint, typecheck, testes, build e `secretlint`. PR para a `main` só é aceito vindo da `dev` do próprio repositório.

## 10. Implantação na VPS (opcional)

Tudo em `deploy/vps`. O passo a passo está em `docs/guia-de-configuracao.md`.

Topologia:

- O app escuta só em `127.0.0.1:4317`. O `tailscale serve` publica HTTPS dentro da rede privada (tailnet); nenhuma porta do app fica aberta na internet. `FACULDOUG_PUBLIC_ORIGIN` informa a origem publicada, que entra nas listas de Host e Origin.
- O `tailscaled` roda em modo userspace e expõe um proxy HTTP local. Um celular configurado como exit node dá ao Moodle uma saída com IP aceito pela universidade. `MOODLE_PROXY_URL` aponta para esse proxy, e só o cliente Moodle o usa.
- Segredos e valores da rede ficam em `/etc/faculdoug/env`, fora do repositório. A chave mestra fica em `/etc/faculdoug/master.key` e chega ao app por `LoadCredential`. O serviço tem `TimeoutStopSec=30` para o fechamento ordenado.

Unidades systemd:

| Unidade | Função |
|---|---|
| `faculdoug.service` | o app, como usuário sem privilégios, com `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp` e `MemoryMax`. Reinicia em falha |
| `faculdoug-deploy.service` e `.timer` | atualização automática, 5 min depois do boot e 5 min depois do fim de cada rodada |

Atualização automática (`deploy/vps/auto-deploy.ts`):

- Roda com `node` puro (type stripping do Node 24): só sintaxe apagável de TypeScript e só imports de `node:*`. O arquivo é lido inteiro antes de executar, então uma versão nova vale no ciclo seguinte.
- Um ciclo: lê `state.json`; se há uma implantação interrompida, volta ao commit anterior; faz `git fetch` da `main`; sai se não há novidade; não repete um commit que já falhou; recusa árvore suja ou histórico que não avança.
- Portão de CI: consulta os check-runs do commit na API do GitHub. Vermelho: não implanta. Pendente, ou sem o job `checks` concluído: espera o próximo ciclo. API indisponível: tenta de novo depois.
- Implantação: grava `inProgress`, depois `git merge --ff-only`, `pnpm install --frozen-lockfile`, `pnpm build`, `systemctl restart faculdoug` e sonda de saúde (`/api/health` com `ok: true`, a cada 3 s, por até 90 s).
- Rollback: se qualquer passo falhar, `git reset --hard` para o commit anterior e repete install, build, restart e saúde. O commit que falhou e o passo vão para `state.json`, e o ciclo sai com erro.
- `state.json` só tem hashes, nome de passo e datas, e é legível pelo app, que o mostra na área do admin e usa para o aviso de falha.
- `deploy/vps/update.sh` é a atualização manual equivalente, sem CI nem rollback.

## 11. Sistemas externos e regras de boa conduta

| Sistema | Acesso | Regra |
|---|---|---|
| Moodle | sessão web e `/lib/ajax/service.php` | throttle de 400 ms, sequencial, sem escrita exceto a entrega de trabalho pedida pelo aluno |
| GURI | HTML em ISO-8859-1, login por POST | throttle de 400 ms, timeout de 45 s, 180 s nos relatórios, sessão reaproveitada (dura cerca de 4 h) |
| GURI público | `run/publico/` sem login | uma consulta a cada 6 h, timeout de 10 s |
| Pergamum | consulta pública | throttle de 300 ms, cache em memória, timeout de 15 s |
| Google | APIs oficiais com o OAuth Web do servidor e o token de cada aluno | throttle por serviço, timeout de 30 s, só as funcionalidades concedidas |
| GitHub | API de check-runs, só no auto-deploy | uma consulta por ciclo e só quando há commit novo |

Regras gerais:

- Sincronização do Moodle e do GURI a cada 30 min. Manual no máximo uma vez por minuto.
- Requisições sequenciais por host, com pausa mínima entre elas.
- Credencial recusada pausa a fonte; o app não insiste.
- O Google sincroniza a cada 5 min, e o RU a cada 6 h.
- O `User-Agent` é identificável (`userAgent()` em `config.ts`).
- Os dados ficam só no servidor. O app não envia dados para terceiros além dos sistemas citados acima.

## 12. Multiusuário

```
Navegador --cookie faculdoug_session--> app raiz (app.ts)
   |  rotas globais: session, terms, google/callback, admin
   v
studentDispatch (dispatch.ts): hash do token -> app_sessions -> users (termos atuais?)
   v
Students.app(userId) -> app Hono do aluno (student-app.ts) -> AppContext do aluno
```

Layout do diretório de dados:

```
<dataDir>/registry.db
<dataDir>/vault/google-client.enc
<dataDir>/users/<userId>/faculdoug.db (+ -wal, -shm)
<dataDir>/users/<userId>/vault/unipampa-sessions.enc
<dataDir>/users/<userId>/vault/google-token.enc
```

- Registro (`registry/`): `users` (id, matrícula, versão dos termos, datas), `app_sessions` (hash do token), `login_attempts`, `admins` e `server_alerts`. É o único lugar onde a matrícula aparece fora da base do próprio aluno, e nenhuma rota de aluno o alcança.
- Admin (`admin/`, `routes/admin.ts`, `scripts/admin.ts`): conta criada só pela CLI, senha com scrypt, TOTP RFC 6238 com anti-reuso, limite de tentativas e cookie `faculdoug_admin` de 8 h. Lista e exclui contas, lê o estado do servidor e os avisos e envia o cliente Google; nunca vê dados de aluno.
- Google Web: um cliente OAuth Web do servidor, enviado pelo admin; cada aluno conecta com um clique e volta por `GET /api/google/callback`.
- Migração legada (`legacy.ts`): na primeira subida, a base de um aluno só vira a conta da matrícula dela, sem sessões e sem Google.
