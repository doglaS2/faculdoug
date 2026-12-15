## Fingerprint desta change

O fingerprint aprovado é calculado assim, e o executor o confere na task 0.2 antes de qualquer código:

1. Para cada arquivo sob `openspec/changes/add-class-schedule/`, ler o conteúdo como UTF-8 e converter CRLF em LF.
2. Só no `tasks.md`, antes do hash, trocar cada ocorrência da regex multiline `^(\s*[-*] )\[[xX]\]` por `$1[ ]`.
3. Calcular o SHA-256 do conteúdo resultante (bytes UTF-8), em hex minúsculo.
4. Cada linha do manifest é `<hash hex minúsculo><dois espaços><path relativo à pasta da change, com />`.
5. Ordenar as linhas por path (ordem de código de caractere) e pôr `\n` depois de cada linha, inclusive a última.
6. Fingerprint = `sha256:` + SHA-256 em hex minúsculo dos bytes UTF-8 do manifest.

Comando que faz exatamente isso, no Git Bash, na raiz do repositório:

```
node -e "const fs=require('fs'),p=require('path'),c=require('crypto');const root='openspec/changes/add-class-schedule';const walk=d=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(p.join(d,e.name)):[p.join(d,e.name)]);const lines=walk(root).map(f=>{const rel=p.relative(root,f).split(p.sep).join('/');let t=fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n');if(rel==='tasks.md')t=t.replace(/^(\s*[-*] )\[[xX]\]/gm,(m,a)=>a+'[ ]');return c.createHash('sha256').update(t,'utf8').digest('hex')+'  '+rel;}).sort((a,b)=>{const x=a.slice(66),y=b.slice(66);return x<y?-1:x>y?1:0;});console.log('sha256:'+c.createHash('sha256').update(lines.map(l=>l+'\n').join(''),'utf8').digest('hex'))"
```

## Regras para todas as tasks

- **Só executar.** Toda decisão está em `design.md`. Parar com `PARKED_SPEC_DRIFT` e reportar, em vez de escolher outra solução, quando:
  - algo do design não puder ser feito como escrito;
  - um trecho citado não existir no código;
  - um comando de `Verify` não puder rodar.
- **Fonte visual aprovada:** `docs/designs/calendario/calendario-aulas.html`, só leitura, com o SHA-256 da task 0.2. Cópia literal com as adaptações A1–A6 e as mudanças de estrutura do design §8.1. Nada de corrigir contraste, trocar cor ou mexer em espaçamento.
- **Shell:** todo comando roda no Git Bash, na raiz de um clone novo da `dev` (task 0.2).
- **Testes por task:** `pnpm exec vitest run <arquivos>` na raiz. Cada task termina com o `Verify` dela verde (saída 0, nenhum teste falhando e nenhum pulado além dos que já eram pulados) e com `pnpm typecheck` verde.
- **TDD:** comportamento novo segue red-green. O teste da task é escrito primeiro e precisa falhar pelo motivo esperado antes do código.
- **Commits:** Conventional Commits, um por task, sem `Co-Authored-By` e sem atribuição a ferramenta de geração de código em commit, PR ou código.
- **PR:** só para `dev`, com texto na primeira pessoa do singular. Merge só por ordem do operador.
- **Dependências:** nenhuma nova e nenhuma atualização. Sem Docker. Sem Playwright (`@playwright/test`, Playwright MCP, `@axe-core/playwright`): navegador só pelo agent-browser no WSL, que o `pnpm e2e` já usa.
- **Sistemas reais:** nunca acessar GURI, Moodle, Google ou a VPS reais. Tudo roda contra o `mock-unipampa`.
- **Dados:** nenhum dado pessoal real, nome real de docente, e-mail real, matrícula, senha ou credencial em código, fixture, log, screenshot, commit ou PR.
- **Vagas de navegador:** toda execução do agent-browser ocupa uma vaga criada de forma atômica em `C:\faculdoug-browser-slots` (`mkdir slot1` ou `mkdir slot2`, com `owner.txt`). Se as duas existirem, esperar. Apagar a própria vaga ao terminar. No máximo 2 navegadores ao mesmo tempo, sempre headless.
- **Portas do E2E:**
  - o E2E usa as portas 4317 (app) e 4400 (mock), e nunca roda dois ao mesmo tempo;
  - antes de cada E2E, rodar `netstat -ano | findstr ":4317 :4400"`. Sem linha `LISTENING`, seguir. Com linha `LISTENING`, não encerrar nada, esperar 5 minutos e conferir de novo, por até 2 horas. Passadas 2 horas, parar e reportar;
  - processo só se encerra pelo PID que este executor iniciou.
- **Escopo do E2E:** só os specs listados na task 5.2, nunca a suíte inteira. `FACULDOUG_PHASE=cs1` em todo `pnpm e2e` desta change.
- **Arquivos:** novos e editados em LF.

## 0. Aprovação e preparo

- [x] 0.1 Obter aprovação explícita do operador para proposal, design, spec e `docs/designs/calendario/calendario-aulas.html`.
  - Verify: a mensagem de aprovação cita o fingerprint `sha256:` desta change.
- [x] 0.2 Clonar a `dev` atualizada num diretório novo, criar a branch `feat-class-schedule` e conferir as duas âncoras.
  - Verify: o comando de fingerprint acima imprime o fingerprint aprovado.
  - Verify: `tr -d '\r' < docs/designs/calendario/calendario-aulas.html | sha256sum` imprime `2edbf87dbc918ac68e190c03362c6a5493ae579059bee571a6e8e9bfc4413831`.
  - Divergência em qualquer uma das duas: `PARKED_SPEC_DRIFT`.

## 1. Mock

- [x] 1.1 Grade sintética em Meus Horários (design §9.1): `{{grade}}` na fixture, `fixtures/guri/schedule.json`, `renderSchedule`, `renderCurrentTerm(…, grade)`, `currentTermHtml(nowMs)`, a rota com `state.clockNow` e o cenário `guri-schedule-broken`.
  - Covers: `class-schedule :: Weekly Schedule From GURI`
  - Touch: `packages/mock-unipampa/fixtures/guri/meus-horarios.html`, `fixtures/guri/schedule.json`, `src/guri-data.ts`, `src/server.ts`, `src/scenarios.ts`, teste de mock novo `src/guri-schedule.test.ts`
  - Verify: `pnpm exec vitest run packages/mock-unipampa packages/core/src/guri/parsers/parsers.test.ts` verde. O teste novo confere 6 `mh_coluna_dia`, 8 `mh_cada_materia_horario` e as datas De/Até com `now ± 60 dias`.
- [x] 1.2 Docentes no layout real do Histórico (design §9.2).
  - Covers: `class-schedule :: Teachers From The Academic Record`
  - Touch: `packages/mock-unipampa/fixtures/guri/historico.html`
  - Verify: `pnpm exec vitest run packages/core/src/guri/parsers/historico.test.ts apps/server/src/routes/academic-routes.test.ts` verde, sem mudar asserção (o parser atual ignora as linhas novas).
- [x] 1.3 Diretório Google fictício (design §9.3).
  - Covers: `class-schedule :: Teacher Email From The Google Directory`
  - Touch: `packages/mock-unipampa/src/server.ts`, `src/google-data.ts`, `src/google-mock.test.ts`
  - Verify: `pnpm exec vitest run packages/mock-unipampa/src/google-mock.test.ts` verde, com casos novos para DOIS (1 pessoa), TRÊS (2 pessoas), nome desconhecido (`{}`), `pageSize=1` com TRÊS (`nextPageToken`), `readMask` sem `emailAddresses` (400) e `peopleDisabled` (403).

## 2. Core: GURI

- [x] 2.1 M13 (design §2) e asserções de versão.
  - Touch: `packages/core/src/db/migrations.ts`, `migrations.test.ts`
  - Verify: `pnpm exec vitest run packages/core/src/db/migrations.test.ts` verde.
- [x] 2.2 `parseSchedule` e tipos (design §3).
  - Covers: `class-schedule :: Weekly Schedule From GURI :: Timed entries become slots`, `Shared class group`
  - Touch: `packages/core/src/guri/types.ts`, `guri/parsers/schedule.ts`, `guri/parsers/schedule.test.ts`
  - Verify: `pnpm exec vitest run packages/core/src/guri/parsers/schedule.test.ts` verde com todos os casos de design §10.
- [x] 2.3 Docentes em `parseHistorico` e `teachers_json` (design §4).
  - Covers: `class-schedule :: Teachers From The Academic Record`
  - Touch: `packages/core/src/guri/types.ts`, `guri/parsers/historico.ts`, `historico.test.ts`, `db/repositories/academic.ts`
  - Verify: `pnpm exec vitest run packages/core/src/guri/parsers/historico.test.ts packages/core/src/domain/academic-status.test.ts apps/server/src/routes/academic-routes.test.ts` verde.
- [x] 2.4 Repositório da grade e passo 2 do sync do GURI (design §5).
  - Covers: `class-schedule :: Weekly Schedule From GURI :: Broken schedule keeps the previous one`, `Network failure keeps the previous schedule`
  - Touch: `packages/core/src/db/repositories/schedule.ts`, `sync/guri-sync.ts`, `sync/guri-sync.test.ts`
  - Verify: `pnpm exec vitest run packages/core/src/sync/guri-sync.test.ts` verde com os casos de design §10, inclusive a falha de rede.

## 3. Core: e-mail e API

- [x] 3.1 Repositório do diretório (design §6.1).
  - Touch: `packages/core/src/db/repositories/directory.ts`, `directory.test.ts`
  - Verify: `pnpm exec vitest run packages/core/src/db/repositories/directory.test.ts` verde.
- [x] 3.2 `fetchDirectoryEmails`, passo 3 de `syncPeople`, limpeza em `runGoogleSync` e em `deleteGoogleData` (design §6.2 e §6.3).
  - Covers: `class-schedule :: Teacher Email From The Google Directory`
  - Touch: `packages/core/src/google/people.ts`, `google/sync.ts`, `db/repositories/google-events.ts`, `google/people.test.ts`, `google/google-sync.test.ts`, `db/repositories/chat-people.test.ts`
  - Verify: `pnpm exec vitest run packages/core/src/google packages/core/src/db/repositories/chat-people.test.ts` verde.
- [x] 3.3 `classes` e `scheduleSynced` em `CalendarResponse` e `calendarQuery` (design §7).
  - Covers: `class-schedule :: Classes In The Calendar API`
  - Touch: `packages/core/src/api-types.ts`, `queries/calendar.ts`, `queries/calendar.test.ts`, `apps/server/src/routes/queries.test.ts`, `apps/web/src/lib/home.test.ts`, `apps/web/src/lib/note-done.test.ts` (design §10, tipos em testes existentes)
  - Verify: `pnpm exec vitest run packages/core/src/queries/calendar.test.ts apps/server apps/web/src/lib/home.test.ts apps/web/src/lib/note-done.test.ts` verde.

## 4. Web

- [x] 4.1 Porte de `calendario-aulas.html` no `CalendarPage.tsx`, conforme design §8.1 a §8.6:
  - estado e `useDesktop`;
  - clique e marcação do dia;
  - painel lateral;
  - ordem das seções do pop-up;
  - seções Aulas e RU só no celular;
  - aviso `pessoas`;
  - atributos `data-*`.
  - Covers: `class-schedule :: Day Side Panel`, `Teacher Email Permission Notice`
  - Touch: `apps/web/src/routes/app/CalendarPage.tsx`, `apps/web/src/lib/classes.ts`, `apps/web/src/lib/classes.test.ts` (design §8.4.1). A altura do painel segue o design §8.4.2.
  - Verify: `pnpm exec vitest run apps/web/src/lib/classes.test.ts` verde, e `pnpm typecheck`, `pnpm lint` e `pnpm --filter @faculdoug/web build` verdes.
- [x] 4.2 E2E (design §10, lista E2E):
  - `calendar.spec.ts`: seletores `data-day-opens`, testes novos em 1440 e 390 px, e-mail com `connectGoogle()`, axe e altura do painel em 1440×900 e 1366×768;
  - `google-calendar.spec.ts:44`;
  - `ru-menu.spec.ts:85-93` e `:145`.
  - Covers: cenários de interface de `class-schedule :: Day Side Panel` e `Teacher Email Permission Notice :: Missing feature`, `No Google account`. A UI do e-mail também cobre `Teacher Email From The Google Directory :: Unique match`. `Schedule not yet synced` e `Calendar failed to load` são cobertos pelo `classes.test.ts` da task 4.1, no estado e no texto (`CLASSES_PANEL_TEXT`).
  - Touch: `apps/web/e2e/calendar.spec.ts`, `google-calendar.spec.ts`, `ru-menu.spec.ts`
  - Verify: na task 5.2.

## 5. Documentação e validação

- [x] 5.1 `docs/arquitetura.md` (design §11). `docs/design-system.md` não muda.
  - Verify: `rg -n "guri_schedule_slots|google_directory_emails" docs/arquitetura.md` com pelo menos 1 linha.
- [x] 5.2 Gates:
  - `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` e `pnpm check:secrets` verdes;
  - E2E só dos afetados: `FACULDOUG_PHASE=cs1 pnpm e2e apps/web/e2e/calendar.spec.ts apps/web/e2e/google-calendar.spec.ts apps/web/e2e/ru-menu.spec.ts apps/web/e2e/design-port.spec.ts apps/web/e2e/notes.spec.ts apps/web/e2e/date-picker.spec.ts apps/web/e2e/journey.spec.ts`, verde;
  - `npx openspec validate add-class-schedule --strict --no-interactive` verde.
  - Verify: as saídas dos sete comandos no relatório.
- [x] 5.3 Conferência visual do porte, em 1440 px e 390 px, nos dois temas, contra `calendario-aulas.html`:
  - com o agent-browser em `set media <tema> reduced-motion`, gravar em `.e2e-screenshots/cs1/` o `/app/calendario` portado (rodando com o mock do E2E) e o `calendario-aulas.html` aberto por `file://`, os dois em 1440×900 e 390×844, nos temas claro e escuro;
  - comparar cada par visualmente;
  - qualquer diferença de marcação fora de A1–A6 e das mudanças de estrutura do design §8.1 é `PARKED_SPEC_DRIFT`.
  - Verify: lista das diferenças encontradas (vazia) no relatório.
- [x] 5.4 Push da branch e PR para `dev`, com corpo em português na primeira pessoa, citando o fingerprint.
  - Verify: `gh pr view --json baseRefName` devolve `dev`.

## Cobertura

| Requirement | Tasks |
|---|---|
| Weekly Schedule From GURI | 1.1, 2.2, 2.4 |
| Teachers From The Academic Record | 1.2, 2.3, 3.3 |
| Teacher Email From The Google Directory | 1.3, 3.1, 3.2, 4.2 |
| Classes In The Calendar API | 3.3 |
| Day Side Panel | 4.1, 4.2, 5.3 |
| Teacher Email Permission Notice | 4.1, 4.2 |
