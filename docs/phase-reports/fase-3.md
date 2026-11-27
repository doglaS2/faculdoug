# Relatório da Fase 3 — Anotações

- **Branch:** `fase-3-anotacoes`, criada a partir de `main` (`9886f4f`).
- **Change:** `build-faculdoug-app`.
- **Fingerprint aprovado vigente:** `sha256:7bbecd7b6a6c46b900b930b98cc226f859d6aa022b04d26befb1d51d4da032f0`.
  - Conferi sobre o working tree do `main` antes de começar e de novo depois de marcar os checkboxes; marcar não muda o valor. O método é o do contrato: arquivos do diretório da change em ordem, caminho relativo ao diretório da change, `[x]` normalizado para `[ ]` no `tasks.md`, manifesto `<sha>  <path>\n`.
  - Marquei os checkboxes preservando o CRLF do `tasks.md` (sem `sed`).
  - `npx openspec validate build-faculdoug-app --strict --no-interactive` responde "Change 'build-faculdoug-app' is valid".
- **Status:** F3.1–F3.3 concluídas e gate verde (F3.G1). F3.G2 concluída: a auditoria deu PASS e o aprovador conferiu AC3.1 na tela (com reinício do servidor) e aprovou os screenshots do AC3.2.

## Tasks concluídas

| Task | Entrega principal | Verify |
|---|---|---|
| F3.1 | Migration M4 (SQL idêntico a §6.10), `db/repositories/notes.ts`, `queries/notes.ts` e `apps/server/src/routes/notes.ts` (`GET/POST /api/notes`, `PATCH/DELETE /api/notes/:id`), com validação zod: texto ≤ 2000, cor do enum, `x` em 0–2400, `y` em 0–1600, `dueDate` em `YYYY-MM-DD` (dia real), corpo `.strict()` | `queries.test.ts`, bloco "notas (F3.1)" (6 testes): criar, editar, recolorir, fixar, ligar e desligar cadeira e data, mover (`z = max(z) + 1`) e excluir; 2000 passa e 2001 retorna 400; cor inválida retorna 400; posição fora do mural, data malformada, `z` no corpo e campo faltando retornam 400; `DELETE FROM courses` direto no banco zera o `course_id`; mutação sem Origin retorna 403. `migrations.test.ts`: M4 com o CHECK de texto e cor, `ON DELETE SET NULL`, e banco da Fase 2 (M3) atualizado sem perder dados |
| F3.2 | Mural de §11 em `routes/app/NotesPage.tsx`: área de 2400 × 1600 rolável com pontilhado, post-it de 220 × 200 com `data-note-id`, rotação `((id * 37) % 7) - 3`, sombra mais forte no arraste, `DndContext` + `useDraggable`, PATCH otimista ao soltar, posição limitada ao mural, teclado (setas 16 px, Shift 64 px, Enter edita), duplo clique edita, `textarea` com `maxLength` 2000 salva ao perder o foco, menu (cor, ligar a uma cadeira, definir data, fixar/desafixar, excluir com confirmação), selos de cadeira e data, layout em coluna abaixo de 1024 px. Cores de papel e de texto em `styles/tokens.ts`. Anotações entra na sidebar (depois de Horas) e na barra inferior (antes de Mais) | E2E `notes.spec.ts`, bloco F3.2 (6 testes): `dragBy('[data-note-id="<id>"]', 300, 200)` leva o post-it de (100,100) a (400,300), com `z` acima dos demais, e a posição persiste depois do `reload()`; `focus` + `Shift+ArrowRight` move 64 px (e `ArrowDown`, 16 px); "Nova anotação" cria um post-it amarelo no centro da área visível e salva "Estudar árvores AVL" ao tirar o foco; excluir pede confirmação (cancelar mantém, confirmar exclui); em 390 px a barra inferior tem 5 itens com Anotações, e a coluna mostra os fixados primeiro; axe nos dois temas, em 1440 e 390 px; screenshots. Teste unitário de contraste em `tokens.test.ts`: texto do post-it ≥ 4.5:1 sobre as 6 cores de papel nos dois temas. Regras puras em `lib/notes.test.ts` (8 testes) |
| F3.3 | `calendarQuery` preenche `notes` por dia (data como texto, sem fuso); `dashboardQuery` devolve até 3 `pinnedNotes`; `courseDetailQuery` devolve as notas da cadeira (`g<planoId>` continua com `notes: []`). Calendário com ícone de post-it e lista do dia no painel; Detalhe com a seção "Anotações"; Início com "Anotações fixadas" | `queries.test.ts`, bloco F3.3 (3 testes). E2E `notes.spec.ts`, bloco F3.3 (3 testes): nota com data 05/12 aparece no Calendário com ícone e no painel do dia; nota ligada aparece no Detalhe da cadeira (e a solta, não); com 4 notas fixadas, o Início mostra 3 |

Ajustei o padrão de `FACULDOUG_PHASE` em `vitest.e2e.config.ts` para `'3'`.

**TDD:** em todas as tasks o teste foi escrito antes e rodou vermelho antes da implementação:
- F3.1: 6 falhas em `migrations.test.ts` e 5 no bloco de rotas;
- F3.2: `tokens.test.ts` sem os exports de papel, `lib/notes.test.ts` sem o módulo e o E2E de arraste parado em `[data-notes-page]`;
- F3.3: os 3 testes de API, e o E2E de integração rodado contra as telas antigas (Calendário, Início e Detalhe do commit anterior), com 3/3 falhando.

## Comandos e resultados

Gate completo, rodado sobre `6f736b4` (estado final do código):

```
pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm e2e && pnpm check:secrets
```

O comando inteiro saiu com código 0.

| Comando | Resultado |
|---|---|
| `pnpm lint` | 0 erro, 0 aviso |
| `pnpm typecheck` | raiz, `core`, `mock-unipampa`, `server` e `web` sem erro |
| `pnpm test` | **23 arquivos, 370 testes, todos passaram**. Cobertura de `packages/core`: 98,91% de linhas e 91,74% de branches (mínimo: 85% e 80%) |
| `pnpm build` | `apps/web/dist` gerado; `LoginPage-*.js` segue em chunk separado; o Vite avisa que `index-*.js` passa de 500 kB (839 kB, eram 782 kB) |
| `pnpm e2e` | **13 specs, 68 testes, todos passaram** (1280 s): `home` 8, `login` 8, `notes` 9, `attendance` 6, `shell` 6, `theme` 5, `courses` 4, `links` 4, `notifications` 4, `hours` 4, `smoke` 4, `calendar` 3, `settings` 3. Axe sem violação `serious` nem `critical` |
| `pnpm check:secrets` | secretlint sem achados |

Antes deste, três execuções do gate não fecharam:
1. **1ª:** `app.test.ts` falhou com `EADDRINUSE` em 47317 e 47318, logo depois de um E2E. É a armadilha conhecida da rede espelhada do WSL.
2. **2ª:** parei no meio para aplicar as correções da revisão adversarial.
3. **3ª:** `attendance.spec.ts` (Fase 2) fixava a ordem das seções do Detalhe em Tarefas, Conteúdo e Frequência. §8.5 acrescenta "Anotações" (Fase 3) depois de Frequência, e atualizei a expectativa em `6f736b4`. O `shell.spec.ts` também passou a esperar 5 itens na barra inferior e Horas/Anotações na sidebar, como §8.4 manda a partir da Fase 3.

## Screenshots

Todos em `docs/phase-reports/fase-3/`, nos dois temas (`-light` e `-dark`):

- novos da fase, o mural: `anotacoes` (1440 px) e `anotacoes-390` (390 px, coluna com os fixados primeiro). As notas são fictícias, e o selo de cadeira vem da cadeira do mock;
- regenerados pelos specs das fases anteriores com `FACULDOUG_PHASE=3`: `inicio`, `inicio-390`, `inicio-frequencia`, `cadeiras`, `detalhe`, `detalhe-frequencia`, `calendario`, `horas`, `notificacoes`, `configuracoes`, `configuracoes-vinculos`, `login`, `login-390`, `shell`, `shell-390`, `smoke`.

## Dependências

`@dnd-kit/core` e `@dnd-kit/utilities` estão na lista de §4 para `apps/web`, mas ainda não estavam instalados (não constavam do `package.json` nem do `pnpm-lock.yaml`). Instalei com `pnpm --filter @faculdoug/web add "@dnd-kit/core@^6" "@dnd-kit/utilities@^3"`:

- `@dnd-kit/core` `^6.3.1`;
- `@dnd-kit/utilities` `^3.2.2`;
- o pnpm trouxe `@dnd-kit/accessibility` `3.1.1` como dependência transitiva do `core`.

Nenhuma dependência fora de §4.

## Desvios

Nenhum desvio de contrato, esquema, rota, token, ordem de fases ou escopo. Seguem as decisões tomadas dentro de §14 e os pontos para o auditor:

1. **Erros da API de notas:** §7.4 só define "Note / 204". Corpo inválido responde 400 `{error:'invalid_body'}`, inclusive `courseId` de cadeira inexistente, que é checado antes de gravar para não estourar a FK. Nota inexistente, ou id não numérico, responde 404 `{error:'not_found'}`. POST e PATCH respondem 200 com a `Note`.
2. **`z` no servidor:** POST cria com `z = max(z) + 1`, para a nota nova ficar por cima. PATCH com `x` ou `y` faz `z = max(z) + 1`. PATCH sem `x`/`y` mantém o `z`. PATCH `{}` devolve a nota sem gravar nada.
3. **Faixas de posição:** a API aceita 0–2400 × 0–1600, como manda a F3.1. A interface limita o post-it inteiro dentro do mural: `x` até 2180 e `y` até 1400. Ao soltar, o PATCH sempre sai, e o `z` sobe mesmo quando o limite segura a posição. Pela seta sem mudança de posição, nada é gravado.
4. **`GET /api/notes`:** devolve todas as notas em ordem de `z` (pilha de baixo para cima). §7.4 não define ordem.
5. **Ordem nas outras telas:** o Calendário lista por data e id. O Detalhe mostra os fixados primeiro e depois os editados mais recentemente. O Início mostra até 3 fixados, os editados mais recentemente primeiro, e a seção some quando não há nenhum fixado.
6. **`aria-label`:** são as primeiras 60 letras do texto sem espaços nas pontas. Nota vazia recebe "Anotação vazia".
7. **Nova anotação:** é criada com texto vazio (o POST exige `text`, e `""` é válido), no centro da área visível do mural, já em edição. No layout estreito, que não tem mural visível, a posição é o centro do mural.
8. **"Ligar a uma cadeira":** o select lista as cadeiras do Moodle do semestre atual, mais "Nenhuma". Uma nota já ligada a uma cadeira de outro termo mantém essa cadeira como opção. O selo usa `CourseCard.name` (o nome curto de §6.2).
9. **Selo de data:** `dd/MM/yyyy`. Abaixo de 1024 px, o duplo clique e o Enter também editam; as setas não movem.
10. **Cores de papel em `tokens.ts`:** ficam como `paperColors` e `paperText`, fora de `TOKEN_NAMES`, para não mexer no espelho de `tokens.css`. O post-it usa variáveis CSS próprias (`--paper`, `--paper-dark`) com a variante `dark:`.
11. **Helper `dragBy` (§10.1):** o agent-browser 0.14.0 recusa coordenada fracionária em `mouse move` ("Missing arguments for: mouse move"). A caixa de um post-it girado é fracionária, então o centro (cx, cy) é arredondado para inteiro. Os deslocamentos continuam exatos, e o resto do roteiro de §10.1 não mudou.
12. **Arquivos auxiliares dentro das pastas prescritas:** `apps/web/src/lib/notes.ts`, `components/app/NotePaper.tsx` e `components/app/useNoteActions.ts`.

## PARKED

Nenhum.

## Revisão adversarial

Rodei um `readonly-checker` fresco e read-only sobre o diff da fase, contra §11, §7.4, §6.10, §8.4, §8.5 e a spec `student-notes`. Veredito **PASS**, sem BLOCKING e sem MAJOR; 3 MINOR e 3 NIT. Corrigi em `edc541c`:

1. **MINOR:** o estado otimista esperava `cancelQueries`, e o post-it podia piscar na posição antiga ao soltar. Agora o estado é gravado na hora. Além disso, o cancelamento usa `revert: false`, porque o revert padrão do react-query apagaria o estado otimista.
2. **MINOR:** a nota ligada a uma cadeira de outro termo abria o select vazio. Ver desvio 8.
3. **MINOR:** eventos do menu (portal) subiam até o post-it. O `DropdownMenuContent` agora para `pointerdown` e `dblclick`.
4. **NIT:** soltar com a posição segura pelo limite não subia o `z`. Ver desvio 3.

**Não corrigidos (registrados para o auditor):**
- NIT: o fallback "Anotação vazia" do `aria-label` (desvio 6).
- NIT: o E2E não cobre o clamp no arraste (só o teste unitário de `clampPosition`), nem "Ligar a uma cadeira" e "Definir data" pelo menu. A integração com cadeira e data é coberta via API e pelo E2E de F3.3.
- Risco residual apontado pelo checker: duas setas dentro do mesmo frame partem da mesma posição renderizada. O E2E testa teclas em sequência.

## Critérios de aceite (F3.G2), para o auditor

| AC | Situação |
|---|---|
| AC3.1 | no app do aprovador: criar, arrastar, ligar a uma cadeira e fixar notas, reiniciar o servidor e conferir que tudo persiste. As notas ficam no SQLite em `<dataDir>`; não há teste automatizado de reinício para notas |
| AC3.2 | aprovação dos screenshots `anotacoes-{light,dark}.png` e `anotacoes-390-{light,dark}.png` |

Não houve verificação contra o Moodle ou o GURI reais nesta fase: os testes automáticos só usam o mock, e a fase não mexe no `smoke:live`.

## Diff stat

`git diff --stat main..HEAD`, sem os screenshots e sem este relatório: 33 arquivos alterados, 1602 inserções e 34 remoções, incluindo o `pnpm-lock.yaml` (as três entradas do `@dnd-kit`). Mais os 36 screenshots binários de `docs/phase-reports/fase-3/`.

Commits da branch, em Conventional Commits e sem atribuição a ferramenta:

```
<este commit> docs: add phase 3 report, mark F3.1-F3.3 and F3.G1 and refresh screenshots
6f736b4 test(e2e): expect the notes section after attendance in course detail
edc541c fix(web): keep optimistic note state on drop, raise z on every drop, keep linked past course in the select and isolate menu events
b908899 feat: show dated notes in the calendar, linked notes in course detail and pinned notes on home
9503659 feat(web): add sticky note board with drag, keyboard moves, menu, paper colors and narrow layout
89ff525 feat: add migration M4 and notes repository and routes with zod validation
```

Sem push e sem merge. Marquei F3.1–F3.3 e F3.G1; F3.G2 fica para o auditor e o aprovador.
