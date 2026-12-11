# Arquitetura do FaculDoug

Comentários no código que citam "design §X da change Y" se referem a changes do OpenSpec removidas do repositório e mantidas no histórico do git.

Este documento descreve o sistema como ele é hoje. Para instalar e configurar, veja `docs/guia-de-configuracao.md`. Para a visão do produto, veja `README.md`.

## 1. Visão geral

FaculDoug reúne em uma interface só os sistemas acadêmicos da Unipampa: Moodle, GURI, Pergamum (biblioteca) e o cardápio do RU. Opcionalmente, também lê a conta Google do aluno (Agenda, Gmail, Chat).

O aluno roda o próprio servidor, na máquina dele ou numa VPS pessoal. Não existe servidor central nem conta compartilhada. O projeto não é um sistema oficial da universidade.

Princípios:

- O core é TypeScript puro e portátil. Não depende de Node, exceto onde o código diz o contrário.
- O servidor é fino: autentica, agenda sincronizações, expõe a API e serve o front.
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
        |   AppContext                                      |
        |    +-- Scheduler Unipampa (30 min) --> core sync  |
        |    +-- GoogleAccount + Scheduler (5 min)          |
        |    +-- Scheduler do RU (6 h)                      |
        |    +-- LibraryService (cache em memória)          |
        |    +-- vigia do estado do servidor                |
        |    +-- SessionStore (chaveiro/cofre/memória)      |
        |    +-- NodeDb (better-sqlite3, WAL)               |
        +----+--------+---------+---------+-----------------+
             |        |         |         |
             v        v         v         v
        packages/core: clientes HTTP, parsers, sync, queries, repositórios
             |        |         |         |
             v        v         v         v
          Moodle    GURI    Pergamum   APIs Google
        (opcional: proxy HTTP só para o Moodle)

   Na VPS, ao lado do app: systemd (faculdoug, backup, deploy timers),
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
- `test-support/keyring-guard.ts`: impede que testes toquem no chaveiro real.
- `docs/`: guia de configuração, designs aprovados (HTML de referência) e capturas de tela.
- `.github/workflows/checks.yml`: CI com lint, typecheck, testes, build e verificação de segredos.

Comandos principais (`package.json`): `pnpm dev`, `pnpm start`, `pnpm build`, `pnpm test`, `pnpm e2e`, `pnpm mock`, `pnpm smoke:live`, `pnpm smoke:google`, `pnpm service:install`.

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
- `reports.ts`: gera os relatórios 4 (histórico) e 5 (integralização). O servidor demora de 85 s a 95 s para gerar, por isso o GET usa timeout de 180 s. O redirect só é seguido dentro do caminho de visualização de relatórios e nunca entra em log.

### 4.4 Pergamum e RU

- `pergamum/client.ts`: cliente da biblioteca pública, com busca, exemplares e bibliografia de uma cadeira. Não usa credencial.
- `pergamum/library.ts`: converte registros em títulos de biblioteca e resume exemplares do campus Alegrete (`LIBRARY_CAMPUS`).
- `ru/menu-parser.ts`: `parseRuMenu` lê a tabela pública de cardápio do GURI (`run/publico/`) e devolve a semana do campus, com almoço e jantar. Sem login.

### 4.5 Google (`google/`)

- `oauth.ts`: PKCE S256, URL de autorização, troca de código, refresh, revogação e leitura do `id_token`. Define as funcionalidades e seus escopos: `agenda`, `email`, `chat` e `pessoas`.
- `client.ts`: `GoogleClient` com um `HttpClient` por serviço, cada um com seu throttle (Gmail 250 ms; Agenda, Chat, People e fotos 100 ms) e timeout de 30 s.
- `calendar.ts`, `gmail.ts`, `chat.ts`, `people.ts`: leitura de cada API e gravação no banco. Gmail e Chat também enviam mensagens.
- `classify.ts`: classifica e-mails por uma lista ordenada de regras. A primeira que casa vence.
- `mime.ts`: decodificação e montagem de mensagens MIME.
- `sync.ts`: `runGoogleSync` roda as funcionalidades concedidas na ordem agenda, e-mail, chat, pessoas e grava uma linha em `sync_runs` com `source = 'google'`.
- `errors.ts`: `GoogleAuthError`, `GoogleApiError`, `GoogleOAuthError`, `GoogleParseError`.

### 4.6 Sincronização (`sync/`)

- `engine.ts`: `runSync` executa Moodle e depois GURI. As fontes são independentes: a falha de uma não impede a outra, e cada uma grava a própria linha em `sync_runs`. Fonte pausada é pulada sem tentar login.
- `moodle-sync.ts`: sessão, cursos (upsert, nunca apagados), primeiro nome, prazos (substitui o retrato), notificações, conteúdo das cadeiras do termo atual, novidades desde a última sincronização (`core_course_get_updates_since`), leitura de até 30 tarefas por ciclo e lembretes de prazo (24 h e 72 h).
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

- `main.ts`: `startServer` confere se o front foi buildado, detecta outra instância pela rota de saúde, cria o contexto, abre o socket em `127.0.0.1` e liga os agendadores e o vigia. `close()` desliga tudo em ordem.
- `dev.ts`: modo `pnpm dev`, que libera a origem do Vite.
- `config.ts`: `loadConfig` lê o ambiente. Variável fora da regra faz o processo falhar na subida, sem imprimir o valor.
- `context.ts`: monta o `AppContext` e define `performSync` e `wipeData`.
- `service/`: instala o app como serviço do usuário no Windows (`windows.ts`) e no Linux (`linux.ts`), usado pelos comandos `pnpm service:*`.

Variáveis de ambiente relevantes:

| Variável | Efeito |
|---|---|
| `FACULDOUG_PORT` | porta local (padrão 4317) |
| `FACULDOUG_DATA_DIR` | pasta do banco e do cofre |
| `FACULDOUG_CREDENTIALS` | `keyring`, `memory` ou `file` |
| `FACULDOUG_CREDENTIALS_KEY_FILE` | chave do cofre em arquivo |
| `FACULDOUG_PUBLIC_ORIGIN` | origem `https://` publicada pelo `tailscale serve` |
| `MOODLE_PROXY_URL` | proxy HTTP usado só pelo Moodle |
| `MOODLE_BASE_URL`, `GURI_BASE_URL`, `PERGAMUM_BASE_URL`, `GOOGLE_BASE_URL` | trocam os destinos (mock e testes) |
| `FACULDOUG_GOOGLE_SYNC_INTERVAL_MS`, `FACULDOUG_RU_MENU_SYNC_INTERVAL_MS` | intervalos dos agendadores |
| `FACULDOUG_DEPLOY_STATE`, `FACULDOUG_BACKUP_DIR`, `FACULDOUG_SYSTEMD_UNIT` | ativam a seção "Servidor" |
| `FACULDOUG_SERVER_WATCH=off` | desliga o vigia (só o E2E usa) |

### 5.2 Aplicação Hono (`app.ts`)

Ordem dos middlewares: log de acesso, segurança, rotas, `404` JSON para `/api/*`, arquivos estáticos de `apps/web/dist` e, por fim, fallback de SPA para `index.html`. Erro não tratado vira `500` com `{ error: 'internal' }` e é logado só com nome e mensagem.

Rotas (`routes/`, todas sob `/api`):

| Arquivo | Rotas |
|---|---|
| `health.ts` | `GET /health` |
| `session.ts` | `GET`, `POST`, `DELETE /session`, `POST /session/logout` |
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
| `google.ts` | `/google/status`, `/google/client`, `/google/connect` (e `callback`, `cancel`), `/google/connection`, `/google/sync` |
| `mail.ts` | `/mail/messages`, leitura, anexos, marcar como lido, `/mail/send`, `/mail/rules` |
| `chat.ts` | `/chat/spaces`, mensagens de um espaço, envio, marcar como visto |
| `library.ts` | `/library/search`, `/library/titles/:id/copies`, `/library/bibliography` |
| `server.ts` | `GET /server/status` |

### 5.3 Segurança (`security.ts`)

O servidor escuta só em `127.0.0.1`. Mesmo assim, valida cada requisição:

- Host: precisa estar na lista fechada (`127.0.0.1:<porta>`, `localhost:<porta>` e o host de `FACULDOUG_PUBLIC_ORIGIN`, se houver). Protege contra DNS rebinding.
- Header `X-Faculdoug: 1`: obrigatório em toda rota `/api/*`.
- Origin: requisição que muda estado (`POST`, `PUT`, `PATCH`, `DELETE`) precisa de `Origin` na lista (a origem local, a pública e, em desenvolvimento, `http://localhost:5173`).
- Nenhum header CORS é emitido.
- Falha em qualquer checagem devolve `403 { error: 'forbidden' }`.
- O log é `pino` com redação de `password`, `senha`, cookies, `authorization` e campos de token e segredo do Google. O log de acesso grava só método, caminho e status.
- Nenhum corpo, HTML, URL de relatório ou URL de foto é logado.

### 5.4 Contexto e ciclo de vida (`context.ts`)

`AppContext` reúne config, logger, `SessionStore`, banco, clientes Moodle e GURI, estado de pausa de autenticação, `Scheduler` principal, `GoogleAccount`, agendador do RU, `LibraryService` e o vigia do servidor.

`DELETE /api/session` chama `wipeData`: trava os agendadores, encerra as sessões no Moodle e no GURI (quando há sessão salva), fecha o banco, apaga os arquivos do banco, apaga as sessões da Unipampa e as credenciais do Google (com revogação de melhor esforço), limpa cookies e caches, zera as pausas, reabre um banco novo e destrava. Um login com matrícula diferente da anterior dispara a mesma limpeza.

### 5.5 Agendador e sincronização (`scheduler.ts`)

`Scheduler` é genérico e serve a quatro usos (Unipampa, Google, RU, e o gate de `wipeData`):

- Primeira execução 5 s depois de iniciar, depois a cada `intervalMs` (padrão 30 min).
- Uma execução por vez. Pedido durante uma execução é descartado; o manual responde `already_running`.
- Sincronização manual tem intervalo mínimo (60 s por padrão) e responde `409` (`already_running`) ou `429` (`too_soon`).
- `lockAndWait` trava, aborta a execução em curso e espera. É contado, então quem trava solta só a própria trava.
- Sem credencial, o ciclo não faz nada.

`performSync` roda `runSync` do core com as sessões salvas. Depois do Moodle, reclassifica os e-mails guardados, sem rede. Quando há proxy e o Moodle falha por rede, registra um evento sem a URL do proxy.

Pausa de autenticação (`authProblem`):

- Códigos: `invalid_credentials`, `captcha_required` e `session_expired`, por fonte (`moodle`, `guri`).
- Ficam em `meta` (`auth_problem_moodle`, `auth_problem_guri`) e sobrevivem a reinício.
- Fonte pausada é pulada até um login novo aceito para ela.
- Login novo aceito para a fonte limpa a pausa dela.
- `login_unexpected` não pausa: conta como erro de rede.
- Cada execução grava `sync_runs` (fonte, início, fim, ok, `error_code`). Falha cria notificação `sync_error`.

### 5.6 Conta Google (`google/`)

- `account.ts`: `GoogleAccount` cuida do cliente OAuth do próprio aluno, da conexão, da sincronização, da desconexão e do status. Tem `Scheduler` próprio (padrão 5 min). Uma trava serializa conectar, adotar token, desconectar e apagar; um contador de geração descarta callbacks de uma conexão cancelada.
- `loopback.ts`: listener efêmero em `127.0.0.1`, porta aleatória, que recebe o redirect do OAuth. Só um `GET /` com `state` ou `error` consome o callback. Fecha após o uso ou em 5 min. Quando o navegador não alcança a porta (VPS), o aluno cola o endereço do callback e `POST /api/google/connect/callback` entrega o mesmo callback ao listener.
- `credentials.ts`: guarda `google-client` (id e segredo do cliente OAuth do aluno) e `google-token` (refresh token, escopos, e-mail, `sub`).
- O app não traz cliente OAuth próprio: o aluno cria o dele no Google Cloud (ver o guia).
- Escopos pedidos por funcionalidade: Agenda somente leitura; Gmail com `gmail.modify` (ler, marcar como lido e enviar); Chat com leitura de espaços e mensagens e criação de mensagens; Pessoas com participantes de espaços e diretório.
- Concessão parcial é aceita: só as funcionalidades com todos os escopos sincronizam.
- `invalid_grant` ou token revogado grava `meta.google_auth_problem = reconnect_required` e pausa o Google até nova conexão.
- Agenda: retrato de janela fixa, com substituição completa a cada ciclo.
- Gmail: retrato dos 200 ids mais novos da caixa de entrada e dos não lidos, com metadata só dos ids novos. O corpo completo é lido ao abrir a mensagem. Anexos são servidos como `application/octet-stream` com `nosniff` e `no-store`.
- Chat: espaços e mensagens dos espaços com atividade nova. Primeira vez, as 50 mais novas; depois incremental por `createTime`; até 500 por espaço. Uma notificação por conversa e por execução.
- Pessoas: participantes das DMs e dos grupos sem nome, e foto pela People API. A foto é baixada por um `HttpClient` sem `Authorization` e sem seguir redirect, e validada antes de guardar uma cópia local.

### 5.7 Biblioteca e RU

- `library.ts`: `LibraryService` envolve o `PergamumClient` com cache em memória (busca 10 min, exemplares 3 min, bibliografia de cadeira 6 h, até 300 entradas), compartilhamento de promessa em andamento e contador de geração para a limpeza segura em `wipeData`. Cliente HTTP com throttle de 300 ms.
- `ru-menu.ts`: o agendador do RU baixa `run/publico/` sem sessão a cada 6 h, lê só o campus Alegrete e substitui a semana em `ru_meals`. Nunca lança e nunca loga o HTML. O cardápio é público: não depende de login nem de pausa de autenticação.

### 5.8 Estado do servidor e avisos (`server-status.ts`)

Ativo só quando ao menos uma das variáveis `FACULDOUG_DEPLOY_STATE`, `FACULDOUG_BACKUP_DIR` ou `FACULDOUG_SYSTEMD_UNIT` está definida. Em instalação local, `GET /api/server/status` responde `enabled: false`.

`readServerStatus` lê, a cada chamada e sem cache:

- Deploy: `state.json` do auto-deploy (`ok`, `deploying`, `failed`, `unknown`).
- Backup: o arquivo `faculdoug-AAAA-MM-DD.db` mais novo da pasta de backup. Vale como atrasado depois de 26 h.
- Recursos: carga de CPU, memória e disco do banco.
- App: número de reinícios automáticos (`NRestarts` do `systemctl show`, sem shell).

O vigia (`createServerWatch`) roda em intervalo, sem sobreposição, e grava notificações `server_alert` com chave de deduplicação: falha de deploy, backup atrasado, disco com 90% ou mais (um aviso por dia) e reinício do app. As leituras são injetáveis, e nenhum caminho nem mensagem de erro do sistema chega ao cliente.

### 5.9 Proxy do Moodle (`moodle-proxy.ts`)

Com `MOODLE_PROXY_URL`, o cliente Moodle usa um `fetch` do pacote `undici` com `ProxyAgent`. Só o Moodle usa o proxy. O corpo `FormData` do upload é serializado antes, porque o `fetch` do undici não reconhece o `FormData` global do Node. GURI, Pergamum e Google saem direto.

### 5.10 Backup (`backup.ts`)

`runBackup` usa `VACUUM INTO` (retrato consistente com o app gravando em WAL), grava `faculdoug-AAAA-MM-DD.db` com modo 0600 num temporário e renomeia. Mantém os 7 mais recentes. Roda como script (`node --import tsx src/backup.ts`) e é chamado pelo timer de backup.

## 6. Sessões da Unipampa

- A senha da Unipampa existe só durante `POST /api/session` (`routes/session.ts`), numa variável local. O login entra no Moodle e no GURI em paralelo e é aceito quando o Moodle não recusa a senha e pelo menos uma fonte responde.
- `credentials.ts`: `SessionStore` guarda `UnipampaSessions` (`username`, os cookies do Moodle e do GURI no formato compacto de `HttpClient.exportCookies()` e `savedAt`) na entrada `unipampa-sessions`. Modo `keyring`: chaveiro do sistema (serviço `faculdoug`). Modo `file`: `<dataDir>/credentials/unipampa-sessions.enc`, com o cofre de `file-vault.ts` (AES-256-GCM, prefixo `v1:`, chave em `FACULDOUG_CREDENTIALS_KEY_FILE`). Modo `memory`: só no processo.
- `context.ts`: `restoreSessions` devolve os cookies aos clientes na inicialização; `persistSessions` regrava as sessões depois de cada sincronização não abortada.
- Não há login em segundo plano. Sessão recusada pelo servidor pausa a fonte com `session_expired` até um novo login aceito para ela; falha de transporte vira `network` e não pausa.
- `POST /api/session/logout` encerra as sessões nos dois sistemas e mantém os dados; `DELETE /api/session` apaga tudo.
- A senha guardada por versões antigas (`unipampa`) é apagada na inicialização (`removeLegacyPassword`).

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

Regras de acesso:

- Escrita que depende de rede busca tudo antes e só então abre a transação. Transação não faz I/O de rede.
- Sincronização grava o retrato dentro de uma transação.
- Notificações usam chave de deduplicação: repetir o evento não duplica o aviso.
- A senha nunca entra no banco.

## 8. Front (`apps/web`)

- `src/main.tsx`: `QueryClientProvider` (`staleTime` de 30 s, uma nova tentativa) e `RouterProvider`.
- `src/router.tsx`: rotas. Landing e login são carregados com `React.lazy`.
- `src/lib/api.ts`: único módulo que chama o servidor. Toda chamada leva `X-Faculdoug: 1`. Erros viram `ApiError` com status, código e, na entrega, o passo.
- `src/lib/queries.ts`: hooks do React Query (chaves, intervalos de atualização). A sincronização atualiza a cada 1 s enquanto roda e a cada 60 s fora disso. Notificações e estado do servidor atualizam a cada 60 s. O Chat tem intervalo próprio e só atualiza com a aba visível.
- `src/lib/*.ts`: lógica de apresentação testável sem DOM (formatação, e-mail, chat, horas, biblioteca, tema, URL, entrega).
- `src/components/ui` e `src/components/magicui`: componentes base. `src/components/app`: shell, banners, sino de notificações, pílula de sincronização, diálogo de entrega.
- `src/styles`: tokens de design e CSS portado dos designs aprovados. Os HTML de referência estão em `docs/designs`.

Rotas:

| Caminho | Página |
|---|---|
| `/`, `/sobre` | landing |
| `/login` | login |
| `/app` | início |
| `/app/cadeiras`, `/app/cadeiras/:id` | cadeiras e detalhe |
| `/app/grade` | grade curricular e histórico |
| `/app/calendario` | calendário (Moodle e Google) |
| `/app/caixa/email`, `/app/caixa/chat` | caixa de entrada |
| `/app/horas` | horas ACG/ACEE |
| `/app/anotacoes` | anotações |
| `/app/biblioteca` | biblioteca e cardápio |
| `/app/notificacoes` | notificações |
| `/app/configuracoes` | configurações, Conta Google e Servidor |

`RequireSession` protege `/app` e `RootGate` decide entre landing e app. Os arquivos de página ficam em `src/routes/app`, `src/routes/landing` e `src/routes/login`. As seções de configuração da conta Google e do servidor ficam em `src/components/app/settings`.

O build (`vite build`) gera `apps/web/dist`, servido pelo próprio servidor Hono. Em desenvolvimento, o Vite roda em `:5173` e faz proxy de `/api` para `127.0.0.1:4317`. `apps/web/scripts/check-chunks.mjs` garante que nenhum chunk de `/app/*` alcança a landing nem `gsap`, `lenis` ou `@paper-design`.

## 9. Testes

- Unidade e integração: Vitest (`vitest.config.ts`), com cobertura mínima de 85% de linhas e 80% de ramos sobre `packages/core`. O fuso de teste é UTC.
- `test-support/keyring-guard.ts` falha o teste que tentar usar o chaveiro real.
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
- Segredos e valores da rede ficam em `/etc/faculdoug/env`, fora do repositório. A chave do cofre fica em `/etc/faculdoug/credentials.key` e chega ao app por `LoadCredential`.

Unidades systemd:

| Unidade | Função |
|---|---|
| `faculdoug.service` | o app, como usuário sem privilégios, com `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp` e `MemoryMax`. Reinicia em falha |
| `faculdoug-backup.service` e `.timer` | backup diário às 04:00 UTC, com `Persistent=true` |
| `faculdoug-deploy.service` e `.timer` | atualização automática, 5 min depois do boot e 5 min depois do fim de cada rodada |

Atualização automática (`deploy/vps/auto-deploy.ts`):

- Roda com `node` puro (type stripping do Node 24): só sintaxe apagável de TypeScript e só imports de `node:*`. O arquivo é lido inteiro antes de executar, então uma versão nova vale no ciclo seguinte.
- Um ciclo: lê `state.json`; se há uma implantação interrompida, volta ao commit anterior; faz `git fetch` da `main`; sai se não há novidade; não repete um commit que já falhou; recusa árvore suja ou histórico que não avança.
- Portão de CI: consulta os check-runs do commit na API do GitHub. Vermelho: não implanta. Pendente, ou sem o job `checks` concluído: espera o próximo ciclo. API indisponível: tenta de novo depois.
- Implantação: grava `inProgress`, depois `git merge --ff-only`, `pnpm install --frozen-lockfile`, `pnpm build`, `systemctl restart faculdoug` e sonda de saúde (`/api/health` com `ok: true`, a cada 3 s, por até 90 s).
- Rollback: se qualquer passo falhar, `git reset --hard` para o commit anterior e repete install, build, restart e saúde. O commit que falhou e o passo vão para `state.json`, e o ciclo sai com erro.
- `state.json` só tem hashes, nome de passo e datas, e é legível pelo app, que o mostra na seção "Servidor" e usa para o aviso de falha.
- `deploy/vps/update.sh` é a atualização manual equivalente, sem CI nem rollback.

## 11. Sistemas externos e regras de boa conduta

| Sistema | Acesso | Regra |
|---|---|---|
| Moodle | sessão web e `/lib/ajax/service.php` | throttle de 400 ms, sequencial, sem escrita exceto a entrega de trabalho pedida pelo aluno |
| GURI | HTML em ISO-8859-1, login por POST | throttle de 400 ms, timeout de 45 s, 180 s nos relatórios, sessão reaproveitada (dura cerca de 4 h) |
| GURI público | `run/publico/` sem login | uma consulta a cada 6 h, timeout de 10 s |
| Pergamum | consulta pública | throttle de 300 ms, cache em memória, timeout de 15 s |
| Google | APIs oficiais com OAuth do próprio aluno | throttle por serviço, timeout de 30 s, só as funcionalidades concedidas |
| GitHub | API de check-runs, só no auto-deploy | uma consulta por ciclo e só quando há commit novo |

Regras gerais:

- Sincronização do Moodle e do GURI a cada 30 min. Manual no máximo uma vez por minuto.
- Requisições sequenciais por host, com pausa mínima entre elas.
- Credencial recusada pausa a fonte; o app não insiste.
- O Google sincroniza a cada 5 min, e o RU a cada 6 h.
- O `User-Agent` é identificável (`userAgent()` em `config.ts`).
- Os dados ficam só na máquina do aluno. O app não envia dados para terceiros além dos sistemas citados acima.

A arquitetura multiusuário substituirá as seções 5.4, 6 e 10 quando a change correspondente for concluída.
