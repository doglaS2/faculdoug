# Design: add-class-schedule

## 1. Contexto e decisões do operador

O pedido: no calendário, mostrar as aulas do dia selecionado (início e fim, disciplina, sala, tipo, nome e e-mail do professor). A pesquisa no código (citações em `proposal.md`) e duas sondagens ao vivo feitas pelo operador em 2026-12-14 (só GET, texto mascarado) fecharam as fontes. Decisões do operador na rodada de perguntas:

- **D1 Professor:** o nome vem só do Histórico Escolar do GURI (relatório 4), sem Moodle. Sem nome, a linha do professor some.
- **D2 E-mail:** `people:searchDirectoryPeople` só com o bloco Google `pessoas` rodando. O e-mail só vale com resultado único, nome normalizado igual e domínio `unipampa.edu.br`. Fica guardado por 30 dias e vira link `mailto:`. Sem isso, o e-mail some. Com a conta conectada e o bloco faltando, aparece um aviso no padrão do aviso de permissão da Agenda.
- **D3 Feriados:** a grade semanal aparece em todo dia entre De e Até de cada turma, com a legenda fixa "Horário semanal do GURI; feriados e recessos não são considerados.". Fora do período, nada.
- **D4 Design:** novo `docs/designs/calendario/calendario-aulas.html`, aprovado junto com esta change e portado literalmente (§8).
- **D5 O `.html` é a tela atual:** o operador reprovou o primeiro rascunho, que tinha o visual antigo. O `.html` desta change é gerado do app real da `dev` (499a90f) rodando com o `mock-unipampa`. Ele leva o DOM do calendário e do shell, o CSS compilado do app com as fontes embutidas e o fundo de nuvens animado. O fundo é o mesmo `<canvas>` do `CloudBackdrop`, com o shader lido de `apps/web/src/components/app/CloudBackdrop.tsx` (mesmo VS e FS, cores, velocidade, escala de 0,4 do canvas e pausa com o pop-up aberto). Com `prefers-reduced-motion`, ele desenha um quadro só, como o app. A captura foi refeita na `dev` 499a90f, depois do PR #96, que só mudou comentários em `apps/web/src`. Sobre essa base entra só o que é novo. O dia segue uma ordem fixa de seções: **Aulas, Restaurante Universitário, Prazos, Agenda, Anotações**. Aulas e RU ficam no painel lateral no desktop e no pop-up no celular.
- **D7 Designs antigos:** o PR #96 (499a90f na `dev`) apagou os designs antigos de `docs/designs/` e reescreveu `docs/design-system.md`. Esta change não depende de nenhum arquivo antigo de design. `calendario-aulas.html` é o único design de `/app/calendario`. Hoje `docs/design-system.md:24` diz que `docs/designs/` guarda só licenças e o template da imagem de prévia. Esta change não edita esse arquivo: incluir `calendario-aulas.html` nessa linha fica fora do escopo.

Decisão desta spec, pedida pelo operador:

- **D6 "Extensao sem Horario":** a entrada com rótulo `mh_label_extensao` e texto "Extensao sem Horario" não tem horário nem sala, então não é aula em dia e hora certos. O parser a descarta (§3.4) e ela não aparece em lugar nenhum.
  - Mostrar essa entrada em todo dia da semana poria no calendário uma aula que não acontece naquele horário.
  - Uma lista à parte de atividades sem horário seria um elemento novo de tela, fora do pedido.

Regra geral: o executor não escolhe. O que não puder ser feito como está escrito para com `PARKED_SPEC_DRIFT`.

## 2. Banco (M13)

Acrescentar ao fim de `MIGRATIONS` em `packages/core/src/db/migrations.ts`, com o comentário `// M13 (change add-class-schedule, design §2)`, esta string:

```sql
CREATE TABLE guri_schedule_slots (position INTEGER PRIMARY KEY, weekday INTEGER NOT NULL CHECK (weekday BETWEEN 1 AND 6), start_time TEXT NOT NULL, end_time TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, room TEXT, kind TEXT NOT NULL CHECK (kind IN ('teorica','pratica','extensao')), starts_on TEXT NOT NULL, ends_on TEXT NOT NULL);
ALTER TABLE academic_attempts ADD COLUMN teachers_json TEXT NOT NULL DEFAULT '[]';
CREATE TABLE google_directory_emails (name_key TEXT PRIMARY KEY, status TEXT NOT NULL CHECK (status IN ('found','not_found','ambiguous')), email TEXT, fetched_at INTEGER NOT NULL);
```

Os comandos ficam separados por `;\n`, como as outras migrações (o runner divide por `;\n`).

Formato das colunas:

- `weekday`: 1 = segunda … 6 = sábado.
- `start_time`/`end_time`: `HH:MM`.
- `starts_on`/`ends_on`: `yyyy-MM-dd`.
- `fetched_at`: segundos unix, como `google_people.fetched_at`.

Chave `meta` nova: `guri_schedule_synced_at`, em segundos, gravada junto com o retrato da grade.

As asserções de versão em `packages/core/src/db/migrations.test.ts` passam de 12 para 13. Isso vale para o título "aplica M1 a M12 e grava schema_version = 12", que vira "aplica M1 a M13 e grava schema_version = 13", para todo `toBe(12)` e `'12'` de versão nesse arquivo e para `expect(MIGRATIONS).toHaveLength(12)` (`migrations.test.ts:16`).

## 3. Parser da grade (`packages/core/src/guri/parsers/schedule.ts`)

### 3.1 Tipos (em `packages/core/src/guri/types.ts`)

```ts
export type GuriClassKind = 'teorica' | 'pratica' | 'extensao';
/** Uma entrada com horário da grade de Meus Horários (design §3 de add-class-schedule). */
export interface GuriScheduleSlot {
  weekday: 1 | 2 | 3 | 4 | 5 | 6;
  start: string; // HH:MM
  end: string; // HH:MM
  code: string;
  name: string;
  room: string | null;
  kind: GuriClassKind;
  startsOn: string; // yyyy-MM-dd
  endsOn: string; // yyyy-MM-dd
}
```

### 3.2 Função

`export function parseSchedule(html: string): GuriScheduleSlot[]` usa `load` e `cleanText` de `./util`. A estrutura real, pela sondagem, é esta:

```
div.mh_tabela_horarios
  div.mh_coluna_dia                      (6, segunda a sábado)
    header.mh_cabecalho_dia              "Segunda-feira" … "Sábado"
    div.mh_cada_materia_horario          (0..N)
      div.mh_header_horario
        div.mh_horario > span            "18:30 - 19:25"
        div.mh_calendario > div.mh_periodos > p (2)   "De: 17/08/2026", "Até: 19/12/2026"
      div.mh_conteudo_materia
        h4.mh_titulo_materia             nome da disciplina
        p.mh_codigo_materia (1º)         "99 - CODE | CURSO … | CH: 999.99 h | Hora/Aula: 9 | Créditos: 9"
        p.mh_codigo_materia (2º)         "A1 - Acadêmico e Administrativo 210 - Laboratório de Informática 2 Sala Nº:210", ou vazio
      p.mh_label.mh_label_teorica | mh_label_pratica | mh_label_extensao
```

### 3.3 Regras, na ordem

1. Se não existir nenhum `div.mh_tabela_horarios`, lança `new ParseError('meus_horarios_grade')`.
2. Para cada `div.mh_tabela_horarios div.mh_coluna_dia`, em ordem de documento:
   - o dia vem de `cleanText(header.mh_cabecalho_dia)` pelo mapa exato `Segunda-feira`=1, `Terça-feira`=2, `Quarta-feira`=3, `Quinta-feira`=4, `Sexta-feira`=5, `Sábado`=6;
   - qualquer outro texto, ou o header ausente, lança `ParseError('meus_horarios_grade')`.
3. Para cada `div.mh_cada_materia_horario` da coluna, em ordem de documento:
   1. **Tipo.** Procurar `p.mh_label`. A classe `mh_label_teorica` dá `teorica`, `mh_label_pratica` dá `pratica` e `mh_label_extensao` dá `extensao`. Sem `p.mh_label`, ou sem nenhuma dessas três classes, lança `ParseError`.
   2. **Sem horário (D6).** Se o tipo é `extensao` e o texto do rótulo, depois de `cleanText`, tirar os acentos (NFD sem marcas) e passar para minúsculas, é exatamente `extensao sem horario`, a entrada é descartada e o parser segue.
   3. **Horário.** `cleanText` do `div.mh_horario span` precisa casar com `^(\d{2}):(\d{2}) - (\d{2}):(\d{2})$`, com hora 00–23 e minuto 00–59. O início precisa ser menor que o fim (comparando `HH:MM` como texto). Se não, lança `ParseError`. O resultado é `start`/`end` em `HH:MM`.
   4. **Período.** Os dois `div.mh_periodos p`: o 1º casa com `^De:\s*(\d{2})/(\d{2})/(\d{4})$` e o 2º com `^Até:\s*(\d{2})/(\d{2})/(\d{4})$`, depois de `cleanText`. O resultado é `startsOn`/`endsOn` em `yyyy-MM-dd`. Falha de casamento, ou `startsOn > endsOn`, lança `ParseError`.
   5. **Nome.** `cleanText(h4.mh_titulo_materia)`. Vazio lança `ParseError`.
   6. **Código.** `cleanText` do 1º `p.mh_codigo_materia` casa com `^\d+(?:\/\d+)* - (\S+) \|` (cobre a turma compartilhada `99/99`). O grupo 1 é o `code`. Sem casamento, lança `ParseError`.
   7. **Sala.** `cleanText` do 2º `p.mh_codigo_materia` (ausente vale `''`), com o sufixo `/\s*Sala Nº:\s*\S*$/u` removido e `trim()`. Texto vazio vira `null`. Exemplo: `"A1 - Acadêmico e Administrativo 210 - Laboratório de Informática 2 Sala Nº:210"` vira `"A1 - Acadêmico e Administrativo 210 - Laboratório de Informática 2"`.
4. A tabela presente e sem nenhuma entrada devolve `[]`. Isso é válido, por exemplo, numa virada de semestre sem matrícula.
5. O retorno sai na ordem das colunas (segunda a sábado) e, dentro da coluna, na ordem do documento.

`ParseError('meus_horarios_grade')` gera o código parcial `parse_meus_horarios_grade` (§5).

## 4. Docentes no Histórico (`packages/core/src/guri/parsers/historico.ts`)

O layout real, pela sondagem: depois da linha de dados do período e da linha "Tipo CH" vem uma linha de **4 células** cuja 1ª é "Docente (Titulação)". Em seguida vem uma linha de **4 células por docente**, com o nome (e a titulação) na 1ª célula.

Mudanças:

1. `GuriAcademicAttempt` ganha `teachers: string[]`.
2. A máquina de estados ganha os passos `'afterPeriod'` e `'teachers'` e a referência `last: GuriAcademicAttempt | null`. A ordem dos ramos no laço passa a ser esta:
   1. Cabeçalho `Código`/`Atividade` (já existe): também faz `last = null`.
   2. `step === 'teachers'`: se a linha tem exatamente 4 células e `cells[0] !== ''`, empurra `stripTitle(cells[0])` em `last.teachers`, a menos que já esteja lá. Senão, `step = 'idle'`.
   3. `step === 'afterPeriod'` e `cells[0].startsWith('Docente')`: `step = 'teachers'`.
   4. Os ramos existentes, com uma mudança: no ramo `periodData`, quando a tentativa entra em `attempts`, ela entra com `teachers: []`, vira `last`, e o passo é `'afterPeriod'`. Quando não entra, segue `'idle'` como hoje.
3. `stripTitle(s)` é `s.replace(/\s*\([^()]*\)\s*$/, '').trim()`. Exemplo: `"DOCENTE FICTÍCIA DOIS (Mestre)"` vira `"DOCENTE FICTÍCIA DOIS"`.
4. O comentário do cabeçalho do arquivo passa a dizer: "Docentes são lidos (design §4 de add-class-schedule); o tipo de CH nunca é lido."

Persistência: em `replaceAcademicAttempts`, o `INSERT` ganha a coluna `teachers_json`, com o valor `JSON.stringify(a.teachers)`. `AcademicAttemptRow` ganha `teachers_json: string`. A API do histórico (`queries/academic.ts`) não muda.

## 5. Sync do GURI (`packages/core/src/sync/guri-sync.ts`, passo 2)

O passo 2 guarda o HTML numa variável e lê termo e grade de forma independente:

```ts
let term: ReturnType<typeof parseCurrentTerm> = null;
let horarios: string | null = null;
try {
  horarios = await page('/pta/painel/meusHorarios/');
} catch (err) {
  if (!(err instanceof HttpTransportError)) throw err;
  partialErrorCode ??= 'network';
}
if (horarios !== null) term = parseCurrentTerm(horarios);
// (gravação do termo e parse_meus_horarios: exatamente como hoje)
if (horarios !== null) {
  try {
    const slots = parseSchedule(horarios);
    await db.transaction((tx) => replaceScheduleSlots(tx, slots, now));
  } catch (err) {
    partial(err);
  }
}
```

- Falha de rede: nem o termo nem a grade mudam (o retrato anterior fica).
- `ParseError` da grade: o retrato anterior da grade fica, o termo segue normal e o código parcial é `parse_meus_horarios_grade` (só o primeiro parcial é guardado, pelo `??=` existente).
- A grade nunca derruba o termo, e o termo nunca derruba a grade.

Repositório novo `packages/core/src/db/repositories/schedule.ts`:

- `replaceScheduleSlots(db, slots, now)`: `DELETE FROM guri_schedule_slots`. Depois, um `INSERT` por slot, com `position` = índice, e `setMeta(db, 'guri_schedule_synced_at', String(now))`.
- `listScheduleSlots(db)`: `SELECT * FROM guri_schedule_slots ORDER BY position`.
- `scheduleSyncedAt(db)`: o valor da meta como número, ou `null`.

O tipo `GuriScheduleSlotRow` tem as colunas da tabela.

## 6. E-mail dos docentes (`packages/core/src/google/people.ts`)

### 6.1 Candidatos

Repositório novo `packages/core/src/db/repositories/directory.ts`:

- `teacherNames(db)`:
  1. Lê `SELECT teachers_json FROM academic_attempts WHERE situation = 'Matrícula' ORDER BY position`.
  2. Junta os nomes de todas as linhas, na ordem.
  3. Tira os repetidos pelo `normalizeName` de `domain/text.ts`, mantendo a primeira grafia.
- `directoryCandidates(db, now, limit)`: dos nomes de `teacherNames`, os que não têm linha em `google_directory_emails` com `name_key = normalizeName(nome)`, ou têm `fetched_at < now - 30 * 86400`. Ordem de `teacherNames`, no máximo `limit`.
- `upsertDirectoryEmail(db, { nameKey, status, email, fetchedAt })`: `INSERT … ON CONFLICT(name_key) DO UPDATE`.
- `listDirectoryEmails(db)` e `deleteDirectoryEmails(db)`: `DELETE FROM google_directory_emails`.

### 6.2 Busca

`export const DIRECTORY_LOOKUPS_PER_RUN = 30;`

`fetchDirectoryEmails(db, client, names, now, signal)`. Para cada nome, com `checkAbort(signal)` antes de cada chamada:

1. Faz a chamada:
   - `client.getJson('people', url, signal)`;
   - `url = \`${client.endpoints.people}/people:searchDirectoryPeople?query=${encodeURIComponent(nome)}&readMask=names,emailAddresses&sources=DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE&pageSize=2\``;
   - os dois-pontos de `people:searchDirectoryPeople` ficam literais, sem codificar.
2. A resposta tem `people` (array ou ausente) e `nextPageToken` (opcional). `people` presente e não array lança `GoogleParseError('pessoas')`.
3. Decide o status:
   - `people` ausente ou vazio: `not_found`;
   - 2 ou mais itens, ou `nextPageToken` não vazio: `ambiguous`;
   - exatamente 1 item: é `found` se algum `names[].displayName` (string) tem `normalizeName(displayName) === normalizeName(nome)` **e** algum `emailAddresses[].value` (string), depois de `trim().toLowerCase()`, termina em `@unipampa.edu.br`. O e-mail gravado é o primeiro que cumpre isso, já em minúsculas. Qualquer outro caso é `not_found`.
4. Erros:
   - `GoogleApiError` com `code === 'unexpected_status'` vira `not_found`;
   - qualquer outro erro sobe e interrompe, e o que já foi gravado fica (mesma regra das fotos, `people.ts:130-133`).
5. Grava com `upsertDirectoryEmail(db, { nameKey: normalizeName(nome), status, email: status === 'found' ? email : null, fetchedAt: now })`.

O throttle é o da People API (`client.ts:25`, 100 ms). O nome do docente e o e-mail nunca vão para log.

### 6.3 Encaixe no sync do Google

`syncPeople` ganha um 3º passo, depois das fotos:

```ts
checkAbort(signal);
await fetchDirectoryEmails(db, client, await directoryCandidates(db, now, DIRECTORY_LOOKUPS_PER_RUN), now, signal);
```

Em `runGoogleSync` (`google/sync.ts`), depois do laço de funcionalidades e antes de gravar o fim da execução: se `runsWith('pessoas', opts.features)` é falso, executa `deleteDirectoryEmails(db)`. Sem o bloco concedido, nenhum e-mail fica guardado nem é mostrado.

`deleteGoogleData` (`db/repositories/google-events.ts`) também passa a executar `DELETE FROM google_directory_emails`.

## 7. API (`packages/core/src/api-types.ts` e `queries/calendar.ts`)

### 7.1 Tipos

```ts
export type ClassKind = 'teorica' | 'pratica' | 'extensao';
export interface ClassTeacher { name: string; email: string | null }
export interface ClassSession {
  code: string;
  name: string;
  start: string; // HH:MM
  end: string; // HH:MM
  room: string | null;
  kind: ClassKind;
  teachers: ClassTeacher[];
}
export interface CalendarResponse {
  scheduleSynced: boolean;
  days: { date: string; deadlines: Deadline[]; notes: Note[]; events: GoogleEvent[]; meals: RuMeal[]; classes: ClassSession[] }[];
}
```

### 7.2 `calendarQuery`

1. **Fontes.** Lê uma vez por chamada:
   - `listScheduleSlots`;
   - os docentes, num mapa `code → string[]` montado com as linhas de `academic_attempts` com `situation = 'Matrícula'`, na ordem de `position`, com os nomes de mesmo código unidos sem repetir;
   - `listDirectoryEmails`, num mapa `name_key → email` só com `status = 'found'`.
2. **Aulas do dia.** Para cada dia `date` (`yyyy-MM-dd`):
   - o dia da semana é `new Date(Date.UTC(y, m - 1, d)).getUTCDay()` (0 = domingo; domingo nunca tem aula);
   - a aula vale para o dia quando o slot tem `weekday` igual a esse valor e `starts_on <= date <= ends_on`, comparando os textos;
   - cada aula vira `{ code, name: displayCourseName(name), start, end, room, kind, teachers }`, com `teachers = (mapa[code] ?? []).map((name) => ({ name: displayCourseName(name), email: emails.get(normalizeName(name)) ?? null }))`. `displayCourseName` é a função de `domain/text.ts:20` que o app já usa para nomes do GURI. Ela transforma "ESTRUTURAS DE DADOS II" em "Estruturas de Dados II" e "DOCENTE FICTÍCIA DOIS" em "Docente Fictícia Dois", como no `.html`. A busca do e-mail usa o nome original.
3. **Ordem.** Por `start`, depois `end`, depois `name` (`localeCompare` com `'pt-BR'`).
4. **Grade sincronizada.** `scheduleSynced = (await scheduleSyncedAt(db)) !== null`.
5. **Rota.** A rota `GET /api/calendar` não muda.

## 8. Interface

### 8.1 Fonte do visual

`docs/designs/calendario/calendario-aulas.html` é a fonte aprovada da tela, para marcação e medidas. O SHA-256 aprovado está em `tasks.md` 0.2. Ele é calculado sobre o conteúdo com CR removido (`tr -d '\r'`), para não depender de `core.autocrlf`. Nesse arquivo:

- **Novo:** os elementos com `data-aulas`, `data-aulas-wrapper` ou `data-aulas-column` (o aviso do e-mail, o wrapper de duas colunas, a coluna da grade e o painel), a troca de `max-w-[1120px]` por `max-w-[1480px]` no `<main>` (o valor antigo fica em `data-main-original`), os modelos das seções e cartões novos (`window.__DESIGN__.T`) e o bloco CSS comentado `[AULAS]` com os utilitários do Tailwind que a tela atual ainda não usa (`max-w-[1480px]`, `lg:grid-cols-[minmax(0,1fr)_340px]`, `[contain:size]`, `max-h-[min(100%,var(--side-panel-max,calc(100dvh-2rem)))]` e `pb-5`). O build do app gera esses utilitários a partir do JSX.
- **Tela atual:** todo o resto é o DOM e o CSS do app na `dev`, capturados do navegador. Isso inclui o shell, o cabeçalho, a grade, a legenda do celular e a moldura e as seções do pop-up (Prazos, Agenda, Anotações, RU).
- **Fora do porte:** o `<script>` do `.html` só simula o comportamento para a aprovação (tema, seleção do dia, painel e pop-up) e não é portado. A URL com `#base` mostra só a tela atual, sem nada novo, para comparar com o app.

O executor:

- não muda marcação, classe ou texto dos blocos atuais, exceto as mudanças desta seção;
- porta os blocos `[AULAS]` com as mesmas tags, classes, estilos inline, textos e ícones (lucide-react: `GraduationCap`, `MapPin`, `UserRound`, `Clock`, `AlertTriangle`, `Utensils`).

Mudanças de estrutura que vêm do `.html` e o executor porta (também `[AULAS]`):

- O `<main>` passa de `max-w-[1120px]` para `max-w-[1480px]` (`calendario-aulas.html`, linha do `<main>`). As outras classes do `<main>` ficam as do app.
- Logo abaixo dos avisos vem o wrapper `<div className="lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6">`. Ele não tem `items-start`: a célula do painel estica até a altura da coluna da grade. O wrapper tem dois filhos:
  - **Coluna da grade:** `<div data-calendar-column className="space-y-4 sm:space-y-5">` com, nesta ordem, a linha dos dias da semana e o bloco que hoje é `!data ? skeleton h-[420px] : grade` (sem mudança). A grade é o último filho, então a coluna termina onde a grade termina;
  - **Célula do painel:** `<div className="hidden lg:block [contain:size]">` com o `<aside>` de §8.4.2 dentro. O `contain: size` faz a célula não somar altura à linha da grade: a linha fica com a altura da coluna da grade, e o painel nunca aumenta a página.
- A legenda do celular (`sm:hidden`) sai da coluna e vem logo depois do wrapper, como filho do `<main>`. No celular a ordem visual continua a mesma (dias da semana, grade, legenda).
- A célula do painel só é montada com `isDesktop`, como `{isDesktop ? <div …><aside …/></div> : null}`. Ela mantém as classes literais do `.html`, inclusive `hidden lg:block`. No celular o DOM não tem painel, e os seletores dos E2E a 390 px não pegam seção escondida.
- O `HtmlDialog` continua fora do wrapper, como hoje.

Adaptações permitidas, e só estas:

- **A1:** atributos `data-*` de teste (§8.6).
- **A2:** as seções Aulas e RU do pop-up só são renderizadas quando `!isDesktop`, como o script do `.html` faz.
- **A3:** os dados vêm da API: datas pelos helpers atuais (`fullDateLabel`, `noteDateLabel`, `eventTimeLabel`, `timeLabel`) e o horário da aula como `${start} – ${end}` (travessão U+2013 entre espaços, como no `.html`).
- **A4:** a animação `popup-stagger` usa o contador `stagger` que já existe.
- **A5:** os dois avisos aparecem só nas condições do §8.5.
- **A6:** os estados do painel que o `.html` não mostra usam marcação fixada aqui.
  - **Erro e grade não sincronizada:** o mesmo `<p>` do vazio do `.html` (`className="rounded-[16px] p-4 text-[13.5px]"`, `style={{ background: 'var(--modal-item-bg)', color: 'var(--text-muted)' }}`), só com outro texto.
  - **Carregando:** `<div aria-busy="true" className="glass-surface h-[120px] animate-pulse rounded-[16px]" />`.

### 8.2 Estado

- `const isDesktop = useDesktop()`. É um hook local no `CalendarPage.tsx`, no mesmo padrão de `NotesPage.tsx:42-47` (`useSyncExternalStore` com `matchMedia`), com a consulta `'(min-width: 1024px)'` e o snapshot de servidor `true`.
- `const [panelDate, setPanelDate] = useState(todayKey)`.
- **Mês anterior e próximo:** calculam `next = shiftMonth(month, ±1)`, fazem `setMonth(next)` e `setPanelDate(next === currentMonth ? todayKey : \`${next}-01\`)`.
- **Hoje:** `setMonth(currentMonth)` e `setPanelDate(todayKey)`.
- `const panelDay = data?.days.find((d) => d.date === panelDate) ?? null`.
- `useCalendar(month)` passa a ser desestruturado como `{ data, isError }`.

### 8.3 Clique e marcação do dia

Para cada dia, mantendo `hasDeadlines`, `hasNotes`, `hasEvents` e `hasAny` como estão:

- `opens = isDesktop ? hasAny : hasAny || day.meals.length > 0 || day.classes.length > 0`.
  - No desktop, o RU e as aulas ficam no painel, então um dia só com RU ou só com aula não abre o pop-up.
  - No celular, todo dado do dia abre o pop-up.
- `disabled = !isDesktop && !opens`.
- `aria-pressed = isDesktop ? day.date === panelDate : undefined`.
- **Clique:** `if (isDesktop) setPanelDate(day.date); if (opens) setSelected(day.date);`.
- **Classes:** `(hasAny ? 'day-tile-marked ' : '') + (opens || isDesktop ? 'cursor-pointer' : 'cursor-default')`, na mesma posição da string de classes de hoje.
- **Dia do painel:** com `isDesktop && day.date === panelDate`, o estilo inline ganha `boxShadow: '0 0 0 2px var(--primary)'`.
- **Texto `sr-only`:** aparece quando `opens || isDesktop`, com o texto `, ${fullDateLabel(day.date)}${opens ? ', abrir detalhes do dia' : ', mostrar o dia no painel'}`.
- O contador "dias marcados" não muda: conta prazo, anotação e evento.

### 8.4 Ordem das seções do dia (D5)

**Pop-up**, de cima para baixo:

1. Aulas (só `!isDesktop`);
2. Restaurante Universitário (só `!isDesktop`);
3. Prazos;
4. Agenda;
5. Anotações.

Cada seção só aparece com itens, como hoje. Hoje a ordem é Agenda, Prazos, Anotações, RU. A marcação de cada seção é a do `.html` e o título e a descrição do pop-up não mudam.

**Painel lateral** (`<aside>`, só a partir de lg, sempre do `panelDate`):

1. O título é `fullDateLabel(panelDate)` e o subtítulo é o dia da semana por extenso, um destes sete: `Domingo`, `Segunda-feira`, `Terça-feira`, `Quarta-feira`, `Quinta-feira`, `Sexta-feira`, `Sábado`.
2. A seção Aulas aparece sempre, com este conteúdo:
   - sem `data`: com `isError`, o parágrafo de vazio do `.html` com o texto "Não foi possível carregar o calendário."; sem erro, um bloco `aria-busy="true"` com as classes `glass-surface h-[120px] animate-pulse rounded-[16px]`;
   - com `data` e `scheduleSynced === false`: o parágrafo de vazio com "A grade de horários aparece depois da próxima sincronização com o GURI.";
   - com `data` e nenhuma aula no dia: o parágrafo de vazio com "Nenhuma aula neste dia.";
   - com aulas: os cartões.
   - Nos quatro casos, a seção termina com a legenda fixa de D3.
3. Restaurante Universitário aparece só se o dia tem refeições.

**Cartão de aula:**

- horário;
- tipo, com o rótulo `Teórica`, `Prática` ou `Extensão` e a cor `var(--accent-2)`, `var(--success)` ou `var(--warning)` (na barra lateral do cartão e no texto do selo);
- nome;
- sala (a linha some com `room === null`);
- lista de docentes (some sem docentes). Cada docente mostra o nome e, com `email`, um link `mailto:` com o e-mail como texto.

No pop-up, a seção Aulas tem os cartões e a legenda.

### 8.4.1 Estado do painel (função pura)

`apps/web/src/lib/classes.ts` exporta duas funções:

- `classesPanelState(data: CalendarResponse | undefined, isError: boolean, date: string): 'loading' | 'error' | 'unsynced' | 'empty' | 'list'`, nesta ordem de decisão:
  1. sem `data` e com `isError`: `'error'`;
  2. sem `data`: `'loading'`;
  3. `scheduleSynced === false`: `'unsynced'`;
  4. dia ausente ou `classes` vazio: `'empty'`;
  5. senão: `'list'`.
- `monthHasTeachers(data: CalendarResponse | undefined): boolean`: alguma aula do mês tem pelo menos um docente.
- `CLASSES_PANEL_TEXT`, um objeto exportado com os textos usados pelo JSX:
  - `error: 'Não foi possível carregar o calendário.'`;
  - `unsynced: 'A grade de horários aparece depois da próxima sincronização com o GURI.'`;
  - `empty: 'Nenhuma aula neste dia.'`;
  - `legend: 'Horário semanal do GURI; feriados e recessos não são considerados.'`;
  - `pessoasScope: 'Reconecte sua conta Google em Configurações para ver o e-mail dos professores.'`.

O painel e o aviso do §8.5 usam essas funções e esses textos, sem repetir as strings no JSX.

### 8.4.2 Painel fixo, altura e rolagem

O painel cabe inteiro na tela e só rola por dentro. A grade fica sempre à vista enquanto o painel rola. "Topo da grade" aqui é o topo da coluna da grade (`data-calendar-column`), que começa na linha dos dias da semana. O topo do painel se alinha a ele.

- **Marcação** (a do `.html`):
  - `<aside data-side-panel={panelDate} aria-labelledby="side-panel-title" className="glass-surface sticky top-4 flex max-h-[min(100%,var(--side-panel-max,calc(100dvh-2rem)))] flex-col overflow-hidden rounded-[22px]" style={{ color: 'var(--text)' }}>`;
  - um cabeçalho fixo `<div className="shrink-0 space-y-0.5 px-5 pt-5 pb-3">` com o título `<h2 id="side-panel-title" className="text-[18px] font-semibold tracking-tight leading-snug">` e o subtítulo `<p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>`;
  - o corpo rolável `<div data-side-panel-body className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 pb-5">` com as seções Aulas e RU.
  - A barra de rolagem é a temática do app: `scrollbar-color` herdado e `scrollbar-width: thin` em todo elemento (`apps/web/src/styles/globals.css:171-180`). Não há classe a mais.
- **Altura, regra exata:** `altura máxima = min(altura da coluna da grade, innerHeight − max(topo da célula na viewport, 16) − 16)`, em px.
  - O primeiro termo vem do `100%` da célula esticada.
  - O segundo vem da variável CSS `--side-panel-max` no `<aside>`, que `CalendarPage` grava assim: `aside.style.setProperty('--side-panel-max', \`${Math.max(0, innerHeight - Math.max(cell.getBoundingClientRect().top, 16) - 16)}px\`)`.
  - O cálculo roda num `useLayoutEffect` (dependências: `isDesktop` e `month`) na montagem, em `scroll` da janela (listener `passive`), em `resize` e num `ResizeObserver` no `<main>`, que cobre avisos aparecendo e sumindo. O efeito limpa os listeners e o observer.
  - Sem JS, vale o fallback `calc(100dvh-2rem)`.
- **Efeito medido no `.html`:**
  - Em 1440×900, com o aviso do e-mail visível, a página não rola (`scrollHeight` 900). O topo do painel coincide com o topo da coluna da grade (224 px) e o fundo coincide com o fundo da grade (840 px). O corpo rola por dentro (1122 px de conteúdo em 550 px).
  - Em 1366×768, sem rolar a página, o fundo do painel fica em 752 px (16 px acima do rodapé da viewport).
  - Rolando a página até o fim, o painel fica `sticky` e o fundo dele acompanha o fundo da grade (736 px).
  - A página rola nessa altura por causa da grade, não do painel: no app atual, sem painel e sem aviso, ela já tem 792 px.

### 8.5 Avisos

- **Aviso da Agenda:** não muda.
- **Aviso novo `data-calendar-pessoas-scope`:** fica logo abaixo do aviso da Agenda, com a mesma marcação e o link Reconectar para `/app/configuracoes`. O texto é "Reconecte sua conta Google em Configurações para ver o e-mail dos professores.". Ele aparece quando as duas condições valem:
  - `featureScopeWarning(status, 'pessoas') !== null || featureScopeWarning(status, 'chat') !== null`, com `status` de `useGoogleStatus().data`;
  - `monthHasTeachers(data)` (§8.4.1).

  Sem conta conectada, nenhum aviso aparece, porque `featureScopeWarning` devolve `null`.

### 8.6 Atributos de teste

- **Painel:** `<aside data-side-panel={panelDate}>`.
- **Seções:**
  - Aulas: `data-day-classes` e `data-day-section="classes"`;
  - RU: o `data-day-meals` existente mais `data-day-section="meals"`;
  - Prazos: `data-day-deadlines` e `data-day-section="deadlines"`;
  - Agenda: o `data-day-events` existente mais `data-day-section="events"`;
  - Anotações: `data-day-notes` e `data-day-section="notes"`.
- **Cartão de aula:** `data-class-card={\`${code}|${start}\`}` e `data-class-kind={kind}`.
- **Partes do cartão:**
  - horário: `data-class-time`;
  - sala: `data-class-room`;
  - docente: `data-class-teacher`;
  - link do e-mail: `data-class-email`.
- **Textos do painel:**
  - legenda: `data-classes-legend`;
  - vazio: `data-classes-empty`;
  - grade não sincronizada: `data-classes-unsynced`;
  - erro: `data-classes-error`.
- **Dia:** `data-day-opens="true"` quando `opens`.

O `data-day-panel` do pop-up continua.

Também são portados como atributos de teste (A1) `data-side-panel-body` no corpo rolável do painel (§8.4.2) e `data-calendar-column` na coluna da grade. Os atributos `data-side-cell`, `data-side-panel-weekday`, `data-aulas`, `data-aulas-wrapper`, `data-aulas-column` e `data-main-original` são ganchos do script do `.html` e não são portados.

## 9. Mock (`packages/mock-unipampa`)

### 9.1 Grade sintética

- **Fixture.** `fixtures/guri/meus-horarios.html` ganha, depois do `</form>`, a linha `{{grade}}`. O `<title>` continua igual.
- **Dados.** Fixture nova `fixtures/guri/schedule.json`, um array de `{ "dia": "Segunda-feira", "horario": "19:30 - 22:15", "turma": "10", "code": "AL9001", "name": "ESTRUTURAS DE DADOS II", "sala": "A1 - Prédio Fictício 304 - Sala de Aula Fictícia Sala Nº:304", "label": "teorica", "labelText": "Presencial - Teórica" }`, com exatamente estas 8 entradas:

| dia | horario | turma | code | name | sala | label | labelText |
|---|---|---|---|---|---|---|---|
| Segunda-feira | 19:30 - 22:15 | 10 | AL9001 | ESTRUTURAS DE DADOS II | A1 - Prédio Fictício 304 - Sala de Aula Fictícia Sala Nº:304 | teorica | Presencial - Teórica |
| Terça-feira | 18:30 - 19:25 | 10 | AL9002 | CÁLCULO NUMÉRICO | A1 - Prédio Fictício 304 - Sala de Aula Fictícia Sala Nº:304 | teorica | Presencial - Teórica |
| Terça-feira | 19:30 - 22:15 | 10 | AL9003 | ENGENHARIA DE SOFTWARE I | A1 - Prédio Fictício 210 - Laboratório Fictício 2 Sala Nº:210 | pratica | Presencial - Prática |
| Quarta-feira | 19:30 - 22:15 | 10 | AL9001 | ESTRUTURAS DE DADOS II | A1 - Prédio Fictício 210 - Laboratório Fictício 2 Sala Nº:210 | pratica | Presencial - Prática |
| Quinta-feira | 19:30 - 22:15 | 10/70 | AL9999 | RESOLUÇÃO DE PROBLEMAS VI | A1 - Prédio Fictício 304 - Sala de Aula Fictícia Sala Nº:304 | extensao | Extensao com Horario |
| Sexta-feira | 18:30 - 19:25 | 10 | AL9003 | ENGENHARIA DE SOFTWARE I | A1 - Prédio Fictício 304 - Sala de Aula Fictícia Sala Nº:304 | teorica | Presencial - Teórica |
| Sexta-feira | 19:30 - 21:10 | 10 | AL9002 | CÁLCULO NUMÉRICO | A1 - Prédio Fictício 304 - Sala de Aula Fictícia Sala Nº:304 | teorica | Presencial - Teórica |
| Sábado | (vazio) | 10 | AL9999 | RESOLUÇÃO DE PROBLEMAS VI | (vazio) | extensao | Extensao sem Horario |

- **Render.** `guri-data.ts`: `renderSchedule(nowMs: number): string` monta `div.mh_tabela_horarios` com as 6 colunas na ordem de §3.2, sempre presentes. Cada entrada vai na coluna do seu `dia`, com a marcação de §3.2:
  - linha 1: `${turma} - ${code} | CURSO DE ENGENHARIA DE SOFTWARE | CH: 60.00 h | Hora/Aula: 4 | Créditos: 4`;
  - linha 2: o texto de `sala`;
  - rótulo: `<p class="mh_label mh_label_${label}">${labelText}</p>`;
  - período: `De: <data>` e `Até: <data>`, com início em `nowMs − 60 dias` e fim em `nowMs + 60 dias`, formatados `dd/mm/aaaa` no fuso `America/Sao_Paulo` (`Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' })`).
- **Termo.** `renderCurrentTerm(year, semestre, grade = '')` preenche `{{grade}}`. `currentTermHtml(nowMs = Date.now())` passa `renderSchedule(nowMs)`.
- **Rota.** `server.ts:365` vira `state.guri.currentTermOverride ?? currentTermHtml(state.clockNow ?? Date.now())`.
- **Cenário novo `guri-schedule-broken`** (em `scenarios.ts` e na lista de cenários): grava em `state.guri.currentTermOverride` o `currentTermHtml()` com `Segunda-feira` trocado por `Segunda` no primeiro `mh_cabecalho_dia`. Isso testa `parse_meus_horarios_grade` sem perder o termo.

### 9.2 Histórico com docentes no layout real

Em `fixtures/guri/historico.html`, cada linha `<tr><td><b>Docente (Titulação)</b></td><td colspan="3">DOCENTE FICTÍCIO (Doutor)</td></tr>` vira duas linhas:

```html
<tr><td><b>Docente (Titulação)</b></td><td></td><td></td><td></td></tr>
<tr><td>DOCENTE FICTÍCIO (Doutor)</td><td></td><td></td><td></td></tr>
```

Exceções, nas duas tentativas de situação "Matrícula" (2026/2):

- **AL0324:** a linha de docente é `DOCENTE FICTÍCIO UM (Doutor)`.
- **AL9001:** duas linhas de docente seguidas, `DOCENTE FICTÍCIA DOIS (Mestre)` e `DOCENTE FICTÍCIO TRÊS (Doutor)`.

O arquivo é salvo em UTF-8, como os outros. O servidor converte para latin1, como hoje. O relatório 4 do mock é esse mesmo arquivo (`guri-data.ts:184` e `reportHtml`), então não há outro HTML a mudar.

### 9.3 Diretório Google fictício

- **Rota.** Em `server.ts`, dentro da área protegida pelo middleware Bearer e **antes** de `app.get('/google/people/v1/people/:id', …)`, registrar `app.get('/google/people/v1/*', async (c, next) => { if (c.req.path !== '/google/people/v1/people:searchDirectoryPeople') return next(); … })`.
- **Validação.** `readMask` precisa conter `emailAddresses` e `names`, e `sources` precisa ser `DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE`. Fora disso, a rota responde 400 `INVALID_ARGUMENT`, no formato de erro já usado.
- **Middleware:** o registro de chamada, o Bearer, o rate-limit e o 403 `SERVICE_DISABLED` de `peopleDisabled` já vêm do middleware de `server.ts:474-503`, que cobre `/google/people/*`. A rota nova não repete essa lógica. Ela só valida `readMask` e `sources` e monta a resposta.
- **Diretório.** `google-data.ts` ganha `directoryResource(query)`, que compara a consulta e o nome com a normalização: sem acento, maiúsculas, espaços colapsados. A tabela fixa é esta:
  - `DOCENTE FICTÍCIA DOIS`: 1 pessoa, `names: [{ displayName: 'Docente Fictícia Dois' }]`, `emailAddresses: [{ value: 'docente.ficticia.dois@unipampa.edu.br' }]`;
  - `DOCENTE FICTÍCIO TRÊS`: 2 pessoas (`Docente Fictício Três` com `docente.ficticio.tres@unipampa.edu.br` e `Docente Fictício Três Filho` com `docente.ficticio.tres.filho@unipampa.edu.br`);
  - qualquer outro nome: `{}` (sem `people`).
- **Resposta.** `{ people: [...] }`, cortado em `pageSize`. Com mais itens do que `pageSize`, a resposta ganha `nextPageToken: '1'`.

## 10. Testes

Todos com Vitest, com as descrições em português e só dados fictícios.

- **`packages/core/src/guri/parsers/schedule.test.ts` (novo).** Usa `asGuri(currentTermHtml(Date.UTC(2026, 10, 27, 15)))`, com o mesmo helper de `parsers.test.ts`.
  - Devolve 7 slots, com a segunda-feira `{ weekday: 1, start: '19:30', end: '22:15', code: 'AL9001', name: 'ESTRUTURAS DE DADOS II', room: 'A1 - Prédio Fictício 304 - Sala de Aula Fictícia', kind: 'teorica', startsOn: '2026-09-28', endsOn: '2027-01-26' }`. As datas fixas vêm de 2026-11-27 12:00 em São Paulo − 60 e + 60 dias.
  - O sábado "Extensao sem Horario" é descartado.
  - Turma `10/70` dá `code` `AL9999` com `kind` `extensao`.
  - Tabela ausente lança `ParseError` com `page` `meus_horarios_grade`.
  - Dia desconhecido, horário `19:30-22:15` sem espaços, `De:` ausente e rótulo sem classe conhecida lançam `ParseError`, com HTML montado inline.
  - Tabela sem entradas devolve `[]`.
- **`historico.test.ts`:**
  - o `toEqual` de `hist[1]` (`:32`, AL0324 2024/1) ganha `teachers: ['DOCENTE FICTÍCIO']`;
  - o `toEqual` do HTML inline de `:60`, que não tem linha de docente, ganha `teachers: []`;
  - o teste `'não lê docentes nem tipo de CH nem o cabeçalho'` (`:51-56`) passa a se chamar `'lê docentes e não lê tipo de CH nem o cabeçalho'`, com estas três asserções: `toContain('DOCENTE FICTÍCIO')`, `not.toContain('Teórica')` e `not.toContain('ALUNO TESTE')`;
  - AL9001 2026/2 dá `['DOCENTE FICTÍCIA DOIS', 'DOCENTE FICTÍCIO TRÊS']`;
  - AL0324 2026/2 dá `['DOCENTE FICTÍCIO UM']`;
  - tentativa sem linha de docente dá `[]`;
  - o novo cabeçalho de semestre (1 célula) encerra a lista de docentes.
- **`guri-sync.test.ts`:**
  - a primeira sincronização grava 7 linhas em `guri_schedule_slots` e `guri_schedule_synced_at`;
  - o cenário `guri-schedule-broken`, depois de uma sincronização boa, mantém as 7 linhas e o termo e devolve `partialErrorCode` `parse_meus_horarios_grade`;
  - `teachers_json` de AL9001 2026/2 é gravado;
  - **falha de rede:** depois de uma sincronização boa, uma segunda sincronização com um `HttpClient` que embrulha o `createFetchHttpClient`, como `countingHttp` (`guri-sync.test.ts:26`). Esse cliente lança `new HttpTransportError('network', 'teste')` quando o caminho é `/guri/pta/painel/meusHorarios/`. A segunda sincronização mantém as 7 linhas, `guri_schedule_synced_at` e `current_term`, e devolve `partialErrorCode` `network`.
- **`packages/core/src/db/repositories/directory.test.ts` (novo):**
  - `teacherNames` só considera "Matrícula";
  - `directoryCandidates` respeita os 30 dias e o limite;
  - `upsertDirectoryEmail` atualiza a linha.
- **`packages/core/src/google/people.test.ts`:**
  - `fetchDirectoryEmails` contra o mock dá `found` para DOIS (e-mail em minúsculas), `ambiguous` para TRÊS e `not_found` para UM;
  - 1 resultado com domínio diferente dá `not_found`;
  - 1 resultado com nome diferente dá `not_found`;
  - `people` não array lança `GoogleParseError`;
  - `peopleDisabled` sobe `api_disabled`;
  - a URL tem `people:searchDirectoryPeople` literal.
- **Sync e limpeza do Google** (`packages/core/src/google/google-sync.test.ts`):
  - semear uma linha `found` com `upsertDirectoryEmail` e rodar `runGoogleSync` com `features: ['agenda', 'pessoas']` (pessoas sem chat): a tabela fica vazia;
  - semear de novo e rodar com `features: ['chat']`: a tabela fica vazia;
  - semear e rodar com `features: ['chat', 'pessoas']`: a linha semeada continua (com `fetched_at` recente, ela não é candidata);
  - `deleteGoogleData` apaga a tabela (`chat-people.test.ts:117`).
- **`packages/core/src/queries/calendar.test.ts`:**
  - um slot de segunda entre De e Até aparece em toda segunda do mês, inclusive nos dias limite, e não fora;
  - domingo fica vazio;
  - a ordem é por início;
  - os docentes e o e-mail `found` aparecem; `ambiguous` e `not_found` dão `email: null`;
  - nome da aula e docentes saem pelo `displayCourseName`: `ESTRUTURAS DE DADOS II` dá `Estruturas de Dados II`, e `DOCENTE FICTÍCIA DOIS` e `DOCENTE FICTÍCIO TRÊS` dão `Docente Fictícia Dois` e `Docente Fictício Três`;
  - o e-mail é achado pela chave `normalizeName` do nome original;
  - sem docente, `teachers: []`;
  - `scheduleSynced` é `false` sem a meta e `true` com ela.
- **`migrations.test.ts`:** a versão passa a 13 (§2).
- **Tipos de `CalendarResponse` em testes existentes:**
  - `apps/server/src/routes/queries.test.ts:161-175`: o schema Zod `.strict()` ganha `scheduleSynced: z.boolean()` no objeto de fora e `classes: z.array(ClassSession)` no objeto do dia. `ClassSession` é `z.object({ code: z.string(), name: z.string(), start: z.string().regex(/^\d{2}:\d{2}$/), end: z.string().regex(/^\d{2}:\d{2}$/), room: z.string().nullable(), kind: z.enum(['teorica', 'pratica', 'extensao']), teachers: z.array(z.object({ name: z.string(), email: z.string().nullable() }).strict()) }).strict()`, declarado antes de `CalendarResponse`;
  - `apps/web/src/lib/home.test.ts` (`:90`, `:119` e `:151`): todo objeto de dia ganha `classes: []`;
  - `apps/web/src/lib/note-done.test.ts` (`:26`, `:27` e `:108`): todo `setQueryData<CalendarResponse>` ganha `scheduleSynced: true` no objeto de fora e `classes: []` em cada dia.
- **`apps/web/src/lib/classes.test.ts` (novo):** `classesPanelState` nos cinco estados, `monthHasTeachers` com mês sem aula, com aula sem docente e com aula com docente, e os cinco textos literais de `CLASSES_PANEL_TEXT`.
- **Mock:**
  - `google-mock.test.ts` cobre a rota do diretório (§9.3, inclusive os 400);
  - um teste de `guri-data` confere `currentTermHtml` com 6 `mh_coluna_dia` e 8 `mh_cada_materia_horario`.
- **E2E (`pnpm e2e`, só os specs afetados):**
  - **`apps/web/e2e/calendar.spec.ts`:**
    - os seletores `[data-calendar-day]:not([disabled])` (linhas 61, 87 e 122) passam a `[data-calendar-day][data-day-opens="true"]`;
    - teste novo em 1440 px: depois do login, `[data-side-panel]` tem o `todayKey`. Pela `/api/calendar`, o teste acha o primeiro dia do mês corrente com `classes.length > 0`, clica nele e confere:
      - `[data-side-panel="<dia>"] [data-class-card]` com a quantidade da API;
      - o texto de `[data-class-time]` do primeiro cartão;
      - `[data-classes-legend]` com a legenda de D3;
      - um dia sem nada continua habilitado, só move o painel e não abre `[data-day-panel]`, e `[data-classes-empty]` tem o texto "Nenhuma aula neste dia.";
      - o "dia sem nada" é o primeiro domingo do mês corrente cujo `[data-calendar-day]` tem `data-deadline-count`, `data-note-count`, `data-event-count` e `data-meal-count` todos `0`. Se nenhum domingo do mês servir, o teste repete a busca no mês seguinte (`[data-calendar-next]`). Domingo nunca tem aula (§7.2);
    - teste novo em 390 px, para a ordem das seções:
      - pela `/api/calendar` do mês corrente, escolher o primeiro dia com `classes.length > 0` e `meals.length + deadlines.length > 0`; sem nenhum, o primeiro dia com `classes.length > 0`;
      - criar nesse dia uma anotação com uma cópia, dentro de `calendar.spec.ts`, da constante `MUT` e da função local `createNote` de `notes.spec.ts:19-23` (`POST /api/notes` com `{ text: 'anotação fictícia', x: 0, y: 0, dueDate: <dia> }`, como em `notes.spec.ts:267`), para o dia ter pelo menos 3 seções;
      - recarregar e tocar o dia;
      - a lista `[...document.querySelectorAll('[data-day-panel] [data-day-section]')].map((e) => e.getAttribute('data-day-section'))` precisa ser igual a `['classes', 'meals', 'deadlines', 'events', 'notes']` filtrada pelas seções com itens naquele dia, segundo a API depois da anotação;
    - teste novo com `connectGoogle()`, num dia com AL9001 (segunda ou quarta), em 1440 px:
      - espera até 30 s, recarregando, até `[data-class-email]` aparecer, no mesmo padrão de `waitDayMeals` (`ru-menu.spec.ts:37-54`);
      - confere o `href` `mailto:docente.ficticia.dois@unipampa.edu.br`;
      - confere que o `[data-class-teacher]` com o texto `Docente Fictício Três` não tem `[data-class-email]`;
      - confere que `[data-calendar-pessoas-scope]` não aparece;
    - teste novo do aviso: `mockScenario('google-no-people-scope')` e depois `connectGoogle()`. Com isso, `[data-calendar-pessoas-scope]` aparece com o texto de §8.5 e um link para `/app/configuracoes`. Sem `connectGoogle()`, num teste à parte, o aviso não aparece;
    - axe com `skipContrast: true` no painel, nos dois temas.
    - teste novo da altura do painel (§8.4.2), em 1440×900 e 1366×768:
      - com o painel no dia de hoje, a borda de baixo do `[data-side-panel]` fica `<= innerHeight - 16` e `<= ` a borda de baixo de `#calendar-grid` + 1;
      - a borda de cima do `[data-side-panel]` é igual à do `[data-calendar-column]` (±1 px);
      - `[data-side-panel-body]` tem `overflow-y: auto`;
      - rolando `[data-side-panel-body]` até o fim, `scrollY` da página continua 0 e `#calendar-grid` continua com a mesma posição.
  - **`google-calendar.spec.ts:44`:** a asserção passa a conferir que a lista `data-day-section` do pop-up é `['deadlines', 'events', 'notes']` filtrada pelas seções presentes, nessa ordem, e contém `events`.
  - **`ru-menu.spec.ts:85-93`:** em 1440 px, o dia só com cardápio continua habilitado, e o `sr-only` contém `, mostrar o dia no painel`. O clique mostra `[data-side-panel="<dia>"] [data-day-meals]` e não abre `[data-day-panel]`. O clique em "Fechar detalhes do dia" sai. Em `ru-menu.spec.ts:145`, `axe({ include: '[data-day-meals]' })` passa a `axe({ include: '[data-side-panel] [data-day-meals]' })`, com a checagem de contraste mantida. Se o contraste reprovar, é `PARKED_SPEC_DRIFT`: a decisão de cor é do operador.
  - **`design-port.spec.ts`:** não muda. Ele só abre `/app/calendario` na lista `SCREENS` e confere a ausência de dados de exemplo.
  - Rodar só `calendar`, `google-calendar`, `ru-menu`, `design-port`, `notes`, `date-picker` e `journey`, que tocam `[data-calendar-day]`.

## 11. Documentação

- **`docs/design-system.md`:** esta change não o edita (D7).
- **`docs/arquitetura.md`:**
  - §4.3 GURI: Meus Horários dá o termo e a grade (`parseSchedule`), e o Histórico dá os docentes.
  - §4.5 Google: `pessoas` também procura o e-mail dos docentes no diretório, com 30 dias de cache e até 30 por execução.
  - §7: as tabelas `guri_schedule_slots` e `google_directory_emails` e a coluna `teachers_json`.
  - §8: o painel do calendário e a ordem das seções.

## 12. Falhas e idempotência

- **Grade:** é substituída inteira a cada leitura boa. Parse ruim ou falha de rede mantém o retrato anterior, e as datas De/Até limitam o que aparece.
- **Docentes:** seguem o retrato do Histórico, que já é substituído inteiro e mantém o anterior quando falha.
- **E-mail:**
  - a consulta é idempotente por `name_key`;
  - um erro interrompe só o passo e mantém o que já foi gravado;
  - `not_found` e `ambiguous` também ficam guardados por 30 dias, o que evita repetir a busca a cada sync;
  - a revogação do bloco apaga tudo no próximo sync do Google, e a desconexão apaga na hora.
- **Virada de semestre:** a grade nova substitui a antiga. Se a página vier com a tabela e sem entradas, o calendário mostra "Nenhuma aula neste dia.".
- **Risco residual aceito:** as sondagens só viram uma conta com matrícula. Se o GURI omitir `div.mh_tabela_horarios` sem matrícula, cada sync grava o parcial `parse_meus_horarios_grade`, o retrato anterior fica e as datas De/Até limitam o que aparece. Corrigir isso exige uma sondagem de uma conta nesse estado, e o executor não muda o §3.3.

## 13. Segurança e privacidade

- Só GET no GURI e na People API. Nenhum POST em Meus Horários.
- O nome e o e-mail do docente ficam no banco do próprio aluno (`users/<id>/faculdoug.db`) e nunca vão para log, notificação ou relatório.
- Fixtures, mock, testes e screenshots só com nomes fictícios (`DOCENTE FICTÍCIO…`, `Prédio Fictício`). O `.html` usa os mesmos dados fictícios do mock: os nomes `Docente Fictícia Dois` e `Docente Fictício Três` e o e-mail `docente.ficticia.dois@unipampa.edu.br`.
- O link `mailto:` é montado só com o e-mail que passou pela regra do domínio. O texto vem do React, sem `dangerouslySetInnerHTML`.

## 14. Rollout e rollback

- **Rollout:** a M13 roda na abertura do banco de cada aluno. O primeiro sync do GURI preenche a grade e os docentes, e o próximo sync do Google com `pessoas` preenche os e-mails.
- **Rollback:** reverter o código. A M13 é aditiva, e as tabelas e a coluna ficam sem uso. Não há migração reversa, como nas outras.

## 15. Alternativas descartadas

- **POST de Meus Horários com `cmbAno`/`cmbSemestre`:** desnecessário, porque o GET já traz o termo atual.
- **Participantes do Moodle para o nome do docente:** foi recusado pelo operador (D1), e o Moodle não mostra e-mail.
- **Grade em colunas de `guri_classes`:** a disciplina tem vários horários, e a grade vem por bloco, não por diário.
- **Endpoint separado para a grade:** o calendário já carrega por mês e o dia precisa da grade expandida. `classes` dentro de `days` reaproveita a invalidação pós-sync (`queries.ts:55`).
- **Mostrar "Extensao sem Horario" como aula em todo dia, ou numa lista à parte:** descartado em D6.
