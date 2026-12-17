# Design: add-task-board

## 1. Contexto e decisões

O brief do usuário (2026-12-16) e as respostas às perguntas da sondagem fecharam o produto. As decisões abaixo fixam o que o executor faz; nada aqui fica para escolha na implementação.

- **D1 Colunas fixas:** `todo` (A fazer), `doing` (Fazendo), `blocked` (Travado), `ready` (Pronto), `delivered` (Entregue), `expired` (Expiradas). Sem coluna criada pelo aluno.
- **D2 Origem:** cartão `moodle` (uma tarefa `assign` ou um questionário `quiz` de uma cadeira do semestre atual, por `cmid`) ou `own` (criado pelo aluno).
- **D3 Quais atividades entram:** toda atividade `assign` e `quiz` em `activities` das cadeiras do termo atual (o mesmo filtro de `moodle-sync.ts:158-162`), com ou sem prazo. Atividade sem prazo ganha o selo "sem prazo" e nunca expira.
- **D4 Movimentos manuais** (servidor e interface usam a mesma função `allowedMoves`, §3.2):

  | De | Para |
  |---|---|
  | A fazer | Fazendo, Travado |
  | Fazendo | A fazer, Travado, Pronto |
  | Travado | A fazer, Fazendo |
  | Pronto | Fazendo; Entregue só se o cartão aceita Entregue manual |
  | Expiradas | Entregue só se o cartão aceita Entregue manual |
  | Entregue | Pronto só se o cartão está em Entregue por movimento manual (desfazer) |

  "Aceita Entregue manual" = tarefa própria, ou tarefa do Moodle sem envio online ainda sem nota. Reordenar dentro da própria coluna é permitido para todo cartão sem `frozen`; cartão congelado (D10) não reordena (409, §6).
- **D5 Entregue manual da tarefa sem envio online:** decisão do usuário, inclusive a origem Expiradas (aprovada em 2026-12-16). Quando a nota sai, o cartão vai sozinho para Entregue com o selo "Nota saiu". Antes, o aluno pode movê-lo para Entregue, de Pronto ou de Expiradas, como a tarefa própria.
- **D6 Desfazer Entregue manual (aprovada pelo usuário em 2026-12-16):** Entregue → Pronto só para cartão que entrou em Entregue por movimento manual. Sem isso, um arrasto errado não teria volta. Cartão que o Moodle pôs em Entregue nunca sai por movimento manual.
- **D7 "Ainda aceita envios" sem data:** decisão do usuário. O selo aparece em Expiradas enquanto a página da tarefa tiver o botão de envio, e some quando o botão sumir. No detalhe: "Envio atrasado: o Moodle ainda aceita" ou "Envio atrasado: encerrado no Moodle", só depois do prazo. A data limite não existe para o aluno (sondagem §5 e §6.1).
- **D8 "Aberta em":** vem de `Aberto:`/`Abre:` em `activity-dates` e só aparece quando existe. Não há data de postagem no Moodle.
- **D9 Nota:** "Nota saiu" vem só do Moodle, por atividade: coluna `NOTA` da visão geral de tarefas, não vazia e diferente de `-`, ou do índice de questionários, quando o texto, sem espaços nas pontas e cortado antes da primeira `/` se houver, começa com um dígito (a sondagem v4 mostrou "Ainda não avaliado/99,99" como nota de questionário sem nota, na página; no índice pode aparecer igual). O GURI fica de fora. O valor da nota não aparece no cartão.
- **D10 O app nunca apaga cartão sozinho (decisão do usuário, 2026-12-16):** só o aluno apaga.
  - **Fim do semestre:** quando a cadeira deixa de ser do termo atual, o cartão fica na coluna em que terminou, com as "Minhas anotações", e congela: sem sincronização, sem `reconcile`, só leitura. O quadro mostra o termo atual; o seletor "Semestres anteriores" (§8.8) mostra os cartões congelados por fim de semestre. O termo do cartão é o da cadeira (`courses.term_year`/`term_period`): do item para o do Moodle, de `course_id` para a própria. Tarefa própria sem disciplina, e cartão de cadeira sem termo conhecido (`term_year` nulo), são sempre do termo atual.
  - **Atividade apagada ou escondida pelo professor:** o cartão fica na coluna em que estava, com as anotações, ganha o selo "removida do Moodle" (`removed`) e congela (sem leitura de índice ou página, sem `reconcile`, sem movimento manual). O aluno pode ocultar, mostrar, editar as anotações e excluir. Se a atividade voltar ao `get_state`, o selo sai, `page_needed = 1` e a sincronização volta.
  - **"Sumiu" só por leitura boa (§4.2 passo 1):** a atividade conta como ausente numa sincronização só quando `core_courseformat_get_state` daquela cadeira respondeu e foi lido sem erro, com pelo menos uma seção, e a atividade não está nele. Atividade escondida pelo professor não vem no `get_state` do aluno; atividade presente com `uservisible` falso (por exemplo, com restrição de acesso) não conta como ausente. Erro de rede, HTTP, pausa de sessão ou `ParseError` no `get_state` já interrompem a sincronização inteira antes do quadro (`moodle-sync.ts:248`, sem `try`), então nunca marcam nada. Resposta sem nenhuma seção é tratada como leitura ruim. Leitura ruim ou falha não mexe em `missing_count` (nem soma nem zera). O selo só entra depois de **duas** leituras boas seguidas da cadeira com a atividade ausente (`missing_count` = 2), ignorando as sincronizações que não leram a cadeira, para uma resposta incompleta isolada não marcar nada. Índice e página nunca marcam ausência.
- **D11 Sem biblioteca nova:** arrasto com `useDraggable`/`useDroppable` de `@dnd-kit/core` (já instalado). Reordenar usa os próprios cartões como alvos de soltura, sem `@dnd-kit/sortable`. A data em português e o texto do professor são tratados com código próprio e com o `cheerio` que o core já usa.
- **D12 Celular sem arrasto (aprovada pelo usuário em 2026-12-16; corte de 900 px aprovado em 2026-12-17):** abaixo de 900 px de largura de tela o deslizar lateral troca de coluna. Mover é só pelo "Mover para…", com os destinos permitidos. Arrastar e deslizar no mesmo gesto brigariam.
- **D14 Posição em mudança não arrastada:** toda mudança de coluna feita pelo `reconcile` e todo movimento sem `afterId` põem o cartão no topo da coluna de destino (`position = menor posição da coluna − 1`, ou 0).
- **D15 Data de entrega na primeira observação:** cartão do Moodle que já nasce entregue (item criado nesta sincronização) grava `deliveredAt = min(now, dueAt ?? now)`, para a primeira sincronização depois do deploy não pôr as entregas antigas do semestre nos "últimos 7 dias".
- **D16 Bandejas do celular (requisito do usuário):** abaixo de 900 px, o detalhe do cartão, "Mover para…", a nova tarefa e o filtro do Entregue abrem num `HtmlDialog` (`HtmlDialog.tsx:52-121`), que não muda. Abaixo de 640 px (`SHEET_MEDIA`, `HtmlDialog.tsx:8`) ele é a bandeja de baixo; de 640 a 899 px é o painel centrado do mesmo componente, que fecha tocando fora ou com Esc. Na nova tarefa (qualquer largura) vale o mesmo `HtmlDialog`. Ele já liga `useSheetDrag`/`attachSheetDrag` (`components/app/sheet-drag.ts:56` e `:173`): fecha arrastando para baixo pela alça e pelo cabeçalho (`data-sheet-drag`), tocando fora ou com Esc, sem botão X visível. Todo pedido de fechar passa por `composerCloseAction(dirty, saving)` (`routes/app/composer-close.ts`), reaproveitada sem mudar: na nova tarefa com algum campo preenchido, abre a confirmação "Descartar esta tarefa?" (`HtmlAlertDialog`, botões "Continuar editando" e "Descartar"); durante a criação, não fecha. No detalhe, que salva por campo, fechar com gravação pendente grava antes de fechar, sem confirmação.
- **D17 Navegação (requisito do usuário):** no celular, a barra de baixo fica Início, Tarefas, Calendário, Anotações, Mais; "Cadeiras" sai da barra e entra no "Mais". No desktop, Tarefas entra no trilho lateral logo depois de Início.
- **D13 Design visual:** o arquivo do usuário chegou (task 7.1) e as divergências foram decididas em 2026-12-16 (D20). A task 6 constrói a página funcional com os componentes e tokens atuais e os atributos `data-board-*` deste design. A task 7 porta só a aparência do arquivo, sem mudar comportamento nem atributos. O design que o usuário está fazendo mostra o selo "ainda aceita até 19/12"; o texto certo é "ainda aceita envios", sem data (D7), e o porte usa esse.
- **D18 Quadro sem rolagem horizontal (requisito do usuário; corte revisto em 2026-12-17):** a partir de 900 px de largura de tela, as seis colunas sempre cabem na largura disponível, com ou sem o detalhe aberto. Nessa faixa nem a página nem o quadro rolam na horizontal. Abaixo de 900 px, só o quadro de uma coluna desliza de lado, coluna inteira (§8.3); o documento nunca rola na horizontal, em nenhuma largura. Isso substitui qualquer comportamento de rolar o quadro para o lado.
  - As colunas dividem a largura em partes iguais (`grid-template-columns: repeat(6, minmax(0, 1fr))`), sem largura mínima fixa. O cartão se adapta à largura da coluna, como em §8.2.
  - 900 px é a menor largura de tela com as seis colunas (o corte é pela largura da tela, `matchMedia`; 1024 px fica igual). Em 640 px as seis colunas ficavam com cerca de 90 px e ilegíveis (conferência visual de 2026-12-17). Abaixo de 900 px vale o quadro de uma coluna por vez (§8.3).
  - O detalhe só fica ao lado do quadro (encolhendo as colunas) a partir de 1280 px. De 900 a 1279 px ele flutua sobre a parte direita do quadro, sem escurecer o resto e sem modal, e as colunas não mudam de largura. Largura do detalhe: 400 px ao lado; flutuando, o menor entre 400 px e metade da largura de `[data-board]`, então pelo menos três colunas ficam descobertas. Ao lado, em 1024 px, cada coluna ficaria abaixo de 100 px; por isso o detalhe flutua nessa faixa.
- **D20 Design do usuário (decisão de 2026-12-16):** onde o arquivo diverge desta spec, vale a spec; o porte leva só a aparência. Exceções, em que o arquivo manda e a spec já foi ajustada:
  - título do cartão em até **2** linhas, com quebra de palavra longa (§8.2);
  - texto próprio para cada coluna vazia (§8.7).
  Entram, com o comportamento de §8: pílulas "Hoje" e "Amanhã" no prazo; cor por disciplina e por coluna; botão "Mover" no cartão no desktop; cadeado nas colunas proibidas e "Soltar" nas permitidas durante o arrasto; "Recolher anteriores" no Entregue; setas e pontos no topo do celular; botão flutuante de nova tarefa no celular; chip de data e semestre no topo. Não entram: "Simular vazio", "Restaurar exemplo", seletor de tema na página, cartão de fórum, tamanho do anexo, "Postada em", "Data limite", "Mostrar ocultos", a ordem antiga da navegação e o trilho do arquivo (vale o `AppShell`).
- **D19 Fundo animado real (requisito do usuário):** `/app/tarefas` mostra o mesmo fundo animado das outras páginas: o `CloudBackdrop` (`apps/web/src/components/app/CloudBackdrop.tsx`, `canvas#cloud-shader-canvas`), que o `AppShell` já põe em todas as rotas `/app/*` (`AppShell.tsx:1174`). A página não monta outro fundo e não pinta fundo opaco de área inteira por cima dele: o fundo aparece em volta e entre as colunas. Todo protótipo e todo print de revisão desta change também usam esse fundo, rodando de verdade, nunca uma imagem, um gradiente ou uma cor parada no lugar (tasks, "Visual").

## 2. Banco (M15)

Acrescentar ao fim de `MIGRATIONS` (`packages/core/src/db/migrations.ts`), com o comentário `// M15 (change add-task-board, design §2)`:

```sql
CREATE TABLE board_moodle_items (
  cmid INTEGER PRIMARY KEY,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  modname TEXT NOT NULL CHECK (modname IN ('assign','quiz')),
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  due_at INTEGER,
  opened_at INTEGER,
  submission_kind TEXT NOT NULL DEFAULT 'unknown' CHECK (submission_kind IN ('online','offline','unknown')),
  submitted INTEGER NOT NULL DEFAULT 0,
  late INTEGER NOT NULL DEFAULT 0,
  accepts_submission INTEGER,
  graded INTEGER NOT NULL DEFAULT 0,
  index_status_text TEXT,
  index_grade_text TEXT,
  intro_json TEXT,
  intro_truncated INTEGER NOT NULL DEFAULT 0,
  attachments_json TEXT NOT NULL DEFAULT '[]',
  page_needed INTEGER NOT NULL DEFAULT 1,
  page_read_at INTEGER,
  page_error INTEGER NOT NULL DEFAULT 0,
  missing_count INTEGER NOT NULL DEFAULT 0,
  removed_at INTEGER,
  first_seen_at INTEGER NOT NULL
);
CREATE TABLE board_cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  origin TEXT NOT NULL CHECK (origin IN ('moodle','own')),
  cmid INTEGER UNIQUE REFERENCES board_moodle_items(cmid) ON DELETE CASCADE,
  col TEXT NOT NULL CHECK (col IN ('todo','doing','blocked','ready','delivered','expired')),
  position REAL NOT NULL,
  prev_col TEXT CHECK (prev_col IS NULL OR prev_col IN ('todo','doing','blocked','ready')),
  hidden INTEGER NOT NULL DEFAULT 0,
  delivered_at INTEGER,
  delivered_manually INTEGER NOT NULL DEFAULT 0,
  delivered_late INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 5000),
  title TEXT CHECK (title IS NULL OR length(title) BETWEEN 1 AND 200),
  due_at INTEGER,
  course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL,
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 5000),
  steps_json TEXT NOT NULL DEFAULT '[]',
  links_json TEXT NOT NULL DEFAULT '[]',
  observations TEXT NOT NULL DEFAULT '' CHECK (length(observations) <= 5000),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK ((origin = 'moodle' AND cmid IS NOT NULL AND title IS NULL) OR (origin = 'own' AND cmid IS NULL AND title IS NOT NULL))
);
CREATE INDEX idx_board_cards_col ON board_cards(col, position);
```

- `board_moodle_items` guarda os **fatos** do Moodle. `board_cards` guarda o **estado do quadro** e os campos do aluno. Para o cartão do Moodle, `title`, `due_at` e `course_id` de `board_cards` ficam nulos: valem os do item.
- `late`, `graded` e `submitted` são 0/1. `accepts_submission` é nulo até a primeira leitura da página. `page_read_at` guarda a última tentativa de leitura da página, com ou sem sucesso; `page_error = 1` quando a última tentativa deu `ParseError`.
- `delivered_late` é o selo "entregue com atraso", gravado na entrada em Entregue (§3.3).
- `missing_count` conta as sincronizações seguidas em que a atividade não apareceu num `get_state` bom (D10); `removed_at` é gravado quando ele chega a 2 e volta a nulo quando a atividade volta ao `get_state`. Item e cartão nunca são apagados pela sincronização; o `ON DELETE CASCADE` de `courses` nunca dispara, porque cadeira não é apagada (`moodle-sync.ts:91`, "nunca apagados").
- `intro_json` é a lista de blocos de §5.5, já saneada. `attachments_json` é `[{ "name": string, "url": string }]`.
- `steps_json` é `[{ "text": string, "done": boolean }]`. `links_json` é `[{ "label": string, "url": string }]`.
- Os testes de `packages/core/src/db/migrations.test.ts` que fixam a versão 14 passam a esperar 15, e um teste novo sobe a M14 com dados e confere que a M15 não mexe neles.

## 3. Máquina de estados (`packages/core/src/domain/board.ts`)

Funções puras, sem I/O. O servidor, a sincronização e a interface (pela resposta da API) usam as mesmas.

### 3.1 Tipos

```ts
export type BoardColumn = 'todo' | 'doing' | 'blocked' | 'ready' | 'delivered' | 'expired';
export const WORK_COLUMNS = ['todo', 'doing', 'blocked', 'ready'] as const;

export interface CardState {
  origin: 'moodle' | 'own';
  col: BoardColumn;
  prevCol: (typeof WORK_COLUMNS)[number] | null;
  deliveredManually: boolean;
  deliveredAt: number | null;
  deliveredLate: boolean;
  dueAt: number | null; // do item para o Moodle, do cartão para a própria
  frozen: boolean; // D10: item com removed_at, ou termo do cartão diferente do atual; preenchido pelo repositório
}

export interface MoodleFacts {
  modname: 'assign' | 'quiz';
  submitted: boolean;
  offline: boolean; // submission_kind = 'offline'
  graded: boolean;
  late: boolean; // latesubmission na página
  firstObservation: boolean; // item criado nesta sincronização (D15)
}
```

### 3.2 `allowedMoves(card, facts | null): BoardColumn[]`

Cartão com `frozen` (D10) devolve `[]`. Senão, aplica a tabela de D4. `manualDeliverable = origin === 'own' || (facts.modname === 'assign' && facts.offline && !facts.graded)`. A lista nunca inclui a coluna atual; reordenar na mesma coluna é tratado à parte.

### 3.3 `reconcile(card, facts | null, now): CardState`

Calcula o estado depois de um fato novo ou da passagem do tempo. É idempotente: `reconcile(reconcile(c)) = reconcile(c)`. Cartão com `frozen` (D10) volta sem mudança; quem chama também não grava nada para ele.

Tarefa própria:

1. Em `delivered`: fica.
2. Com `dueAt ≤ now` e coluna fora de `ready`, `delivered` e `expired`: vai para `expired`, com `prevCol` = coluna de onde saiu.
3. Em `expired` com `dueAt` nulo ou futuro: volta para `prevCol ?? 'todo'`.

Cartão do Moodle (`deliveredAuto = facts.submitted || (facts.offline && facts.graded)`):

1. `deliveredAuto`: vai para `delivered` com `deliveredManually = false`. Se vinha de coluna de trabalho, `prevCol` = essa coluna; se vinha de `expired`, mantém o `prevCol` que tinha. Se não estava em `delivered`: `deliveredAt = facts.firstObservation ? min(now, dueAt ?? now) : now` (D15) e `deliveredLate = facts.late || veio de expired`. Se já estava em `delivered` e `facts.late` passou a 1 (página lida depois): `deliveredLate = true`.
2. Senão, em `delivered` com `deliveredManually`: fica.
3. Senão, em `delivered` (o Moodle tinha posto e não põe mais: reaberta, ou entrega removida): sai para `prevCol ?? 'todo'`, `deliveredAt = null`, e segue para o passo 4 com a coluna nova.
4. `dueAt ≤ now`: vai para `expired` (de qualquer coluna de trabalho, inclusive `ready`), com `prevCol` = coluna de onde saiu.
5. Em `expired` com `dueAt` nulo ou futuro (o professor mudou o prazo): volta para `prevCol ?? 'todo'`.

Ao sair de `delivered` (passo 3 do Moodle ou desfazer manual): `deliveredAt = null`, `deliveredLate = false`.

O movimento manual (§6) grava `prevCol` = coluna de origem quando a origem é de trabalho; ao entrar em `delivered`, `deliveredManually = true`, `deliveredAt = now` e `deliveredLate = dueAt !== null && now > dueAt` (vale para a própria e para a tarefa sem envio online, inclusive vinda de Expiradas); ao desfazer, `deliveredManually = false`.

Toda mudança de coluna, automática ou manual sem `afterId`, põe o cartão no topo da coluna de destino (D14). `reconcile` devolve o estado; o repositório calcula a posição.

### 3.4 Selos (`badges(card, item | null, now)`)

| Selo | Regra |
|---|---|
| `noDue` ("sem prazo") | `dueAt` nulo |
| `late` ("entregue com atraso") | cartão em `delivered` com `deliveredLate` |
| `graded` ("Nota saiu") | `item.graded` |
| `acceptsLate` ("ainda aceita envios") | cartão em `expired`, `assign`, `item.accepts_submission = 1` |
| `removed` ("removida do Moodle") | `item.removed_at` não nulo (D10) |
| `dueToday` / `dueTomorrow` (pílulas "Hoje" / "Amanhã") | coluna de trabalho, `dueAt` hoje / amanhã no fuso de São Paulo, ainda não vencido no caso de hoje |

A origem ("Moodle"/"Minha") sai de `origin`.

## 4. Sincronização

### 4.1 Onde entra

`syncMoodle` (`packages/core/src/sync/moodle-sync.ts`) passa a ter, depois do passo 7 (`updates_since`), o passo 8 novo `syncBoard` (`packages/core/src/sync/board-sync.ts`), que substitui `readAssignments`. O passo 9 (lembretes) e o 10 (carimbo) continuam. `resyncMoodleContents` chama `syncBoard` para as cadeiras do novo termo, no lugar de `readAssignments`.

### 4.2 `syncBoard`

Entrada: as cadeiras do termo, as atividades delas, o retrato `deadlines`, o mapa de `updates_since`, os `removedCmids` e, por cadeira, o conjunto de `cmid` presentes e o número de seções do `get_state`. `removedCmids` só filtra prazos e páginas como hoje; nunca decide ausência no quadro.

1. **Itens:** `syncContents` passa a devolver, por cadeira lida, o conjunto de `cmid` de `assign`/`quiz` presentes e o número de seções do `get_state`. Para cada atividade presente, cria o item se não existe (`page_needed = 1`, `first_seen_at = now`) e atualiza `name` e `url`; cria o cartão do item novo em `todo`, no topo (`position = menor posição de todo − 1`, ou 0).
   - Item já existente da cadeira e presente: `missing_count = 0`; se tinha `removed_at`, volta a nulo e `page_needed = 1`.
   - Item da cadeira fora do conjunto (apagada ou escondida), numa cadeira cujo `get_state` teve pelo menos uma seção: `missing_count + 1`, uma vez por sincronização; ao chegar a 2, `removed_at = now` (D10). Cadeira com `get_state` sem seções: os itens dela ficam com o `missing_count` que tinham.
   - Nada é apagado. Itens de cadeiras fora do termo atual não são tocados (congelados, D10).
   - Os passos 2 a 4 só consideram itens de cadeiras do termo atual com `removed_at` nulo e `missing_count = 0` depois deste passo: item ausente nesta sincronização não usa fatos de índice nem gera leitura de página (a página de uma atividade apagada pode responder com erro HTTP, que interromperia a sincronização). O passo 5 pula só os cartões congelados.
2. **Índices por cadeira**, em sequência, só para cadeiras que têm o tipo de atividade:
   - com `assign`: `GET /mod/assign/index.php?id=<courseId>`, que o Moodle redireciona para `/course/overview.php`. O `MoodleClient` já segue redirecionamento same-origin. Parser em §5.1.
   - com `quiz`: `GET /mod/quiz/index.php?id=<courseId>`. Parser em §5.2.
   - Para cada linha com `cmid` conhecido: `submitted` (tarefa: status "Enviado para avaliação"; questionário: nota presente, ou o que a página já disse), `graded`, `due_at` (§4.4), `index_status_text`, `index_grade_text`. Se `index_status_text` ou `index_grade_text` mudou desde a última vez, marca `page_needed = 1`.
   - Tarefa com linha em `assignment_status`: atualiza ali `submitted` e `submission_status` a partir do índice (só esses dois campos), para o Início e o detalhe da cadeira não ficarem defasados entre leituras de página. Nota e feedback de `assignment_status` passam a ser atualizados só pela leitura da página, que o índice dispara quando a nota muda.
   - `ParseError` num índice: guarda `partialParseError = 'assign_overview'` ou `'quiz_index'`, mantém os fatos anteriores daquela cadeira e marca `page_needed = 1` nos itens dela com `due_at` nos próximos 7 dias.
3. **Gatilhos de página:** marca `page_needed = 1` também quando:
   - `updates_since` trouxe para o `cmid` alguma das áreas `configuration`, `grades`, `gradeitems`, `feedbacks`, `comments`, `outcomes` (o conjunto atual mais `configuration`, que cobre a mudança de prazo e de texto);
   - tarefa em `expired`, não entregue, com `page_read_at` nulo ou anterior a `now − 86400` (para atualizar "ainda aceita envios");
   - questionário não entregue, com `due_at` nos próximos 7 dias ou sem prazo, e `page_read_at` anterior a `now − 86400` (tentativa finalizada sem nota visível no índice);
   - questionário não entregue com `due_at` já passado e `page_read_at` anterior a `due_at` (uma releitura depois do encerramento).
4. **Leitura de páginas**, no máximo `MAX_PAGE_READS = 10` por sincronização, entre os itens com `page_needed = 1` e que não estão em espera de erro (`page_error = 1` com `page_read_at` posterior a `now − 86400`). Ordem: primeiro os de `due_at` futuro, por `due_at` crescente; depois os sem prazo, nunca lidos antes dos já lidos; depois os de `due_at` passado, por `due_at` decrescente; empate por `cmid`.
   - `assign`: `GET /mod/assign/view.php?id=<cmid>`, `parseAssignView` estendido (§5.3). Grava `assignment_status` como hoje, com a notificação de feedback e o push de nota de hoje (`moodle-sync.ts:347-372`, movidos sem mudar), e grava no item `submission_kind`, `submitted`, `late`, `accepts_submission`, `opened_at`, `intro_json`, `intro_truncated`, `attachments_json`, `page_read_at = now`, `page_needed = 0`. `due_at` vindo da página só vale quando não há evento nem índice (§4.4).
   - `quiz`: `GET /mod/quiz/view.php?id=<cmid>`, `parseQuizView` (§5.4). Grava `submitted` (OR com o índice), `opened_at`, `intro_json`, `page_read_at`, `page_needed = 0`.
   - `ParseError` numa página: guarda `partialParseError` com a página, grava `page_read_at = now`, `page_error = 1`, deixa `page_needed = 1` e segue. A próxima tentativa só acontece 24 h depois. Leitura boa grava `page_error = 0`.
   - O que passar do teto fica com `page_needed = 1` para a próxima sincronização.
5. **Reconciliar:** numa transação, aplica `reconcile` (§3.3) a todo cartão não congelado com `now`, e grava só o que mudou.

Toda a rede acontece antes das transações; nenhuma transação faz I/O (regra de `docs/arquitetura.md` §7).

### 4.3 Custo e medição

- `MoodleClient` ganha `requestCount`, somado a cada chamada de `http.send` em `login`, `restore`, `ajax`, `page`, `logout` e no fluxo de entrega. É a contagem de requisições **lógicas**: o `fetch-client` segue o redirecionamento dentro do mesmo `send` (`packages/core/src/http/fetch-client.ts:49-89`), então a visão geral de tarefas conta 1 e chega ao Moodle como 2 GETs (o 303 e o destino). `syncMoodle` devolve `requests` = diferença entre o fim e o começo da execução. `performSync` (`apps/server/src/context.ts:214-215`) inclui `moodleRequests` no log `sync_finished`. O valor não vai para o banco nem para a API.
- Com N cadeiras do termo, A delas com tarefa e Q com questionário, em requisições lógicas: 3 AJAX fixos + N `get_state` + N `updates_since` + A + Q + até 10 páginas; +1 do `restore` quando a execução começa sem sessão (`moodle-sync.ts:88`) e +1 do perfil só na primeira vez. No Moodle chegam A a mais (os redirecionamentos). Hoje são 3 + 2N + até 30. Com N = 6, A = 6, Q = 3: até 34 contra até 45; em regime sem mudança, 24 mais as releituras diárias de §4.2 passo 3.
- `MAX_ASSIGN_READS` deixa de existir; o teste que o usa passa a usar `MAX_PAGE_READS`.

### 4.4 Prazo (`due_at` do item)

Em ordem de precedência:

1. evento do retrato `deadlines` com o mesmo `cmid` (`due_at` Unix exato; `event_type` `due` para tarefa, `close` para questionário);
2. texto da coluna de prazo do índice (§5.1, §5.2), por `parseMoodleDate` (§5.6);
3. texto `Vencimento:` (tarefa) ou `Fechado:`/`Fecha:` (questionário) da página.

Valor `-` ou vazio no índice, sem evento, = sem prazo (`null`). Quando o prazo muda, `reconcile` cuida da volta de Expiradas.

## 5. Parsers (`packages/core/src/moodle/parsers/`)

Todos comparam rótulos com `normalizeName` (sem acento, maiúsculo), como `assign-view.ts`. As fixtures novas do mock reproduzem a estrutura medida na sondagem, com dados fictícios.

### 5.1 `assign-overview.ts` → `parseAssignOverview(html, pageUrl): AssignOverviewRow[]`

- Tabela: `table.course-overview-table`; sem ela, a primeira `table` cujos cabeçalhos normalizados contenham `NOME` e `STATUS DE ENVIO`.
- Colunas por cabeçalho: `NOME` (link), `DATA DE ENTREGA`, `STATUS DE ENVIO`, `NOTA` (opcional: a coluna some quando nenhuma tarefa da cadeira tem nota).
- `cmid`: do primeiro `a[href]` da célula `NOME`, resolvido contra `pageUrl`, com `pathname` terminado em `/mod/assign/view.php`.
- Linha: `{ cmid, dueText: string | null ('-' ou vazio = null), statusText: string, submitted: boolean, gradeText: string | null ('' ou '-' = null) }`. `submitted` = status normalizado contém `ENVIADO PARA AVALIACAO` ou `SUBMITTED FOR GRADING`.
- Página sem nenhuma tabela e sem `body#page-course-overview` = `ParseError('assign_overview')`. Página de visão geral sem tabela = lista vazia.

### 5.2 `quiz-index.ts` → `parseQuizIndex(html, pageUrl): QuizIndexRow[]`

- Tabela: `table.generaltable` com cabeçalho `NOME`. Colunas: `NOME` (link **relativo** `view.php?id=N`, resolvido contra `pageUrl`), a coluna cujo cabeçalho contém `ENCERRA`, `FECHA` ou `CLOSES` (prazo), `NOTA` (opcional).
- Linha: `{ cmid, closeText: string | null, gradeText: string | null }`. `gradeText` só conta como nota quando a parte antes da primeira `/` começa com um dígito (D9); "Ainda não avaliado" e "Ainda não avaliado/10,00" = sem nota. Sem prazo, o índice mostra "Sem data de fechamento" (sondagem v4), que `parseMoodleDate` devolve como `null`.
- Sem tabela com `NOME` e sem a mensagem de lista vazia do Moodle = `ParseError('quiz_index')`.

### 5.3 `assign-view.ts` estendido

O `AssignView` ganha:

- `openedText: string | null`: valor de `<strong>Aberto:</strong>` em `[data-region="activity-dates"] > div`;
- `offline: boolean`: `Status de envio` normalizado contém `NAO REQUER O ENVIO ONLINE` ou `DOES NOT REQUIRE ONLINE SUBMISSION`;
- `late: boolean`: a célula de `Tempo restante` tem a classe `latesubmission`;
- `acceptsSubmission: boolean`: existe `form` com `input[name="action"][value="editsubmission"]`, ou `a[href*="action=editsubmission"]`;
- `intro`: §5.5 sobre `div#intro.activity-description`, ou `null` sem ela;
- `attachments`: cada `a[href*="/mod_assign/introattachment/"]`, com `name` = texto do link e `url` = href absoluto.

Correção obrigatória: as linhas da tabela de status passam a ser só as diretas, ignorando `tr` dentro de `td` (`$(tr).parents('td').length === 0`). Na sondagem, uma tabela escrita pelo aluno no "Texto online" entrou como rótulo (§6 do mapeamento).

### 5.4 `quiz-view.ts` → `parseQuizView(html): QuizView`

- `openedText`: `Aberto:` ou `Abre:`; `closeText`: `Fechado:` ou `Fecha:`, em `activity-dates`.
- `finished`: algum cartão de tentativa (`.card` dentro de `#region-main ul.list-unstyled`) tem, na tabela do cartão, a linha cujo `th` normalizado é `SITUACAO` ou `STATE` com o `td` normalizado igual a `FINALIZADA` ou `FINISHED`. `#feedback` não conta: a sondagem v4 achou `#feedback` ("A sua nota final neste questionário é Ainda não avaliado/…") em questionário cuja única tentativa estava "Nunca enviadas". Os outros estados vistos, "Nunca enviadas" e "Em progresso", não são entrega.
- `intro`: §5.5 sobre `div#intro.activity-description`, ou `null`.
- Página sem `body#page-mod-quiz-view` = `ParseError('quiz_view')`.

A sondagem v4 (21 questionários de 12 cadeiras em andamento, 16 cartões de tentativa) confirmou a estrutura do cartão: `h4.card-title` "Tentativa N" e uma tabela com `th.cell` "Situação", "Iniciado", "Concluído", "Duração", "Nota" e `td.cell` com o valor. Situações vistas: "Finalizada" (11), "Nunca enviadas" (4), "Em progresso" (1). Nenhum questionário tinha `Abre:` ou `Fecha:`: os encerrados mostram `Fechado:` (com ou sem `Aberto:`), e os 8 abertos não tinham data nenhuma em `activity-dates`.

### 5.5 `intro.ts` → `parseIntro(el, baseUrl): { blocks: IntroBlock[]; truncated: boolean }`

O texto do professor nunca vira HTML no app. Ele vira blocos que a interface renderiza com elementos React:

```ts
export interface IntroRun { text: string; href?: string; strong?: boolean; em?: boolean }
export interface IntroBlock { kind: 'paragraph' | 'heading' | 'item' | 'quote' | 'code'; runs: IntroRun[] }
```

- `p`, `div` folha → `paragraph`; `h1`–`h6` → `heading`; `li` → `item`; `blockquote` → `quote`; `pre` → `code`; linha de `table` → `paragraph` com as células separadas por ` · `.
- `a[href]` → run com `href` só se o href absoluto for `http:` ou `https:`; outro esquema vira texto sem link.
- `img` → run "Imagem no Moodle" com `href` = `src` absoluto; `iframe`/`video` → run "Conteúdo no Moodle" com `href` = `src`. As imagens não carregam no app porque dependem da sessão do Moodle no navegador.
- Espaços colapsados; blocos vazios descartados.
- Limite: 300 blocos e 20.000 caracteres somados. Além disso, corta e marca `truncated = true` (a interface mostra "O texto continua no Moodle.").

### 5.6 `domain/moodle-date.ts` → `parseMoodleDate(text): number | null`

- Formato medido em 187 datas: `<dia da semana>, d <mês abreviado>. aaaa, hh:mm`.
- Regex: `/(\d{1,2}) (jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\.? (\d{4}),? (\d{1,2}):(\d{2})/i`.
- Converte como hora local de São Paulo com `localTimeToUnix` (`push/planner.ts:92-95`), que passa para `domain/time.ts` e é reexportado de `push/planner.ts` sem mudar o comportamento.
- Sem correspondência = `null`.

## 6. API (`apps/server/src/routes/board.ts`, montada em `student-app.ts`)

Tipos novos em `packages/core/src/api-types.ts`:

```ts
export type BoardColumn = 'todo' | 'doing' | 'blocked' | 'ready' | 'delivered' | 'expired';
export interface BoardBadges { noDue: boolean; late: boolean; graded: boolean; acceptsLate: boolean; removed: boolean; dueToday: boolean; dueTomorrow: boolean }
export interface BoardCard {
  id: number;
  origin: 'moodle' | 'own';
  column: BoardColumn;
  position: number;
  hidden: boolean;
  title: string;
  courseId: number | null;
  courseName: string | null;
  courseColor: number | null;
  dueAt: ISO | null;
  deliveredAt: ISO | null;
  deliveredManually: boolean;
  badges: BoardBadges;
  allowedMoves: BoardColumn[];
  cmid: number | null;
  kind: 'assign' | 'quiz' | null;
  readOnly: boolean; // congelado por fim de semestre (D10)
  term: string | null; // "2026/2", termo da cadeira; null na própria sem disciplina
}
export interface BoardStep { text: string; done: boolean }
export interface BoardLink { label: string; url: string }
export interface BoardCardDetail extends BoardCard {
  moodle: null | {
    url: string;
    openedAt: ISO | null;
    offline: boolean;
    acceptsSubmission: boolean | null;
    intro: IntroBlock[] | null;
    introTruncated: boolean;
    attachments: { name: string; url: string }[];
    pageReadAt: ISO | null;
    notes: string;
  };
  own: null | { description: string; steps: BoardStep[]; links: BoardLink[]; observations: string };
}
export interface BoardResponse { cards: BoardCard[]; courses: { id: number; name: string; color: number }[]; moodleSyncedAt: ISO | null; term: string; view: 'current' | 'past' }
export interface BoardDue { date: string; time: string } // AAAA-MM-DD, HH:MM, hora de São Paulo
```

Rotas (todas aplicam `reconcile` com o relógio do servidor antes de responder, numa transação, e gravam só o que mudou):

| Rota | Corpo | Resposta | Erros |
|---|---|---|---|
| `GET /api/board` | — | `BoardResponse` do termo atual (`view: 'current'`), cartões ordenados por coluna e `position` | — |
| `GET /api/board?semestres=anteriores` | — | `BoardResponse` só com os cartões de termos anteriores (`view: 'past'`, todos `readOnly`), ordenados por termo decrescente, coluna e `position` | 400 `invalid_query` para outro valor |
| `GET /api/board/cards/:id` | — | `BoardCardDetail` | 404 `not_found` |
| `POST /api/board/cards` | `{ title, due?, courseId?, column?, description?, steps?, links?, observations? }` | `BoardCardDetail` (201) | 400 `invalid_body` |
| `PATCH /api/board/cards/:id` | `{ column?, afterId?, hidden?, notes?, title?, due?, courseId?, description?, steps?, links?, observations? }` | `BoardCardDetail` | 400 `invalid_body`, 404 `not_found`, 409 `move_not_allowed`, 409 `read_only` |
| `DELETE /api/board/cards/:id` | — | 204 | 404 `not_found`, 409 `not_own`, 409 `read_only` |

Validação (zod, `.strict()`, como `routes/notes.ts`):

- `title`: texto com `trim` de 1 a 200; `due`: `BoardDue` com data real (mesma regra `isRealDate` de `notes.ts`) e `HH:MM` de 00:00 a 23:59, ou `null`; `courseId`: inteiro positivo de uma cadeira do termo atual (ou de cadeira sem termo conhecido), ou `null`; outra cadeira = 400 `invalid_body`; `column` no POST: só `todo`, `doing`, `blocked`, `ready` (padrão `todo`).
- `description`, `observations`, `notes`: até 5000; `steps`: até 50, `text` de 1 a 200; `links`: até 20, `label` até 200, `url` até 2000 com esquema `http:` ou `https:`.
- `notes` só vale para cartão do Moodle; `title`, `due`, `courseId`, `description`, `steps`, `links`, `observations` só para cartão próprio. O campo errado para a origem = 400 `invalid_body`.
- `column` diferente da atual e fora de `allowedMoves` = 409 `move_not_allowed`, sem gravar nada do corpo.
- Cartão `readOnly` (termo anterior, D10): todo PATCH e DELETE = 409 `read_only`, sem gravar nada.
- Cartão do Moodle com `removed_at` (D10): PATCH aceita só `hidden` e `notes` (`column` ou `afterId`, inclusive reordenar na mesma coluna = 409 `move_not_allowed`); DELETE apaga o cartão e o item e devolve 204. Cartão do Moodle sem `removed_at`: DELETE = 409 `not_own`.
- `afterId`: `null` = topo da coluna de destino; um id = logo depois desse cartão, que precisa estar na coluna de destino (senão 400). A posição nova é a média das vizinhas (ou vizinha ± 1). Se a diferença ficar abaixo de `1e-6`, renumera a coluna com passo 1, na mesma transação.
- Mudar `due` da própria aplica `reconcile` na hora (sai de Expiradas se o prazo novo é futuro).
- O corpo segue o teto global de 256 KiB do `requestGuard`.

## 7. Integração com o que existe

- **Prazos do Início** (`lib/home.ts:81-88`, `HomePage.tsx:220` e `:511`): o item de prazo com `cmid` passa a levar a `/app/tarefas?cmid=<cmid>`. O botão "Entregar" continua.
- **Calendário:** `CalendarResponse.days[]` ganha `tasks: BoardCalendarTask[]` com `{ id, title, dueAt, courseName, column }` das tarefas próprias com prazo no dia (todas as colunas). No diálogo do dia (`CalendarPage.tsx:785-830`), cada prazo do Moodle ganha "Ver no quadro" (`/app/tarefas?cmid=`) e mantém "Abrir no Moodle"; cada tarefa própria aparece com link para `/app/tarefas?cartao=<id>`.
- **`Deadline.submitted`:** passa a ser `true` também quando o cartão do `cmid` está em `delivered` (`DEADLINE_SELECT` com `LEFT JOIN board_cards`). Assim o Início marca como feito o questionário entregue e a tarefa sem envio online entregue à mão.
- **Pendentes da cadeira:** `pendingCounts` (`packages/core/src/queries/courses.ts:16-24`) deixa de contar o prazo cujo cartão está em `delivered`, com o mesmo `LEFT JOIN`. A lista de tarefas do detalhe da cadeira (`courses.ts:209-214`) continua lendo `assignment_status`, agora com `submitted` atualizado pelo índice (§4.2 passo 2) e nota/feedback pela leitura por gatilho.
- **Quais prazos levam ao quadro:** só os de `modname` `assign` ou `quiz` com `cmid`; os outros mantêm só o link do Moodle.
- **Lembretes:** `deadlineCandidates` (`push/planner.ts:126-151`) e o passo 9 de `moodle-sync.ts` deixam de avisar o `cmid` cujo cartão está em `delivered`, além da regra atual de `submitted`. Os kinds de push e de notificação não mudam.
- **Navegação (D17):**
  - rota `/app/tarefas` em `router.tsx` e título "Tarefas" em `PAGE_TITLES` (`components/app/nav.ts:2-15`);
  - `BOTTOM_NAV_PATHS = ['/app', '/app/tarefas', '/app/calendario', '/app/anotacoes']` (`nav.ts:17`) e `BOTTOM_ITEMS` (`AppShell.tsx:100-105`) com `{ to: '/app/tarefas', label: 'Tarefas', Icon: SquareKanban }` no lugar de Cadeiras; a barra continua com 5 slots;
  - `MORE_NAV_PATHS` ganha `'/app/cadeiras'` (então `/app/cadeiras/m101` acende o "Mais" por `bottomNavActiveIndex`), e `MORE_ITEMS` (`AppShell.tsx:676-685`) ganha `{ to: '/app/cadeiras', label: 'Cadeiras', Icon: GraduationCap, id: 'cadeiras', span: 3, row: true }` logo antes de Configurações, sem mudar os outros itens;
  - `SIDEBAR_ITEMS` (`AppShell.tsx:81-92`) ganha Tarefas (`SquareKanban`) logo depois de Início; Cadeiras continua no trilho;
  - `nav.test.ts` e os E2E que fixam a ordem antiga passam a esperar a lista nova: `apps/web/e2e/shell.spec.ts` (`:24`, `:39`, `:54`, `:116`), `notes.spec.ts:207`, `library.spec.ts:37` e `:46`, `grade.spec.ts:18`; `shell.spec.ts` ganha um caso em que `/app/cadeiras/m101` acende o "Mais";
  - o porte do design (task 7) não muda essa ordem.
- **Recarga depois da sincronização:** `['board']` entra em `DATA_KEYS` (`lib/queries.ts`).

## 8. Página Tarefas (comportamento)

Esta seção fixa o comportamento e os estados. O visual é do porte (task 7). Os atributos abaixo são o contrato dos testes E2E e sobrevivem ao porte.

### 8.1 Estrutura e atributos

- `[data-board]` raiz; `[data-board-column="<id>"]` por coluna, com `[data-board-count]` (número de todos os cartões da coluna, inclusive ocultos e os recolhidos de Entregue); `[data-board-card="<id>"]` por cartão, com `data-origin`, `data-hidden="true|false"`.
- Selos: `[data-badge="origin|noDue|late|graded|acceptsLate|removed|dueToday|dueTomorrow"]`, textos "Moodle"/"Minha", "sem prazo", "entregue com atraso", "Nota saiu", "ainda aceita envios", "removida do Moodle", "Hoje", "Amanhã".
- Topo: `[data-board-chip]` (data e semestre), `[data-board-term="current|past"]` (seletor "Semestre atual" / "Semestres anteriores"), `[data-board-new]` (Nova tarefa; no celular, o botão flutuante). Cartão: `[data-card-move]` (botão "Mover"). Arrasto: `[data-drop-hint="lock|drop"]` na coluna. Entregue: `[data-board-collapse]` ("Recolher anteriores"). Celular: `[data-col-prev]`, `[data-col-next]`, `[data-col-dot="<col>"]`. Coluna vazia: `[data-board-empty]`.
- Detalhe: `[data-board-detail="<id>"]`, com `data-detail-mode="docked|overlay|sheet"` (ao lado, flutuando ou em bandeja, D18 e D16); menu de mover `[data-board-move]` com uma opção `[data-move-to="<col>"]` por destino de `allowedMoves`.

### 8.2 Seis colunas (≥ 900 px)

- As seis colunas lado a lado, na ordem de D1, sempre todas dentro da largura disponível (D18). A página não rola: cada coluna rola sozinha na vertical. Nenhuma largura de tela, nenhum conteúdo de cartão e nenhum estado do detalhe fazem a página ou o quadro rolarem na horizontal: `scrollWidth` igual a `clientWidth` no documento e em `[data-board]`.
- Cartão fechado: título, prazo ("até dd/mm, HH:mm" no fuso de São Paulo), disciplina e selos. Em coluna de trabalho, prazo hoje ainda não vencido ganha a pílula "Hoje" e prazo amanhã a pílula "Amanhã", ao lado do prazo (D20). A disciplina usa a cor dela (`courses.color`, a mesma das outras telas) e cada coluna tem a sua cor (só aparência, do arquivo).
- O cartão se adapta à largura da coluna e nunca passa dela: o título quebra linha (inclusive palavra longa, `overflow-wrap: anywhere`) e mostra no máximo 2 linhas, com reticências (D20); a disciplina fica em uma linha, com reticências; o prazo e os selos quebram para a linha de baixo quando não cabem. O texto inteiro do título está no detalhe.
- Detalhe (D18): a partir de 1280 px abre ao lado do quadro (`data-detail-mode="docked"`), e as seis colunas dividem a largura que sobra; de 900 a 1279 px flutua sobre a parte direita do quadro (`data-detail-mode="overlay"`), sem fundo escurecido e sem prender o foco. Largura: 400 px ao lado; flutuando, o menor entre 400 px e metade da largura de `[data-board]` (D18). Com o detalhe flutuando, os cartões e colunas descobertos continuam clicáveis e aceitam soltura; o que ficar sob o painel só volta a aceitar clique e soltura com o detalhe fechado.
- Arrastar um cartão (PointerSensor, distância 4 px, como `NotesPage.tsx:650`): durante o arrasto, as colunas fora de `allowedMoves` (exceto a própria) ficam com `data-forbidden="true"`, aparência apagada, um cadeado (`data-drop-hint="lock"`) e não aceitam soltura; as permitidas, inclusive a própria, mostram "Soltar" (`data-drop-hint="drop"`) enquanto o cartão está sobre elas. Soltar sobre um cartão coloca logo depois dele; soltar no vazio da coluna coloca no fim. A gravação é otimista, como `useNoteActions.ts` (`setQueryData`, `cancelQueries` com `revert: false`, fila por id); 409 desfaz e mostra o toast "Esse movimento não é permitido."; outro erro desfaz e mostra "Não foi possível salvar. Tente de novo.".
- Botão "Mover" no cartão (`[data-card-move]`, D20): aparece ao passar o mouse e ao focar o cartão, e abre o menu "Mover para…" com os destinos permitidos, ao lado do cartão; não aparece quando `allowedMoves` é vazio.
- Teclado: o cartão é focável; Enter abre o detalhe; o botão "Mover" e o detalhe têm "Mover para…" com os destinos permitidos. Sem arrasto por teclado.
- Topo da página: chip com a data de hoje e o semestre atual (`[data-board-chip]`, "16 dez · Semestre 2026/2", de `BoardResponse.term`), o seletor de semestre (§8.8) e "Nova tarefa".
- Clique no cartão abre o detalhe no painel descrito acima, sem modal; Esc ou o botão Fechar fecham. A URL guarda `?cartao=<id>`.
- Fundo (D19): o `canvas#cloud-shader-canvas` do `AppShell` fica atrás do quadro. A página, `[data-board]` e as colunas não pintam fundo opaco de área inteira; superfícies de coluna e cartão podem ter fundo próprio, mas o fundo animado aparece em volta e entre as colunas.

### 8.3 Uma coluna por vez (< 900 px)

- Uma coluna por vez, ocupando a largura, até 320 px; deslizar para o lado troca de coluna inteira (snap obrigatório, nunca para entre duas colunas). Esse deslizar é a única exceção de D18, e só abaixo de 900 px: o documento continua sem rolagem horizontal. O topo mostra o nome da coluna atual e a contagem, setas "Coluna anterior" e "Próxima coluna" (desativadas nas pontas) e seis pontos com a posição, cada um levando à sua coluna (D20). `?coluna=<id>` abre a coluna pedida.
- "Nova tarefa" vira um botão flutuante no canto de baixo, acima da barra de navegação, sem cobrir a barra (D20); o botão do topo sai, o de A fazer fica.
- Sem arrasto (D12, aprovada). Toque no cartão abre o detalhe num `HtmlDialog` (D16: bandeja abaixo de 640 px, painel centrado de 640 a 899 px); o detalhe e um botão no cartão abrem "Mover para…", outro `HtmlDialog`, só com os destinos permitidos. A nova tarefa e o filtro do Entregue também. O botão flutuante de nova tarefa fica acima da barra de baixo, que existe em toda essa faixa (ela some só a partir de 1024 px).
- Toda bandeja fecha arrastando para baixo, tocando fora ou com Esc, sem X visível (D16).

### 8.4 Coluna Entregue

- Mostra os cartões com `deliveredAt` nos últimos 7 dias. Os mais antigos ficam recolhidos atrás de "Ver todas (+n)". Depois de "Ver todas", o botão "Recolher anteriores" (`[data-board-collapse]`, D20) recolhe de novo.
- Filtro "7 dias", "14 dias", "30 dias", "Semestre" (`[data-board-range]`). "14 dias" e "30 dias" mudam a janela dos visíveis, com o resto recolhido atrás de "Ver todas"; "Semestre" mostra todos os cartões em Entregue do termo atual. O filtro escolhido fica só na sessão do navegador.

### 8.5 Ocultar e excluir

- "Ocultar" em qualquer cartão: ele continua na coluna, transparente (`data-hidden="true"`), e conta em `[data-board-count]`. "Mostrar" desfaz.
- "Excluir" na tarefa própria e no cartão "removida do Moodle", com confirmação "Excluir esta tarefa?". Outro cartão do Moodle não tem o botão.
- Cartão "removida do Moodle" (D10): fica na coluna, com o selo, sem destinos em "Mover para…" e sem arrasto; "Ocultar", "Minhas anotações" e "Excluir" funcionam.

### 8.6 Detalhe

- **Moodle:** título, tipo (Tarefa/Questionário), disciplina, selos, texto do professor (blocos de §5.5; "O texto continua no Moodle." quando `introTruncated`), anexos (nome e link para o Moodle), "Aberta em" (só com `openedAt`), "Prazo" (ou "sem prazo"), "Envio atrasado: o Moodle ainda aceita" / "Envio atrasado: encerrado no Moodle" (só tarefa, depois do prazo, não entregue, com `acceptsSubmission` conhecido), link "Abrir no Moodle", tudo só leitura; e "Minhas anotações", texto privado editável, salvo 800 ms depois da última tecla. Antes da primeira leitura da página (`pageReadAt` nulo): "Os detalhes chegam na próxima sincronização.". Cartão "removida do Moodle": no lugar desse texto e do link "Abrir no Moodle", mostra "Esta atividade não está mais no Moodle."; o resto que já foi lido continua.
- **Própria:** título (obrigatório), prazo (data e hora, opcional), disciplina (opcional, cadeiras do termo), Descrição, Passos (lista com marcar, acrescentar, remover), Links (rótulo e URL), Observações; tudo opcional exceto o título. Salvar por campo, como as anotações.
- **Nova tarefa:** botão "Nova tarefa" (no topo e na coluna A fazer) abre o mesmo formulário vazio; criar exige título.

### 8.7 Estados obrigatórios

- Carregando: esqueleto das seis colunas.
- Sem sincronização do Moodle ainda (`moodleSyncedAt` nulo): "O quadro aparece depois da primeira sincronização com o Moodle." e o botão "Nova tarefa" ativo.
- Coluna vazia (`[data-board-empty]`, D20): A fazer "Nada para começar.", Fazendo "Nada em andamento.", Travado "Nada travado.", Pronto "Nada pronto para entregar.", Entregue "Nenhuma entrega nos últimos 7 dias." (14 e 30 dias: o número muda; "Semestre": "Nenhuma entrega neste semestre."), Expiradas "Nada vencido.". As colunas ficam na tela mesmo com o quadro todo vazio.
- Erro de rede ao carregar: mensagem e "Tentar de novo".
- `?cartao=` ou `?cmid=` de cartão de termo anterior: abre "Semestres anteriores" (§8.8) com o detalhe dele. Assim o link do calendário para tarefa própria congelada funciona.
- `?cartao=` ou `?cmid=` sem cartão correspondente (apagado ou ainda não sincronizado): abre o quadro sem detalhe e mostra o toast "Esse cartão não está mais no quadro.".
- Pausa de autenticação do Moodle: o quadro mostra o que tem e o aviso de sessão que o app já mostra.

### 8.8 Semestres anteriores (D10)

- O seletor `[data-board-term]` no topo tem "Semestre atual" (padrão) e "Semestres anteriores". A escolha fica só na sessão do navegador.
- "Semestres anteriores" lê `GET /api/board?semestres=anteriores` e mostra as mesmas seis colunas com os cartões congelados por fim de semestre, cada um com o semestre dele ("2026/1") ao lado da disciplina. Tudo é só leitura: sem arrasto, sem "Mover", sem "Nova tarefa", sem ocultar nem excluir; o detalhe abre sem campos editáveis, com "Minhas anotações" só para ler. O filtro do Entregue não se aplica: mostra todos.
- Sem cartão de semestre anterior: cada coluna mostra o texto vazio de §8.7, e o topo diz "Nenhum cartão de semestres anteriores.".

## 9. Mock e testes

### 9.1 Mock (`packages/mock-unipampa`)

- `GET /moodle/mod/assign/index.php?id=` → 303 para `/moodle/course/overview.php?id=<id>&expand[]=mod_assign`; `GET /moodle/course/overview.php` com `body#page-course-overview` e `table.course-overview-table` gerada do estado (fixture `fixtures/moodle/course-overview.html`).
- `GET /moodle/mod/quiz/index.php?id=` (`table.generaltable`, links relativos) e `GET /moodle/mod/quiz/view.php?id=` (`activity-dates`, `#intro`, lista `ul.list-unstyled` com cartões no formato da sondagem v4, tabela `th.cell`/`td.cell` com "Situação", e `#feedback`), fixtures `quiz-index.html` e `quiz-view.html`.
- `assign-view.html` ganha `div#intro.activity-description` com texto, link, imagem `pluginfile` e uma tabela; anexos `introattachment`; `Aberto:`; classes `submissionstatussubmitted`, `earlysubmission`/`latesubmission`/`overdue`; o botão "Adicionar envio" conforme o estado; e uma variante com tabela dentro de "Texto online" para o teste de §5.3.
- Estado novo em `state.moodle`: `boardCourse` com tarefas e questionários fictícios cobrindo: no prazo, entregue no prazo, entregue com atraso, vencida aceitando, vencida encerrada, sem envio online com e sem nota, sem prazo, questionário aberto, questionário finalizado com nota, questionário finalizado com nota pendente ("Ainda não avaliado" no índice), questionário só com tentativa "Nunca enviadas" e `#feedback`, questionário "Em progresso". Cenários: `board-remove` (tira um questionário do `get_state`), `board-hide` (deixa uma tarefa com `uservisible: false`, que não conta como ausente), `board-restore` (devolve as duas), `board-empty-state` (`get_state` sem seções), `board-submit` (marca entregue), `board-reopen` (desfaz a entrega), `board-due-moved` (prazo para o futuro), `board-grade` (nota na tarefa sem envio online), `board-overview-broken` (visão geral sem tabela).
- `state.counters.moodleRequests` conta toda requisição (GET e POST) em `/moodle/*`, inclusive o 303, para os testes de custo.

### 9.2 Testes

- `domain/board.test.ts`: tabela de `allowedMoves` (cada coluna × origem própria, Moodle com envio online, Moodle sem envio online sem nota, Moodle sem envio online com nota, Entregue manual ou automático) e `reconcile` para cada regra de §3.3, inclusive `deliveredLate`, D15 e idempotência. `routes/board.test.ts` e o repositório conferem D14 (topo da coluna de destino).
- `domain/moodle-date.test.ts`: os 12 meses, dia com 1 e 2 dígitos, horário de verão inexistente no fuso atual, texto `-`.
- Parsers com as fixtures: `assign-overview` (com e sem `NOTA`, `-`), `quiz-index` (link relativo), `quiz-view` (finalizada; sem tentativa; só "Nunca enviadas" com `#feedback` = não entregue; "Em progresso" = não entregue), `quiz-index` com "Sem data de fechamento" e com nota "Ainda não avaliado" e "Ainda não avaliado/10,00" (sem nota), "8,50" e "8,50/10,00" (nota), `intro` (link `javascript:` vira texto, imagem vira link, limite de 300 blocos), `assign-view` (os campos novos e a tabela aninhada ignorada).
- `sync/board-sync.test.ts` contra o mock: criação de itens e cartões, Entregue automático, atraso, reaberta volta à coluna anterior, prazo movido sai de Expiradas, nota da tarefa sem envio online vai para Entregue, questionário finalizado com nota pendente vai para Entregue sem "Nota saiu", questionário só "Nunca enviadas" ou "Em progresso" fica fora de Entregue, teto de 10 páginas, D10 (ausente numa sincronização: nada; presente com `uservisible` falso: nada; ausente em duas seguidas: selo `removed` e cartão parado na coluna, com anotações; `get_state` sem seções: nada, e ausente, falha, ausente marca; item ausente uma vez não gera requisição de índice nem de página; reaparece: selo sai e volta a sincronizar; cadeira fora do termo: item e cartão intactos e congelados), `ParseError` parcial da visão geral. **Custo:** com o mock de N cadeiras e sessão aberta, a segunda sincronização sem mudança tem `requests` = 3 + 2N + A + Q, e `state.counters.moodleRequests` = `requests` + A. **Primeira sincronização com entregas antigas:** cartões que nascem entregues ficam com `deliveredAt` = prazo e fora dos últimos 7 dias. **Ordem e espera de erro:** prazo futuro antes dos vencidos; página com `ParseError` não é relida antes de 24 h.
- `apps/server/src/routes/board.test.ts`: as seis rotas, inclusive `?semestres=anteriores`, `read_only` no PATCH e no DELETE do cartão de termo anterior, e o cartão "removida do Moodle" (só `hidden` e `notes`, DELETE 204), cada erro da tabela de §6, `afterId`, renumeração, campo errado para a origem, Entregue manual da tarefa sem envio online, desfazer.
- `isolation.test.ts`: `/api/board` entra em `READ_ROUTES`; com o quadro de B vazio, o aluno B recebe 404 ao ler, alterar ou excluir o id do cartão do aluno A, e o cartão de A não muda.
- `migrations.test.ts`: versão 15 e preservação dos dados da M14.
- Lembretes: `moodle-sync.test.ts` com um questionário em Entregue sem notificação de 24 h no app (o push nunca avisa questionário, `push/planner.ts:136`); `planner.test.ts` com uma tarefa sem envio online em Entregue manual, sem `assignment_status.submitted`, sem push de 24 h, 2 h nem resumo da manhã. `courses.test.ts`: `pendingCounts` sem o cartão em Entregue.
- E2E `apps/web/e2e/tasks.spec.ts` (novo), só pelos atributos de §8.1: colunas e contagens; arrasto permitido e proibido (coluna apagada); Entregue manual da tarefa sem envio online; tarefa própria criada, editada, expirada e excluída; ocultar; Entregue com "Ver todas" e filtro; detalhe do Moodle; celular 390×844 com troca de coluna por deslizar, setas e pontos, "Mover para…" e botão flutuante de nova tarefa; pílulas "Hoje" e "Amanhã"; botão "Mover" do cartão no desktop; cadeado e "Soltar" durante o arrasto; "Recolher anteriores"; texto de cada coluna vazia; chip de data e semestre; "Semestres anteriores" só leitura; cartão "removida do Moodle" com o selo e "Excluir"; axe sem violação nas duas larguras. Sem rolagem horizontal (D18): em 900×800, 1024×768, 1280×800 e 1440×900, com o detalhe fechado e aberto e com um cartão de título de 200 caracteres sem espaço, `[data-board]` tem `scrollWidth` igual a `clientWidth` e as seis colunas estão dentro da janela (a prova é essa: o shell usa `overflow-clip`, `AppShell.tsx:1169`, então o documento sozinho não prova nada), o detalhe flutuando deixa pelo menos três colunas descobertas e o detalhe tem `data-detail-mode` `overlay` abaixo de 1280 px e `docked` a partir dele. Fundo (D19): em `/app/tarefas` existe exatamente um `canvas#cloud-shader-canvas` e nenhum outro `canvas`, e `[data-board]` e cada ancestral dele da camada `relative z-10` do `AppShell` (irmã do canvas, `AppShell.tsx:1176`, inclusive) até o pai de `[data-board]` têm `background-image: none` e cor de fundo com alfa menor que 1. No celular: fechar o detalhe arrastando a alça para baixo e tocando fora; nova tarefa com título digitado pede "Descartar esta tarefa?" ao arrastar para fechar. `calendar.spec.ts` e o E2E do Início ganham o link para o quadro; `shell.spec.ts` confere a barra Início, Tarefas, Calendário, Anotações, Mais, Cadeiras no "Mais" (e `/app/cadeiras/m101` acendendo o "Mais") e Tarefas no trilho; `notes.spec.ts`, `library.spec.ts` e `grade.spec.ts` só trocam a lista esperada.

## 10. Segurança e isolamento

- Banco por aluno (`context.ts:221-224`): os cartões ficam no `faculdoug.db` do aluno; nenhuma rota nova toca o registro.
- O texto do professor nunca é renderizado como HTML (§5.5); links só `http:`/`https:` e abertos com `rel="noopener noreferrer"`.
- URLs de anexo e de atividade vêm do Moodle configurado (`MoodleClient.baseUrl`); o parser descarta href de outra origem para anexos.
- Nenhum log com título de tarefa, texto do professor, nota ou anotação. O log de sincronização só ganha o número `moodleRequests`.
- Os testes usam só dados fictícios do mock.

## 11. Falhas e idempotência

- Índice ou página com estrutura desconhecida: `ParseError` parcial, fatos anteriores preservados, `sync_runs.error_code = parse_<página>` como hoje.
- Sincronização abortada (`SyncAborted`) antes das transações: nada gravado; depois: cada transação é completa.
- `reconcile` idempotente; rodar a sincronização duas vezes sem mudança no Moodle não altera nenhum cartão.
- Corrida entre PATCH e sincronização: o PATCH roda `reconcile` com os fatos gravados; a sincronização seguinte reaplica. O cartão do Moodle nunca fica em Entregue manual se não aceita (o PATCH valida contra os fatos da hora).

## 12. Rollout

- Deploy normal. A M15 roda ao abrir o banco de cada aluno. Na primeira sincronização, todos os itens nascem com `page_needed = 1`; com o teto de 10, uma cadeira com muitas tarefas leva alguns ciclos de 30 minutos para ter todos os detalhes. O estado das colunas (índices) fica certo já no primeiro ciclo.
- Reverter: o app anterior ignora as tabelas novas. A M15 não é desfeita (regra do projeto: migração só para frente).

## 13. Riscos

- A visão geral de tarefas é do Moodle 4.5/5.x e pode mudar numa atualização. Mitigação: cabeçalho por nome, `ParseError` parcial e fallback por gatilho de prazo próximo (§4.2 passo 2).
- A situação da tentativa só é lida em pt-BR e en (`FINALIZADA`/`FINISHED`). Outro idioma no perfil do aluno deixaria o questionário sem entrega automática; a nota do índice ainda marca. A task 9.1 confere.
- Os rótulos `Abre:`/`Fecha:` não foram vistos: na sondagem v4 nenhum questionário aberto tinha data. Mitigação: o prazo vem primeiro do evento e do índice (§4.4), e `Abre:`/`Fecha:` continuam aceitos ao lado de `Aberto:`/`Fechado:`.
- Reabertura sem caso real: a regra de §3.3 passo 3 trata qualquer saída de "entregue".
- Seis colunas em 900 a 1023 px ficam com cerca de 135 px cada (D18). Mitigação: cartão que se adapta (§8.2) e título completo no detalhe; a conferência visual da task 7.1 inclui 640 px (uma coluna), 900 px e 1024 px.
- O agent-browser headless sem WebGL deixaria o `CloudBackdrop` sem desenhar. Mitigação: a task 7.1 confere o contexto WebGL antes de cada print; sem ele, o print não vale e a task para, sem fundo substituto.
- Não houve sondagem de atividade escondida: a regra supõe que o Moodle não manda ao aluno a atividade escondida (só a restrita, com `uservisible` falso). Se mandar, a atividade escondida continua no quadro sem o selo. A task 9.1 confere quando houver caso real.
- Outra change que acrescente a M15 antes desta: o executor renumera para a próxima versão livre e ajusta os testes de migração; não é drift de spec.
