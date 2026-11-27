# Relatório da Fase 5 — Port dos designs

- **Branch:** `fase-5-designs`, criada a partir de `main` (`3388dda`), com `main` mesclada por `git merge` (sem rebase) depois de cada emenda (PR #8, #9, #10, #11 e #12).
- **Change:** `build-faculdoug-app`.
- **Fingerprint aprovado vigente:** `sha256:30ed4746072566f7bf5fca15cdb713317e8693e499bda36f48f4147912bf2418` (emenda do PR #12).
  - Conferi depois de cada merge, antes de cada commit e depois de marcar os checkboxes. Marcar não muda o valor.
  - Método do contrato: arquivos do diretório da change em ordem, caminho relativo a esse diretório, CRLF trocado por LF, `[x]` normalizado para `[ ]` no `tasks.md`, manifesto `<sha>  <path>\n`.
  - Marquei os checkboxes preservando o CRLF do `tasks.md`, sem `sed`.
  - `npx openspec validate build-faculdoug-app --strict --no-interactive` responde "Change 'build-faculdoug-app' is valid".
- **Status:** F5.1–F5.8 e F5.G1 marcadas. F5.G2 é do auditor e do aprovador.
  - As marcas de F5.1–F5.4 nunca tinham entrado em commit (o `tasks.md` do branch só mudou pelos merges das emendas). Marquei junto com as outras.

## PARKED de contraste da landing: resolvido pela emenda

O relatório anterior parou a F5.5 porque a landing, copiada como está, reprovava o axe `color-contrast` no tema claro. A emenda dos PRs #8/#9 decidiu: as cores ficam exatamente como nos `.html`, e o axe roda com `axe({ skipContrast: true })` nas rotas portadas. Não troquei nenhuma cor. O helper `axe` de `e2e/support/ab.ts` ganhou a opção, que só desliga a regra `color-contrast`; as demais regras `serious`/`critical` continuam reprovando.

Rotas com `skipContrast`: landing, `/login` e o modal, shell, Início, Cadeiras, Detalhe (com o `SubmissionDialog`), Grade, Calendário, Horas, Anotações, Notificações, Configurações (com Vínculos).

## Tasks

| Task | Commit | Entrega | Verify |
|---|---|---|---|
| F5.1 | `b397462` | tokens dos designs, fontes Fontsource de §4, `Glass.tsx` próprio | `tokens.test.ts`. Pela emenda do PR #10, a varredura de `feDisplacementMap` virou o teste de licença do React Bits (abaixo) |
| F5.2 | `c2cdf82` | `AppShell` único com os comportamentos de §8.4 | E2E de shell, tema, notificações e avisos |
| F5.3 | `b66d94b` | Início, Cadeiras, Calendário e Horas ligados à API; `lib/hours.ts` | E2E das telas; `design-port.spec.ts`; `hours.test.ts` |
| F5.4 | `8915bd3` | Anotações com `@dnd-kit` e as regras de §11 | `notes.spec.ts` |
| F5.5 | `cdd1f7c`, `3cf94c0` | landing e modal (chunk próprio), `demo-data.ts`, `/` condicional, `/sobre`, `/login`; GSAP, Lenis e Paper Shaders removidos; `check-chunks.mjs` | `landing.spec.ts`, `login.spec.ts`, `check-chunks.test.ts`, `check:chunks` verde; axe com `skipContrast` (PARKED resolvido) |
| F5.6 | `636b299` | shell e as cinco telas copiados dos `.html`: tags, classes, estilos inline, vidro, tintas, sombras, botões, espaçamentos e fundo. `--glass-*`/`--*-tint` globais vêm de `inicio.html` (`styles/design-glass.css`); cada diferença das outras telas é override em `[data-screen="<tela>"]` (`styles/design-screens.css`). `LiquidGlassFilters.tsx` (React Bits, com o aviso de licença) uma vez no `AppShell`; `CloudBackdrop` (shader do `.html`) só em `/app`, Cadeiras, Calendário e Horas | `tokens.test.ts`: globais iguais a `inicio.html`; para cada outra tela, todo `--var` definido no `.html` tem valor efetivo igual ao do `.html` nos dois temas; teste de licença (todo arquivo com `feDisplacementMap` começa com o aviso; `LICENSE-react-bits.md` igual ao de `docs/designs`). `design-port.spec.ts`: canvas só nas quatro rotas, parado com movimento reduzido, filtros e `svg-glass-ok` no Chrome, pares de screenshot |
| F5.7 | `636b299` | Notificações e Configurações copiadas de `notificacoes.html` e `configuracoes.html` (§13.4 item 10): grupos Hoje/Esta semana/Anteriores, filtros, "Marcar todas"; conta, sincronização, vínculos por turma do GURI com seletor do `.html`, metas de horas | `notifications.spec.ts`, `settings.spec.ts`, `links.spec.ts` (reescrito para as linhas do GURI), `design-port.spec.ts` (sem "Marcar como não lida") |
| F5.8 | `30e9ffd` e o commit das correções da revisão | Detalhe copiado de `cadeira_detalhe.html` com o mapeamento de §13.4 item 11 em `lib/course-detail.ts`; sem seção de anotações; revelações por `IntersectionObserver` (`useRevealOnScroll`). Grade em `/app/grade` copiada de `grade_curricular.html`, com os dados fixos em `routes/app/grade/curriculo-engenharia-de-software.ts`: filtros por área, linhas ortogonais, seleção em cascata, inspetor, "Mostrar todas as linhas", arrastar para rolar. Item "Grade" na sidebar entre Cadeiras e Calendário e na sheet "Mais" | `course-detail.test.ts` (4 estados da tarefa, tipo por `modname`, status e data dos registros, status, margem, `frequencia` nulo); E2E do Detalhe atualizados; `notes.spec.ts` confirma que o Detalhe não tem anotações; `grade.spec.ts` (sidebar, sheet "Mais" em 390 px, cenário POO, "Limpar", nenhuma requisição a `/api/courses*`, `/api/dashboard` ou `/api/calendar`); `tokens.test.ts` cobre `cadeira-detalhe` e `grade`, inclusive `--prereq-*`, `--block-*`, `--area-*`; `check:chunks` verde |

Dependências: nenhuma nova desde F5.5 (o React Bits é código copiado, não pacote).

## Elementos que não estão nos `.html`

Vieram de §8.4, §8.5, §11 ou §12, no estilo da tela:

- shell: pill de sincronização, terceira opção de tema ("Sistema"), dropdown do sino, sheet "Mais", avisos de `authProblem` e do chaveiro, `data-screen` também no `body` (os overrides alcançam os portais do Radix);
- Detalhe: badge "Pendente" para tarefa não enviada que não vence hoje (card de "Vence hoje" com `--text-muted` no lugar de `--warning`), `SubmissionDialog`, estados de carregamento, erro e vazio, chip "Sem Moodle", "Registros indisponíveis; mostrando o resumo";
- Anotações: o botão "Nova anotação" na pilha, o texto de ajuda, os dialogs de data e de exclusão;
- Notificações: o grupo "Anteriores";
- Cadeiras: o estado vazio da busca;
- acessibilidade: o `aria-label` do sino ("Notificações, N não lidas") e o do seletor de vínculo começam pelo texto visível (o axe dava `label-content-name-mismatch`).

## Decisões de port (para o auditor conferir)

1. **Moldura por tela.** `components/app/screen.ts` escolhe o `data-screen` pela rota e guarda as diferenças de moldura entre os `.html`: duração da onda, classe da coluna principal, texto e toast do botão Sincronizar, topbar (saudação visível no Início, botão "Cadeiras" no Detalhe, chip "Engenharia de Software" na Grade), `overflow-x-clip` e o mapa do vidro de 366 px (Configurações, Detalhe e Grade).
2. **CSS gerado.** Um gerador no scratchpad lê o `<style>` de cada `.html` e escreve `design-glass.css` e `design-screens.css`. As regras de `:root`/`html.dark`/`body`, a moldura `#app-viewport.mobile-frame`, `::view-transition` e `.focus-ring` ficam de fora (o app já tem). `html[data-theme="dark"]` e `html[data-switching="true"]` dos dois `.html` novos viram `.dark` e `html.theme-switching`.
3. **Grade.** O algoritmo de rotas, os marcadores, as cores e os textos do inspetor são os do `.html`. O redesenho no resize passa por `requestAnimationFrame` (achado da revisão). Os dados são fixos no cliente; só existe a grade de Engenharia de Software.
4. **Detalhe.** "Atrasada" vem de `timeRemainingText` começando com "A tarefa está atrasada", como §13.4 item 11 manda. A rota passa `key={id}`, para abas, busca e diálogo voltarem ao início ao trocar de cadeira.
5. **Componentes removidos.** `AttendanceRing`, `CourseDot`, `NotePaper`, `PageMain` e `Stagger` ficaram sem uso depois do port e saíram.

## Revisão adversarial

Um `readonly-checker` fresco revisou F5.6–F5.8 nos 4 pilares. Veredito: Elegância, Solidez, Eficiência e Segurança **PASS**, sem CRITICAL nem HIGH. Corrigi:
- MEDIUM (Eficiência): o resize da Grade redesenhava o SVG a cada evento; agora é um redesenho por quadro.
- LOW: `pointercancel` encerra o arrasto da Grade; estado do Detalhe zerado ao trocar de cadeira (`key={id}`); o anel volta a zero quando `frequencia` fica nulo; o chip de fontes some quando a cadeira não tem nenhuma.

Não corrigi: navegação por setas e `aria-controls` nas abas do Detalhe (o `.html` não tem); o `ref` inline da Grade (sem efeito); "atrasada" por texto (é o que §13.4 item 11 prescreve).

## Gate

Gate completo rodado desacoplado (`Start-Process cmd /c`, log em arquivo) sobre `30e9ffd`:

| Etapa | Resultado |
|---|---|
| `pnpm lint` | ok |
| `pnpm typecheck` | ok |
| `pnpm test` | 479 passaram, 2 falharam (EADDRINUSE, abaixo) |
| `pnpm build` | ok |
| `pnpm --filter web check:chunks` | "check:chunks: ok (nenhum chunk de /app/* alcança a landing, gsap, lenis ou @paper-design)" |
| `pnpm e2e` | 100 passaram, 1 falhou (17 arquivos, 1918 s) |
| `pnpm check:secrets` | ok |

A falha do E2E foi `login.spec.ts > login no modal da landing > o CSS da landing não muda /app depois do login pelo modal (navegação sem reload)`:

```
Error: agent-browser wait #tarefas: page.waitForSelector: Timeout 25000ms exceeded.
```

O teste esperava o `#tarefas` do Detalhe antigo. Em `4ff897c` ele passou a esperar o título "Tarefas" do Detalhe portado; a asserção de que a folha da landing fica desligada não mudou.

Depois de `4ff897c` (correções da revisão e esse teste) rodei de novo: `vitest` de `apps/web/src` 103/103, `pnpm lint` ok, typecheck ok e `pnpm e2e` de `login`, `grade`, `attendance`, `courses` e `submission`: 36/36. Antes, sobre `30e9ffd`: `design-port.spec.ts` 6/6 e `grade`, `attendance`, `courses`, `submission`, `notes` e `shell` 40/40. Não rodei o E2E inteiro de novo depois de `4ff897c`; os arquivos tocados ali (`GradePage.tsx`, `CourseDetailPage.tsx`, `login.spec.ts`) estão cobertos pelos specs que rodei.

### EADDRINUSE em 47317/47318

Registrado como a emenda pede, sem mexer. A saída literal de `pnpm test`:

```
 FAIL  apps/server/src/app.test.ts > inicialização > instância única: a segunda execução imprime "já está rodando" e retorna 0
Error: listen EADDRINUSE: address already in use 127.0.0.1:47317
 FAIL  apps/server/src/app.test.ts > inicialização > escuta só em 127.0.0.1 e responde health pelo socket real
Error: listen EADDRINUSE: address already in use 127.0.0.1:47318
 Test Files  1 failed | 30 passed (31)
      Tests  2 failed | 479 passed (481)
```

Não investiguei a causa nem alterei o teste. Os outros 479 testes passam.

## Screenshots

Em `docs/phase-reports/fase-5/`:

- **Pares `.html` x app (F5.6–F5.8), 1440 px, nos dois temas:** `par-<tela>-html-<tema>.png` e `par-<tela>-app-<tema>.png` para `inicio`, `cadeiras`, `calendario`, `horas`, `anotacoes`, `notificacoes`, `configuracoes`, `cadeira-detalhe` e `grade` (36 arquivos). Diferenças esperadas: dados do mock no lugar dos de exemplo ("Aluno" no lugar de "Ana"), o aviso do chaveiro do mock, a pill de sincronização e a terceira opção de tema.
- **Telas nos dois temas (`-light`/`-dark`):** `shell`, `shell-390`, `inicio`, `inicio-390`, `cadeiras`, `cadeiras-390`, `detalhe`, `detalhe-frequencia`, `grade`, `calendario`, `calendario-390`, `horas`, `horas-390`, `anotacoes`, `anotacoes-390`, `notificacoes`, `configuracoes`, `configuracoes-vinculos`, `landing`, `landing-390`, `login`, `login-390`, `login-modal`, `login-modal-390`, e o fluxo de entrega `entrega-*`.
- **AC5.2:** `landing-scroll.webm`, gravado pelo helper `record` do topo ao rodapé.

## Diff stat

`git diff --stat main...HEAD`, sem `docs/phase-reports`: 84 files changed, 10107 insertions(+), 2353 deletions(-).
