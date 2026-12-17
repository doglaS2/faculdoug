## Why

O aluno vê o que vence em "Prazos" (Início e Calendário), mas não tem onde organizar o próprio trabalho. Os prazos vêm de um retrato do calendário do Moodle refeito a cada sincronização (`deadlines`), que perde a tarefa depois que ela é entregue ou passa 7 dias vencida. O estado de entrega só existe para tarefas lidas uma a uma em `assign/view.php` (até 30 páginas por sincronização), e questionário nunca tem estado. O usuário pediu um quadro de tarefas no estilo do Jira, com as atividades do Moodle entrando e saindo das colunas sozinhas e com tarefas próprias. A sondagem do Moodle real (`.probe/mapeamento.md`, fora do git) mostrou que duas páginas por cadeira dão prazo, status e nota de todas as tarefas e questionários, o que permite um quadro completo com **menos** requisições do que a sincronização faz hoje.

## What Changes

- **Página Tarefas** (`/app/tarefas`): quadro com seis colunas fixas (A fazer, Fazendo, Travado, Pronto, Entregue, Expiradas), arrasto entre colunas com só os destinos permitidos, detalhe do cartão, ocultar, tarefas próprias e versão celular com uma coluna por vez. A partir de 900 px as seis colunas sempre cabem na largura da tela, com ou sem o detalhe aberto, sem rolagem horizontal; abaixo disso vale o quadro de uma coluna. A página fica sobre o mesmo fundo animado das outras páginas do app, e protótipos e prints de revisão também usam esse fundo real. O visual vem do design do usuário, já recebido e decidido: onde ele diverge, vale a spec, com duas exceções (título em até 2 linhas e texto próprio por coluna vazia). Do design entram as pílulas "Hoje"/"Amanhã", o botão "Mover" no cartão, cadeado e "Soltar" no arrasto, "Recolher anteriores", setas e pontos no celular, botão flutuante de nova tarefa e o chip de data e semestre.
- **Cartões do Moodle:** toda tarefa (`assign`) e questionário (`quiz`) das cadeiras do semestre atual vira um cartão durável por `cmid`, inclusive as sem prazo. O cartão vai sozinho para Entregue quando a entrega aparece no Moodle, para Expiradas no prazo sem entrega, volta quando o professor reabre ou muda o prazo, e ganha os selos "sem prazo", "entregue com atraso", "Nota saiu" e "ainda aceita envios". O app nunca apaga cartão sozinho: no fim do semestre o cartão fica onde terminou, só leitura, em "Semestres anteriores"; atividade apagada ou escondida pelo professor deixa o cartão parado com o selo "removida do Moodle", só depois de duas leituras boas seguidas sem ela.
- **Tarefa sem envio online:** vai sozinha para Entregue quando a nota sai; antes disso o aluno pode movê-la para Entregue à mão. É o único tipo de cartão do Moodle que aceita Entregue manual.
- **Tarefas próprias:** título obrigatório; prazo, disciplina, descrição, passos, links e observações opcionais; podem ser excluídas.
- **Sincronização leve:** por cadeira, a visão geral de tarefas (`/mod/assign/index.php?id=`, que o Moodle redireciona para `/course/overview.php`: 1 requisição lógica, 2 GETs no Moodle) e o índice de questionários (`/mod/quiz/index.php?id=`). A página de cada atividade passa a ser lida só por gatilho, com teto de 10 por sincronização. A sincronização passa a contar as requisições lógicas ao Moodle e registra o total no log.
- **API:** `GET /api/board`, `POST /api/board/cards`, `PATCH /api/board/cards/:id`, `DELETE /api/board/cards/:id`, no app de cada aluno.
- **Integração:** os prazos do Início e do Calendário levam ao cartão no quadro; tarefa própria com prazo aparece no Calendário; lembretes de prazo (no app e push) não avisam cartão que está em Entregue.
- **Banco:** migração M15 com as tabelas `board_moodle_items` e `board_cards`.

## Non-Goals

- Design visual: cores, tipografia, espaçamento e disposição exata vêm do arquivo do usuário, portado numa task própria.
- Nota do GURI no quadro: o GURI só tem a nota final da disciplina.
- Data limite (`cutoffdate`) com data: o Moodle não mostra ao aluno; só "ainda aceita envios" sim ou não. O design do usuário mostra "ainda aceita até 19/12"; o porte usa "ainda aceita envios", sem data.
- Baixar anexo do professor pelo servidor: o cartão leva ao link do Moodle.
- Imagens do texto do professor: dependem da sessão do Moodle no navegador; viram link.
- Push novo para tarefa própria, ou mudança nos kinds de push.
- Cadeiras de semestres anteriores no quadro atual: os cartões delas ficam só em "Semestres anteriores", só leitura, e o quadro não cria cartão para cadeira fora do termo.
- Arrastar para reordenar com biblioteca nova (`@dnd-kit/sortable` não entra).
- Mudar o fluxo de entrega de trabalho (`SubmissionDialog`).

## Evidence And Scope

| Evidence | Status | Implication |
|---|---|---|
| `packages/core/src/db/repositories/deadlines.ts:25-27`: `replaceDeadlines` apaga e regrava o retrato a cada ciclo; `moodle-sync.ts:127-129` lê só `timesortfrom = now - 7d`, `limitnum = 50` | VERIFIED | O quadro precisa de tabela própria e durável por `cmid`. |
| `packages/core/src/sync/moodle-sync.ts:42` e `:291-330`: até 30 `assign/view.php` por sincronização, prazos primeiro | VERIFIED | É o maior custo atual; vira leitura por gatilho com teto. |
| `packages/core/src/db/migrations.ts:14`: `assignment_status` só para `assign`; nenhuma tabela de questionário | VERIFIED | Estado de questionário é novo. |
| Sondagem v3 (`.probe/mapeamento.md` §6.2): `/mod/assign/index.php?id=` redireciona para `/course/overview.php`, `table.course-overview-table` com `NOME`, `DATA DE ENTREGA`, `STATUS DE ENVIO`, `NOTA`, em 9 de 9 cadeiras com tarefa | VERIFIED (Moodle real, 2026-12-16) | Uma requisição por cadeira dá prazo, status e nota de todas as tarefas. |
| Sondagem v3 §6.3: `/mod/quiz/index.php?id=` com `NOME` (link relativo), `O QUESTIONÁRIO SE ENCERRA`, `NOTA` em 6 de 6 cadeiras | VERIFIED (Moodle real) | Uma requisição por cadeira dá encerramento e nota de todos os questionários. |
| Sondagem v3 §6.1, 104 tarefas: `submissionstatussubmitted` 35, `earlysubmission` 32, `latesubmission` 3, `overdue` 52 (18 com "Adicionar envio"), "não requer o envio online" 19, sem `Vencimento:` 17, `#intro.activity-description` 91, `introattachment` 6 | VERIFIED (Moodle real) | Confirma os selos e mostra que a data limite não existe na página. |
| Sondagem v3 §6.3: página do questionário com tentativas em cartões `ul.list-unstyled .card`, sem `table.quizattemptsummary`; nota final em `#feedback h3` | VERIFIED (estrutura) | Base do parser da página do questionário. |
| Sondagem v4 (21 questionários em andamento): cartão de tentativa com `th.cell` "Situação" e `td.cell` "Finalizada", "Nunca enviadas" ou "Em progresso"; `#feedback` também aparece sem entrega; questionário aberto sem data em `activity-dates`; índice com "Sem data de fechamento" | VERIFIED | O "Entregue" do questionário usa a situação "Finalizada" e a nota do índice, nunca `#feedback`. `Abre:`/`Fecha:` seguem sem caso real. |
| `apps/server/src/context.ts:221-224`, `apps/server/src/student-app.ts:22-45`: um banco por aluno, rotas com closure sobre o `ctx` | VERIFIED | Isolamento vem do banco por aluno; as rotas novas entram em `createStudentApp`. |
| `packages/core/src/push/planner.ts:126-151` e `moodle-sync.ts:184-188`: lembretes de prazo excluem `assignment_status.submitted = 1` | VERIFIED | Lembrete passa a excluir também cartão em Entregue (questionário e tarefa sem envio online). |
| `apps/web/package.json:14-15`: `@dnd-kit/core` e `@dnd-kit/utilities`, sem `sortable`; uso único em `NotesPage.tsx:650` | VERIFIED | O quadro usa `useDraggable`/`useDroppable` do core já instalado. |
| `packages/core/src/http/throttle.ts:11-31`: não há contador de requisições | VERIFIED | O contador nasce no `MoodleClient`. |

## Impact

- Capability nova: `task-board`.
- Código afetado:
  - core: `db/migrations.ts` (M15), `db/repositories/board.ts` (novo), `domain/board.ts` (novo, máquina de estados), `domain/moodle-date.ts` (novo), `moodle/parsers/assign-overview.ts`, `quiz-index.ts`, `quiz-view.ts`, `intro.ts` (novos), `moodle/parsers/assign-view.ts`, `moodle/client.ts` (contador), `sync/moodle-sync.ts`, `sync/board-sync.ts` (novo), `queries/board.ts` (novo), `queries/common.ts`, `queries/calendar.ts`, `queries/courses.ts`, `push/planner.ts`, `api-types.ts`, `index.ts`;
  - servidor: `routes/board.ts` (novo), `student-app.ts`, `context.ts` (log do total de requisições);
  - web: `router.tsx`, `components/app/nav.ts`, `AppShell.tsx`, `routes/app/TasksPage.tsx` (novo), `lib/board.ts` (novo), `lib/api.ts`, `lib/queries.ts`, `HomePage.tsx`, `lib/home.ts`, `CalendarPage.tsx`;
  - mock: `moodle-data.ts`, `server.ts`, `scenarios.ts`, fixtures novas;
  - testes: unitários, de rota, de isolamento e E2E;
  - docs: `docs/arquitetura.md`, `docs/design-system.md`.
- Banco: M15 cria `board_moodle_items` e `board_cards` e a sincronização seguinte preenche. Sem dado apagado; `deadlines` e `assignment_status` continuam.
- Moodle: com N cadeiras, a sincronização passa de 3 + 2N + até 30 para 3 + 2N + até 2N + até 10 requisições lógicas (com N = 6: de até 45 para até 37, e menos em regime); os redirecionamentos da visão geral somam até N GETs no Moodle.
- Operação: nada muda no deploy. A primeira sincronização depois do deploy lê a página de cada atividade nova aos poucos (10 por ciclo).
