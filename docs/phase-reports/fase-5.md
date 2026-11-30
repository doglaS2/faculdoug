# Relatório da Fase 5 — Port dos designs

- **Branch:** `fase-5-designs`, criada a partir de `main` (`3388dda`), com `main` mesclada por `git merge` (sem rebase) depois de cada emenda (PR #8, #9, #10, #11, #12, #13 e #14).
- **Change:** `build-faculdoug-app`.
- **Fingerprint aprovado vigente:** `sha256:8439b6cdaddce2fc0d2e50aede34fd34ebc56254275aace6fb28b271893c2635` (emendas dos PRs #13 e #14; substitui os anteriores).
  - Conferi depois de cada merge, antes de cada commit e depois de marcar os checkboxes. Marcar não muda o valor.
  - Método do contrato: arquivos do diretório da change em ordem, caminho relativo a esse diretório, CRLF trocado por LF, `[x]` normalizado para `[ ]` no `tasks.md`, manifesto `<sha>  <path>\n`.
  - Marquei os checkboxes preservando o CRLF do `tasks.md`, sem `sed`.
  - `npx openspec validate build-faculdoug-app --strict --no-interactive` responde "Change 'build-faculdoug-app' is valid".
- **Status:** F5.1–F5.9 e F5.G1 marcadas (a F5.G1 foi desmarcada no complemento 4 e só voltou a ser marcada depois do gate completo sobre o HEAD final). F5.G2 é do auditor e do aprovador.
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
| F5.9 | `b623182`, `9b01f43` | Migration M5 (`notes.done`) e `PATCH /api/notes/:id` com `done`. Novo Início copiado de `inicio-v2/inicio.html` (faixa "Vence primeiro", "Cadeiras do semestre" com o medidor de 10 blocos, "Horas complementares" com o arco, "Calendário da Semana" com prazos e post-its marcáveis com PATCH otimista e rollback, "Novidades"), mapeamento em `lib/home.ts`; cabeçalho do v2 no `AppShell` com a pill de §8.4 no estilo do "Sync ativo". Sidebar: trilho sticky de 72 px (`h-[100dvh]`) com Configurações logo abaixo de Notificações; "Abrir menu" abre a sidebar de 248 px num Dialog do Radix (foco preso, Esc, clique na camada, volta do foco ao botão), com camada `blur(8px)`; fecha ao navegar; desliza 220 ms e fica parada com movimento reduzido. `CloudBackdrop` em todas as rotas `/app/*` com a linha `colLight` nova. `DatePicker.tsx` (Popover com portal, grade de 6 semanas, teclado de §13.4 item 5) no dialog "Definir data"; `lib/date-picker.ts` | `migrations.test.ts` (M4 com post-its sobe para M5 com `done = 0`; versão 5), `queries.test.ts` (`done` grava, volta no GET, não booleano dá 400); `home.test.ts` (semana em dia útil, fim de semana e fuso; ordem e subtítulos dos itens; medidor com `frequencia` nulo e sem `attendance`; arco com meta, sem meta, denominador 0 e limite de 100%); `date-picker.test.ts` (6 semanas desde o domingo, virada de ano, "Hoje" no fuso de §6); `tokens.test.ts` (override `[data-screen="inicio"]` igual ao v2 nos dois temas, nenhum `type="date"` em `apps/web/src`, linha `colLight`); E2E `home.spec.ts` (reescrito), `shell.spec.ts` (trilho e sidebar), `date-picker.spec.ts`, `design-port.spec.ts` (canvas nas nove rotas, parado com movimento reduzido, textos do v2, par do Início com o v2) |

Dependências: nenhuma nova desde F5.5 (o React Bits é código copiado, não pacote).

## Elementos que não estão nos `.html`

Vieram de §8.4, §8.5, §11 ou §12, no estilo da tela:

- shell: pill de sincronização, terceira opção de tema ("Sistema"), dropdown do sino, sheet "Mais", avisos de `authProblem` e do chaveiro, `data-screen` também no `body` (os overrides alcançam os portais do Radix);
- Detalhe: badge "Pendente" para tarefa não enviada que não vence hoje (card de "Vence hoje" com `--text-muted` no lugar de `--warning`), `SubmissionDialog`, estados de carregamento, erro e vazio, chip "Sem Moodle", "Registros indisponíveis; mostrando o resumo";
- Anotações: o botão "Nova anotação" na pilha, o texto de ajuda, os dialogs de data e de exclusão;
- Notificações: o grupo "Anteriores";
- Cadeiras: o estado vazio da busca;
- acessibilidade: o `aria-label` do sino ("Notificações, N não lidas") e o do seletor de vínculo começam pelo texto visível (o axe dava `label-content-name-mismatch`).

- F5.9: o trilho, os botões "Abrir menu"/"Fechar menu", a camada de desfoque e a sidebar aberta (com as classes `.glass-sidebar`, `.sidebar-nav-item` e `.sidebar-nav-active` dos `.html`); os estados do Início sem dado ("Nada vencendo nos próximos 14 dias.", "Nenhuma cadeira no semestre atual.", "Nenhuma hora lançada no GURI.", "Nenhuma novidade por enquanto.", no estilo do vazio da agenda); os estados dos dias do DatePicker (definidos em §13.4 item 5).

## Decisões de port (para o auditor conferir)

1. **Moldura por tela.** `components/app/screen.ts` escolhe o `data-screen` pela rota e guarda as diferenças de moldura entre os `.html`: duração da onda, classe da coluna principal, texto e toast do botão Sincronizar, topbar (saudação visível no Início, botão "Cadeiras" no Detalhe, chip "Engenharia de Software" na Grade), `overflow-x-clip` e o mapa do vidro de 366 px (Configurações, Detalhe e Grade).
2. **CSS gerado.** Um gerador no scratchpad lê o `<style>` de cada `.html` e escreve `design-glass.css` e `design-screens.css`. As regras de `:root`/`html.dark`/`body`, a moldura `#app-viewport.mobile-frame`, `::view-transition` e `.focus-ring` ficam de fora (o app já tem). `html[data-theme="dark"]` e `html[data-switching="true"]` dos dois `.html` novos viram `.dark` e `html.theme-switching`.
3. **Grade.** O algoritmo de rotas, os marcadores, as cores e os textos do inspetor são os do `.html`. O redesenho no resize passa por `requestAnimationFrame` (achado da revisão). Os dados são fixos no cliente; só existe a grade de Engenharia de Software.
4. **Detalhe.** "Atrasada" vem de `timeRemainingText` começando com "A tarefa está atrasada", como §13.4 item 11 manda. A rota passa `key={id}`, para abas, busca e diálogo voltarem ao início ao trocar de cadeira.
5. **F5.9: overrides do Início.** O gerador passou a ler o override de `[data-screen="inicio"]` de `inicio-v2/inicio.html`; `inicio/inicio.html` segue como fonte dos globais. Como o v2 substitui as regras globais (não soma), o `backdrop-filter` que o global define e o v2 não (`.glass-surface`, `.glass-sidebar`) volta a `none` dentro de `[data-screen="inicio"]`. O `@keyframes fadeUp8` do v2 (`translate3d`) tem o mesmo nome e o mesmo efeito do global (`translateY`) e não foi duplicado.
6. **F5.9: trilho sticky.** `position: sticky` não funciona dentro de `overflow: hidden`. Nas telas cujo `.html` usa `overflow-hidden` no contêiner, troquei por `overflow-clip` (mesmo recorte, sem criar contêiner de rolagem); o Início passa a `overflow-x-clip`, como o v2. O alternador de tema virou o do ponto deslizante em todas as telas, porque o v2 também o usa.
7. **F5.9: pill no Início abaixo de 640 px.** O "Sync ativo" do v2 é `hidden sm:inline-flex`; a pill do Início segue isso, então em 390 px o Início não mostra a pill (as outras telas continuam com o ícone).
8. **Achado: vidro sem desfoque no Chrome (anterior à F5.9).** O minificador do build (lightningcss) descartava `backdrop-filter` quando `-webkit-backdrop-filter` vinha depois dele na mesma regra, e só o prefixado chegava ao CSS final; no Chrome, `.glass-surface`, `.glass-sidebar` e os `.meta-glass-*` ficavam sem desfoque desde a F5.6. Vi isso no painel do DatePicker (o botão "Cancelar" aparecia nítido através dele; `getComputedStyle` dava `backdrop-filter: none`). O gerador agora põe o prefixado antes do sem prefixo, com os mesmos valores; no CSS do build, toda regra de vidro tem os dois. Com o desfoque valendo, apareceu um segundo efeito: nas telas cujo `.html` define `.glass-surface`/`.glass-sidebar` **sem** `backdrop-filter` (todas menos Anotações), o desfoque do global vazava para dentro do override e criava um contexto de empilhamento por card; o gate pegou isso em `links.spec.ts` (o card "Metas de horas" cobria a lista do seletor de vínculo, `z-index: 45` preso no card de cima). A regra de reset do Início passou a valer para todas as telas: a propriedade de vidro que o global define e o `.html` da tela não volta a `none` dentro de `[data-screen]`. Resultado: cada tela tem o desfoque exatamente quando o `.html` dela tem; nas Anotações (sem override) o global com desfoque vale, e o painel do DatePicker fica legível sobre o dialog.
9. **Componentes removidos.** `AttendanceRing`, `CourseDot`, `NotePaper`, `PageMain` e `Stagger` ficaram sem uso depois do port e saíram.

## Revisão adversarial

Um `readonly-checker` fresco revisou F5.6–F5.8 nos 4 pilares. Veredito: Elegância, Solidez, Eficiência e Segurança **PASS**, sem CRITICAL nem HIGH. Corrigi:
- MEDIUM (Eficiência): o resize da Grade redesenhava o SVG a cada evento; agora é um redesenho por quadro.
- LOW: `pointercancel` encerra o arrasto da Grade; estado do Detalhe zerado ao trocar de cadeira (`key={id}`); o anel volta a zero quando `frequencia` fica nulo; o chip de fontes some quando a cadeira não tem nenhuma.

Não corrigi: navegação por setas e `aria-controls` nas abas do Detalhe (o `.html` não tem); o `ref` inline da Grade (sem efeito); "atrasada" por texto (é o que §13.4 item 11 prescreve).

**F5.9.** Um `readonly-checker` fresco revisou a F5.9 nos 4 pilares: Elegância, Eficiência e Segurança **PASS**, Solidez com 2 LOW, mais 2 LOW de acessibilidade, nenhum CRITICAL ou HIGH. Corrigi em `e95d314`:
- LOW (Solidez): encolher a janela abaixo de 1024 px com a sidebar aberta deixava a camada e o foco preso sobre o app sem a sidebar visível. Agora ela fecha quando `(min-width: 1024px)` deixa de casar; E2E novo em `shell.spec.ts`.
- LOW (Solidez): dois cliques rápidos no mesmo post-it do "Calendário da Semana" disparavam dois PATCHes, e o rollback do primeiro podia desfazer o segundo. O clique durante um PATCH pendente da mesma nota é ignorado.
- LOW (acessibilidade): o item Notificações do trilho não anunciava a contagem. O `aria-label` começa pelo rótulo e, com não lidas, segue "Notificações, N não lidas", como o sino. §13.4 item 12 pede `aria-label` igual ao rótulo, mas com o badge visível o axe dá `label-content-name-mismatch`; nos outros itens o `aria-label` é o rótulo.

Não corrigi: a pill do Início some abaixo de 640 px, porque o "Sync ativo" do `inicio-v2/inicio.html` é `hidden sm:inline-flex` (decisão 7). O revisor também deixou sem verificar a posição do canvas; ela é a do `inicio/inicio.html` (`absolute inset-x-0 top-0 h-[340px]` no contêiner da tela, atrás do conteúdo, inclusive do trilho), e o E2E confere topo 0, altura 340 px e largura 1440 px nas nove rotas.

## Correções da auditoria (complemento 4)

- **a. Portas do `app.test.ts` (`d8f5695`).** Os testes "instância única" e "escuta só em 127.0.0.1" pedem uma porta livre ao sistema (`listen` na porta 0, lê a porta, fecha e usa), no lugar das fixas 47317 e 47318. **Causa do EADDRINUSE:** o `.wslconfig` usa `networkingMode=mirrored`, e o Windows reserva a faixa temporária do WSL (`ip_local_port_range` = 44620–48715), onde as duas portas caíam. Os dois testes passam.
- **b. "Cadeira sem Moodle" (`attendance.spec.ts`).** O caso da turma só do GURI confere as asserções de §13.4 item 11: sem as abas "Tarefas" e "Conteúdo", sem a seção de conteúdo, com o chip "Sem Moodle" e com o chip de fontes mostrando só "GURI" (o chip ganhou `data-course-sources` para o teste).
- **c. Aviso de licença em `design-glass.css`.** A primeira linha é o aviso do React Bits (§4), porque `.meta-glass-*` e `svg-glass-ok` derivam do `GlassSurface`; o gerador escreve o aviso e um teste em `tokens.test.ts` confere a primeira linha.
- **d. F5.G1.** Desmarquei no início do complemento e marquei de novo só depois do gate completo sobre o HEAD final (abaixo).

## Complemento 5

Correções da auditoria F5.G2 sobre `757d093`. O fingerprint e a spec não mudam, e a F5.G2 segue desmarcada.

- **1. Rollback do PATCH de "feito" (`95b1a86`).** Antes, o catch de `useToggleNoteDone` regravava o snapshot do calendário tirado antes do clique. Se a nota B era clicada com o PATCH de A ainda pendente e o de B falhava, o rollback de B desmarcava A na tela, embora o servidor tivesse gravado A.
  - Agora o catch reverte só a nota que falhou (`done: !done` em `n.id === noteId`, em todas as chaves de mês), `previous` saiu e o toast continua.
  - A lógica foi para `apps/web/src/lib/note-done.ts` (`toggleNoteDone`, com o `QueryClient`, as chaves, o conjunto de pendentes e o PATCH injetados), e o hook em `HomePage.tsx` ficou como um wrapper fino.
  - `note-done.test.ts` usa um `QueryClient` real e tem 4 testes: B clicada antes de A, com A resolvendo e B rejeitando; a ordem inversa; desmarcar que falha; o clique repetido em voo.
  - Com o rollback por snapshot de volta, o primeiro teste falha. Com a correção, os 4 passam.
- **2. Aviso de licença em `design-screens.css` (`3581821`).** O gerador escreve na primeira linha de `design-screens.css` o mesmo aviso do React Bits de `design-glass.css`, porque o arquivo também tem regras `.meta-glass-*` e `svg-glass-ok`. Regenerei o arquivo, sem editar à mão. Em `tokens.test.ts`, a asserção da primeira linha virou um `it.each` sobre os dois arquivos.
- **3. `.gitignore` (`90deb81`).** Entrou a linha `client_secret*.json`, para que credenciais OAuth do Google nunca entrem no repo. Não criei nenhum arquivo desse tipo, e `git check-ignore` confirma que um nome no formato do Google é ignorado.
- **Revisão:** um `readonly-checker` novo deu PASS nos 4 pilares, sem finding material. Ele registrou como risco residual o PATCH gravado no servidor cuja resposta se perde: a tela volta ao estado anterior com o toast até o próximo fetch.

**Gate do complemento 5**, rodado desacoplado sobre `90deb81`:

| Etapa | Resultado |
|---|---|
| `pnpm lint` | ok |
| `pnpm typecheck` | ok |
| `pnpm test` | 512 passaram (34 arquivos), nenhuma falha |
| `pnpm build` | ok |
| `pnpm --filter web check:chunks` | "check:chunks: ok (nenhum chunk de /app/* alcança a landing, gsap, lenis ou @paper-design)" |
| `pnpm e2e home notes design-port` | 27 passaram (3 arquivos, 605 s), nenhuma falha |
| `pnpm check:secrets` | ok |

## Gate

Gate completo rodado desacoplado (`Start-Process cmd /c`, log em arquivo) sobre o HEAD final do código, `c53b1fd`:

| Etapa | Resultado |
|---|---|
| `pnpm lint` | ok |
| `pnpm typecheck` | ok |
| `pnpm test` | 507 passaram (33 arquivos), nenhuma falha |
| `pnpm build` | ok |
| `pnpm --filter web check:chunks` | "check:chunks: ok (nenhum chunk de /app/* alcança a landing, gsap, lenis ou @paper-design)" |
| `pnpm e2e` | 116 passaram (18 arquivos, 2205 s), nenhuma falha |
| `pnpm check:secrets` | ok |

Antes dele, o gate sobre `e95d314` teve tudo verde menos 1 E2E (`links.spec.ts`, o seletor de vínculo coberto pelo card seguinte); a causa e a correção (`c53b1fd`) estão na decisão 8. Depois da correção rodei `links`, `settings` e `date-picker` (11/11) e o gate inteiro de novo, o da tabela.

### EADDRINUSE em 47317/47318

Resolvido pela correção a (`d8f5695`). Causa: o `.wslconfig` usa `networkingMode=mirrored`, e o Windows reserva a faixa temporária do WSL (`ip_local_port_range` = 44620–48715), onde as duas portas fixas caíam. Os testes pedem uma porta livre ao sistema, e `pnpm test` passa inteiro.

## Screenshots

Em `docs/phase-reports/fase-5/`:

- **Pares `.html` x app (F5.6–F5.8), 1440 px, nos dois temas:** `par-<tela>-html-<tema>.png` e `par-<tela>-app-<tema>.png` para `inicio`, `cadeiras`, `calendario`, `horas`, `anotacoes`, `notificacoes`, `configuracoes`, `cadeira-detalhe` e `grade` (36 arquivos). Diferenças esperadas: dados do mock no lugar dos de exemplo ("Aluno" no lugar de "Ana"), o aviso do chaveiro do mock, a pill de sincronização e a terceira opção de tema.
- **Telas nos dois temas (`-light`/`-dark`):** `shell`, `shell-390`, `inicio`, `inicio-390`, `cadeiras`, `cadeiras-390`, `detalhe`, `detalhe-frequencia`, `grade`, `calendario`, `calendario-390`, `horas`, `horas-390`, `anotacoes`, `anotacoes-390`, `notificacoes`, `configuracoes`, `configuracoes-vinculos`, `landing`, `landing-390`, `login`, `login-390`, `login-modal`, `login-modal-390`, e o fluxo de entrega `entrega-*`.
- **F5.9:** `par-inicio-html-<tema>.png` e `par-inicio-app-<tema>.png` agora comparam com `inicio-v2/inicio.html`; `inicio-<tema>.png` e `inicio-390-<tema>.png` do novo Início; `sidebar-fechada-<tema>.png` e `sidebar-aberta-<tema>.png` (1440 px); `anotacoes-seletor-data-<tema>.png` (painel do seletor aberto).
- **AC5.2:** `landing-scroll.webm`, gravado pelo helper `record` do topo ao rodapé.

## Diff stat

`git diff --stat main...HEAD`, sem `docs/phase-reports`: 100 files changed, 11734 insertions(+), 2414 deletions(-).
