# Design — faculdoug

Este documento é **prescritivo**. O executor implementa exatamente o que está aqui. Toda decisão de produto, arquitetura, contrato, esquema, visual e fluxo já foi tomada. A seção 14 lista o pouco que o executor pode decidir sozinho e o que deve fazer quando algo escrito aqui não funcionar na prática (`PARKED`).

---

## 1. Context

- Repositório vazio em `C:\faculdoug`, com OpenSpec inicializado. Toolchain local verificada: Node `v24.19.0`, pnpm `10.28.0`, git `2.51.2`.
- Sondagem real, só de leitura, de 2026-11-26 (detalhes em `proposal.md` → Evidence):
  - **Moodle** (`https://moodle.unipampa.edu.br/moodle`, tema Boost, idioma pt_br): login por formulário web com `logintoken`, cookie `MoodleSession` e `sesskey` no HTML. A API AJAX `/lib/ajax/service.php` funciona para as funções listadas em §6.3. O serviço mobile está desligado.
  - **GURI** (`https://guri.unipampa.edu.br/`): PHP antigo, HTML renderizado no servidor, ISO-8859-1. Login por POST AJAX, sessão `PHPSESSID` de 4 h.
- Uso: o aluno clona o repositório e roda na própria máquina, Windows ou Linux. Não existe servidor hospedado.

## 2. Goals / Non-Goals

**Goals:**
- uma tela inicial que responde "o que vence primeiro?";
- cadeiras do semestre atual separadas das anteriores;
- frequência por cadeira;
- notificações internas;
- mural de anotações;
- entrega de arquivo pelo app;
- landing animada;
- lembretes no WhatsApp;
- app Android;
- visual de alto nível nos dois temas.

**Non-Goals:** ver `proposal.md`.

## 3. Estrutura do repositório (exata)

```
faculdoug/
├─ .claude/PROJECT-PROFILE.md
├─ openspec/…                         # esta spec
├─ docs/
│  ├─ phase-reports/fase-<n>.md       # relatório do executor ao fim de cada fase
│  └─ phase-reports/fase-<n>/*.png    # screenshots gerados pelo E2E
├─ packages/
│  ├─ core/                           # TS puro, portátil (Node, navegador, Capacitor)
│  │  ├─ src/http/                    # HttpClient, fetch-client, throttle
│  │  ├─ src/moodle/                  # client.ts, parsers/*.ts, types.ts
│  │  ├─ src/guri/                    # client.ts, parsers/*.ts, types.ts
│  │  ├─ src/domain/                  # semester.ts, text.ts, time.ts, linking.ts, attendance.ts, notification-rules.ts
│  │  ├─ src/db/                      # adapter.ts, migrations.ts, repositories/*.ts
│  │  ├─ src/sync/                    # engine.ts, moodle-sync.ts, guri-sync.ts
│  │  ├─ src/queries/                 # dashboard.ts, courses.ts, calendar.ts, notifications.ts, hours.ts, notes.ts, links.ts
│  │  ├─ src/api-types.ts             # DTOs compartilhados com o front
│  │  └─ src/index.ts
│  └─ mock-unipampa/                  # servidor Hono que imita Moodle e GURI, com fixtures fictícias
│     ├─ src/server.ts
│     ├─ src/scenarios.ts
│     └─ fixtures/{moodle,guri}/…
├─ apps/
│  ├─ server/                         # HTTP local + agendador + chaveiro + autostart (+ WhatsApp na Fase 6)
│  │  ├─ src/main.ts
│  │  ├─ src/config.ts
│  │  ├─ src/security.ts
│  │  ├─ src/credentials.ts
│  │  ├─ src/db-node.ts               # adaptador better-sqlite3 → DbAdapter
│  │  ├─ src/scheduler.ts
│  │  ├─ src/routes/*.ts
│  │  ├─ src/service/{windows,linux}.ts
│  │  ├─ src/whatsapp/*.ts            # Fase 6
│  │  └─ scripts/{smoke-live,service}.ts
│  ├─ web/                            # Vite + React
│  │  ├─ index.html
│  │  ├─ src/main.tsx
│  │  ├─ src/router.tsx
│  │  ├─ src/lib/api.ts               # ÚNICO ponto de acesso a dados (troca para api.mobile.ts na Fase 6)
│  │  ├─ src/styles/{tokens.ts,tokens.css,globals.css}
│  │  ├─ src/components/ui/           # shadcn/ui (gerado pelo CLI)
│  │  ├─ src/components/magicui/      # Magic UI (gerado pelo CLI)
│  │  ├─ src/components/app/          # componentes próprios
│  │  ├─ src/routes/{login,app,landing}/…
│  │  └─ e2e/*.spec.ts               # E2E via agent-browser no WSL (§10.1), rodado por vitest.e2e.config.ts
│  └─ mobile/                         # Fase 6: Capacitor Android
├─ package.json  pnpm-workspace.yaml  tsconfig.base.json  eslint.config.js  .prettierrc  .gitignore  .secretlintrc.json  README.md  LICENSE
```

## 4. Toolchain e dependências (lista fechada)

Use pnpm. Instale com `pnpm add`, fixando o **major** indicado (`^`), exceto onde o texto diz para fixar a versão exata. Nenhuma dependência fora desta lista sem nova aprovação. Exceção: as dependências que o CLI do shadcn ou o registro do Magic UI adicionam sozinhos para os componentes listados aqui (por exemplo `radix-ui` ou `@radix-ui/*`, `tw-animate-css`, `@radix-ui/react-icons`) são permitidas e ficam registradas no relatório da fase. **`next-themes` não entra:** o `sonner.tsx` gerado é editado para ler o tema do módulo próprio (§8.3), e `next-themes` sai do `package.json`.

**Raiz (dev):**
- `typescript@~5.9`, `@types/node@^24`, `tsx@^4`;
- `eslint@^9`, `typescript-eslint@^8`, `eslint-plugin-react-hooks@^5`, `prettier@^3`;
- `vitest@^3`, `@vitest/coverage-v8@^3`;
- `axe-core@^4` (servido pelo mock em `/__axe.js` para a auditoria de acessibilidade no E2E). **Playwright é proibido** no repositório, inclusive `@playwright/test` e `@axe-core/playwright`;
- `secretlint@^9`, `@secretlint/secretlint-rule-preset-recommend@^9`;
- `concurrently@^9`.

**packages/core:** `tough-cookie@^5`, `cheerio@^1`, `date-fns@^4`, `@date-fns/tz@^1`. Nada de API exclusiva do Node: `TextDecoder`, `fetch`, `crypto.subtle` e `URL` são globais nos três ambientes.

**packages/mock-unipampa:** `hono@^4`, `@hono/node-server@^1`.

**apps/server:** `hono@^4`, `@hono/node-server@^1`, `better-sqlite3@^12`, `@types/better-sqlite3`, `@napi-rs/keyring@^1`, `env-paths@^3`, `zod@^4`, `pino@^9`. Na Fase 6 entram também `baileys`, com a **versão exata** (sem `^`) da tag `latest` do npm no momento da instalação fixada no `package.json` e registrada no relatório, `qrcode@^1` e, como dev, `@types/qrcode@^1` (o `qrcode` não publica tipos próprios).

**apps/web:**
- base: `react@^19`, `react-dom@^19`, `react-router@^7`, `@tanstack/react-query@^5`;
- estilo: `tailwindcss@^4`, `@tailwindcss/vite@^4`, `vite@^7`, `@vitejs/plugin-react@^5`;
- animação: `motion@^12`, `gsap@^3.13`, `@gsap/react@^2`, `lenis@^1`;
- shader: `@paper-design/shaders-react`, com a **versão exata** resolvida na instalação fixada no `package.json`;
- utilitários: `@dnd-kit/core@^6`, `@dnd-kit/utilities@^3`, `date-fns@^4`, `@date-fns/tz@^1`, `lucide-react`, `sonner@^2`, `clsx`, `tailwind-merge`, `class-variance-authority`;
- fontes: `@fontsource-variable/geist`, `@fontsource/instrument-serif`; a partir da Fase 5 (§13.4), também `@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono`, `@fontsource-variable/plus-jakarta-sans` e `@fontsource-variable/syne`, as fontes da landing do aprovador.
- tipos (dev): `@types/react@^19`, `@types/react-dom@^19` (o React 19 não publica tipos próprios).

**Execução e build (sem bundler de servidor):**
- Os pacotes do workspace se chamam `@faculdoug/core`, `@faculdoug/mock-unipampa`, `@faculdoug/server`, `@faculdoug/web` e, na Fase 6, `@faculdoug/mobile`. Todos com `"type": "module"`.
- `packages/core/package.json` tem `"exports": { ".": "./src/index.ts" }`. O código é consumido como TypeScript fonte, sem passo de build: o Vite resolve o core para o web, e o `tsx` resolve para o servidor e o mock. Os imports internos não têm extensão (`moduleResolution: "Bundler"`).
- O servidor **roda com tsx também em produção**: `node --import tsx src/main.ts`, com `apps/server` como diretório de trabalho. Para isso, `tsx@^4` é dependência de **`apps/server`**, e não só da raiz. O mock roda do mesmo jeito.
- `pnpm build` equivale a `pnpm --filter @faculdoug/web build`, que gera só o front em `apps/web/dist`. A verificação de tipos de todos os pacotes fica em `pnpm typecheck` (`tsc --noEmit`).
- O servidor serve `FACULDOUG_WEB_DIST` (padrão `apps/web/dist`). Se a pasta não existir, `pnpm start` imprime "Rode `pnpm build` primeiro." e sai com código 1.

**Componentes copiados (licença MIT; manter o cabeçalho de licença quando o CLI incluir):**
- shadcn/ui, via `pnpm dlx shadcn@latest add` (a versão do CLI usada fica registrada no relatório da fase): `button card input label dialog alert-dialog dropdown-menu tabs badge tooltip separator scroll-area sheet skeleton sonner switch select progress popover avatar sidebar`.
- Magic UI, via `pnpm dlx shadcn@latest add "https://magicui.design/r/<nome>.json"`: `animated-beam bento-grid iphone safari number-ticker`. Se um nome não existir no registro, use o nome equivalente listado no índice do registro Magic UI (exemplo: `iphone-15-pro`) e registre no relatório.

**apps/mobile (Fase 6):**
- Capacitor 7: `@capacitor/core@^7`, `@capacitor/cli@^7`, `@capacitor/android@^7`, `@capacitor/app@^7`, `@capacitor/local-notifications@^7`;
- `@capacitor-community/sqlite` e `@aparajita/capacitor-secure-storage`, no major compatível com Capacitor 7.

**Proibido no repositório:** código de Aceternity UI, Profitize e shadergradient.

**React Bits (MIT + Commons Clause, verificado em 2026-11-27):** a licença permite usar, modificar e distribuir o código como parte de um app e proíbe vender, sublicenciar ou redistribuir os componentes isolados. Código derivado dele SHALL ficar dentro do app (nunca num pacote ou pasta só de componentes), o arquivo começa com o comentário `Derivado de React Bits (https://github.com/DavidHDev/react-bits), Copyright (c) 2026 David Haz, MIT + Commons Clause; ver LICENSE-react-bits.md`, e o texto integral da licença fica em `apps/web/src/components/app/LICENSE-react-bits.md` e em `docs/designs/LICENSE-react-bits.md`.

## 5. Arquitetura e fluxos

```
navegador (http://127.0.0.1:4317)
  └─ apps/web  ──fetch /api/*──►  apps/server (Hono, 127.0.0.1:4317)
                                   ├─ security middleware (Host/Origin/header)
                                   ├─ routes → core/queries/*  (leitura)
                                   ├─ scheduler → core/sync/engine (30 min)
                                   ├─ credentials (chaveiro do SO)
                                   └─ DbAdapter(better-sqlite3) → <dataDir>/faculdoug.db
core/sync ──HttpClient──► Moodle real | GURI real   (ou mock-unipampa em teste)
```

- Em produção, o servidor serve `apps/web/dist` na mesma origem, com fallback de SPA para `index.html` em toda rota fora de `/api`.
- Em desenvolvimento, Vite roda em `:5173` com `server.proxy['/api'] = { target: 'http://127.0.0.1:4317', changeOrigin: true }` (o `changeOrigin` reescreve o Host, para passar no middleware de §7.2).
- **Portabilidade (exigência da Fase 6):** toda lógica de sincronização, regra, consulta e SQL vive em `packages/core`. O servidor só fornece HTTP, agendamento, chaveiro e o adaptador SQLite do Node. Na Fase 6, o app Android reaproveita o mesmo core com outro `HttpClient`, outro `DbAdapter` e outro armazenamento de credencial.

## 6. Core

### 6.1 HttpClient

```ts
export interface HttpRequest { method: 'GET' | 'POST'; url: string; headers?: Record<string, string>; body?: string | URLSearchParams | FormData; timeoutMs?: number; }
export interface HttpResponse { status: number; url: string; headers: Record<string, string>; bytes: Uint8Array; text(encoding?: 'utf-8' | 'iso-8859-1'): string; }
export interface HttpClient { send(req: HttpRequest): Promise<HttpResponse>; clearCookies(): Promise<void>; }
```

Contrato: o cliente **segue redirects** (no máximo 10) e **gerencia cookies**; o `url` da resposta é o final.

`createFetchHttpClient({ userAgent, timeoutMs = 20000 })`:
- usa `fetch` com `redirect: 'manual'`, mais um laço próprio de redirects;
- usa um `tough-cookie` `CookieJar` em memória, aplicando cada `set-cookie` de cada salto via `headers.getSetCookie()`;
- após um 303, ou um 301/302 em resposta a POST, troca para GET sem corpo;
- timeout por requisição: `req.timeoutMs ?? timeoutMs` (via `AbortSignal.timeout`). Os valores prescritos são:
  - Moodle: 20 s, o padrão;
  - GURI: 45 s, porque o `GuriClient` cria o seu cliente com `timeoutMs: 45000`;
  - upload (`repository_ajax.php`) e `savesubmission` da Fase 4: `timeoutMs: 300000` em cada requisição;
- User-Agent: `faculdoug/<versão> (+aplicação local de aluno)`.

`withThrottle(client, { minIntervalMs: 400 })`:
- serializa as requisições por host;
- garante ao menos 400 ms entre o fim de uma requisição e o início da próxima no mesmo host.

Retentativa: 1 vez, só em erro de rede ou timeout e **só para GET**. POST nunca é repetido automaticamente, e isso inclui login, upload e salvar.

### 6.2 Texto e semestre (`domain/text.ts`, `domain/semester.ts`)

**`normalizeName(s)`:**
- remove o prefixo de código `/^\s*[A-Z]{0,3}\d{3,}\s*-\s*/i`;
- aplica NFD e remove diacríticos;
- converte para maiúsculas;
- troca não alfanuméricos por espaço e colapsa espaços;
- faz trim.

**`displayCourseName(shortname, fullname)`:**
- usa o `fullname` se não estiver vazio, senão o `shortname`;
- remove o prefixo de código;
- converte para Title Case em pt-BR, mantendo em minúsculas as palavras `de da do das dos e em a o ao aos na no nas nos para com`, exceto na primeira palavra;
- mantém em maiúsculas os numerais romanos `I II III IV V VI VII VIII IX X`.

**`Term`:** `{ year: number; period: 1 | 2 | 3 }`, onde 3 é o período especial de inverno. O rótulo é `"2º semestre de 2026"` (1 e 2) ou `"Inverno de 2026"` (3).

**`termFromMoodle(course)`:** testa as regras em ordem e para na primeira que casar.
1. `coursecategory` casa `/^\s*(\d)\.\s*SEMESTRE\s*-\s*(\d{4})\s*$/i`, com o dígito 1 ou 2. Qualquer outro dígito resulta em `null`.
2. `shortname` casa `/(\d{4})\s*[.\/]\s*([12])\b/`, como em "RP VI 2026.2" ou "Algoritmos ES - 2024/1".
3. Nenhuma casou: `null`.

**`termFromDate(d)`** (fuso America/Sao_Paulo): de janeiro a julho, `{ano, 1}`; de agosto a dezembro, `{ano, 2}`.

**Termo atual:**
- `meta.current_term`, quando `meta.current_term_source = 'guri'` (a partir da Fase 2);
- senão, `termFromDate(agora)`.

Uma cadeira do Moodle é "atual" quando o termo dela é igual ao termo atual. Cadeira com termo `null` aparece em **Anteriores**, no grupo "Sem semestre".

### 6.3 MoodleClient (`moodle/client.ts`)

Recebe a base URL padrão `https://moodle.unipampa.edu.br/moodle`, configurável.

**`login(username, password)`:**
1. GET `/login/index.php` e extrai `name="logintoken" value="…"`.
2. POST `/login/index.php`, form-urlencoded: `username`, `password`, `logintoken`, `anchor=`.
3. No HTML final, extrai `"sesskey":"([^"]+)"` e o id do usuário de `"userId":(\d+)` (de `M.cfg`, verificado), com `data-userid="(\d+)"` como alternativa.
4. Sem `sesskey`, distingue o erro:
   - página final em `/login/index.php` com `id="loginerrormessage"` ou `alert-danger`: `AuthError('invalid_credentials')`;
   - qualquer outro caso: `AuthError('login_unexpected')`. Esse erro **não** pausa a fonte e não é um `AuthCode`:
     - na sincronização, entra em `sync_runs` com `error_code='login_unexpected'`, no máximo uma tentativa por ciclo, e é tratado como erro de rede;
     - em `POST /api/session`, vira 502 `{error:'moodle_unexpected'}`, com a mensagem de interface "O Moodle respondeu de um jeito inesperado. Tente de novo em alguns minutos."
5. Guarda `{ sesskey, userId }` em memória.

**`ajax(methodname, args)`:**
- POST `/lib/ajax/service.php?sesskey=<s>&info=<methodname>` com corpo JSON `[{"index":0,"methodname":…,"args":…}]` e `content-type: application/json`.
- Resposta `[0].error === true`:
  - `exception.errorcode` em `servicerequireslogin`, `invalidsesskey` ou `requireloginerror`: `SessionExpired`;
  - qualquer outro errorcode: `MoodleAjaxError(errorcode)`.
- Resposta que não é JSON: `SessionExpired`.

**`withSession(fn)`:** em `SessionExpired`, faz `login` uma única vez com a credencial em memória e repete `fn` uma vez.

**Funções AJAX usadas (todas verificadas em 26/11/2026):**

| Uso | methodname | args |
|---|---|---|
| Cursos | `core_course_get_enrolled_courses_by_timeline_classification` | `{classification:'all', limit:0, offset:0, sort:'fullname'}` |
| Prazos | `core_calendar_get_action_events_by_timesort` | `{timesortfrom: now-7*86400, limitnum: 50}` |
| Notificações | `message_popup_get_popup_notifications` | `{useridto: userId, limit: 50, offset: 0}` |
| Conteúdo | `core_courseformat_get_state` | `{courseid}` → `data` é **string JSON** com `{course, section[], cm[]}` |
| Novidades | `core_course_get_updates_since` | `{courseid, since}` |

**Páginas HTML:**
- `/user/profile.php`: nome completo para a saudação.
  - lido do primeiro `h1` dentro de `#page-header`; senão de `.page-header-headings h1`; senão de `.usertext`;
  - `firstName` = primeira palavra, com a primeira letra maiúscula e o resto minúsculo;
  - nada encontrado: `null`, e a saudação vira "Olá!".
- `/mod/assign/view.php?id=<cmid>`: status da tarefa e feedback (§6.5).
- `/mod/assign/view.php?id=<cmid>&action=editsubmission`: formulário de entrega (Fase 4, §12).

### 6.4 Parsers Moodle (`moodle/parsers/*.ts`)

Funções puras: entrada é string ou JSON, saída é um tipo.

**`parseCourses(json)`** retorna `{id, shortname, fullname, category, viewUrl, startdate, enddate}[]`, com `category` vindo de `coursecategory`.

**`parseActionEvents(json)`:** para cada evento, retorna:
- `eventId`, `courseId` (de `course.id`), `instance`, `name` (de `activityname` quando presente e não vazio; senão de `name` sem o sufixo final ` está marcado(a) para esta data`, quando houver. No Moodle real, `name` vem com esse sufixo);
- `modname` (de `modulename`), `eventType`, `dueAt` (de `timesort`), `overdue`;
- `actionName`, `actionable`, `url`;
- `cmid`: o parâmetro `id` de `url`, quando o caminho é `/mod/<x>/view.php`; senão `null`.

**`parseCourseState(str)`:** `JSON.parse`, depois:
- `sections` = `section[]` mapeado para `{id, number, title}`;
- `activities` = `cm[]` mapeado para `{cmid: id, name, modname: module, url, sectionId: sectionid, visible: uservisible}`;
- ficam fora as atividades com `module === 'label'`.

**`parseNotifications(json)`:** retorna `{id, subject, text: smallmessage em texto puro (máx. 200 caracteres), url: contexturl, component, eventType: eventtype, timeCreated: timecreated, read}`.

**`parseUpdatesSince(json)`:** retorna `Map<cmid, string[]>` com os nomes das atualizações.

### 6.5 Status de tarefa (`moodle/parsers/assign-view.ts`)

Lê `/mod/assign/view.php?id=<cmid>` com cheerio:
- **Linhas de status:** `.submissionstatustable tr`. Para cada linha, o rótulo é o texto do `th` (ou do primeiro `td`) normalizado com `normalizeName` aplicado ao rótulo.
- **Feedback:** a seção `.feedback tr`, quando existir.
- **Datas da atividade:** no Moodle real, a data de entrega não está na tabela de status. Ela fica em `[data-region="activity-dates"] > div`, onde cada `div` contém um `strong` com o rótulo (por exemplo `<strong>Vencimento:</strong>`) seguido do texto da data. Se `dueText` ficar `null` depois da tabela, o parser procura o primeiro desses `div` cujo `normalizeName(texto do strong)` seja **igual** a `VENCIMENTO` ou `DUE`. Então usa o texto do `div` sem o texto do `strong`, com espaços colapsados e trim, sem `normalizeName`, para preservar o texto da data (vazio vira `null`). Se achar texto, inclui `dueText` em `matchedLabels` uma vez só.

Mapeamento por prefixo do rótulo normalizado:

| Campo | Prefixos aceitos |
|---|---|
| `submissionStatus` | `STATUS DE ENVIO`, `STATUS DO ENVIO`, `SUBMISSION STATUS` |
| `gradingStatus` | `STATUS DA AVALIACAO`, `STATUS DE AVALIACAO`, `GRADING STATUS` |
| `dueText` | `DATA DE ENTREGA`, `DUE DATE` |
| `timeRemainingText` | `TEMPO RESTANTE`, `TIME REMAINING` |
| `files` | `ENVIOS DE ARQUIVO`, `ENVIO DE ARQUIVOS`, `FILE SUBMISSIONS` → textos dos `a` dentro do `td` |
| `grade` | `NOTA`, `GRADE` (só na seção feedback) |
| `feedbackText` | `COMENTARIOS DE FEEDBACK`, `COMENTARIOS`, `FEEDBACK COMMENTS` (só na seção feedback) |

Campos derivados:
- `submitted` = `submissionStatus` normalizado contém `ENVIADO PARA AVALIACAO` ou `SUBMITTED FOR GRADING`;
- `feedbackHash` = SHA-256 (via `crypto.subtle`) de `grade + '\n' + feedbackText`, ou `null` quando os dois estão vazios.

A função também retorna `matchedLabels: string[]` (as chaves de campo que casaram), usada pelo smoke para provar o parser sem expor valores.

### 6.6 GuriClient (`guri/client.ts`)

Recebe a base URL padrão `https://guri.unipampa.edu.br/`. Toda resposta é decodificada com `text('iso-8859-1')`.

**`login(username, password)`:**
1. GET `/`, para obter o `PHPSESSID`.
2. POST `/ptl/sistema/login`, form-urlencoded `login`, `senha`, `captcha=`, com o header `X-Requested-With: XMLHttpRequest`.
3. Se o corpo, depois do trim, começa com `Location:`, faz GET na URL que segue `Location:`. Isso é sucesso.
4. Senão:
   - corpo contém `captcha` (sem diferenciar maiúsculas): `AuthError('captcha_required')`;
   - qualquer outro caso: `AuthError('invalid_credentials')`.

**Sessão expirada:** vale qualquer uma destas condições:
- a URL final contém `/ptl/sistema/mensagemNaoLogado` (verificado: é para lá que uma página `/pta/*` redireciona quando não há sessão);
- o HTML contém um input com `name='senha'` ou `name="senha"`.

**Nunca** use o `<title>` para isso, porque o painel e a página de não logado também se chamam "GURI - Login". A resposta é re-login uma vez e repetir a chamada uma vez.

**Reuso de sessão:** o cookie `PHPSESSID` fica em memória entre sincronizações, e o login só acontece quando a sessão expira. A sessão dura 4 h, então não há login novo a cada 30 minutos.

**Timeout:** o GURI respondeu lento na sondagem, com requisições passando de 25 s. O cliente GURI usa timeout de **45 s** por requisição; os demais timeouts estão em §6.1.

**Páginas:**
- `/pta/painel/meusHorarios/`: termo atual;
- `/pta/diario/`: lista de turmas de todos os semestres;
- `/pta/diario/visualizar/<planoId>`: frequência da turma;
- `/pta/aproveitamento`: horas ACG/ACEE.

### 6.7 Parsers GURI (`guri/parsers/*.ts`)

A marcação de referência está no Apêndice A.

**`parseCurrentTerm(html)`:**
- `year` = `select#cmbAno option[selected]` → `value`;
- `period` = `select#cmbSemestre option[selected]` → `value`, mapeado assim: `101` vira 1, `102` vira 2, `104` vira 3, e qualquer outro valor vira `null`, o que faz a função retornar `null`.

**`parseDiaryList(html)`:** para cada `tr[id^="linha_"]`, os `td` dão:
- `planoId`;
- `componente`, que se divide no **primeiro** `-` em `code` (antes) e `name` (depois, com trim);
- `semestre`: "1. Semestre" vira 1, "2. Semestre" vira 2, texto com "Inverno" vira 3, e o resto vira 0;
- `chTotal`, `ano`.

Linhas com período 0 entram no histórico com `term = null` (grupo "Sem semestre" em Anteriores) e nunca contam como atuais. No banco, `term_period` grava 0.

**`parseDiary(html)`:**
- `aulasLancadas` = `/Aulas lançadas:\s*(\d+)/` sobre o texto da página.
- `presencasMaisJustificadas` = `/Presenças \+ Aulas recuperadas\/Faltas Justificadas:\s*(\d+)/`.
- `chTotal` = o 5º número da primeira linha de dados da tabela de carga horária, a que tem cabeçalho `Teórica | Prática | Semipresencial | Outros | Total`.
- `records`: cada `tr` cujo primeiro `td` casa `^\d{2}\/\d{2}\/\d{4}$` e que contém `img[alt]`. Os campos são:
  - `date` (ISO `yyyy-mm-dd`), `modalidade`, `tipo`, `conteudo`;
  - `status` pelo `alt` exato: `Presença` vira `presente`, `Falta Justificada` vira `justificada`, `Falta` vira `falta`;
  - outro `alt`: a linha é ignorada e `unknownAltCount` aumenta.
  - `seq` = índice da linha a partir de 0.
- Contagens: `presencas`, `justificadas` e `faltas` vêm dos registros. Se não houver registro nenhum (estrutura não encontrada), `faltas = max(0, aulasLancadas - presencasMaisJustificadas)` e `presencas` e `justificadas` ficam `null`.
- Consistência: a única checagem é `records.length` igual a `aulasLancadas`. Se divergir, a função retorna `warnings: ['count_mismatch']` e o resumo usa só o cabeçalho: a frequência é `presencasMaisJustificadas / aulasLancadas`, e `faltas = max(0, aulasLancadas - presencasMaisJustificadas)`. `presencas` e `justificadas` continuam vindo dos registros, só para a tabela. A soma `presencas + justificadas` pode diferir de `presencasMaisJustificadas`, porque aulas recuperadas entram no cabeçalho; isso não gera warning.
- **Verificado:** `presencasMaisJustificadas` pode **passar** de `aulasLancadas`. Num diário real havia 66 lançadas para 67 presenças + justificadas, provavelmente por aulas recuperadas. O parser aceita isso sem erro.
- **INFERRED:** a linha com `alt="Falta Justificada"` não apareceu em nenhum diário da amostra. O valor do `alt` vem da legenda da própria página, que usa a mesma imagem.

**`parseHours(html)`:**
- `groups`: tabela cujo cabeçalho contém `Grupo`. As colunas são `grupo`, `chSolicitada` (`"60h"` vira 60), `chAprovada` e `periodo`.
- `requests`: tabela cujo cabeçalho contém `Código`. As colunas são `codigo`, `titulo`, `cargaSolicitada`, `status` e `cargaAprovada` (vazio vira `null`).

### 6.8 Frequência (`domain/attendance.ts`)

- `frequencia = min(100, presencasMaisJustificadas / aulasLancadas × 100)`, com 1 casa decimal, usando os números do cabeçalho do diário. Quando `aulasLancadas = 0`, a frequência é `null`.
- `status`, a partir da frequência:
  - `ok`: ≥ 85, ou frequência `null`;
  - `atencao`: ≥ 75 e < 85;
  - `risco`: < 75.
- Rótulo na interface: "Frequência até agora". **Não** se projeta limite de faltas (non-goal).

### 6.9 Vínculo GURI↔Moodle (`domain/linking.ts`)

Só vale para cadeiras do termo atual.

1. Vínculo `manual` existente (inclusive `none`) é preservado.
2. Para cada turma do GURI no termo atual sem vínculo, procura, **entre as cadeiras do Moodle do termo atual que ainda não têm nenhuma linha em `course_links`** (vínculo `auto`, `manual` ou `none`), as cadeiras cujo `normalizeName(shortname)` ou `normalizeName(fullname)` seja **igual** a `normalizeName(guri.name)`.
   - Exatamente uma encontrada: cria vínculo `auto`.
   - Zero ou mais de uma: a turma fica sem vínculo, e a tela Configurações → Vínculos permite escolher a cadeira manualmente.
   - Duas turmas do GURI que casariam com a mesma cadeira do Moodle (por exemplo, teoria e prática com o mesmo nome) ficam **ambas** sem vínculo automático.
3. Turma do GURI sem cadeira no Moodle aparece em Cadeiras com o selo "Sem Moodle". Cadeira do Moodle sem turma no GURI aparece sem frequência.

### 6.10 Banco (`db/adapter.ts`, `db/migrations.ts`)

```ts
export interface DbAdapter {
  all<T>(sql: string, params?: unknown[]): Promise<T[]>;
  get<T>(sql: string, params?: unknown[]): Promise<T | undefined>;
  run(sql: string, params?: unknown[]): Promise<{ changes: number; lastInsertRowid: number }>;
  transaction<T>(fn: (tx: DbTx) => Promise<T>): Promise<T>;
}
export interface DbTx {
  all<T>(sql: string, params?: unknown[]): Promise<T[]>;
  get<T>(sql: string, params?: unknown[]): Promise<T | undefined>;
  run(sql: string, params?: unknown[]): Promise<{ changes: number; lastInsertRowid: number }>;
}
```

Regra da transação: a função passada a `transaction` **não** faz I/O de rede nem aguarda timer. A sincronização busca tudo antes e abre a transação só para gravar.

**Serialização:** todo `DbAdapter` (Node e Capacitor) serializa as operações numa fila única por conexão, com um mutex de promise.
- `transaction(fn)` toma o lock até `fn` terminar e entrega a `fn` um `DbTx`, que executa direto, sem passar pela fila.
- `all`, `get` e `run` chamados fora da transação esperam o lock.
- Dentro de `fn`, só se usa o `tx` recebido. Esta é uma regra de revisão do auditor.

- As migrations são um array ordenado de strings SQL. `meta.schema_version` guarda a última versão aplicada; cada migration roda dentro de uma transação. `PRAGMA foreign_keys = ON` é aplicado pelo adaptador.
- Todo SQL é dialeto SQLite e fica em `db/repositories/*.ts`, com parâmetros posicionais `?`.
- Todo timestamp é em segundos Unix UTC.

```sql
-- M1 (Fase 0)
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE sync_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL CHECK (source IN ('moodle','guri')), started_at INTEGER NOT NULL, finished_at INTEGER, ok INTEGER, error_code TEXT);

-- M2 (Fase 1)
CREATE TABLE courses (id INTEGER PRIMARY KEY, shortname TEXT NOT NULL, fullname TEXT NOT NULL, category TEXT, term_year INTEGER, term_period INTEGER, view_url TEXT NOT NULL, contents_synced_at INTEGER, updated_at INTEGER NOT NULL);
CREATE TABLE sections (id INTEGER PRIMARY KEY, course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE, number INTEGER NOT NULL, title TEXT NOT NULL);
CREATE TABLE activities (cmid INTEGER PRIMARY KEY, course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE, section_id INTEGER, name TEXT NOT NULL, modname TEXT NOT NULL, url TEXT, visible INTEGER NOT NULL, first_seen_at INTEGER NOT NULL);
CREATE TABLE deadlines (event_id INTEGER PRIMARY KEY, course_id INTEGER NOT NULL, cmid INTEGER, instance INTEGER, name TEXT NOT NULL, modname TEXT NOT NULL, event_type TEXT NOT NULL, due_at INTEGER NOT NULL, overdue INTEGER NOT NULL, action_name TEXT, actionable INTEGER NOT NULL, url TEXT NOT NULL, synced_at INTEGER NOT NULL);
CREATE TABLE assignment_status (cmid INTEGER PRIMARY KEY, course_id INTEGER NOT NULL, submission_status TEXT, grading_status TEXT, due_text TEXT, time_remaining_text TEXT, files_json TEXT NOT NULL DEFAULT '[]', grade TEXT, feedback_text TEXT, feedback_hash TEXT, submitted INTEGER NOT NULL DEFAULT 0, checked_at INTEGER NOT NULL);
CREATE TABLE notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, url TEXT, course_id INTEGER, dedupe_key TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, read_at INTEGER, whatsapp_sent_at INTEGER);
CREATE INDEX idx_deadlines_due ON deadlines(due_at);
CREATE INDEX idx_notifications_created ON notifications(created_at DESC);

-- M3 (Fase 2)
CREATE TABLE guri_classes (plano_id INTEGER PRIMARY KEY, code TEXT NOT NULL, name TEXT NOT NULL, term_year INTEGER NOT NULL, term_period INTEGER NOT NULL, ch_total INTEGER NOT NULL, aulas_lancadas INTEGER, presencas_mais_justificadas INTEGER, presencas INTEGER, justificadas INTEGER, faltas INTEGER, attendance_synced_at INTEGER, first_synced_at INTEGER NOT NULL);
CREATE TABLE guri_attendance (plano_id INTEGER NOT NULL REFERENCES guri_classes(plano_id) ON DELETE CASCADE, seq INTEGER NOT NULL, date TEXT NOT NULL, modalidade TEXT, tipo TEXT, conteudo TEXT, status TEXT NOT NULL CHECK (status IN ('presente','falta','justificada')), PRIMARY KEY (plano_id, seq));
CREATE TABLE course_links (moodle_course_id INTEGER PRIMARY KEY REFERENCES courses(id) ON DELETE CASCADE, guri_plano_id INTEGER UNIQUE REFERENCES guri_classes(plano_id) ON DELETE CASCADE, source TEXT NOT NULL CHECK (source IN ('auto','manual','none')));
CREATE TABLE hour_groups (grupo TEXT NOT NULL, periodo TEXT NOT NULL, ch_solicitada INTEGER NOT NULL, ch_aprovada INTEGER NOT NULL, PRIMARY KEY (grupo, periodo));
CREATE TABLE hour_requests (codigo TEXT PRIMARY KEY, titulo TEXT NOT NULL, carga_solicitada INTEGER NOT NULL, status TEXT NOT NULL, carga_aprovada INTEGER);

-- M4 (Fase 3)
CREATE TABLE notes (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL CHECK (length(text) <= 2000), color TEXT NOT NULL CHECK (color IN ('amarelo','rosa','lilas','verde','azul','pessego')), x REAL NOT NULL, y REAL NOT NULL, z INTEGER NOT NULL, course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL, due_date TEXT, pinned INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);

-- M5 (Fase 5, emenda F5.9)
ALTER TABLE notes ADD COLUMN done INTEGER NOT NULL DEFAULT 0;
```

**Chaves de `meta`:**

| Chave | Conteúdo |
|---|---|
| `schema_version` | versão da última migration aplicada |
| `username` | matrícula do aluno |
| `first_name` | primeiro nome, para a saudação |
| `current_term` | `"2026-2"` |
| `current_term_source` | `guri` ou `date` |
| `last_moodle_sync_at`, `last_guri_sync_at` | carimbo da última sincronização de cada fonte |
| `hour_targets` | JSON `{"<grupo>": horas}` |
| `auth_problem_moodle`, `auth_problem_guri` | pausa de autenticação por fonte (§6.11) |
| `whatsapp_destination`, `whatsapp_enabled`, `whatsapp_enabled_at`, `whatsapp_last_digest_date` | configuração da Fase 6 |

### 6.11 Sincronização (`sync/*.ts`)

`runSync({ db, moodle, guri?, now, credentials })` roda Moodle e depois GURI (a partir da Fase 2). As duas fontes são independentes: a falha de uma não impede a outra. Cada fonte grava uma linha em `sync_runs`.

**Moodle, em ordem:**
1. Garante a sessão (`login` se ainda não houver).
2. **Cursos:** busca todos e faz upsert em `courses`, com o termo calculado por `termFromMoodle`. Cursos nunca são apagados.
3. **Nome:** se `meta.first_name` estiver vazio, lê `/user/profile.php`.
4. **Prazos:** busca os eventos de ação e **substitui** o conteúdo de `deadlines` por esse retrato, em uma transação.
5. **Notificações do Moodle:** para cada uma, insere `moodle_notification` com dedupe `mn:<id>`, **exceto** quando `component = 'mod_assign'` e `eventType` está em `assign_due_soon`, `assign_due_digest` ou `assign_overdue`.
6. **Conteúdo:** para cada cadeira atual, busca `core_courseformat_get_state` e faz upsert de seções e atividades.
   - Se `courses.contents_synced_at` **não era nulo** antes desta execução, cada `cmid` novo gera `new_activity`, ou `new_assignment` quando `modname = 'assign'`, com dedupe `cm:<cmid>`.
   - Na mesma transação, apaga as `activities` e `sections` da cadeira que não estão no retrato atual. Um `cmid` apagado deixa de ser candidato no item 8, e sua linha em `assignment_status` também é apagada.
   - Por fim, atualiza `contents_synced_at`.
7. **Novidades:** para cada cadeira atual, chama `updates_since` com `since = meta.last_moodle_sync_at`, ou `now - 30 dias` na primeira vez.
8. **Tarefas a ler:** a união de três conjuntos:
   - `cmid` dos prazos com `modname = 'assign'`;
   - `cmid` de assign cujas atualizações incluem `grades`, `gradeitems`, `feedbacks`, `comments` ou `outcomes`;
   - assigns de cadeiras atuais sem linha em `assignment_status`, ou com `checked_at` de mais de 24 h atrás.

     Isto é uma rede de segurança: não está verificado que `updates_since` acuse feedback novo.

   O limite é **30 por execução**, priorizando os prazos, depois o menor `checked_at`. Cada tarefa é lida com §6.5 e gravada com upsert.
   - Se o `feedback_hash` deixou de ser `null`, ou mudou: `feedback`, com dedupe `fb:<cmid>:<hash>`. Na primeira leitura de uma tarefa, isso só acontece se ela já tinha linha antes.
9. **Lembretes de prazo:** para cada prazo cuja tarefa não está `submitted`, com `delta = due_at - now`:
   - `0 < delta ≤ 86400`: `deadline_24h`, dedupe `d24:<event_id>`;
   - `86400 < delta ≤ 259200`: `deadline_72h`, dedupe `d72:<event_id>`.
10. Grava `meta.last_moodle_sync_at = now`.

**GURI (Fase 2), em ordem:**
1. Garante a sessão.
2. **Termo atual:** lê `meusHorarios` e grava `meta.current_term` com `current_term_source = 'guri'`. Se falhar, mantém o valor anterior.
3. **Turmas:** lê `diario` e faz upsert em `guri_classes`, preservando as colunas de frequência.
4. **Frequência:** para cada turma do termo atual, lê `visualizar`, regrava os registros de `guri_attendance` da turma e atualiza as contagens.
   - Se `faltas` aumentou em relação ao valor anterior **não nulo**: `new_absence`, dedupe `abs:<plano>:<faltas>`.
   - Se o status (§6.8) passou a ser `atencao` ou `risco` e era diferente do status anterior **conhecido**: `attendance_risk`. Na primeira leitura da turma não há notificação. Dedupe: dedupe `risk:<plano>:<status>`.
5. **Horas:** lê `aproveitamento` e substitui `hour_groups` e `hour_requests`.
6. **Vínculos:** roda §6.9.
7. Grava `meta.last_guri_sync_at`.
8. **Termo novo:** se o termo atual depois do passo 2 for diferente do termo que o Moodle usou nesta execução, e o Moodle tiver rodado nela sem erro, o servidor roda de novo os passos 6 e 8 do Moodle só para as cadeiras do novo termo. O conteúdo inédito dessas cadeiras não gera `new_activity`, porque `contents_synced_at` delas ainda é nulo. Não há login extra no GURI.

**Erros de autenticação, por fonte:** o servidor mantém `authProblem = { moodle: AuthCode | null, guri: AuthCode | null }`, com `AuthCode = 'invalid_credentials' | 'captcha_required'`. O valor fica persistido em `meta.auth_problem_moodle` e `meta.auth_problem_guri` e é carregado ao iniciar, para que reiniciar o servidor (inclusive pelo autostart) não provoque nova tentativa de login. Quando uma fonte devolve um desses códigos:
- grava o código **só naquela fonte**;
- cria `sync_error` com dedupe `err:<source>:<yyyy-mm-dd>`;
- **pausa só aquela fonte.** A outra continua sincronizando normalmente.

Como cada pausa termina:
- `POST /api/session` bem-sucedido (valida a senha no Moodle) limpa `moodle` e limpa `guri` **somente se** o código do GURI for `invalid_credentials`. Em seguida dispara uma execução.
- `captcha_required` do GURI **não** é limpo por nova senha. Só é limpo por `POST /api/sync/resume {source:'guri'}`, acionado pelo botão "Tentar de novo" do aviso. Esse POST limpa a pausa do GURI e dispara uma execução só do GURI.

O objetivo é não provocar bloqueio nem captcha repetido.

**Idempotência:**
- toda notificação usa `INSERT … ON CONFLICT(dedupe_key) DO NOTHING`;
- os retratos (`deadlines`, presenças, horas) são substituídos em transação;
- rodar a sincronização duas vezes seguidas não cria notificação nova.

### 6.12 Textos das notificações (exatos)

| kind | título | corpo |
|---|---|---|
| `deadline_72h` | `Vence em até 3 dias: {name}` | `{curso} · {dd/MM 'às' HH:mm}` |
| `deadline_24h` | `Vence em menos de 24 h: {name}` | `{curso} · {dd/MM 'às' HH:mm}` |
| `new_activity` | `Novo em {curso}: {name}` | `{modname traduzido}` |
| `new_assignment` | `Nova tarefa em {curso}: {name}` | `Abra para ver o prazo.` |
| `feedback` | `Feedback do professor: {tarefa}` | `{curso}` + (` · Nota: {grade}` se houver) |
| `moodle_notification` | `{subject}` | `{text}` |
| `new_absence` | `Falta registrada em {curso}` | `Frequência até agora: {freq}%` |
| `attendance_risk` | `Frequência em atenção em {curso}` (atencao) / `Frequência em risco em {curso}` (risco) | `{freq}% · o mínimo é 75%` |
| `sync_error` (senha inválida) | `Não consegui entrar no {Moodle|GURI}` | `Entre de novo com sua senha para voltar a sincronizar.` |
| `sync_error` (captcha do GURI) | `GURI pediu captcha` | `Entre uma vez em guri.unipampa.edu.br pelo navegador e clique em Tentar de novo.` |
| `sync_error` (WhatsApp, Fase 6; dedupe `wa:disc:<yyyy-mm-dd>`) | `WhatsApp desconectado` | `Reconecte em Configurações → WhatsApp.` |

`{freq}` usa vírgula decimal e 1 casa (`86,4`). A API devolve o número (`86.4`).

Tradução de `modname`:

| modname | texto |
|---|---|
| `assign` | Tarefa |
| `forum` | Fórum |
| `resource` | Arquivo |
| `folder` | Pasta |
| `url` | Link |
| `quiz` | Questionário |
| `page` | Página |
| outro | Atividade |

Todo cálculo e formatação de data com fuso passa por `packages/core/src/domain/time.ts`, que expõe `TZ = 'America/Sao_Paulo'`, `nowInTz()`, `formatTz(date, pattern)` e `startOfDayTz(date)`, implementados com `TZDate` de `@date-fns/tz` e locale `ptBR` de `date-fns`. Nenhum outro arquivo chama `new Date().getHours()` ou similar para regra de negócio. O front importa esse módulo do core. O Vitest roda com `process.env.TZ = 'UTC'` (definido em `vitest.config.ts` → `test.env`), para provar que a regra independe do fuso da máquina. `{curso}` é `displayCourseName`.

## 7. Servidor local (`apps/server`)

### 7.1 Configuração (`config.ts`)

| Variável de ambiente | Padrão | Uso |
|---|---|---|
| `FACULDOUG_PORT` | `4317` | porta |
| `FACULDOUG_DATA_DIR` | `envPaths('faculdoug', {suffix: ''}).data` | diretório do banco, do auth do WhatsApp e do launcher |
| `MOODLE_BASE_URL` | `https://moodle.unipampa.edu.br/moodle` | |
| `GURI_BASE_URL` | `https://guri.unipampa.edu.br/` | |
| `FACULDOUG_CREDENTIALS` | `keyring` | `keyring` ou `memory` (testes e mock usam `memory`) |
| `NODE_ENV` | `production` | `development` libera a origem `http://localhost:5173` |
| `FACULDOUG_MANUAL_SYNC_MIN_INTERVAL_MS` | `60000` | intervalo mínimo entre execuções manuais; o E2E usa `0` |
| `FACULDOUG_WEB_DIST` | `<repo>/apps/web/dist` | pasta do front servida pelo servidor; o smoke E2E da F0.10 aponta para `apps/web/e2e/fixtures/blank` |
| `FACULDOUG_WHATSAPP` | `real` | `real` ou `fake` (socket simulado, só para E2E; Fase 6) |

O banco fica em `<dataDir>/faculdoug.db`, com `journal_mode = WAL`.

### 7.2 Segurança da API (`security.ts`)

- Escuta **somente** em `127.0.0.1`.
- Header `Host` diferente de `127.0.0.1:<porta>` e de `localhost:<porta>`: **403**. Isso protege contra DNS rebinding.
- Todo `/api/*` exige o header `X-Faculdoug: 1`; sem ele, **403**.
- Requisições mutantes (POST, PUT, PATCH, DELETE) exigem `Origin` igual a `http://127.0.0.1:<porta>` ou `http://localhost:<porta>` (mais `http://localhost:5173` em development). Se o `Origin` estiver ausente ou for diferente, a resposta é **403**. Clientes que não são navegador (fixture E2E, smoke, testes de rota) enviam `Origin: http://127.0.0.1:<porta>` e `X-Faculdoug: 1` explicitamente.
- Nenhum header CORS é emitido.
- Corpo JSON validado com `zod`; inválido: **400** `{error:'invalid_body'}`.
- Logger `pino` com `redact: ['password', 'senha', 'req.headers.cookie', '*.password']`. Nenhum log de HTML de resposta, cookie ou corpo de login.

### 7.3 Credenciais (`credentials.ts`)

- **Chaveiro:** `new Entry('faculdoug', 'unipampa')` de `@napi-rs/keyring`, com valor `JSON.stringify({username, password})`.
- Se o chaveiro falhar ao ler ou gravar (por exemplo, Linux sem Secret Service):
  - o modo passa a `memory`;
  - `GET /api/session` informa `keyring: 'unavailable'`;
  - a interface mostra o aviso "Sem chaveiro do sistema: a senha será pedida sempre que o faculdoug iniciar."
- A senha **nunca** é gravada em arquivo, no SQLite, em log ou em variável de ambiente.

### 7.4 API (contratos exatos; tipos em `core/src/api-types.ts`)

```ts
type ISO = string;
interface Term { year: number; period: 1 | 2 | 3; label: string }
interface Deadline { eventId: number; cmid: number | null; courseId: number; courseName: string; courseColor: number; name: string; modname: string; dueAt: ISO; overdue: boolean; submitted: boolean | null; url: string }
interface Notification { id: number; kind: string; title: string; body: string; url: string | null; courseId: number | null; createdAt: ISO; readAt: ISO | null }
interface AttendanceSummary { guriPlanoId: number; courseName: string; aulasLancadas: number; presencas: number | null; justificadas: number | null; faltas: number; frequencia: number | null; status: 'ok' | 'atencao' | 'risco' }
interface CourseCard { id: string; moodleCourseId: number | null; guriPlanoId: number | null; name: string; color: number; term: Term | null; moodleUrl: string | null; pendingCount: number; attendance: AttendanceSummary | null; badges: ('sem-moodle')[] }
interface Activity { cmid: number; name: string; modname: string; url: string | null; isNew: boolean }
interface AssignmentStatus { cmid: number; name: string; submissionStatus: string | null; gradingStatus: string | null; dueText: string | null; timeRemainingText: string | null; files: string[]; grade: string | null; feedbackText: string | null; submitted: boolean; checkedAt: ISO }
interface Note { id: number; text: string; color: 'amarelo'|'rosa'|'lilas'|'verde'|'azul'|'pessego'; x: number; y: number; z: number; courseId: number | null; dueDate: string | null; pinned: boolean; done: boolean; createdAt: ISO; updatedAt: ISO } // done a partir da Fase 5 (M5)
interface NoteInput { text?: string; color?: Note['color']; x?: number; y?: number; courseId?: number | null; dueDate?: string | null; pinned?: boolean; done?: boolean } // POST exige text, color, x, y; PATCH aceita qualquer subconjunto; z é calculado pelo servidor
interface GuriClassRef { planoId: number; code: string; name: string; term: Term | null }
interface MoodleCourseRef { id: number; name: string; term: Term | null }
interface LinkRow { moodleCourseId: number; moodleName: string; guriPlanoId: number | null; guriName: string | null; source: 'auto' | 'manual' | 'none' }
interface LinksResponse { links: LinkRow[]; guriUnlinked: GuriClassRef[]; moodleUnlinked: MoodleCourseRef[] }
interface HourGroup { grupo: string; periodo: string; chSolicitada: number; chAprovada: number }
interface HourRequest { codigo: string; titulo: string; cargaSolicitada: number; status: string; cargaAprovada: number | null }
interface HoursResponse { groups: HourGroup[]; requests: HourRequest[]; targets: Record<string, number> }
interface Settings { hourTargets: Record<string, number> }
interface WhatsAppState { state: 'disconnected' | 'qr' | 'connecting' | 'connected'; qrDataUrl: string | null; destination: string | null; enabled: boolean }
```

- `CourseCard.id`: `m<moodleId>` quando houver cadeira no Moodle, senão `g<planoId>`.
- `courseColor` e `color` = `moodleCourseId % 8`, ou `planoId % 8` quando não há Moodle.
- `isNew` = `first_seen_at >= now - 7 dias` **e** `first_seen_at > (SELECT MIN(first_seen_at) FROM activities WHERE course_id = ?)`. Assim, as atividades importadas na primeira sincronização da cadeira nunca são "novas".
- `pendingCount` = número de linhas de `deadlines` da cadeira cujo `cmid` não tem `assignment_status.submitted = 1`. A tabela já contém só eventos de ação, desde 7 dias atrás. Turma sem Moodle tem `pendingCount = 0`.

| Método e rota | Corpo | Resposta |
|---|---|---|
| `GET /api/health` | — | `{ok:true, app:'faculdoug', version}` |
| `GET /api/session` | — | `{authenticated, username?, firstName?, keyring:'available'\|'unavailable', authProblem: {moodle: AuthCode\|null, guri: AuthCode\|null}}` |
| `POST /api/session` | `{username: /^\d{6,12}$/, password: 1..200}` | 200 `{authenticated:true, firstName}` · 401 `{error:'invalid_credentials'}` · 502 `{error:'moodle_unreachable'}` · 502 `{error:'moodle_unexpected'}` |
| `DELETE /api/session` | — | 204, na ordem exata: (1) trava o agendador e aguarda o fim da sincronização em curso (cada sincronização confere um `AbortSignal` entre requisições e, se abortada, para sem gravar); (2) fecha o adaptador SQLite; (3) apaga `faculdoug.db`, `faculdoug.db-wal` e `faculdoug.db-shm`; (4) apaga a credencial (chaveiro e memória) e os cookies dos clientes. A partir da Fase 6, faz também logout do WhatsApp e apaga `<dataDir>/whatsapp-auth/`, com a mesma rotina de `DELETE /api/whatsapp`; (5) zera `authProblem`; (6) reabre o banco, aplica as migrations e destrava o agendador |
| `GET /api/sync/status` | — | `{running, lastRun: {moodle?: Run, guri?: Run}, nextRunAt: ISO\|null, authProblem: {moodle, guri}}`, onde `Run = {startedAt, finishedAt, ok, errorCode}` |
| `POST /api/sync/resume` | `{source: 'guri'}` | 202 `{started:true}`. Existe só para o GURI (captcha): limpa a pausa do GURI e dispara uma execução só dele. A pausa do Moodle termina apenas com `POST /api/session` |
| `POST /api/sync` | — | 202 `{started:true}` · 409 `{error:'already_running'}` · 429 `{error:'too_soon'}` (menos de `FACULDOUG_MANUAL_SYNC_MIN_INTERVAL_MS` desde a última execução manual) |
| `GET /api/dashboard` | — | `{firstName: string\|null, term: Term, nextDeadline: Deadline\|null, upcoming: Deadline[], attendance: AttendanceSummary[], recent: Notification[], pinnedNotes: Note[]}` |
| `GET /api/courses?scope=current\|past` | — | `CourseCard[]`. Em `past`, a ordem é termo decrescente em ordem cronológica: no mesmo ano, 2º semestre, Inverno e 1º semestre. Termo `null` fica por último |
| `GET /api/courses/:id` | — | `{course: CourseCard, sections: {id, title, activities: Activity[]}[], assignments: AssignmentStatus[], attendance: {summary: AttendanceSummary, records: {date, modalidade, tipo, conteudo, status}[]}\|null, notes: Note[]}` |
| `GET /api/calendar?month=YYYY-MM` | — | `{days: {date: 'YYYY-MM-DD', deadlines: Deadline[], notes: Note[]}[]}`, um item por dia do mês |
| `GET /api/notifications?unread=0\|1` | — | `Notification[]` (máx. 200, mais novas primeiro) |
| `POST /api/notifications/read` | `{ids: number[]} \| {all: true}` | 204 |
| `GET /api/settings` / `PUT /api/settings` | `{hourTargets?: Record<string, number>}` | settings |
| `GET /api/links` / `PUT /api/links` | `{moodleCourseId, guriPlanoId: number\|null}` | `{links, guriUnlinked, moodleUnlinked}`. PUT grava `source='manual'`, ou `'none'` quando `guriPlanoId` é `null` |
| `GET /api/hours` | — | `{groups, requests, targets}` |
| `GET/POST /api/notes`, `PATCH/DELETE /api/notes/:id` | Note parcial | Note / 204 |
| Fase 4 e Fase 6 | ver §12 e §13 | |

Regras de conteúdo:
- `upcoming` são os prazos com `due_at` entre agora e agora + 14 dias, em ordem crescente.
- Em `GET /api/courses/:id` com id `g<planoId>`, os campos são `sections: []`, `assignments: []` e `notes: []`; anotação só se liga a cadeira do Moodle.
- `scope=past` inclui as turmas do GURI de termos anteriores **sem** selo `sem-moodle` e sem frequência. Omite a turma cujo `normalizeName(name)` é igual ao nome normalizado de alguma cadeira do Moodle do **mesmo termo**, para não duplicar. Omite também toda turma cujo `plano_id` aparece em `course_links`, com vínculo `auto` ou `manual` de qualquer termo.
- `PUT /api/links` faz upsert por `moodleCourseId`. Se `guriPlanoId` já pertence a outra cadeira, responde 409 `{error:'plano_already_linked'}` e nada muda.
- `nextDeadline` é o primeiro de `upcoming` com `submitted !== true`.
- `POST /api/session` com `username` diferente de `meta.username` (quando existir) executa antes a rotina completa de `DELETE /api/session`, para nunca misturar dados de dois alunos.
- Em `GET /api/links`, `guriUnlinked` e `moodleUnlinked` listam só o termo atual.

### 7.5 Agendador (`scheduler.ts`)

- Primeira execução 5 s depois do início, se houver credencial; depois, a cada `1_800_000` ms (30 min, constante, sem configuração).
- Uma execução por vez (single-flight).
- Da Fase 0 até a F1.5, `GET /api/sync/status` existe como rota do servidor que devolve fixo `{running:false, lastRun:{}, nextRunAt:null, authProblem:{moodle:null, guri:null}}`; a pill mostra "Ainda não sincronizado" quando `lastRun` está vazio.
- Cada fonte com `authProblem[fonte] != null` é pulada pelo agendador **e** pelo `POST /api/sync` manual. Nenhum login é tentado nela até a pausa terminar (§6.11).

### 7.6 Processo e autostart

**Scripts:**
- `pnpm start`: roda `node --import tsx src/main.ts --open` em `apps/server`, que abre `http://127.0.0.1:4317` no navegador padrão (Windows: `cmd /c start "" <url>`; Linux: `xdg-open <url>`).
- **Instância única:** se a porta estiver ocupada e `GET http://127.0.0.1:4317/api/health` (com os headers `X-Faculdoug: 1` e `Host: 127.0.0.1:4317`) responder `app:'faculdoug'`, imprime "faculdoug já está rodando em http://127.0.0.1:4317", abre o navegador se recebeu `--open` e sai com código 0.

**`pnpm service:install` no Windows:**
- grava `<dataDir>\launcher.vbs` com duas linhas: `Set sh = CreateObject("WScript.Shell") : sh.CurrentDirectory = "<repo>\apps\server"` e `sh.Run """<node>"" --import tsx src\main.ts", 0, False`;
- grava o valor `faculdoug` na chave Run do usuário: `reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v faculdoug /t REG_SZ /d "wscript.exe \"<dataDir>\launcher.vbs\"" /f`. Esse caminho não exige elevação; o `schtasks /SC ONLOGON` foi descartado porque costuma exigir administrador.

**`pnpm service:install` no Linux:**
- grava `~/.config/systemd/user/faculdoug.service`:

```ini
[Unit]
Description=faculdoug
[Service]
WorkingDirectory=<repo>/apps/server
ExecStart=<node> --import tsx src/main.ts
Restart=on-failure
Environment=NODE_ENV=production
[Install]
WantedBy=default.target
```

- depois roda `systemctl --user daemon-reload && systemctl --user enable --now faculdoug.service`.

**Os outros comandos de serviço:**
- `pnpm service:uninstall` desfaz tudo (Windows: `reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v faculdoug /f` e remoção do `launcher.vbs`; Linux: `systemctl --user disable --now` + remoção do arquivo).
- `pnpm service:status` informa se o serviço está instalado e rodando. No Windows, usa `reg query` do valor e `GET /api/health`; no Linux, `systemctl --user is-enabled` e `is-active`.

`<node>` é `process.execPath`; `<repo>` é a raiz absoluta do repositório.

## 8. Front-end (`apps/web`)

### 8.1 Rotas

| Rota | Tela | Fase |
|---|---|---|
| `/` | Landing se não autenticado; autenticado → redireciona `/app`. Antes da Fase 5: não autenticado → `/login` | 0 / 5 |
| `/sobre` | Landing (sempre) | 5 |
| `/login` | Login. Autenticado é redirecionado para `/app`, **exceto** com `?reauth=1`: nesse caso a rota nunca redireciona e pré-preenche a matrícula com o `username` de `GET /api/session` | 0 |
| `/app` | Início | 1 |
| `/app/cadeiras` | Cadeiras (abas Semestre atual / Anteriores) | 1 |
| `/app/cadeiras/:id` | Detalhe da cadeira | 1 |
| `/app/grade` | Grade curricular (Engenharia de Software, dados fixos; §13.4 item 11) | 5 |
| `/app/calendario` | Calendário | 1 |
| `/app/horas` | Horas ACG/ACEE | 2 |
| `/app/anotacoes` | Anotações | 3 |
| `/app/notificacoes` | Notificações | 1 |
| `/app/configuracoes` | Configurações | 1 (+2, +6) |

Toda rota `/app/*` sem sessão redireciona para `/login`. As rotas de login e landing são carregadas com `React.lazy`, e GSAP e Lenis **só** são importados por elas.

### 8.2 Acesso a dados

- `src/lib/api.ts` exporta funções tipadas (`getDashboard()`, `getCourses(scope)`, …). É o único arquivo que chama `fetch`, sempre com o header `X-Faculdoug: 1`.
- Os componentes usam TanStack Query.
- `staleTime` é 30 s; `refetchInterval` é 60 s para `sync/status` e `notifications`.
- Quando chega notificação nova não lida com a app aberta, um toast `sonner` mostra o título.

### 8.3 Sistema visual

**Tokens:** a fonte da verdade é `src/styles/tokens.ts`, espelhada em `tokens.css` como variáveis CSS e mapeada no `@theme` do Tailwind v4.

| Token | Claro | Escuro |
|---|---|---|
| `--bg` | `#F8F8F9` | `#140F22` |
| `--surface` | `#FFFFFF` | `#1E1730` |
| `--surface-2` | `#F1F0F5` | `#2A1B3D` |
| `--text` | `#111439` | `#F3EEF8` |
| `--text-muted` | `#5B5E7A` | `#A99FBF` |
| `--border` | `#E4E3EC` | `#3A2D52` |
| `--primary` | `#111439` | `#C2306F` |
| `--primary-fg` | `#FFFFFF` | `#FFFFFF` |
| `--accent` | `#C2306F` | `#DA7B93` |
| `--accent-2` | `#44318D` | `#44318D` |
| `--success` | `#376E6F` | `#4FA3A0` |
| `--warning` | `#9A3B2E` | `#E98074` |
| `--danger` | `#C2334D` | `#FF6B81` |
| `--ring` | `#C2306F` | `#DA7B93` |

**Gradiente mesh** (`MeshGradient` do Paper Shaders):
- claro: `["#B9A7F5","#D83F87","#E98074","#F8F8F9","#44318D"]`;
- escuro: `["#140F22","#44318D","#C2306F","#376E6F","#1C3334"]`;
- velocidade `0.25`.
- No escuro, sobrepõe grão: um SVG `feTurbulence` como data URI, com opacidade `0.08`.

**Cores de cadeira** (índice = `color`): `#6D5BD0 #D83F87 #E98074 #376E6F #3B82C4 #C99A2E #8E5BA8 #4F8A5B`. São usadas em ponto, borda esquerda de card e etiqueta, nunca como cor de texto sobre fundo.

**Texto sobre o gradiente mesh:** texto nunca fica direto sobre o shader.
- No login, no hero e nos cards de vidro, o texto fica sobre um painel "vidro" com `backdrop-filter: blur(16px)`, raio de 14 px e fundo:
  - claro: `rgb(248 248 249 / .72)`, com texto `--text`;
  - escuro: `rgb(20 15 34 / .60)`, com texto `--text` do tema escuro.
- O teste de contraste compõe o fundo do painel sobre **cada** cor do mesh do tema, por mistura alfa em sRGB, e exige ≥ 4.5:1 do texto contra cada resultado.

**Contraste obrigatório**, por teste: ≥ 4.5:1 para cada um destes pares, nos dois temas:
- `text` sobre `bg`, `surface` e `surface-2`;
- `text-muted` sobre `bg` e `surface`;
- `primary-fg` sobre `primary`;
- `success`, `warning`, `danger` e `accent` sobre `surface`.

**Tipografia:**
- Geist Variable (400/500/600) para a interface;
- Instrument Serif (400 e itálico) para títulos de destaque: a saudação e os títulos da landing e do login;
- escala `12 14 16 18 24 32 44 64 88` px.

**Forma:**
- raio: 14 px em card, 10 px em input e botão, 999 px em pill;
- sombra no tema claro: `0 1px 2px rgb(17 20 57 / .06), 0 8px 24px rgb(17 20 57 / .06)`;
- no tema escuro, sem sombra e com borda de 1 px `--border`.

**Tema:**
- guardado em `localStorage['faculdoug-theme']` com os valores `light`, `dark` ou `system`;
- padrão `system`;
- classe `dark` no `<html>`, aplicada por script inline no `index.html` antes da pintura, para não haver flash;
- o alternador fica no rodapé da sidebar e em Configurações.

**Movimento dentro de `/app`:**
- só `motion/react`, com `<MotionConfig reducedMotion="user">`; a partir da Fase 5, também os keyframes CSS portados dos `.html` de `docs/designs/` e o `CloudBackdrop` (§13.4 item 9), todos desligados ou parados com `prefers-reduced-motion`;
- entrada de página: fade + `y: 8 → 0`, 180 ms;
- listas: stagger de 30 ms, no máximo 10 itens animados;
- números com `number-ticker`;
- hover de card: `y: -2`;
- **proibido** animação ligada ao scroll dentro de `/app`, exceto, a partir da Fase 5, as revelações de entrada por `IntersectionObserver` copiadas dos `.html` de `docs/designs/` (§13.4), que com movimento reduzido mostram o conteúdo direto, sem animação.

### 8.4 Shell (`/app`)

**Desktop (≥ 1024 px):**
- sidebar de 248 px com:
  - marca "faculdoug" em Instrument Serif;
  - itens Início, Cadeiras, Grade (Fase 5+), Calendário, Horas (Fase 2+), Anotações (Fase 3+), Notificações (com badge de não lidas);
  - rodapé com Configurações e o alternador de tema (até a Fase 4; a partir da Fase 5, o tema fica na topbar e a sidebar segue §13.4 item 12: trilho fixo recolhível, com Configurações logo abaixo de Notificações);
- topbar com:
  - título da página;
  - pill de sincronização: "Atualizado há {x}" / spinner + "Sincronizando…" / ícone de alerta + "Erro ao sincronizar" com tooltip do erro;
  - botão "Sincronizar";
  - sino com dropdown das 8 últimas notificações e o link "Ver todas".

**Abaixo de 1024 px:** barra inferior com Início, Cadeiras, Calendário e Mais nas Fases 0 a 2. A partir da Fase 3, Anotações entra antes de Mais, totalizando 5 itens. "Mais" abre uma sheet com Horas, Notificações e Configurações; a partir da Fase 5, Grade entra antes de Horas.

**Avisos persistentes no topo:**
- `authProblem.<fonte> = 'invalid_credentials'`: "Sua senha não funcionou no {Moodle|GURI}. Entre de novo." com o botão "Entrar de novo", que leva a `/login?reauth=1`;
- `authProblem.guri = 'captcha_required'`: "O GURI pediu captcha. Entre uma vez em guri.unipampa.edu.br pelo navegador e depois clique em Tentar de novo." com o botão "Tentar de novo" (`POST /api/sync/resume {source:'guri'}`);
- chaveiro indisponível.

### 8.5 Telas

**Login (Fase 0):** a partir da Fase 5, o visual do login é o modal da landing (§13.4 item 8); as mensagens de erro abaixo continuam valendo.
- **Desktop:** duas colunas.
  - Esquerda (55%): `MeshGradient` com o título em Instrument Serif 64 px, "Sua faculdade inteira, num lugar só.", revelado com GSAP SplitText (chars, stagger 0.02, 0.6 s, `power3.out`). Três cards de vidro fictícios flutuam (`y ±8 px`, yoyo, 4 s, defasados): "Vence em 2 dias · Trabalho de Estruturas", "Frequência 92%", "Nova tarefa em Cálculo".
  - Direita: card com o título "Entrar" e o subtítulo "Use sua matrícula e a senha da Unipampa — a mesma do GURI e do Moodle.". Campos Matrícula (`inputMode="numeric"`) e Senha (botão mostrar/ocultar), botão "Entrar" e a nota com ícone de cadeado "Sua senha fica só no chaveiro deste computador."
- **Abaixo de 1024 px:** o gradiente vira uma faixa de 200 px no topo.
- **Mensagens de erro:**

| Erro | Mensagem |
|---|---|
| 401 | "Matrícula ou senha incorretas." |
| 502 `moodle_unreachable` | "Não consegui falar com o Moodle. Verifique sua internet." |
| 502 `moodle_unexpected` | "O Moodle respondeu de um jeito inesperado. Tente de novo em alguns minutos." |
| Outro | "Algo deu errado. Tente de novo." |

- Com `prefers-reduced-motion`: sem SplitText e sem flutuação.

**Início (Fase 1):** a partir da Fase 5, o Início segue §13.4 item 12 (novo design), que prevalece sobre a lista abaixo.
- **Saudação:** "Olá, {firstName}" (ou "Olá!") em Instrument Serif 44 px, com a linha "{dia da semana}, {d} de {mês} · {term.label}" abaixo.
- **Card "Vence primeiro"** (`nextDeadline`), em destaque com borda `--accent`:
  - nome da tarefa e nome da cadeira;
  - contagem regressiva textual ("em 1 dia e 3 h", atualizada a cada minuto);
  - botão "Ver detalhes", que leva ao detalhe da cadeira;
  - botão "Abrir no Moodle";
  - na Fase 4, também o botão "Entregar".
- **Lista "Próximos 14 dias":** agrupada por dia ("Hoje", "Amanhã", "sex., 28 nov."); cada item tem o ponto de cor da cadeira o nome e o horário.
- **"Frequência"** (Fase 2): uma grade de cards por cadeira atual, com o anel de progresso da frequência, "{faltas} faltas · {aulasLancadas} aulas lançadas" e a cor por status. Fica oculta enquanto `attendance` estiver vazio. O card usa só `faltas`, `aulasLancadas` e `frequencia`. Quando `frequencia` é `null` (zero aulas lançadas), o anel aparece vazio com o texto "Sem aulas lançadas".
- **"Novidades":** as 10 notificações mais recentes.
- **"Anotações fixadas"** (Fase 3): até 3 post-its com `pinned = true`.
- **Estados vazios:**
  - sem prazos: "Nada vencendo nos próximos 14 dias.";
  - antes da primeira sincronização: skeletons e "Buscando seus dados no Moodle…".

**Cadeiras:**
- abas "Semestre atual" e "Anteriores", com `Tabs`;
- **Semestre atual:** grade de cards. Cada card tem a borda esquerda na cor da cadeira, o nome, "1 pendência" / "{n} pendências" ("Nenhuma pendência" quando 0), o mini-resumo de frequência (Fase 2) e o selo "Sem Moodle" quando couber.
- **Anteriores:** cards agrupados por termo, com cabeçalho "2º semestre de 2025", …, e por último "Sem semestre".

**Detalhe da cadeira:**
- cabeçalho com o nome, o termo e o link "Abrir no Moodle";
- seções:
  - "Tarefas": `assignments`, com status, prazo, feedback e nota;
  - "Conteúdo": `sections`, com as atividades, ícone por modname, o selo "Novo" e abertura no Moodle em nova aba;
  - "Frequência" (Fase 2): resumo e tabela de registros com data, tipo, conteúdo e status com ícone. Sem registros (estrutura não encontrada), a tabela é trocada por "Registros indisponíveis; mostrando o resumo do GURI.";
  - "Anotações" (Fase 3): post-its ligados à cadeira. A partir da Fase 5 (§13.4 item 11), esta seção sai; as anotações da cadeira ficam no mural.

**Calendário:**
- grade mensal própria, com `date-fns` e semana começando no domingo;
- cada dia mostra pontos de prazo na cor da cadeira e um ícone de post-it quando há anotação com data;
- clicar num dia abre um painel lateral com a lista;
- navegação de mês anterior e próximo, e o botão "Hoje".

**Notificações:**
- lista com filtro "Todas" / "Não lidas" e o botão "Marcar todas como lidas";
- clicar num item marca como lido e abre `url` (externa em nova aba, interna por navegação).

**Horas (Fase 2):**
- um card por grupo, com aprovado e solicitado; quando existe meta em `hourTargets`, também a barra de progresso aprovado/meta;
- tabela de solicitações com código, título, carga, status e carga aprovada;
- link "Lançar horas no GURI" para `https://guri.unipampa.edu.br/pta/aproveitamento`.

**Anotações (Fase 3):** §11.

**Configurações:**
- tema: o alternador da topbar do `AppShell`, como no `configuracoes.html` (a página não repete o controle);
- conta: matrícula e o botão "Sair e apagar dados", com confirmação em `alert-dialog`;
- sincronização: última execução e próxima;
- Vínculos GURI↔Moodle (Fase 2);
- Metas de horas (Fase 2);
- WhatsApp (Fase 6).

## 9. Servidor mock (`packages/mock-unipampa`)

- App Hono em `127.0.0.1:4400` (`serve({ hostname: '127.0.0.1', port: 4400 })`), com o Moodle em `/moodle/*` e o GURI em `/guri/*`.
- Implementa exatamente os endpoints que o core usa (§6.3, §6.6, §12), com respostas montadas a partir das fixtures, que imitam a marcação real descrita no Apêndice A.
- Só os dados são fictícios: aluno "ALUNO TESTE", matrícula `0000000000`, senha `senha-teste`, cadeiras inventadas.
- Controle de cenário: `POST /__scenario {name}` e `POST /__reset`. Cenários:
  - `default`: 4 cadeiras do termo atual, 6 de termos anteriores, 1 com shortname livre `"RP VI 2026.2"`, 3 prazos (12 h, 48 h e 10 dias a partir do relógio do mock), 2 notificações popup (uma `assign_due_soon`, uma `mod_forum`) e 1 tarefa com feedback. Composição exata:
    - **Moodle, termo atual:** `447001-ESTRUTURAS DE DADOS II`, `447002-CALCULO NUMERICO` e `447003-ENGENHARIA DE SOFTWARE I`, cada uma com fullname igual ao shortname, mais `RP VI 2026.2`, com fullname **também** `RP VI 2026.2`.
    - **Moodle, termos anteriores:** inclui `445001-ALGORITMOS E PROGRAMACAO` em "1. SEMESTRE - 2025".
    - **GURI, termo atual** (2026/2; `meusHorarios` com 2026 e 102 selecionados):

      | Turma | Diário (lançadas / pres.+just. / faltas) | Esperado |
      |---|---|---|
      | `AL9001-ESTRUTURAS DE DADOS II` | 59 / 51 / 8 | vínculo automático |
      | `AL9002-CÁLCULO NUMÉRICO` | 40 / 40 / 0 | vínculo automático pelo nome normalizado |
      | `AL9003-ENGENHARIA DE SOFTWARE I` | 20 / 16 / 4 | frequência 80.0, status `atencao` |
      | `AL9999-RESOLUÇÃO DE PROBLEMAS VI` | 30 / 29 / 1 | sem vínculo automático |

    - **GURI, termos anteriores:** `AL8001-ALGORITMOS E PROGRAMAÇÃO` (2025/1, com homônima no Moodle) e `AL8002-INTRODUÇÃO À EXTENSÃO` (2025/1, sem homônima).
    - **Horas:** grupo `ACEE - Unipampa Cidadã` com 60h / 60h em `2026/1`, e uma solicitação `A1` deferida de 60h;
  - `expired-session`: a primeira chamada AJAX do Moodle devolve `servicerequireslogin`, e a primeira página `/pta/*` do GURI redireciona (302) para `/guri/ptl/sistema/mensagemNaoLogado/normal`;
  - `invalid-credentials`: invalida as sessões abertas nos dois sistemas (o mesmo efeito de `expired-session`) e faz todo login seguinte falhar como senha errada (Moodle: volta a `/login/index.php` com `id="loginerrormessage"`; GURI: corpo sem `Location:`);
  - `captcha`: invalida a sessão aberta do GURI e faz todo login seguinte no GURI responder com um corpo que contém "captcha". O Moodle continua normal;
  - `new-activity`: adiciona um cm novo;
  - `feedback`: muda o feedback de uma tarefa;
  - `new-absence`: acrescenta 1 registro `falta` à turma `AL9001` e soma 1 a `aulasLancadas` (fica 60/51/9);
  - `attendance-risk`: acrescenta 2 registros `falta` à turma `AL9003` e soma 2 a `aulasLancadas` (fica 22/16/6, frequência 72.7, status `risco`);
  - `login-unexpected`: o POST de login do Moodle responde 200 com uma página sem `sesskey` e sem `loginerrormessage`;
  - `slow`: toda resposta do mock atrasa 1500 ms (usado a partir da F1.5 para testar o abort);
  - `submission` (Fase 4): o fluxo de upload, salvar e enviar para avaliação.
- `POST /__clock {now}` define o instante que o **mock** usa para calcular os prazos relativos (12 h, 48 h, 10 dias) e o `timecreated` das notificações. O app continua usando o relógio real; os testes de regra temporal do core injetam `now` diretamente (§6.11).

## 10. Testes e gates

| Comando | O que roda |
|---|---|
| `pnpm lint` | ESLint em todo o repositório |
| `pnpm typecheck` | `tsc --noEmit -p` em cada workspace |
| `pnpm test` | Vitest: unit (core, web utils, tokens) + integração (core e server contra o mock, banco em memória) |
| `pnpm build` | build do front (`apps/web/dist`); servidor e core rodam via tsx (ver §4) |
| `pnpm e2e` | E2E com **agent-browser** (Chromium headless, CLI dentro do WSL; §10.1), via Vitest com `vitest.e2e.config.ts` e `fileParallelism: false`. Cada spec começa com `POST /__reset` no mock, seguido de `DELETE /api/session` e de um novo login via API, nessa ordem; nenhum spec depende de outro. A partir da F1.5, depois do login, a fixture faz polling de `GET /api/sync/status` (a cada 250 ms, timeout de 30 s) até `running = false` e `lastRun.moodle` presente (e `lastRun.guri`, a partir da Fase 2); só então o spec começa. Antes da F1.5 não há sincronização, e a fixture não espera. O `globalSetup` do Vitest E2E sobe o mock, depois o servidor em modo mock (`FACULDOUG_CREDENTIALS=memory`, `FACULDOUG_DATA_DIR` temporário, bases apontando para o mock), servindo `FACULDOUG_WEB_DIST`, escolhido pela config: `apps/web/dist` se `apps/web/dist/index.html` existir, senão `apps/web/e2e/fixtures/blank`. O script `pnpm e2e` (`scripts/e2e.mjs`) builda o web antes, sempre que `apps/web` existe; por isso todo Verify E2E de F0.7 em diante roda contra o front real e atualizado. Inclui axe (zero violações `serious`/`critical`) e screenshots dos dois temas em `docs/phase-reports/fase-<n>/` |
| `pnpm check:secrets` | secretlint em todos os arquivos versionados |
| `pnpm smoke:live` | **somente auditoria, manual.** Lê a credencial do chaveiro e roda o core contra Moodle e GURI reais, só leitura. Imprime **apenas** contagens, booleanos e chaves de rótulo. Sai com código ≠ 0 se uma asserção da fase falhar. Nunca roda em `pnpm test` nem em E2E |

- **Cobertura mínima:** `packages/core` com ≥ 85% de linhas e ≥ 80% de branches (`vitest --coverage`, limite configurado em `vitest.config.ts`).
- **Gate de fase:** os seis primeiros comandos acima verdes, mais os critérios de aceite da fase em `tasks.md`.

### 10.1 E2E com agent-browser (sem Playwright)

**Pré-requisitos** (documentados no README):
- **Windows:** WSL2 com `networkingMode=mirrored` no `~/.wslconfig`, para o `127.0.0.1` do WSL ser o do Windows, e `agent-browser` instalado dentro do WSL (`npm i -g agent-browser && agent-browser install --with-deps`).
- **Linux:** `agent-browser` instalado nativamente.

Verificado em 2026-11-26 com agent-browser 0.14.0: com a rede espelhada, o agent-browser no WSL abre `http://127.0.0.1:<porta>` servido pelo Windows, emula `set media dark` e `reduced-motion`, tira screenshot e resolve `eval` de Promise com `--json`.

**Execução:**
- Os specs ficam em `apps/web/e2e/*.spec.ts` e são testes Vitest comuns (`describe`/`it`) que dirigem o navegador pelo helper `apps/web/e2e/support/ab.ts`.
- `vitest.e2e.config.ts` fica na raiz, com `include: ['apps/web/e2e/**/*.spec.ts']`, `fileParallelism: false`, `testTimeout: 60000` e `globalSetup: 'apps/web/e2e/support/global-setup.ts'`.
- O `vitest.config.ts` de unidade exclui `apps/web/e2e/**`.

**Helper `ab(args: string[]): Promise<unknown>`:**
- executa o agent-browser com `--json` e `--session e2e-<arquivo do spec>`;
- resolve o binário uma vez por execução, com o caminho absoluto:
  - no `win32`: `wsl.exe -e bash -lc 'command -v agent-browser'`, o que cobre instalação via nvm ou prefixo npm fora do PATH não interativo;
  - no Linux: `command -v agent-browser`.
- chama `wsl.exe -e bash -lc '"$0" "$@"' <caminho absoluto> …args` no `win32`, com shell de login para o `node` do nvm também estar no PATH, e `<caminho absoluto> …args` no Linux. Os argumentos são passados como array, sem montar string de shell e sem escaping;
- da saída de `command -v`, usa só a última linha não vazia, para ignorar o ruído do profile. Requisito no README: `node` e `agent-browser` precisam estar visíveis num `bash -lc` não interativo (por exemplo, com o nvm carregado em `~/.profile`, ou com o node instalado fora do nvm);
- a mesma função de resolução é exportada (`resolveAgentBrowser()`) e reaproveitada pelo pré-check do `scripts/e2e.mjs`;
- faz parse do JSON e lança erro se `success` for `false`.

**Funções expostas pelo helper:**

| Função | Comando |
|---|---|
| `open(path)` | `open http://127.0.0.1:4317<path>` |
| `click`, `fill`, `press`, `upload`, `drag` | os comandos de mesmo nome do agent-browser |
| `text(sel)`, `count(sel)` | `get text`, `get count` |
| `evalJs(js)` | `eval` |
| `theme('light' \| 'dark')` | `set media <tema>` |
| `reducedMotion()` | `set media light reduced-motion` |
| `viewport(w, h)` | `set viewport` |
| `reload()` | `reload` |
| `focus(sel)` | `focus` |
| `attr(sel, nome)` / `styles(sel)` | `get attr <nome>` / `get styles` |
| `opacityOf(sel)` | `evalJs("getComputedStyle(document.querySelector(<sel>)).opacity")` convertido para número |
| `dragBy(sel, dx, dy)` | `get box <sel>` → centro (cx, cy); `mouse move cx cy`, `mouse down`, 10 `mouse move` intermediários lineares até (cx+dx, cy+dy), `mouse up`; espera 300 ms (respeita a distância de ativação do dnd-kit) |
| `scrollTo(y)` | `evalJs("window.__lenis ? window.__lenis.scrollTo(<y>, { immediate: true }) : window.scrollTo(0, <y>)")`, depois `evalJs("window.ScrollTrigger && window.ScrollTrigger.update()")` e espera o assentamento: polling via `evalJs` a cada 100 ms de `JSON.stringify([scrollY, ...(window.ScrollTrigger ? ScrollTrigger.getAll().map(t => (t.animation ? t.animation.progress() : t.progress).toFixed(3)) : [])])` até o mesmo valor aparecer em 3 leituras seguidas, com mínimo de 1000 ms quando a página tem ScrollTrigger e timeout de 5 s (estourou: o teste falha com "scroll não assentou") |
| `scrollSection(nome, fração)` | calcula `y` via `evalJs`: `el = document.querySelector('[data-scroll-section="<nome>"]')`; `topo = (el.closest('.pin-spacer') ?? el).getBoundingClientRect().top + scrollY`; `y = topo + fração × distância`, com distância = `3 × innerHeight` para `swarm` (end `+=300%`) e `1.5 × innerHeight` para `preview` (end `+=150%`); depois `scrollTo(y)` |
| `close()` | `close`, no `afterAll` de cada arquivo |

**Ganchos de teste no código da landing:** a moldura da prévia leva `data-preview-frame`; `window.__lenis = lenis` e `window.ScrollTrigger = ScrollTrigger` (registrados ao montar a landing e removidos ao desmontar); as seções levam `data-scroll-section="swarm"` e `data-scroll-section="preview"`; cada bloco do enxame leva `data-swarm-block="<1..12>"`; o HUD leva `data-swarm-hud` com o texto "8 agentes · {k}/12 camadas".

**Caminhos:** caminhos de arquivo passados ao agent-browser (screenshot, upload, vídeo) são convertidos de `C:\…` para `/mnt/c/…` com `wsl.exe wslpath -a` no Windows. No Linux, passam sem conversão.

**`snap(name)`:** para cada tema, `theme(t)` + `reload` + `screenshot <docs/phase-reports/fase-<n>/<name>-<t>.png>`. A fase vem de `FACULDOUG_PHASE`.

**`axe()`:**
1. `evalJs` injeta `<script src="http://127.0.0.1:4400/__axe.js">`, servido pelo mock a partir de `node_modules/axe-core/axe.min.js`, e aguarda o `onload`.
2. `evalJs("axe.run().then(r => r.violations.filter(v => ['serious','critical'].includes(v.impact)).map(v => v.id))")`.
3. Falha se a lista não vier vazia.
4. `axe({ skipContrast: true })` passa `{ rules: { 'color-contrast': { enabled: false } } }` ao `axe.run` e só é usado nas rotas portadas dos designs (§13.4 "Contraste").

**`record(path, fn)`:** `record start <path>`, executa `fn`, depois `record stop`. Usado no AC5.2.

**`globalSetup`:** substitui o antigo webServer.
- sobe `pnpm mock` e o servidor com o ambiente de §10;
- aguarda `GET /api/health` com os headers de §7.2, com timeout de 30 s;
- no teardown, encerra os dois processos.

**Antes de cada teste,** o `beforeEach` roda a sequência de §10: reset, logout, login via API e, a partir da F1.5, a espera da sincronização ociosa.

## 11. Anotações (Fase 3)

**Mural:**
- área de 2400 × 1600 px, rolável, com fundo de pontilhado sutil;
- cada post-it tem o atributo `data-note-id="<id>"`, mede 220 × 200 px, cor de papel e leve rotação determinística (`((id * 37) % 7) - 3` graus);
- a sombra é mais forte durante o arraste.

Cores de papel (claro / escuro):

| Cor | Claro | Escuro |
|---|---|---|
| amarelo | `#FFF1A8` | `#5C5121` |
| rosa | `#FFC7DD` | `#5E2741` |
| lilas | `#DCD2FF` | `#3B2F6B` |
| verde | `#C9F0D9` | `#1F4A39` |
| azul | `#CDE6FF` | `#1E3D5C` |
| pessego | `#FFD9C4` | `#5E3626` |

O texto do post-it usa `#1B1B1F` no tema claro e `#F3EEF8` no escuro; o teste exige ≥ 4.5:1.

**Interação:**
- `@dnd-kit/core` com `DndContext` e `useDraggable`;
- ao soltar, grava `x` e `y` e faz `z = max(z) + 1`, com `PATCH` otimista;
- posição limitada à área do mural.

**Criar:**
- o botão "Nova anotação" cria um post-it no centro da área visível, com a cor `amarelo`, e abre a edição;
- editar é feito com duplo clique ou Enter no foco: `textarea` com limite de 2000 caracteres;
- o post-it é salvo ao perder o foco.

**Menu do post-it** (`dropdown-menu`):
- cor;
- "Ligar a uma cadeira", com select das cadeiras atuais;
- "Definir data", com input de data (a partir da Fase 5, o seletor de data de §13.4 item 5);
- fixar e desafixar;
- excluir, com confirmação.

**Selos no post-it:** nome curto da cadeira e data, quando houver.

**Abaixo de 1024 px:** sem arrastar. Os post-its aparecem em coluna, ordenados por `pinned` decrescente e depois `updated_at` decrescente.

**Acessibilidade:**
- cada post-it é focável;
- as setas movem 16 px (Shift: 64 px);
- `aria-label` = primeiras 60 letras do texto.

**Integração com outras telas:**
- post-its com `due_date` aparecem no Calendário;
- post-its com `course_id` aparecem no Detalhe da cadeira até a Fase 4; a partir da Fase 5 ficam só no mural (§13.4 item 11);
- os `pinned` aparecem no Início até a Fase 4; a partir da Fase 5, ficam só no mural (§13.4 item 12);
- a partir da Fase 5, os post-its com `due_date` aparecem também no "Calendário da Semana" do Início, onde o clique marca e desmarca `done` (§13.4 item 12); `done` não muda o visual do mural nem do Calendário.

## 12. Entrega de trabalho (Fase 4)

**Escopo:** tarefas `assign` cujo formulário tem o gerenciador de arquivos (`files_filemanager`). Tarefa com texto online, ou sem filemanager, mostra só "Abrir no Moodle".

**Spike inicial (obrigatório, só leitura):**
- `pnpm smoke:live --submission-form <cmid>`, com uma tarefa pendente escolhida pelo aprovador;
- imprime os nomes dos campos ocultos, `maxfiles`, `accepted_types`, `maxbytes`, a presença do repositório `upload` e a presença do botão de envio para avaliação.
- Compare com a fonte primária do Moodle (`repository/repository_ajax.php`, `repository/draftfiles_ajax.php` e `mod/assign/view.php` no branch estável correspondente).
- Se um parâmetro divergir do texto abaixo, **PARKED** com o diff.

**Leitura do formulário** (`moodle/parsers/submission-form.ts`), a partir de `GET /mod/assign/view.php?id=<cmid>&action=editsubmission`:
- o `form` com `action` terminando em `/mod/assign/view.php` e `method=post`: todos os `input[type=hidden]` (`name → value`) e o `files_filemanager` (o `itemid` do rascunho);
- das opções JSON do filepicker no HTML:
  - `client_id`, `maxfiles`, `maxbytes`;
  - `accepted_types`: a união de todos os itens que começam com `.`. Se a união ficar vazia, ou se aparecer `*`, aceita qualquer tipo (no Moodle, lista vazia significa sem restrição);
  - `ctx_id` (o `context.id` das opções);
  - o `id` do repositório cujo `type` é `upload`;
- os arquivos já presentes no rascunho: `options.list`, um array, com o `filename` de cada item;
- a declaração no próprio formulário de edição: o checkbox `submissionstatement` e o texto do rótulo dele. Ele só aparece quando a tarefa não usa rascunhos; nesse modo, salvar já é a entrega e não existe botão de envio para avaliação.

**Fluxo de envio** (`MoodleClient.submitFile(cmid, file: {name, bytes, mime})`):
1. Lê o formulário. Valida a extensão contra `acceptedTypes` e o tamanho contra `maxbytes`; falhou, `SubmissionError('invalid_file')`. Se `maxfiles > 1`, o rascunho já tem `maxfiles` arquivos e nenhum deles tem o nome do novo arquivo, `SubmissionError('too_many_files')`.
2. **Remoção:** POST `/repository/draftfiles_ajax.php?action=delete` com `sesskey`, `client_id`, `itemid`, `filepath=/` e `filename=<existente>`, só nestes casos:
   - `maxfiles = 1` e já existe arquivo no rascunho: remove esse arquivo;
   - `maxfiles > 1` e já existe no rascunho um arquivo com o nome do novo: remove só esse.

   Nos outros casos nada é removido, e o upload só adiciona.
3. **Upload:** POST multipart `/repository/repository_ajax.php?action=upload` com os campos:
   - `repo_upload_file` (o arquivo), `sesskey`, `repo_id` (o do upload), `itemid`;
   - `author` (o firstName), `savepath=/`, `title=<nome>`;
   - `ctx_id`, `client_id`, `maxbytes`, `areamaxbytes=-1`, `env=filemanager`.

   Resposta JSON com `error`: `SubmissionError('upload_failed', error)`.
4. **Salvar:** POST `/mod/assign/view.php`, form-urlencoded, com todos os campos ocultos lidos (`action=savesubmission`), `files_filemanager=<itemid>` e `submitbutton=Salvar mudanças`. Quando `statementOnSave`, inclui também `submissionstatement=1`, e só se o usuário aceitou a declaração no passo Revisar.
5. **Verificar:** relê `view.php?id=<cmid>` (§6.5). O arquivo precisa aparecer em `files`; senão, `SubmissionError('not_persisted')`.
6. **Leitura da declaração** (só leitura, antes do passo 4 da interface e só quando a página de status tem o botão ou link `action=submit`): GET `view.php?id=<cmid>&action=submit` e leitura do formulário de confirmação, devolvendo se o checkbox `submissionstatement` existe e o texto do rótulo dele. Nenhuma requisição de escrita.
7. **Envio para avaliação** (só quando a página de status tem o botão ou link `action=submit` e o usuário confirmou na interface):
   - GET `view.php?id=<cmid>&action=submit`;
   - lê o formulário de confirmação (campos ocultos + checkbox `submissionstatement`, se existir);
   - POST com `submissionstatement=1` quando exigido;
   - relê o status. `submitted` precisa ficar `true`.

**API:**
- `GET /api/assignments/:cmid/submission-form` → `{supported: boolean, acceptedTypes: string[], maxBytes: number, maxFiles: number, existingFiles: string[], requiresSubmitForGrading: boolean, requiresStatement: boolean, statementText: string|null, statementOnSave: boolean}`. `statementOnSave` é `true` quando o formulário de edição tem o checkbox `submissionstatement`; nesse caso `statementText` vem desse formulário e `requiresSubmitForGrading` é `false`.
- `POST /api/assignments/:cmid/submission` (multipart `file`, campo `confirm=true` obrigatório, e `acceptStatement=true` obrigatório quando `statementOnSave`; faltando um deles, 400 sem nenhuma requisição de escrita) → `{status: AssignmentStatus}`.
- `GET /api/assignments/:cmid/submit-for-grading-form` → `{requiresStatement: boolean, statementText: string|null}`. Executa só o passo 6 do fluxo (apenas GETs).
- `POST /api/assignments/:cmid/submit-for-grading` com `{confirm: true, acceptStatement: boolean}` → `{status: AssignmentStatus}`.

O tamanho máximo do upload aceito pelo servidor local é `min(maxBytes, 100 MB)`.

**Interface:**
- botão "Entregar" no card da tarefa (Detalhe da cadeira e "Vence primeiro");
- a `dialog` tem quatro passos:
  1. **Escolher arquivo:** arrastar e soltar ou selecionar, com os tipos e o tamanho máximo exibidos. `too_many_files` bloqueia neste passo com "A tarefa já tem o máximo de N arquivos. Remova um no Moodle antes de enviar.", com N = `maxFiles`.
  2. **Revisar:** cadeira, tarefa, prazo, nome e tamanho do arquivo, e um destes avisos:
     - `maxFiles = 1` com arquivo existente: "O arquivo atual no Moodle será substituído.";
     - `maxFiles > 1` com arquivo existente de mesmo nome: "O arquivo "<nome>" no Moodle será substituído.";
     - `maxFiles > 1`, nome novo e rascunho com arquivos: "O arquivo será adicionado aos que já estão no Moodle.";
     - rascunho vazio: nenhum aviso.

     Quando `statementOnSave`, mostra também `statementText`, o checkbox obrigatório e o aviso "Este envio já conta como entregue.". O botão "Enviar" fica desabilitado até o checkbox ser marcado.
  3. **Enviar:** progresso; depois o resultado com o status lido do Moodle.
  4. **Enviar para avaliação:** só se `requiresSubmitForGrading`. Ao abrir, chama `GET /api/assignments/:cmid/submit-for-grading-form`, com skeleton enquanto carrega. Mostra o `statementText` devolvido e o checkbox obrigatório quando `requiresStatement`, mais o aviso "Depois de enviado para avaliação, você não poderá alterar o envio." Se a leitura falhar, mostra o erro e o botão do passo fica desabilitado.
- Nenhum passo de escrita acontece sem clique explícito no botão daquele passo.

**Testes:**
- integração completa contra o cenário `submission` do mock;
- teste real só na auditoria, com o aprovador presente escolhendo a tarefa. O auditor **não** faz envio real sem essa autorização explícita e específica.

## 13. Landing (Fase 5) e Fase 6

### 13.1 Landing (`/` não autenticado e `/sobre`)

> **Substituída por §13.4** (port dos designs do aprovador). O texto abaixo fica só como histórico e não é executado.

Geral:
- Lenis ativo **só** nesta rota, criado ao montar e destruído ao desmontar, e integrado ao ScrollTrigger: `lenis.on('scroll', ScrollTrigger.update)` mais `gsap.ticker.add(t => lenis.raf(t * 1000))`;
- todo dado mostrado vem de `routes/landing/demo-data.ts` (fictício: aluna "Ana", cadeiras inventadas);
- nenhuma marca ou logo da Unipampa.

Seções, em ordem:

1. **Navbar fixa:**
   - marca "faculdoug" e as âncoras "Como funciona", "Integrações" e "Recursos";
   - botão "Entrar", que leva a `/login`;
   - fundo translúcido com `backdrop-blur` depois de 40 px de scroll.
2. **Hero:**
   - o fundo é o `MeshGradient` do tema ativo, recortado em diagonal na base (`clip-path: polygon(0 0,100% 0,100% 78%,0 100%)`), à moda do hero de referência;
   - à esquerda, o título em Instrument Serif 88 px (56 px no mobile), "Sua faculdade inteira, num lugar só.", com SplitText em palavras;
   - abaixo do título, o subtítulo "Prazos do Moodle, faltas do GURI, anotações e lembretes. Tudo no seu computador, com o seu login.";
   - botões "Entrar" (primário) e "Como funciona" (secundário, rola até a seção 2);
   - à direita, o componente `iphone` com a tela Início em miniatura (dados de demo), sobreposto a um `safari` com o Calendário de demo atrás e deslocado.
3. **"Construído enquanto você rola"** (enxame de cursores):
   - a seção tem altura de 100vh (sem `position: sticky`) e é fixada **só** por `ScrollTrigger.create({ trigger: section, pin: true, pinSpacing: true, start: 'top top', end: '+=300%', scrub: 0.6 })`, o que dá 400vh de rolagem total;
   - o palco é uma tela de editor com uma mini-interface de 12 blocos (`b1…b12`) em grade CSS: navbar, saudação, card "Vence primeiro", 3 itens de prazo, 3 cards de frequência, post-it, sino e calendário;
   - cada bloco começa com `opacity 0` e `scale .96`.
   - **8 cursores** SVG de 18 px, cada um com um rótulo de cor fixo: `prazo #D83F87`, `faltas #376E6F`, `moodle #E98074`, `guri #44318D`, `notas #C99A2E`, `calendário #3B82C4`, `entrega #8E5BA8`, `aviso #4F8A5B`. O rótulo é um chip com fundo `--surface`, texto `--text` (12 px, peso 500) e um ponto de 8 px na cor do rótulo; o texto nunca fica sobre a cor.
   - **Timeline com 12 passos.** No passo `i`:
     1. o cursor `i % 8` vai até o canto superior esquerdo do bloco `i` (coordenadas medidas no `refresh` do ScrollTrigger);
     2. aparece uma caixa de seleção (borda de 1 px `--accent`) com a etiqueta `"{w} × {h}"` mostrando o tamanho real em px do bloco;
     3. o bloco anima para `opacity 1` e `scale 1`;
     4. a caixa some.
   - Os cursores ociosos derivam ±12 px por um PRNG com semente fixa (mulberry32, seed 7).
   - O HUD inferior mostra "8 agentes · {k}/12 camadas", com uma barra presa ao progresso.
   - **Com `prefers-reduced-motion` ou largura < 768 px:** sem pin e sem cursores; os blocos aparecem com fade simples ao entrar na viewport.
4. **"Seu semestre por dentro"** (prévia):
   - a seção tem altura de 100vh (sem `position: sticky`) e é fixada por `ScrollTrigger` com `pin: true, pinSpacing: true, start: 'top top', end: '+=150%', scrub: true`;
   - a prévia do dashboard é feita com os **componentes reais** de `/app` alimentados por dados de demo;
   - transição com scrub: `rotateX 28° → 0`, `scale .86 → 1`, `y 80 → 0`, `perspective 1200px`.
5. **"Conecta com o que você já usa"** (integrações):
   - o nó central é a marca; os nós em volta são GURI, Moodle e WhatsApp, este com o selo "em breve";
   - `animated-beam` liga cada nó ao centro, e o feixe do WhatsApp fica em `--text-muted` com opacidade `.5`.
6. **"Tudo que importa"** (bento), com 5 cards de `bento-grid`:
   - Prazos: contagem regressiva ao vivo, com dados de demo;
   - Frequência: anel animado de 0 a 92% ao entrar na viewport;
   - Anotações: 3 post-its empilhados;
   - Entrega pelo app: card de upload;
   - Lembretes: pilha de notificações.
7. **CTA final e rodapé:**
   - o título "Pronto para ver tudo num lugar só?" e o botão "Entrar";
   - o rodapé: "Projeto independente de um aluno. Não é um sistema oficial da Unipampa." mais o ano.

**Desempenho:**
- GSAP, Lenis e Paper Shaders ficam fora dos chunks de `/app`. O script `pnpm --filter web check:chunks` lê `dist/.vite/manifest.json` (com `build.manifest: true`) e falha se algum chunk alcançável a partir das rotas `/app/*` importar `gsap`, `lenis` ou `@paper-design`.
- Em telas sem foco, o shader pausa (`IntersectionObserver`).
- Com `prefers-reduced-motion`, todo `MeshGradient` (login e landing) roda com `speed: 0`, como imagem estática, e expõe `data-shader-speed="0"`.

### 13.2 WhatsApp (Fase 6A)

**Conexão:**
- `baileys` em `apps/server/src/whatsapp/`, com o estado de autenticação em `<dataDir>/whatsapp-auth/` via `useMultiFileAuthState`;
- no Linux, o diretório é criado com `chmod 700`;
- o diretório está no `.gitignore` por garantia, mas fica fora do repositório de qualquer forma.
- **Modelo:** o aluno conecta um **número secundário** escaneando o QR em Configurações → WhatsApp. O app envia as mensagens **desse** número para o número pessoal informado (E.164, `^\+\d{10,15}$`).

**API:**
- `GET /api/whatsapp` → `{state: 'disconnected'|'qr'|'connecting'|'connected', qrDataUrl: string|null, destination: string|null, enabled: boolean}`;
- `POST /api/whatsapp/connect`;
- `PUT /api/whatsapp/settings {destination, enabled}`;
- `POST /api/whatsapp/test`, que envia "faculdoug conectado ✅";
- `DELETE /api/whatsapp`, que faz logout e apaga o diretório de autenticação.

**Envio (fila derivada do banco, sem fila em memória):**
- ao habilitar (`enabled` passa a `true`), grava `meta.whatsapp_enabled_at = now`;
- **elegível** = notificação com `created_at >= whatsapp_enabled_at`, kind em `deadline_24h`, `feedback`, `new_assignment` ou `attendance_risk`, e `whatsapp_sent_at IS NULL`. Notificações anteriores à habilitação nunca são enviadas;
- **tick a cada 60 s:** fora da janela de silêncio (22:00–07:00, America/Sao_Paulo) e abaixo do limite diário, envia os elegíveis em ordem de `created_at` e marca `whatsapp_sent_at`. Como a fila vem do banco, reiniciar o servidor não perde nada;
- **resumo diário** com os prazos das próximas 72 h, enviado só se houver algum, no primeiro tick com hora local ≥ 08:00 e < 22:00 em que `whatsapp_last_digest_date` seja diferente de hoje. Se o servidor iniciar às 09:00, o resumo sai às 09:00. `meta.whatsapp_last_digest_date` só é gravada quando o resumo é **enviado**. Sem prazos, nada é gravado e o tick seguinte reavalia: um prazo que surja às 15:00 gera o resumo às 15:00. O resumo passa à frente da fila e conta no limite; se o limite do dia já foi atingido, o resumo do dia é suprimido. Texto: `*Prazos das próximas 72 h*` seguido de uma linha por prazo, no formato `• {nome} · {curso} · {dd/MM HH:mm}`;
- **limite de 20 mensagens por dia:** `enviadasHoje = COUNT(notifications com whatsapp_sent_at no dia local) + (whatsapp_last_digest_date = hoje ? 1 : 0)`. A mensagem de teste não conta. O excedente fica pendente e sai no dia seguinte, a partir das 07:00, pela mesma ordem;
- `whatsapp_sent_at` garante que nada é enviado duas vezes.

**Formato:** texto puro, `*{título}*\n{corpo}\n{url}`.

**Conexão perdida:** o estado vira `disconnected` e é criada a notificação interna `sync_error` com o título "WhatsApp desconectado", o corpo "Reconecte em Configurações → WhatsApp." e dedupe `wa:disc:<yyyy-mm-dd>`.

**Aviso fixo na tela:** "Integração não oficial. Use um número secundário: o WhatsApp pode bloquear números que usam automação."

### 13.3 Android (Fase 6B)

**Projeto:**
- `apps/mobile` com Capacitor 7, `appId: 'app.faculdoug'`, `appName: 'faculdoug'` e `webDir` = `../web/dist-mobile`;
- só Android; os pré-requisitos (JDK 21 e Android SDK) ficam documentados no README.

**Build web:** `VITE_RUNTIME=mobile vite build --outDir dist-mobile`. Com `VITE_RUNTIME=mobile`, `src/lib/api.ts` reexporta `api.mobile.ts`, que implementa as **mesmas** funções chamando `core/queries` e `core/sync` em processo.

**Adaptadores em `apps/mobile/src/`:**
- `CapacitorHttpClient`: implementa `HttpClient` com `CapacitorHttp.request`, com cookies nativos (`CapacitorCookies` habilitado em `capacitor.config.ts`) e redirects seguidos pelo nativo;
- `CapacitorDbAdapter`: implementa `DbAdapter` com `@capacitor-community/sqlite`, usando as mesmas migrations;
- `SecureCredentialStore`: guarda a credencial com `@aparajita/capacitor-secure-storage`.

**Spike inicial (obrigatório, só leitura):** um build de debug no emulador ou no celular do aprovador, com uma tela de diagnóstico que:
1. faz login real no Moodle e no GURI e mostra as contagens;
2. faz uma requisição a `/pta/diario/` do GURI **sem cookie de sessão** (com o cookie removido antes) e confirma que `res.url` final contém `mensagemNaoLogado`;
3. confirma que o corpo chega como bytes e que `text('iso-8859-1')` de um diário contém a string "Aulas lançadas" com o "ç" correto.

Se qualquer um dos três falhar, **PARKED**.

**Sincronização:**
- ao abrir e no evento `resume`, se a última execução tiver mais de 15 minutos;
- puxar para atualizar (pull-to-refresh) no Início força a sincronização;
- não há sincronização em segundo plano.

**Lembretes locais:**
- depois de cada sincronização, cancela os agendados e reagenda com `@capacitor/local-notifications`, para cada prazo pendente, em `dueAt - 72h` e `dueAt - 24h`, quando estiverem no futuro (máximo de 50);
- além disso, uma notificação local imediata para cada notificação interna criada naquela sincronização com kind `new_assignment`, `feedback`, `attendance_risk` ou `new_absence`.

**Rotas:** sem landing. `/` leva a `/login` ou `/app`. WhatsApp e autostart não existem no mobile; a seção some de Configurações.

**Entrega no mobile:** `api.mobile.ts` implementa `getSubmissionForm` devolvendo sempre `{supported: false, …}`. A interface mostra então só "Abrir no Moodle". As funções de envio existem pela interface comum, mas lançam `Error('unsupported_on_mobile')`.

**Sair no mobile:** o logout de `api.mobile.ts` cancela todos os agendamentos de `LocalNotifications`, depois apaga o banco SQLite e a credencial do `SecureCredentialStore`, nessa ordem.

**Permissões:**
- no primeiro login, o app pede `POST_NOTIFICATIONS` (Android 13+) via `LocalNotifications.requestPermissions()`;
- sem permissão, Configurações mostra "Notificações desativadas" e um botão para pedir de novo;
- os agendamentos usam o modo inexato (`allowWhileIdle: true`, sem alarme exato), com tolerância de até 15 minutos aceita no AC6.4.

**Distribuição:**
- `pnpm --filter mobile build:apk` gera o APK de debug assinado com a chave de debug, em `apps/mobile/android/app/build/outputs/apk/debug/`;
- a instalação é manual; não há loja.

### 13.4 Port dos designs do aprovador (Fase 5, prevalece)

O aprovador entregou o visual pronto das telas. O código está versionado em `docs/designs/`, já sem nenhum dado pessoal real:

| Pasta | Conteúdo | Destino no app |
|---|---|---|
| `docs/designs/landing/landingpage.html` | landing + modal de login, em HTML com Tailwind v3 por CDN | rota `/` (não autenticado) e `/sobre`; o modal de login também é a tela `/login` |
| `docs/designs/inicio/InicioScreen.tsx` | Início (até a emenda F5.9) | `/app` |
| `docs/designs/inicio-v2/inicio.html` e `InicioScreen.tsx` | novo Início (emenda F5.9); o `.html` é a fonte da marcação e do visual do Início | `/app` |
| `docs/designs/cadeiras/CadeirasScreen.tsx` | Cadeiras | `/app/cadeiras` |
| `docs/designs/calendario/CalendarioScreen.tsx` | Calendário | `/app/calendario` |
| `docs/designs/horas/HorasScreen.tsx` | Horas | `/app/horas` |
| `docs/designs/anotacoes/AnotacoesScreen.tsx` | Anotações | `/app/anotacoes` |
| `docs/designs/notificacoes/NotificacoesScreen.tsx` | Notificações (emenda F5.7) | `/app/notificacoes` |
| `docs/designs/configuracoes/ConfiguracoesScreen.tsx` | Configurações (emenda F5.7) | `/app/configuracoes` |
| `docs/designs/cadeira-detalhe/CadeiraDetalheScreen.tsx` | Detalhe da cadeira (emenda F5.8) | `/app/cadeiras/:id` |
| `docs/designs/grade-curricular/GradeCurricularScreen.tsx` | Grade curricular de Engenharia de Software (emenda F5.8) | `/app/grade` |
| `docs/designs/{inicio,cadeiras,calendario,horas,anotacoes,notificacoes,configuracoes}/<tela>.html`, `docs/designs/cadeira-detalhe/cadeira_detalhe.html` e `docs/designs/grade-curricular/grade_curricular.html` | prévia estática que o aprovador aprovou, em HTML com Tailwind v3 por CDN (sem dado real; o vidro líquido deriva do React Bits, §4) | **fonte da marcação e do visual** das nove telas e do `AppShell` (o Início passa a vir de `inicio-v2/`, item 12; `inicio/inicio.html` segue como fonte dos globais do item 2) |
| `docs/designs/*/tokens.css` | tokens de cor dos dois temas (idênticos em todas as pastas que os têm) | `src/styles/tokens.ts` e `tokens.css` |

**Duas fontes por tela (emenda F5.6).** O `.html` de cada tela é a prévia que o aprovador viu e aprovou, e **prevalece no visual**: cores de cada elemento, variáveis `--glass-*` e `--*-tint`, vidro (`.glass-surface`, `.glass-sidebar`, `.glass-btn`, `.glass-btn-primary`, `.meta-glass-pill`, `.meta-glass-control`, estados do item de navegação), sombras, gradientes, espaçamentos, raios, tamanhos de fonte, fundo (item 9) e animações de entrada. O `.html` é também a fonte da **marcação** (decisão do aprovador): o executor copia o HTML de cada tela, incluindo os trechos que o script do `.html` monta por template, e o converte em JSX com as mesmas tags, classes, estilos inline, textos e animações; depois troca só os dados fixos pelos dados da API (item 1). O código já portado do `.tsx` que divergir do `.html` é substituído pelo do `.html`, e nada herda padding, borda nem anel dos componentes shadcn que o `.html` não tenha. O `.tsx` serve só de referência para nomes de props e tipos. Um elemento do `.html` sem dado na API fica de fora, sem placeholder (item 1). Um elemento que o `.html` não tem e que §8.4, §11 ou §12 exigem (por exemplo, o fluxo de entrega e o dropdown do sino) entra no estilo dos elementos vizinhos do `.html`, e o relatório da fase lista cada caso. **Contraste:** as cores ficam exatamente as dos `.html` e do `landingpage.html`, e a regra `color-contrast` do axe não é verificada nas rotas portadas (`/`, `/sobre`, `/login`, `/app`, `/app/cadeiras`, `/app/calendario`, `/app/horas`, `/app/anotacoes`, `/app/notificacoes`, `/app/configuracoes`, `/app/cadeiras/:id`, `/app/grade`); as demais regras do axe continuam valendo (§10.1, helper `axe`). Critério de aceite: cada tela do app, aberta ao lado do `.html` no mesmo tema e na mesma largura, fica visualmente igual a ele, mudando só os dados. O aprovador compara o resultado com os arquivos originais dele.

**Regra geral:** o executor **porta o código como está**: mesma marcação, mesmas classes, espaçamentos, raios, sombras, textos, ícones e animações. Não redesenha, não reinterpreta e não "melhora" o visual. O que esta seção não lista como adaptação permitida fica idêntico ao arquivo de origem. Esta seção prevalece sobre os valores de cor de §8.3, sobre o visual de §8.4 e §8.5 e sobre §13.1 (seções da landing). O comportamento de §8.4, §8.5, §11 e §12 continua valendo, salvo onde esta seção diz o contrário.

**Adaptações permitidas (e só estas):**

1. **Dados:** cada prop que a tela recebe é ligada às queries de `src/lib/api.ts` e aos DTOs de `api-types.ts`. Valores padrão escritos no código (`studentName = "Ana"`, listas de exemplo) saem; nada de dado fixo nas telas do app, exceto a grade curricular de Engenharia de Software (item 11). O cumprimento usa `firstName` do dashboard, e `greetingLabel` é "Bom dia" (05:00–11:59), "Boa tarde" (12:00–17:59) ou "Boa noite" (18:00–04:59) no fuso de §6.
   - Elementos do design sem dado na API ficam de fora, sem placeholder. Isso vale para os chips de filtro por dia de "Próximos 14 dias", que filtram só no cliente e por isso ficam, e para a busca em "Anteriores" de Cadeiras, que filtra no cliente pelo nome e também fica. Ficam de fora: categorias fixas de Horas sem correspondência nos dados, o código e o semestre de cada pedido de horas quando o DTO não os tiver, e qualquer contagem que a API não forneça.
   - O ícone de cada cadeira é o padrão do design (`Layers`) para todas.
   - Em todas as telas (Início `PinnedNote`, Calendário `CalendarNote`, Anotações), `courseLabel` é o nome de exibição da cadeira de `courseId` e `dateLabel` é `dueDate` formatado `dd/MM/yyyy`; sem cadeira ou sem data, o rótulo correspondente não aparece.
   - **Horas:** adaptações permitidas no `HorasScreen.tsx`: `HourCategoryId` vira `string`; `getCategoryIcon` sai e o ícone é sempre `Award`; `categoryId` e `categoryLabel` saem de `HourRequestItem`; `selectedCategory`, o filtro de solicitações e os chips saem, e os cards de categoria viram `div` sem `onClick`, `aria-pressed` nem anel de seleção; `goalHours` vira opcional (`goalHours?: number`). Cada grupo de `aggregateHourGroups(groups)` (`lib/format.ts`) vira uma `HourCategorySummary` com `id` = `grupo`, `name` e `shortLabel` = `grupo`, `approvedHours` = `chAprovada`, `requestedHours` = `chSolicitada`, `goalHours` = `targets[grupo]` e `tone` cíclico na ordem `success, primary, accent2, warning, muted`. Sem meta, o card omite "meta N h", a barra e o percentual; se nenhum grupo tem meta, o resumo do topo mostra só "{N} h aprovadas", sem barra nem percentual. Cada `HourRequest` vira `HourRequestItem` com `code` = `codigo`, `title` = `titulo`, `requestedHours` = `cargaSolicitada`, `approvedHours` = `cargaAprovada ?? 0` e `status` como vem do GURI; `semester` não aparece. Complementos: `goalHours` igual a 0 conta como sem meta; com meta em parte dos grupos, o total aprovado e a barra do topo consideram só os grupos com meta; o `<p>` com `categoryLabel · semester` de cada solicitação sai, e a descrição do dialog vira "Código #{code}"; o wrapper da lista fica sem `key` de categoria, e o texto vazio vira "Nenhuma solicitação registrada."; `RequestStatus` vira `string`, e status desconhecido usa o tom e o ícone de "Em análise".
   - **Atributos de teste:** o executor PODE acrescentar atributos `data-*` aos elementos portados para os E2E. Isso não conta como mudança de marcação.
2. **Tokens:** `tokens.ts` e `tokens.css` passam a ter os valores de `docs/designs/inicio/tokens.css`, nos dois temas, com a classe `.dark` (no lugar de `html.dark`). Entram também em `tokens.ts` e `tokens.css`, nos dois temas, com os valores do `<style>` de `inicio.html`, as variáveis `--glass-bg`, `--glass-sidebar`, `--glass-btn`, `--glass-btn-shadow`, `--glass-nav-active`, `--glass-nav-active-shadow`, `--glass-nav-hover`, `--glass-primary-shadow`, `--glass-card-shadow`, `--hero-tint`, `--card-warn-tint`, `--card-danger-tint` e `--card-ok-tint`. Os `.html` divergem entre si em alguns desses valores e nas classes de vidro (por exemplo, `--glass-bg` claro é 0.72 em `inicio.html`, 0.76 em `calendario.html` e 0.78 em `horas.html`; `.glass-surface` de `horas.html` usa `var(--surface)` sem `backdrop-filter`; `.meta-glass-*` usam `saturate(150%)` ou `saturate(170%)`). Cada tela usa os valores do seu próprio `.html`: os de `inicio.html` são os globais, e cada valor diferente em outro `.html` (variável ou regra das classes de vidro) entra como override num CSS escopado da tela, sob `[data-screen="<tela>"]` no contêiner da rota (`inicio`, `cadeiras`, `calendario`, `horas`, `anotacoes`, `notificacoes`, `configuracoes`, `cadeira-detalhe`, `grade`). Variável ou classe que um `.html` não define (por exemplo, `--glass-bg` em `anotacoes.html`) fica com o valor global. Variável que só um `.html` define (por exemplo, `--warning-ring`, `--*-soft` e `--hero-ring-card-*` em `cadeira_detalhe.html`, `--area-*`, `--prereq-*` e `--block-*` em `grade_curricular.html`) entra só no escopo `[data-screen]` dessa tela, com os valores do `.html` nos dois temas, e o mesmo vale para `--ring` e para as classes de vidro que esse `.html` redefine. Cada texto usa a cor que o `.html` usa (por exemplo, os rótulos "Atenção", "Em risco" e "Em dia" ficam na cor de status, sem pílula). As correções de contraste que esta seção impunha antes (`--accent` nunca como texto, `--primary` trocado por `--accent-2` no tema escuro, status só sobre `--surface`) deixam de valer (emenda F5.6). O teste de tokens verifica ≥ 4.5:1 para `--text` e `--text-muted` sobre `--bg`, `--surface` e `--surface-2`, `--primary-fg` sobre `--primary`, `--primary` sobre `--surface` no tema claro, `--accent-2` sobre `--surface` e sobre `--accent`, e `--success`, `--warning` e `--danger` sobre `--surface`, nos dois temas. **Cores de cadeira:** os designs não usam cor por cadeira, e o port não as acrescenta; os pontos, bordas e destaques "na cor da cadeira" de §8.5 ficam substituídos pelo estilo do design. Os exports de mesh e `glassPanel` de `tokens.ts` ficam até a F5.5, porque o login antigo ainda os usa.
3. **Moldura:** a sidebar, a topbar e a navegação móvel, repetidas nas cinco telas, viram um único `AppShell` com o visual do design. Dentro dele continuam, com o estilo do design, todos os comportamentos de §8.4: pill de sincronização com os três estados, botão Sincronizar, sino com dropdown das 8 últimas e "Ver todas", badge de não lidas, avisos persistentes de `authProblem` e de chaveiro, alternador de tema com as três opções (Claro, Escuro e Sistema) e a barra inferior abaixo de 1024 px com a sheet "Mais". A troca de tema por View Transitions do design fica, com fallback sem animação quando o navegador não suporta ou com movimento reduzido.
4. **Vidro:** o vidro vem dos `.html`, como está. O executor cria `components/app/Glass.tsx`, que aplica a classe `.glass-surface` dos `.html` e o mesmo `borderRadius` que cada uso passava. A regra global da classe é a de `inicio.html` (fundo `var(--glass-bg)`, `box-shadow: var(--glass-card-shadow)`, `backdrop-filter: blur(14px) saturate(150%)`, sem borda), e os overrides por tela do item 2 valem também para ela (em Horas, por exemplo, fundo `var(--surface)` sem `backdrop-filter`). As outras classes de vidro dos `.html` (`.glass-sidebar`, `.glass-btn`, `.glass-btn-primary`, `.meta-glass-pill`, `.meta-glass-control` e os estados do item de navegação) entram como CSS com os mesmos valores, nos elementos em que o `.html` as usa, incluindo as regras `html.svg-glass-ok .meta-glass-*`. Os filtros SVG de deslocamento do `.html` (`#meta-glass-dock` e `#meta-glass-btn`) e o script que monta os mapas e liga a classe `svg-glass-ok` entram como estão em `components/app/LiquidGlassFilters.tsx`, renderizado uma vez pelo `AppShell`; esse arquivo começa com o comentário `Derivado de React Bits (https://github.com/DavidHDev/react-bits), Copyright (c) 2026 David Haz, MIT + Commons Clause; ver LICENSE-react-bits.md` (§4). Com movimento reduzido nada muda, porque o filtro é estático.
5. **Anotações:** o visual do mural vem do design. O arrastar continua com `@dnd-kit` e as regras de §11 (rotação `((id*37)%7)-3`, setas 16/64 px, "Nova anotação" por botão, persistência), no lugar do `drag` do motion e da pilha de arrastar do design. Onde o design grava valor fixo, entra o comportamento de §11 com o visual do design:
   - "Ligar a uma cadeira" abre um submenu (o mesmo `DropdownMenu` do design) com as cadeiras do semestre atual e "Nenhuma";
   - "Definir data" abre o dialog de edição atual de §11 com o `input type="date"` e "Remover data"; a partir da emenda F5.9 (decisão do aprovador), o `input type="date"` nativo, cujo calendário o navegador desenha fora do padrão do app, é trocado por `components/app/DatePicker.tsx`, sem dependência nova (`date-fns`, §4): um campo no estilo dos campos do dialog, que mostra a data como `dd/MM/yyyy` (ou o placeholder "Escolha uma data") com o ícone `CalendarDays`, e que abre, logo abaixo dele, um painel `.glass-surface` com raio 14 px. O painel é o `Popover` do shadcn (§4), com portal, para não ser cortado pelo dialog. O painel tem o cabeçalho "{mês} de {ano}" (pt-BR, mês em minúscula, como em "novembro de 2026") com os botões `ChevronLeft`/`ChevronRight` (`aria-label` "Mês anterior" e "Próximo mês") no estilo `.meta-glass-control`; a linha D S T Q Q S S em `--text-muted`; e a grade de 6 semanas começando no domingo, em células de 36 × 36 px com o número em fonte 13 px semibold, como o número do dia do `calendario.html`. Os estados não existem no `.html` e ficam definidos aqui: dia de outro mês em `--text-muted` com opacidade 0.45; hoje com anel de 1.5 px em `--primary`; dia selecionado em círculo `--primary` com texto `--primary-fg` (o mesmo círculo do "hoje" do `calendario.html`); hover com fundo `var(--glass-nav-hover)`. No rodapé, "Limpar" (zera o valor) e "Hoje" (seleciona hoje) como botões de texto em `--accent-2`. Clicar num dia seleciona e fecha o painel; `Esc` e o clique fora fecham só o painel, sem mudar o valor, e devolvem o foco ao campo; o dialog continua aberto. Teclado: a estrutura é `role="grid"` (com `aria-label` "{mês} de {ano}") > `row` > `columnheader` (D S T Q Q S S) e `gridcell`; ao abrir, o foco vai ao dia selecionado ou, sem valor, a hoje; só o dia focado tem `tabIndex=0`; as setas movem um dia (cima e baixo, uma semana) e, ao passar do mês, o painel troca de mês; `PageUp` e `PageDown` trocam o mês, `Home` e `End` vão ao início e ao fim da semana, Enter ou espaço seleciona; cada `gridcell` tem `aria-label` "{d} de {mês} de {ano}" e `aria-selected`. O valor gravado continua `dueDate` no formato `YYYY-MM-DD` de §7.4, calculado no fuso de §6, e "Salvar" e "Remover data" do dialog não mudam;
   - "Excluir" pede confirmação com `AlertDialog` ("Excluir esta anotação?", botões "Cancelar" e "Excluir");
   - o limite de 2000 caracteres e o layout em coluna abaixo de 1024 px de §11 continuam.
6. **Estados que o design não desenha:** skeletons e "Buscando seus dados no Moodle…" antes da primeira sincronização, estados vazios de §8.5, o selo `sem-moodle` e o fluxo de entrega de §12 (botão "Entregar" abre o `SubmissionDialog` existente) entram com o visual do design (mesmos cards, tipografia e cores).
7. **Landing (`landingpage.html` → React):**
   - converte o HTML para componentes React em `routes/landing/`, mantendo seções, ordem, textos, classes e animações: botão de tema flutuante, hero com o shader de nuvens em WebGL e o wordmark FACULDADE→FACULDOUG, a prévia do dashboard, a seção "unificação", a seção open source e o rodapé (os textos do hero e das seções já foram ajustados aos recursos reais pelo auditor; a prévia do dashboard, na marcação e no JS com `subjectData` e afins, ainda mostra recursos que o app não tem e é substituída conforme o item abaixo; os nomes de cadeira e as notas (médias) que aparecem nela são fictícios);
   - classes do Tailwind v3 viram as equivalentes do Tailwind v4; a config inline (`tailwind.config`, como `lavender`) vira `@theme` no CSS da landing; `lucide` UMD vira `lucide-react`; as fontes do Google viram pacotes Fontsource (§4);
   - **a prévia do dashboard mostra só recursos que o app tem**, com dados de `routes/landing/demo-data.ts` (fictícios, aluna "Ana"): o card "Disciplinas da Grade" vira as cadeiras do semestre com frequência; "Progresso da Graduação" vira "Horas complementares" (aprovadas por grupo); "Horários da Semana" vira "Próximos prazos"; o card de calendário fica. Somem notas, "Já feitas", "A cursar", progresso do curso, a busca de matéria e os botões `subjects` ("Grade Curricular") e `schedule` ("Horários da Semana") da barra da prévia, com as views deles; ficam `overview` e `calendar`;
   - o comando `git clone` usa `https://github.com/doglaS2/faculdoug.git`; o link do rodapé aponta para o mesmo repositório;
   - o rodapé ganha a linha "Projeto independente de um aluno. Não é um sistema oficial da Unipampa.", no estilo do rodapé;
   - o shader pausa fora da viewport (IntersectionObserver) e fica parado (um quadro) com movimento reduzido, expondo `data-shader-speed="0"`; a landing inteira fica num chunk separado, carregado por `React.lazy`.
8. **Login (modal da landing):**
   - o botão "Entrar no sistema" abre o modal do design; `/login` renderiza o mesmo formulário e o mesmo painel em página cheia (para `?reauth=1` e para quem chega sem passar pela landing);
   - o campo vira "Matrícula" (`inputMode="numeric"`, `autocomplete="username"`), sem "ou e-mail institucional", porque o GURI e o Moodle só aceitam matrícula;
   - o envio chama `POST /api/session` e mostra as mensagens de erro exatas de §8.5 por código; sucesso leva a `/app`; `?reauth=1` preenche a matrícula; a nota "Sua senha fica só no chaveiro deste computador." entra abaixo do botão, no estilo do formulário.

9. **Fundo das telas (emenda F5.6):** o shader de nuvens em WebGL dos `.html` (`#cloud-shader-canvas` com a `.cloud-mask`, presente em Início, Cadeiras, Calendário e Horas) entra como `components/app/CloudBackdrop.tsx`, renderizado pelo `AppShell` em todas as rotas `/app/*` (a partir da emenda F5.9; antes, só em `/app`, `/app/cadeiras`, `/app/calendario` e `/app/horas`), com o mesmo shader, a mesma escala de resolução, a mesma máscara e a mesma transição entre claro e escuro do `.html`. Pausa com a aba oculta e fica num quadro parado com movimento reduzido; o `<canvas>` expõe `data-shader-speed`, com `"0"` quando parado. Nas telas cujo `.html` não tem o canvas (Anotações, Detalhe da cadeira, Grade, Notificações, Configurações e o novo Início), ele entra na mesma posição do `inicio/inicio.html` (faixa de 340 px no topo da coluna principal, atrás do conteúdo), e o padrão de pontos do mural (`.board-dot`) continua por cima dele. **Tom do tema claro (decisão do aprovador, emenda F5.9):** a linha `colLight` do shader passa a ser `vec3 colLight = mix(vec3(0.97,0.94,0.99), vec3(0.91,0.66,0.88), cloud*0.7);` (rosa-lilás); o tema escuro não muda. O aprovador confirma o tom no AC5.1. O `CloudBackdrop` não importa nada de `routes/landing/`.

10. **Notificações e Configurações (emenda F5.7):** seguem as mesmas regras das outras telas, com `notificacoes.html` e `configuracoes.html` como fonte da marcação e do visual. A partir da emenda F5.9, as duas têm o `CloudBackdrop` (item 9). Dados:
   - **Notificações:** a lista vem de `GET /api/notifications` (filtro "Todas"/"Não lidas" com `unread=0|1`); "Marcar todas como lidas" e o clique no item usam `POST /api/notifications/read` e o comportamento de §8.5; ícone, título, subtítulo e tempo relativo vêm de `kind`, `title`, `body` e `createdAt`. A ação "Marcar como não lida" do design sai, porque a API só marca como lida (item 1).
   - **Configurações:** a matrícula é a da sessão, e o botão de copiar fica (área de transferência, no cliente); "Sair e apagar dados" abre o `AlertDialog` do design e chama o fluxo atual de logout; a sincronização mostra a última e a próxima execução de `GET /api/sync/status`; os vínculos listam as turmas do GURI com o seletor de cadeiras do Moodle do semestre e gravam com `PUT /api/links`, como hoje; as metas listam os grupos de horas com `hourTargets` e salvam pelo fluxo atual. As cores fixas por meta do design (`color`) seguem a ordem cíclica do item 1 de Horas. Valores e contagens sem dado na API saem (item 1).

11. **Detalhe da cadeira e Grade curricular (emenda F5.8):** mesmas regras das outras telas, com `cadeira-detalhe/cadeira_detalhe.html` e `grade-curricular/grade_curricular.html` como fonte da marcação, do visual e das animações (anel animado, abas deslizantes, busca entre seções, filtro de aulas, linhas de dependência, simulador). A partir da emenda F5.9, as duas têm o `CloudBackdrop` (item 9).
   - **Detalhe (`/app/cadeiras/:id`, `GET /api/courses/:id` → `CourseDetail`):** nome, termo (`term.label`) e "Abrir no Moodle" (`moodleUrl`) vêm de `course`; o botão "Cadeiras" volta para `/app/cadeiras`. A linha "{n} entrega(s) vence(m) hoje" conta os itens de `upcoming` de `GET /api/dashboard` com o `courseId` desta cadeira (`course.moodleCourseId`) e `dueAt` hoje no fuso de §6, e some quando é zero. Cada `AssignmentStatus` vira uma tarefa: `title` = `name`, `submissionStatus`, `gradeStatus` = `gradingStatus`, `dueLabel` = `dueText`, `remainingLabel` = `timeRemainingText` (linha nula não aparece), um chip de arquivo por item de `files`, nota e feedback (`grade`, `feedbackText`) no estilo das linhas de status; `state` = `submitted` quando `submitted`; `overdue` quando `timeRemainingText` começa com "A tarefa está atrasada"; `urgent` (selo "Vence hoje") quando o `cmid` está em `upcoming` com `dueAt` hoje; nos demais casos, `pending`: o mesmo card de `urgent` com o selo "Pendente" e a cor `--text-muted` no lugar de `--warning` (elemento fora do `.html`, listado no relatório). O `id` da tarefa é `String(cmid)`. Nota e feedback entram abaixo das linhas de status, antes das ações, no estilo dessas linhas; `submissionStatus` nulo some a linha. "Entregar" aparece nas tarefas não enviadas e abre o `SubmissionDialog` de §12. Cada seção de `sections` vira `MoodleSectionItem` (`id`, `title`) e cada atividade vira `MoodleResourceItem` com `title` = `name`, `url` e `type` por `modname`: `forum` → `forum`, `folder` → `folder`, `url`, `page`, `lti` e `quiz` → `link`, os demais → `file`; o selo "Novo" (`isNew`, §8.5) entra no estilo dos chips da tela; seções sem atividade alimentam "Mostrar N seções vazias". O rótulo do tipo `link` é "Link" (no lugar de "Notebook"); os demais rótulos ficam os do `.html`. "{n} módulos ativos" conta as seções com pelo menos uma atividade, e o contador de cada seção é o número de atividades dela. Atividade com `url` nulo não é clicável. Os chips de arquivo de `files` mostram só o nome e não são clicáveis (o DTO não traz URL; o toast "Baixando" do `.html` sai). A frequência usa `attendance.summary`: `attendancePercent` = `frequencia`, `attendanceStatus` por `status` (`ok` → "Em dia", `atencao` → "Atenção", `risco` → "Em risco"), `totalClasses` = `aulasLancadas`, `presences`, `justified` e `absences` = `presencas`, `justificadas` e `faltas` (contador nulo não aparece), margem = `frequencia` − 75. Os registros vêm de `attendance.records`: `date` (ISO) é exibido e buscado como `dd/MM/yyyy`; `tipo` e `conteudo` nulos somem o chip e o texto correspondentes; `status` `presente` → "Presença", `falta` → "Falta" e `justificada` → "Justificada", esta com a cor `--warning` e o ícone de alerta do `.html`, contada no filtro "Todas" e fora dos chips "Presenças" e "Faltas"; sem registros, a lista é trocada por "Registros indisponíveis; mostrando o resumo" (§8.5) no estilo da lista. `frequencia` nulo: o anel mostra "—" e a barra de margem não aparece. Cadeira sem GURI (`attendance` nulo): a aba "Frequência" e os blocos de frequência não aparecem. Cadeira sem Moodle: as abas "Tarefas" e "Conteúdo" e os blocos delas não aparecem e entra o selo "Sem Moodle" no estilo dos chips. O chip "GURI · Moodle" mostra só as fontes que a cadeira tem ("GURI · Moodle", "Moodle" ou "GURI"). As revelações de entrada (`.reveal-item`) entram como no `.html` (§8.3, exceção de scroll). O nome e a inicial do avatar da sidebar vêm de `GET /api/session` (`firstName`), nunca de `GET /api/dashboard`. O `.tsx` do pacote é só referência e não compila (importa um `GlassSurface` que não vem na pasta). **Anotações:** o detalhe não tem seção de anotações (decisão do aprovador); as anotações ligadas à cadeira ficam no mural `/app/anotacoes`.
   - **Grade curricular (`/app/grade`, rota nova):** a grade de Engenharia de Software do `grade_curricular.html` (semestres, cadeiras, áreas, oferta par/ímpar e pré-requisitos) é copiada como está para `routes/app/grade/curriculo-engenharia-de-software.ts`, sem chamada à API, porque a grade não muda. Filtros por área, "Mostrar todas as linhas", seleção com pré-requisitos e cadeiras trancadas em cascata, o painel da cadeira selecionada e o simulador de dependências funcionam no cliente, como no `.html`. Limitação registrada: só existe a grade de Engenharia de Software; outros cursos ficam para uma mudança futura.
   - **Navegação:** o item "Grade" (ícone `GitBranch`) entra na sidebar de todas as telas entre Cadeiras e Calendário, como nos dois `.html`; abaixo de 1024 px, "Grade" entra na sheet "Mais", antes de Horas, e o item "Mais" fica ativo quando a rota atual é uma das rotas da sheet.

12. **Novo Início e sidebar recolhível (emenda F5.9):**
   - **Fonte:** `docs/designs/inicio-v2/inicio.html` substitui `docs/designs/inicio/inicio.html` como fonte da marcação, do visual e das animações da tela Início (`/app`), com as mesmas regras das outras telas. `docs/designs/inicio/` fica só como fonte dos valores globais do item 2. Os valores do `<style>` do novo `.html` que diferem dos globais (a paleta do `:root` e de `html[data-theme="dark"]`, que vira `.dark`, as variáveis `--surface-inset-ring`, `--success-soft`, `--warning-soft`, `--danger-soft`, `--warning-ring`, `--info` e `--urgent-glow`, e toda outra variável ou regra que difira, como `--glass-card-shadow` e `--glass-btn-shadow` no tema claro, `.glass-surface` com `var(--surface)` sem `backdrop-filter` e `.glass-sidebar`) entram como override em `[data-screen="inicio"]`, nos dois temas, pela mesma regra do item 2. O trilho e a sidebar aberta usam `.glass-sidebar` com o valor efetivo da tela atual (o override de `inicio` no Início, o global nas demais). O `GlassSurface.tsx` que veio no pacote não entra (o vidro já vem de `LiquidGlassFilters.tsx`).
   - **Cabeçalho:** "{greetingLabel}, {firstName}" (item 1) e a linha "Resumo completo do seu semestre · GURI + Moodle", como no `.html`. O botão "Sync ativo" do `.html` é a pill de sincronização de §8.4, com os três estados, no estilo do botão; o alternador de tema mantém as três opções (item 3).
   - **"Vence primeiro"** (faixa do topo): `nextDeadline` do dashboard, com o nome da tarefa, a cadeira e a contagem textual de §8.5 atualizada a cada minuto; "Entregar" aparece só quando `modname` é `assign` e `cmid` não é nulo, e abre o `SubmissionDialog` (§12); "Abrir no Moodle" abre `url` em nova aba. Sem prazo, a faixa mostra só "Nada vencendo nos próximos 14 dias." no lugar do título, sem selo, contagem e botões.
   - **"Cadeiras do semestre":** as cadeiras do semestre atual de `GET /api/courses` (as mesmas da aba "Semestre atual"), com "{n} cadeiras" ("1 cadeira" quando 1). Cada linha: nome; "{faltas} faltas · {aulasLancadas} aulas lançadas" de `attendance`; o medidor de 10 blocos com `max(1, min(10, round(frequencia / 10)))` blocos cheios; o percentual com uma casa decimal e vírgula; e a pílula "Em dia", "Atenção" ou "Em risco" por `status`, com as cores do `.html` (`ok` → `--success`/`--success-soft`; `atencao` → `--warning-ring` nos blocos e `--warning`/`--warning-soft` na pílula; `risco` → `--danger`/`--danger-soft`). `frequencia` nulo: blocos vazios e "—". Cadeira sem `attendance`: a segunda linha vira "Sem frequência do GURI", blocos vazios, "—" e sem pílula. Clicar na linha abre `/app/cadeiras/:id`. Sem cadeiras no semestre: "Nenhuma cadeira no semestre atual." no estilo do vazio da agenda.
   - **"Horas complementares":** de `GET /api/hours`, com os grupos de `aggregateHourGroups` em "{n} grupos" ("1 grupo" quando 1). O número central é a soma de `chAprovada` ("aprovadas"). O arco é a soma aprovada dividida pela soma das metas de `targets` maiores que 0; sem meta, dividida pela soma de `chSolicitada`; com denominador 0, o arco fica vazio; o valor é limitado a 100%. A legenda tem uma linha por grupo com `chAprovada`, e as cores dos pontos seguem a ordem cíclica `--primary`, `--success`, `--info`, `--warning`, `--accent-2`. "Horas solicitadas (GURI)" mostra a soma de `chSolicitada`. Sem grupos, a legenda é trocada por "Nenhuma hora lançada no GURI." no estilo do vazio da agenda.
   - **"Calendário da Semana":** cinco blocos, de segunda a sexta da semana atual no fuso de §6; no sábado e no domingo, a semana seguinte. O dia selecionado ao abrir é hoje, ou a segunda-feira no fim de semana. Os itens vêm de `GET /api/calendar?month=` dos meses que a semana toca: primeiro os prazos do dia, por `dueAt` crescente (selo "Moodle"; título `name`; subtítulo "{courseName} · {HH:mm}", ou "{courseName} · enviada" quando `submitted`; marcado quando `submitted === true`; clicar abre `url` em nova aba, sem mudar a marcação), depois os post-its com `dueDate` no dia, por `id` crescente (selo "Anotação"; título é a primeira linha de `text`, até 80 caracteres; subtítulo "{nome da cadeira} · anotação", ou "anotação" quando não há cadeira ou quando `courseId` não corresponde a nenhuma cadeira de `GET /api/courses`; marcado quando `done`; clicar alterna `done` com `PATCH /api/notes/:id` otimista, com rollback e toast em caso de erro). O ponto do bloco aparece quando o dia tem itens. Dia sem itens: "Sem prazos ou anotações para este dia.". Prazos de sábado e domingo não entram neste card (continuam no Calendário e no "Vence primeiro").
   - **"Novidades":** as 3 notificações mais recentes de `GET /api/notifications`, com `title` e "{body} · {tempo relativo}", como no `.html`. Sem notificações: "Nenhuma novidade por enquanto." no estilo do vazio da agenda.
   - **Saem do Início** a partir desta emenda: a lista "Próximos 14 dias", a grade "Frequência" e "Anotações fixadas" de §8.5. Os post-its fixados continuam fixados no mural (§11).
   - **Sidebar recolhível (decisão do aprovador, vale para todas as telas, ≥ 1024 px):** fechada, a sidebar é um trilho fixo de 72 px, com `.glass-sidebar`, que ocupa a altura da janela (`position: sticky; top: 0; height: 100dvh`) e não rola com a página. O trilho tem, de cima para baixo: o botão de abrir (ícone `PanelLeftOpen`, `aria-label="Abrir menu"`, `aria-expanded`), o avatar com a inicial e os ícones de Início, Cadeiras, Grade, Calendário, Horas, Anotações, Notificações (com o contador de não lidas no canto do ícone) e Configurações, nessa ordem, cada um com `aria-label` e `title` iguais ao rótulo e o estado ativo do `.html`. Aberta, a sidebar completa de 248 px do `.html` (avatar, nome, "Atualizado há {x}", "Menu" e os itens com rótulo) aparece por cima do conteúdo (`position: fixed`, à esquerda, altura da janela, acima da topbar), entrando com `translateX` em 220 ms `ease-out`; atrás dela, uma camada `fixed inset-0` com `backdrop-filter: blur(8px)` e fundo `color-mix(in srgb, var(--bg) 35%, transparent)` desfoca o resto do app. Fecha pelo botão (ícone `PanelLeftClose`, `aria-label="Fechar menu"`), pelo clique na camada, pelo `Esc` e ao navegar. Ao abrir, o foco vai para o primeiro item e fica preso na sidebar; ao fechar, volta para o botão. Com movimento reduzido, abre e fecha sem deslizar. O estado não é guardado: toda carga começa fechada. **Configurações** fica logo abaixo de Notificações, no trilho e na sidebar aberta, com o mesmo estilo dos outros itens (não mais no rodapé). O conteúdo de cada tela passa a começar depois dos 72 px do trilho; o resto do layout de cada `.html` não muda. Esses elementos não existem nos `.html`: entram com as classes de vidro e de item de navegação dos `.html` e são listados no relatório. Abaixo de 1024 px nada muda: barra inferior e sheet "Mais" de §8.4.

**Fora do port:** GSAP, ScrollTrigger, SplitText, Lenis e Paper Shaders deixam de ser usados (a landing do design não usa e o login vira o modal). Na F5.5, o executor remove os imports, `MeshBackground`, o login antigo, os exports de mesh e `glassPanel` de `tokens.ts` e o teste de mesh, e tira as dependências do `apps/web/package.json`. Ficam sem efeito, a partir da Fase 5: as linhas "animação" e "shader" de §4 (fica só `motion@^12`), a frase de §8.1 sobre GSAP e Lenis, e em §10.1 os ganchos `window.__lenis`, `window.ScrollTrigger`, `data-scroll-section`, `data-swarm-block`, `data-swarm-hud` e o helper `scrollSection` (o `scrollTo` já cai em `window.scrollTo`). O executor **cria** `scripts/check-chunks.mjs` (`pnpm --filter web check:chunks`) e liga `build.manifest: true` no Vite; o script lê o manifest e sai com código ≠ 0 se algum chunk alcançável a partir das rotas `/app/*` importar o chunk da landing, `gsap`, `lenis` ou `@paper-design`.

## 14. Protocolo executor ↔ auditor

1. O executor trabalha **uma fase por vez**, na branch `fase-<n>-<slug>` criada a partir de `main`. Commits em Conventional Commits.
2. Ao terminar as tasks da fase, o executor:
   - roda todos os gates;
   - gera os screenshots;
   - escreve `docs/phase-reports/fase-<n>.md` com: tasks concluídas, comandos e resultado (resumo com contagem de testes), caminhos dos screenshots, desvios (o esperado é "nenhum"), `PARKED` (se houver) e o diff stat;
   - **para**. Não começa a fase seguinte.
3. O auditor:
   - re-roda os gates;
   - roda `pnpm smoke:live` (com a credencial do aprovador no chaveiro);
   - confere cada critério de aceite da fase;
   - revisa o diff com um checker independente;
   - emite **PASS** ou **FAIL** com findings.
   
   Em FAIL, o executor corrige **só** os findings, e o ciclo se repete.
4. Merge em `main` só depois de PASS e da ordem do aprovador.

**O executor PODE decidir:**
- nomes internos, helpers e divisão de arquivos dentro das pastas prescritas;
- casos de teste adicionais;
- espaçamentos dentro da escala;
- texto de interface não especificado (curto, pt-BR, tratamento "você").

**O executor NÃO PODE:**
- adicionar ou trocar dependência;
- mudar contrato de API, esquema, rota, token visual, regra ou texto de notificação, ordem de fases ou escopo;
- pular gate;
- escrever no Moodle ou no GURI reais;
- gravar segredo ou dado pessoal real em arquivo.

**PARKED:** quando algo prescrito aqui não funciona na prática (site mudou, API de biblioteca diferente, instalação falha), o executor registra `PARKED: <task> — <o que aconteceu, com a saída literal>` no relatório e para. Nunca improvisa uma alternativa.

## 15. Segurança e privacidade

- A credencial institucional fica só no chaveiro do SO (ou só em memória), conforme §7.3. A API local é protegida conforme §7.2.
- Dados pessoais (notas, frequência, nomes) ficam só em `<dataDir>`, fora do repositório. `.gitignore` inclui `*.db`, `*.db-*`, `.env*`, `whatsapp-auth/`, `test-results/`, `dist/`, `dist-mobile/` e `node_modules/`.
- As fixtures são 100% fictícias. O secretlint roda como gate.
- `DELETE /api/session` apaga a credencial e o banco.
- Risco residual, documentado no README: os headers `X-Faculdoug` e `Origin` barram sites no navegador, mas não outro processo local. O faculdoug é para computador de uso pessoal; numa máquina compartilhada, outro usuário local poderia consultar a API.
- O README avisa que o projeto não é oficial e explica onde os dados ficam guardados.

## 16. Falhas e idempotência

| Falha | Comportamento |
|---|---|
| Sem internet / timeout | `sync_runs.ok=0`, `error_code='network'`; a interface mostra "Erro ao sincronizar" e tenta de novo no próximo ciclo |
| Sessão expirada | re-login automático uma vez (§6.3, §6.6) |
| Senha errada / captcha | pausa automática (§6.11), aviso persistente e `sync_error` |
| Mudança de HTML (parser não acha estrutura) | `error_code='parse_<página>'`; os dados anteriores são mantidos, nada é apagado |
| `count_mismatch` no diário | usa o cabeçalho e registra um warning no log (sem dados pessoais) |
| Processo morto no meio da sincronização | as transações garantem o retrato consistente; a próxima execução refaz |
| Envio de arquivo falha no passo N | erro mostrado com o passo; nada é reenviado automaticamente |

## 17. Riscos

| Risco | Mitigação |
|---|---|
| A universidade muda o HTML do GURI | parsers isolados e testados; `parse_*` visível; smoke na auditoria |
| Captcha no GURI | nunca tentar login de novo de forma automática após falha |
| Rótulos pt_br do status de tarefa diferentes do previsto | lista de prefixos; o smoke imprime `matchedLabels`; o critério de aceite exige ≥ 1 tarefa com `submissionStatus` |
| Bloqueio do WhatsApp | número secundário e aviso fixo |
| CapacitorHttp e cookies | spike obrigatório antes da Fase 6B |
| `better-sqlite3` sem binário para Node 24 | PARKED na instalação (não trocar de biblioteca sem aprovação) |

## 18. Open Questions

Nenhuma bloqueante. Os pontos abaixo são resolvidos por spike, com PARKED se divergirem:
- os parâmetros exatos de upload do Moodle (Fase 4);
- CapacitorHttp com cookies (Fase 6B);
- os rótulos exatos da tabela de status de tarefa (Fase 1, via `matchedLabels`).

---

## Apêndice A — marcação de referência (anonimizada, transcrita da sondagem)

As fixtures do mock **devem** reproduzir esta estrutura, com dados fictícios.

**GURI — login (resposta de sucesso, corpo text/html ISO-8859-1):**
```
Location:https://guri.unipampa.edu.br/pta/painel
```

**GURI — `/pta/diario/` (uma linha):**
```html
<tr id="linha_4" onmouseover="overHighLight('4')" onmouseout="outHighLight('#linha_4')">
  <td>100001</td>
  <td>AL9999-RESOLUÇÃO DE PROBLEMAS VI</td>
  <td>2. Semestre</td>
  <td class="text-center">120</td>
  <td class="text-center">2026</td>
  <td width="30"><center><a class="btn btn-block btn-primary btn-sm" href ="https://guri.unipampa.edu.br/pta/diario/visualizar/100001" title="Visualizar" id="bt_down"><i class="fa fa-search"></i> Visualizar</a></center></td>
</tr>
```
Cabeçalho: `<th>ID Plano</th><th>Componente Curricular</th><th>Semestre</th><th>CH Total</th><th>Ano</th><th>Visualizar</th>`.

**GURI — `/pta/diario/visualizar/<id>`:**
```html
<table><tr><th></th><th>Teórica</th><th>Prática</th><th>Semipresencial</th><th>Outros</th><th>Total</th></tr>
<tr><td></td><td>15</td><td>0</td><td>0</td><td>0</td><td>120</td></tr></table>
<td>Aluno</td><td> ALUNO TESTE </td><td>Matricula: </td><td> 0000000000 </td>
<p><img src='…/imgs/ok_16.png' alt="Presença" title="Presença"/> - Presença</p>
<p><img src='…/imgs/ok_16_disabled.png' alt="Falta Justificada" title="Falta Justificada" /> - Aula Recuperada/Falta Justificada</p>
<p><img src='…/imgs/delete_16.png' alt="Falta" title="Falta" /> - Falta</p>
<table><tr><th>Aulas lançadas:59</th><th>Presenças + Aulas recuperadas/Faltas Justificadas: 51</th></tr>
<tr><th>Data da aula</th><th>Modalidade</th><th>Tipo</th><th>Conteúdo</th><th>Presença</th><th></th></tr>
<tr class="linha_par"><td>17/08/2026</td><td>Presencial</td><td>Aula Teórica</td><td>[Ambos] Apresentação do plano de ensino.</td>
  <td style='text-align:center' ><span><img src='…/imgs/ok_16.png' border="0" alt="Presença" title="Presença" /></span></td><td></td></tr>
…</table>
```
Texto com entidades combinantes (por exemplo, `Apresentac&#807;a&#771;o`) aparece no conteúdo. O parser normaliza com NFC.

**GURI — `/pta/painel/meusHorarios/`:**
```html
<select id="cmbAno" name="cmbAno"><option value="2026" selected='selected'>2026</option><option value="2025" >2025</option></select>
<select id="cmbSemestre" name="cmbSemestre"><option value="101" >1. Semestre</option><option value="102" selected='selected'>2. Semestre</option><option value="104" >Período Letivo Especial - Inverno</option></select>
```

**GURI — `/pta/aproveitamento`:**
```html
<table><tr><th>Grupo</th><th>Ch. Solicitada</th><th>Ch. Aprovada</th><th>Ano/Período</th><th>Solicitações</th></tr>
<tr><td>ACEE - Unipampa Cidadã</td><td>60h</td><td>60h</td><td>2026/1</td><td>Solicitações</td></tr></table>
<table><tr><th>Código</th><th>Título da Atividade</th><th>Carga Solicitada</th><th>Status</th><th>Carga Aprovada</th><th>Visualizar</th><th>Editar</th><th>Excluir</th></tr>
<tr><td>A1</td><td>Projeto de extensão fictício</td><td>60h</td><td>Deferido</td><td>60h</td><td>…</td><td>…</td><td>…</td></tr></table>
```

**GURI — sem sessão:** GET em `/pta/diario/` redireciona para `/ptl/sistema/mensagemNaoLogado/normal` (200, título "GURI - Login", **sem** input de senha; verificado).

**GURI — formulário de login (página inicial):** contém `<input type="password" class="novo_input-login novo_back-senha" name='senha' id='senha'/>`.

**Moodle — cursos (`data.courses[]`)**, com as chaves: `id, fullname, shortname, idnumber, summary, summaryformat, startdate, enddate, visible, showactivitydates, showcompletionconditions, pdfexportfont, fullnamedisplay, viewurl, courseimage, progress, hasprogress, isfavourite, hidden, showshortname, coursecategory`. Exemplos de forma: `{shortname:"447686-METODOLOGIA DA PESQUISA ACADEMICA", coursecategory:"2. SEMESTRE - 2026", enddate:0}` e `{shortname:"RP VI 2026.2", coursecategory:"2. SEMESTRE - 2026"}`.

**Moodle — evento de ação**: `{id, name, modulename:"assign", instance, eventtype:"due", timesort, overdue:false, course:{id, shortname}, action:{name:"Adicionar envio", actionable:true}, url:"…/mod/assign/view.php?id=<cmid>"}`.

**Moodle — `core_courseformat_get_state`**: string JSON com `{course:{…}, section:[{id, section, number, title, cmlist, visible, …}], cm:[{id, name, sectionid, sectionnumber, uservisible, module:"assign"|"forum"|"resource"|"folder"|"url"|"label", url, …}]}`.

**Moodle — `editsubmission`**: um `form` POST para `/mod/assign/view.php`, com os campos ocultos `context, lastmodified, id, userid, action, sesskey, _qf__mod_assign_submission_form, mform_isexpanded_id_submissionheader, files_filemanager`. As opções do filepicker em JSON contêm `"itemid":<n>`, `"maxfiles":"1"`, `"client_id":"<hex>"` e `"accepted_types":["document",".pdf"]` / `[".doc",".docx",…,".pdf",".rtf"]`, e os repositórios `{"id":"3","type":"upload"}`.
