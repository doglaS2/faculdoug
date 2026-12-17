## Fingerprint desta change

O executor confere o fingerprint aprovado na task 0.2, antes de escrever qualquer código. O cálculo é este:

1. Para cada arquivo sob `openspec/changes/add-task-board/`, ler o conteúdo como UTF-8 e converter CRLF em LF.
2. Só no `tasks.md`, antes do hash, trocar cada ocorrência da regex multiline `^(\s*[-*] )\[[xX]\]` por `$1[ ]`.
3. Calcular o SHA-256 do conteúdo resultante (bytes UTF-8), em hex minúsculo.
4. Montar uma linha de manifest por arquivo: `<hash hex minúsculo><dois espaços><path relativo à pasta da change, com />`.
5. Ordenar as linhas por path (ordem de código de caractere) e pôr `\n` depois de cada linha, inclusive a última.
6. O fingerprint é `sha256:` seguido do SHA-256, em hex minúsculo, dos bytes UTF-8 do manifest.

Comando que faz exatamente isso, no Git Bash, na raiz do repositório:

```
node -e "const fs=require('fs'),p=require('path'),c=require('crypto');const root='openspec/changes/add-task-board';const walk=d=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(p.join(d,e.name)):[p.join(d,e.name)]);const lines=walk(root).map(f=>{const rel=p.relative(root,f).split(p.sep).join('/');let t=fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n');if(rel==='tasks.md')t=t.replace(/^(\s*[-*] )\[[xX]\]/gm,(m,a)=>a+'[ ]');return c.createHash('sha256').update(t,'utf8').digest('hex')+'  '+rel;}).sort((a,b)=>{const x=a.slice(66),y=b.slice(66);return x<y?-1:x>y?1:0;});console.log('sha256:'+c.createHash('sha256').update(lines.map(l=>l+'\n').join(''),'utf8').digest('hex'))"
```

## Regras para todas as tasks

- **Só executar.** Toda decisão já está em `design.md`. Pare com `PARKED_SPEC_DRIFT` e reporte, sem escolher outra solução, quando:
  - algo do design não puder ser feito como está escrito;
  - um trecho citado não existir no código;
  - um comando de `Verify` não puder rodar.
- **Visual:** a task 6 constrói a página funcional com os componentes e tokens atuais (`apps/web/src/styles/tokens.css`, `docs/design-system.md`) e os atributos `data-board-*` de design §8.1. O visual final é só da task 7, que porta a aparência do arquivo do usuário (design D13, D20).
- **Fundo real (design D19):** a página, todo protótipo do quadro e todo print de revisão desta change usam o fundo animado real do app, o `CloudBackdrop` (`canvas#cloud-shader-canvas`) rodando. Protótipo roda dentro do app (`/app/tarefas` contra o mock) ou importa o próprio `CloudBackdrop.tsx`; nunca imagem, gradiente, cor parada ou print do fundo no lugar. Antes de cada print, confirme no navegador que `document.querySelector('#cloud-shader-canvas').getContext('webgl')` não é `null` que `data-shader-speed` é `1`, que `document.hidden` é `false` e que `<html>` não tem a classe `theme-switching` (o loop pausa nesses casos, `CloudBackdrop.tsx:144-148`). Se não for, o print não vale: pare com `PARKED_SPEC_DRIFT` e reporte, sem fundo substituto.
- **Shell:** todo comando roda no Git Bash, na raiz de um clone novo da `dev` em `C:\faculdoug-clones\<nome>` (task 0.2).
- **Testes por task:** `pnpm exec vitest run <arquivos>` na raiz. Cada task termina com:
  - o `Verify` dela verde: saída 0, nenhum teste falhando e nenhum pulado além dos que já eram pulados;
  - `pnpm typecheck` verde.
- **TDD:** comportamento novo segue red-green. Escreva o teste da task primeiro e confirme que ele falha pelo motivo esperado antes de escrever o código.
- **Commits:** Conventional Commits, um por task. Sem `Co-Authored-By` e sem atribuição a ferramenta de geração de código em commit, PR ou código.
- **PR:** só para `dev`, com texto na primeira pessoa do singular. Merge só por ordem do operador.
- **Dependências:** nenhuma nova e nenhuma atualização (design D11). Sem Docker.
- **Navegador:** sem Playwright (`@playwright/test`, Playwright MCP, `@axe-core/playwright`). Só o agent-browser no WSL, que o `pnpm e2e` já usa.
- **Sistemas reais:** nunca acesse GURI, Moodle, Google ou a VPS reais. Tudo roda contra o `mock-unipampa`. A única exceção é a task 9.1, que só o operador executa.
- **Dados:** nunca ponha dado pessoal real, nome real, e-mail real, matrícula, senha, credencial ou texto de professor real em código, fixture, log, screenshot, commit ou PR.
- **Vagas de navegador:** no máximo 2 navegadores ao mesmo tempo, sempre headless.
  - Antes de rodar o agent-browser, ocupe uma vaga em `C:\faculdoug-clones\browser-slots` de forma atômica: `mkdir slot1` ou `mkdir slot2`, com um `owner.txt` dentro.
  - Se as duas vagas existirem, espere.
  - Ao terminar, apague a sua vaga.
- **Portas do E2E:**
  - o E2E usa as portas 4317 (app) e 4400 (mock), e nunca rodam dois E2E ao mesmo tempo;
  - antes de cada E2E, rode `netstat -ano | findstr ":4317 :4400"`. Se não houver linha `LISTENING`, siga;
  - se houver linha `LISTENING`, não encerre nada. Espere 5 minutos e confira de novo, por até 2 horas. Passadas 2 horas, pare e reporte;
  - só encerre um processo pelo PID que este executor iniciou.
- **Escopo do E2E:** só os specs listados na task 8.2, nunca a suíte inteira. Use `FACULDOUG_PHASE=task-board` em todo `pnpm e2e` desta change.
- **Arquivos:** novos e editados em LF.

## 0. Aprovação e preparo

- [ ] 0.1 Obter do operador aprovação explícita para proposal, design e spec.
  - Verify: a mensagem de aprovação cita o fingerprint `sha256:` desta change.
- [ ] 0.2 Clonar a `dev` atualizada num diretório novo em `C:\faculdoug-clones\`, criar a branch `feat-task-board` e conferir o fingerprint.
  - Verify: o comando de fingerprint acima imprime o fingerprint aprovado. Diferente: `PARKED_SPEC_DRIFT`.

## 1. Mock

- [ ] 1.1 Fixtures e rotas de visão geral de tarefas, índice e página de questionário, extensões de `assign-view.html`, estado `boardCourse`, cenários `board-*` e `state.counters.moodleRequests` (design §9.1).
  - Covers: base dos cenários de `task-board :: Automatic Delivery`, `Automatic Expiry And Return`, `Reopened Or Removed Submission`, `Late Delivery Badge`, `Grade Badge`, `Accepts Late Submissions Badge`, `Light Board Synchronization`, `Removed From Moodle`
  - Touch: `packages/mock-unipampa/src/moodle-data.ts`, `src/server.ts`, `src/scenarios.ts`, `fixtures/moodle/course-overview.html`, `quiz-index.html`, `quiz-view.html` (novos), `assign-view.html`, `src/server.test.ts`
  - Verify: `pnpm exec vitest run packages/mock-unipampa` verde, com casos novos para o 303 de `/mod/assign/index.php`, as três páginas novas, cada cenário `board-*` e o contador `moodleRequests` (GET e POST, inclusive o 303).

## 2. Core: dados, datas, parsers e estados

- [ ] 2.1 Migração M15 (design §2).
  - Touch: `packages/core/src/db/migrations.ts`, `migrations.test.ts`
  - Verify: `pnpm exec vitest run packages/core/src/db/migrations.test.ts` verde, com versão 15 e um caso que sobe a M14 com dados e confere que a M15 os preserva.
- [ ] 2.2 `parseMoodleDate` e `localTimeToUnix` em `domain/time.ts`, reexportado de `push/planner.ts` (design §5.6).
  - Touch: `packages/core/src/domain/moodle-date.ts`, `moodle-date.test.ts` (novos), `domain/time.ts`, `push/planner.ts`
  - Verify: `pnpm exec vitest run packages/core/src/domain/moodle-date.test.ts packages/core/src/push/planner.test.ts` verde.
- [ ] 2.3 Parsers `assign-overview`, `quiz-index`, `quiz-view`, `intro` e a extensão de `assign-view`, com a correção da tabela aninhada (design §5.1 a §5.5).
  - Covers: `task-board :: Teacher Text Safety`, `Grade Badge :: Grade column absent`, `Grade Badge :: Quiz not yet graded`, `Automatic Delivery :: Never submitted quiz attempt`
  - Touch: `packages/core/src/moodle/parsers/assign-overview.ts`, `quiz-index.ts`, `quiz-view.ts`, `intro.ts` (novos), `assign-view.ts`, `moodle/types.ts`, `parsers.test.ts`
  - Verify: `pnpm exec vitest run packages/core/src/moodle/parsers` verde, com os casos de design §9.2 para parsers.
- [ ] 2.4 Máquina de estados `allowedMoves`, `reconcile` e `badges` (design §3).
  - Covers: `task-board :: Manual Moves`, `Automatic Expiry And Return`, `Reopened Or Removed Submission`, `Late Delivery Badge`, `Due Today And Tomorrow`, `Removed From Moodle :: Absent twice` (sem destinos), `Past Semesters` (congelado sem destinos)
  - Touch: `packages/core/src/domain/board.ts`, `board.test.ts` (novos)
  - Verify: `pnpm exec vitest run packages/core/src/domain/board.test.ts` verde, com a tabela completa de movimentos e um caso por regra de design §3.3, mais a idempotência.
- [ ] 2.5 Repositório e consultas do quadro: leitura de `BoardResponse` e `BoardCardDetail`, criação, edição, posição com `afterId` e renumeração, exclusão, `reconcile` em transação (design §2, §6).
  - Touch: `packages/core/src/db/repositories/board.ts`, `queries/board.ts`, `board.test.ts` (novos), `api-types.ts`, `index.ts`; inclui a leitura de termos anteriores (`readOnly`, `term`) e a exclusão do cartão "removida do Moodle" com o item (design §6)
  - Verify: `pnpm exec vitest run packages/core/src/queries/board.test.ts` verde.
- [ ] 2.6 Contador `requestCount` no `MoodleClient` (design §4.3).
  - Touch: `packages/core/src/moodle/client.ts`, `moodle/client.test.ts`
  - Verify: `pnpm exec vitest run packages/core/src/moodle` verde, com um caso que confere a contagem de `login`, `ajax` e `page`.

## 3. Sincronização

- [ ] 3.1 `syncBoard` no lugar de `readAssignments`, com índices por cadeira, gatilhos, teto de 10 páginas, `configuration` nos gatilhos de `updates_since`, `requests` no resultado e o log `moodleRequests` (design §4).
  - Covers: `task-board :: Moodle Cards Membership` (inclusive `Course leaves the current term`), `Removed From Moodle` (ausência, falha de leitura, volta), `Automatic Delivery`, `Automatic Expiry And Return`, `Reopened Or Removed Submission`, `Late Delivery Badge`, `Grade Badge`, `Accepts Late Submissions Badge`, `Light Board Synchronization`
  - Touch: `packages/core/src/sync/board-sync.ts`, `board-sync.test.ts` (novos), `sync/moodle-sync.ts`, `sync/moodle-sync.test.ts`, `sync/engine.ts`, `apps/server/src/context.ts`
  - Verify: `pnpm exec vitest run packages/core/src/sync` verde, com os casos de design §9.2 para a sincronização, inclusive o de custo exato e o teto.

## 4. Integração

- [ ] 4.1 `Deadline.submitted` com o cartão em Entregue, `tasks` no `CalendarResponse` e lembretes que pulam cartão em Entregue (design §7).
  - Covers: `task-board :: Deadlines And Calendar Lead To The Board :: Own task in the calendar`, `Reminders Skip Delivered Cards`
  - Touch: `packages/core/src/queries/common.ts`, `queries/calendar.ts`, `queries/dashboard.ts`, `queries/courses.ts` (`pendingCounts`), `push/planner.ts`, `sync/moodle-sync.ts` (passo 9), `api-types.ts`, e os testes `queries/*.test.ts`, `push/planner.test.ts`, `sync/moodle-sync.test.ts`
  - Verify: `pnpm exec vitest run packages/core/src/queries packages/core/src/push packages/core/src/sync/moodle-sync.test.ts` verde.

## 5. Servidor

- [ ] 5.1 Rotas `/api/board` (design §6), montadas em `student-app.ts`, e o isolamento.
  - Covers: `task-board :: Manual Moves :: Moodle card cannot be delivered by hand`, `Blocked never goes straight to Ready`, `Student Tasks`, `Hide And Delete :: Moodle card not deletable`, `Removed From Moodle :: Delete a removed card`, `Past Semesters :: Earlier term is read-only`, `Per-Student Board Isolation`
  - Touch: `apps/server/src/routes/board.ts`, `routes/board.test.ts` (novos), `student-app.ts`, `isolation.test.ts`
  - Verify: `pnpm exec vitest run apps/server/src/routes/board.test.ts apps/server/src/isolation.test.ts apps/server/src/routes/queries.test.ts` verde.

## 6. Web (comportamento, sem o visual final)

- [ ] 6.1 API, queries, `['board']` em `DATA_KEYS`, e funções puras de filtro do Entregue e de estado do arrasto (design §7, §8.4).
  - Covers: `task-board :: Delivered Column Window`
  - Touch: `apps/web/src/lib/api.ts`, `lib/queries.ts`, `lib/board.ts`, `lib/board.test.ts` (novos), `lib/queries.test.ts`
  - Verify: `pnpm exec vitest run apps/web/src/lib/board.test.ts apps/web/src/lib/queries.test.ts` verde.
- [ ] 6.2 Página `/app/tarefas` funcional com os estados e os atributos de design §8, rota e título em `PAGE_TITLES`, links de Prazos no Início e no Calendário. A navegação fica para a task 6.4.
  - Covers: os cenários de interface de `task-board`, verificados pela task 6.5, inclusive `Board Fits The Screen Width` e `Real Animated Backdrop` (design D18, D19, §8.2)
  - Touch: `apps/web/src/router.tsx`, `components/app/nav.ts` (só `PAGE_TITLES`), `routes/app/TasksPage.tsx` (novo), `HomePage.tsx`, `lib/home.ts`, `CalendarPage.tsx`
  - Verify: `pnpm typecheck`, `pnpm lint` e `pnpm --filter @faculdoug/web build` verdes.
- [ ] 6.3 Bandejas do celular (design D16, §8.3): detalhe, "Mover para…", nova tarefa e filtro do Entregue como `HtmlDialog` em modo bandeja, sem X visível, fechando por arrasto (`useSheetDrag`/`attachSheetDrag`), toque fora e Esc; todo pedido de fechar por `composerCloseAction` com a confirmação "Descartar esta tarefa?"; gravação pendente do detalhe salva antes de fechar.
  - Covers: `task-board :: Mobile Sheets`
  - Touch: `apps/web/src/routes/app/TasksPage.tsx` e os componentes de bandeja do quadro; nenhuma mudança em `HtmlDialog.tsx`, `sheet-drag.ts` ou `composer-close.ts`
  - Verify: `pnpm exec vitest run apps/web/src/components/app/sheet-drag.test.ts apps/web/src/routes/app/composer-close.test.ts` verde sem mudança nesses testes, e `pnpm typecheck` verde.
- [ ] 6.4 Navegação (design D17, §7 "Navegação"): Tarefas na barra de baixo no lugar de Cadeiras, Cadeiras no "Mais", Tarefas no trilho depois de Início.
  - Covers: `task-board :: Navigation Placement`
  - Touch: `apps/web/src/components/app/nav.ts`, `nav.test.ts`, `AppShell.tsx`
  - Verify: `pnpm exec vitest run apps/web/src/components/app/nav.test.ts` verde, com a lista nova da barra, do "Mais" e do trilho, e `/app/cadeiras/m101` acendendo o "Mais".
- [ ] 6.5 E2E (design §9.2).
  - Covers: os cenários de `task-board` com interface: `Board Columns` (inclusive `Card detail floating on a narrower screen`), `Board Fits The Screen Width`, `Real Animated Backdrop`, `Board Header And Empty Columns`, `Due Today And Tomorrow`, `Past Semesters :: Browse earlier terms`, `Removed From Moodle :: Absent twice` (pela tela depois de dois `board-remove`), `Removed From Moodle :: Delete a removed card`, `Delivered Column Window :: Collapse again`, `Mobile Board :: Arrows and dots`, `Manual Moves` (cadeado, "Soltar" e botão "Mover"), `Mobile Sheets`, `Navigation Placement`, `Manual Moves :: Allowed drag`, `Forbidden columns dimmed while dragging`, `Undo a manual delivery`, `Automatic Delivery :: Offline assignment graded` (pela tela depois do cenário `board-grade`), `Student Tasks :: Create with title only`, `Hide And Delete :: Hidden card stays transparent`, `Delivered Column Window`, `Card Detail`, `Mobile Board`, `Accepts Late Submissions Badge :: Still accepting`, `Deadlines And Calendar Lead To The Board` (inclusive `Card no longer on the board`)
  - Touch: `apps/web/e2e/tasks.spec.ts` (novo), `apps/web/e2e/calendar.spec.ts`, `apps/web/e2e/home.spec.ts`, `apps/web/e2e/shell.spec.ts` (`:24`, `:39`, `:54`, `:116` e o caso novo de `/app/cadeiras/m101`), `notes.spec.ts:207`, `library.spec.ts:37` e `:46`, `grade.spec.ts:18`
  - Verify: na task 8.2.

## 7. Visual

- [ ] 7.1 Portar a aparência do design do usuário para `/app/tarefas`. O design está decidido (design D13 e D20, 2026-12-16); a task não está mais bloqueada.
  - Arquivo recebido em 2026-12-16: `C:\faculdoug\docs\designs\tarefas\tarefas.html` (original, fora do git, não editar), com cópia em `C:\faculdoug-clones\kanban\.probe\design\tarefas.html`; SHA-256 `69c33efe7a09eadbbf4172f44ae627488aa302ad4480891a354a3f06462c0d42`. O executor copia o arquivo para o clone dele e confere o SHA-256; diferente, para e reporta.
  - Onde o arquivo diverge desta spec, vale a spec (D20). O porte leva cores, tipografia, espaçamento, vidro, sombras, ícones, animações de arrasto e a cor por coluna e por disciplina. Exceções em que o arquivo manda, já na spec: título em até 2 linhas e texto próprio por coluna vazia (design §8.2, §8.7).
  - Entram do arquivo, com o comportamento de design §8: pílulas "Hoje"/"Amanhã", botão "Mover" no cartão, cadeado e "Soltar", "Recolher anteriores", setas e pontos no topo do celular, botão flutuante de nova tarefa no celular, chip de data e semestre.
  - Não portar: "Simular vazio", "Restaurar exemplo", seletor de tema da página, cartão de fórum, tamanho do anexo, "Postada em", "Data limite", "Mostrar ocultos", modal centralizado do detalhe, X nas bandejas, breakpoint de 1024 px, ordem antiga da navegação, trilho e avatar do arquivo (o avatar traz o nome do usuário; nenhum dado dele entra no código), links para o Moodle real e os dados de exemplo.
  - O porte muda só a aparência. Comportamento de design §8 e atributos `data-board-*` ficam como estão; o que o arquivo pedir que contrarie §8 é `PARKED_SPEC_DRIFT`.
  - Selo: o design do usuário mostra "ainda aceita até 19/12". O selo correto é "ainda aceita envios", sem data (design D7 e D13). O porte usa "ainda aceita envios" e não porta a data; isso não é `PARKED_SPEC_DRIFT`.
  - Largura (design D18): se o arquivo tiver colunas de largura fixa ou rolagem horizontal do quadro, o porte mantém a aparência dos cartões e colunas, mas com as colunas flexíveis de §8.2; isso não é `PARKED_SPEC_DRIFT`.
  - Fundo (design D19): se o arquivo tiver fundo próprio (imagem, gradiente ou cor), o porte não o leva; a página fica sobre o `CloudBackdrop` do app.
  - Touch: `apps/web/src/routes/app/TasksPage.tsx` e componentes novos que o porte pedir
  - Verify: E2E da task 8.2 verde de novo depois do porte, e conferência visual com o agent-browser em 1440×900, 1024×768, 900×800, 640×800 (uma coluna, corte de 900 px aprovado em 2026-12-17) e 390×844, temas claro e escuro, contra o arquivo, gravada em `.e2e-screenshots/task-board/`, com o fundo real conferido antes de cada print (regra "Fundo real").

## 8. Documentação e validação

- [ ] 8.1 `docs/arquitetura.md` (§4.6 sincronização, §7 tabelas novas, §8 rota) e `docs/design-system.md` (§2 telas, §5.2 sidebar, §5.4 navegação móvel).
  - Verify: `rg -n "board_cards|board_moodle_items|/app/tarefas|moodleRequests" docs/arquitetura.md docs/design-system.md` imprime pelo menos 4 linhas.
- [ ] 8.2 Gates:
  - `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` e `pnpm check:secrets` verdes;
  - E2E só dos afetados, verde: `FACULDOUG_PHASE=task-board pnpm e2e apps/web/e2e/tasks.spec.ts apps/web/e2e/calendar.spec.ts apps/web/e2e/home.spec.ts apps/web/e2e/shell.spec.ts apps/web/e2e/notes.spec.ts apps/web/e2e/library.spec.ts apps/web/e2e/grade.spec.ts apps/web/e2e/mobile-qa-regressions.spec.ts`;
  - `npx openspec validate add-task-board --strict --no-interactive` verde.
  - Verify: o relatório traz as saídas dos sete comandos.
- [ ] 8.3 Push da branch e PR para `dev`, com corpo em português na primeira pessoa, citando o fingerprint e com as conferências visuais da task 7.1.
  - Verify: `gh pr view --json baseRefName` devolve `dev`.

## 9. Depois do deploy (só o operador)

- [ ] 9.1 Com a própria conta, no Moodle real, só leitura:
  - conferir no log da VPS o `moodleRequests` de duas sincronizações seguidas e comparar com 3 + 2N + A + Q, mais as releituras diárias e o `restore` quando houver (design §4.3);
  - abrir o quadro e conferir um questionário com tentativa "Finalizada" em Entregue e um com tentativa só "Nunca enviadas" fora de Entregue; se não estiver assim, registrar a estrutura com o script de sondagem (só estrutura) e abrir uma correção;
  - se houver questionário aberto com data de fechamento, conferir o prazo do cartão (os rótulos `Abre:`/`Fecha:` ainda não foram vistos);
  - conferir uma tarefa entregue com atraso e uma vencida que ainda aceita envio, se houver;
  - se um professor apagar ou esconder uma atividade, conferir que o cartão ganha "removida do Moodle" depois de duas sincronizações e não antes (design D10).
  - Verify: o operador registra o resultado no PR ou na memória do projeto, sem nome, nota ou texto de ninguém.

## Cobertura

| Requirement | Tasks |
|---|---|
| Board Columns | 6.2, 6.5 |
| Board Header And Empty Columns | 6.2, 6.5, 7.1 |
| Due Today And Tomorrow | 2.4, 6.2, 6.5 |
| Removed From Moodle | 1.1, 2.4, 2.5, 3.1, 5.1, 6.5 |
| Past Semesters | 2.4, 2.5, 5.1, 6.5 |
| Board Fits The Screen Width | 6.2, 6.5, 7.1 |
| Real Animated Backdrop | 6.2, 6.5, 7.1 |
| Moodle Cards Membership | 2.5, 3.1 |
| Manual Moves | 2.4, 5.1, 6.2, 6.5 |
| Automatic Delivery | 1.1, 3.1, 6.5 |
| Automatic Expiry And Return | 2.4, 2.5, 3.1 |
| Reopened Or Removed Submission | 1.1, 2.4, 3.1 |
| Late Delivery Badge | 2.3, 2.4, 3.1 |
| Grade Badge | 2.3, 3.1 |
| Accepts Late Submissions Badge | 2.3, 3.1, 6.5 |
| Student Tasks | 2.5, 5.1, 6.5 |
| Hide And Delete | 2.5, 5.1, 6.5 |
| Delivered Column Window | 6.1, 6.5 |
| Card Detail | 2.5, 6.2, 6.5 |
| Mobile Board | 6.2, 6.5 |
| Light Board Synchronization | 1.1, 2.6, 3.1 |
| Teacher Text Safety | 2.3, 6.2 |
| Per-Student Board Isolation | 5.1 |
| Deadlines And Calendar Lead To The Board | 4.1, 6.2, 6.5 |
| Mobile Sheets | 6.3, 6.5 |
| Navigation Placement | 6.4, 6.5 |
| Reminders Skip Delivered Cards | 4.1 |
