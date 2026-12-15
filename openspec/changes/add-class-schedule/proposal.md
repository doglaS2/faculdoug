## Why

O calendário (`/app/calendario`) junta prazos do Moodle, anotações, Agenda do Google e cardápio do RU, mas não mostra as aulas. O aluno precisa abrir o GURI para saber o horário, a sala, o tipo da aula e quem dá a disciplina. O app já baixa a página do GURI que tem a grade (`GET /pta/painel/meusHorarios/`) a cada sincronização, mas só lê dela o ano e o semestre. O nome do docente já chega no Histórico Escolar (relatório 4), que também é baixado a cada sincronização, mas o parser descarta essa linha. O e-mail do docente não aparece em nenhuma página do GURI nem do Moodle para o aluno. A sondagem ao vivo achou o e-mail no diretório Google da Unipampa (`people:searchDirectoryPeople`), com o escopo `directory.readonly` que o app já pede no bloco `pessoas`.

## What Changes

- **Grade do GURI:** um parser novo lê as entradas `mh_*` do mesmo HTML de Meus Horários que o sync já baixa, sem requisição nova e sem POST. O retrato da grade é guardado numa tabela nova e substituído a cada leitura bem-sucedida. A entrada "Extensao sem Horario" não tem dia nem hora, então não vira aula.
- **Docentes:** o parser do Histórico passa a ler as linhas de docente de cada tentativa. O app mostra os docentes das tentativas com situação "Matrícula" no cartão da disciplina de mesmo código. Sem docente, a linha do professor some.
- **E-mail:** quando o bloco `pessoas` roda no sync do Google, o app procura cada docente no diretório pelo nome completo. O e-mail só é aceito com resultado único, nome normalizado igual e domínio `unipampa.edu.br`. O resultado fica guardado por 30 dias. Sem esse resultado, o e-mail some. Com a conta conectada e sem o bloco `pessoas` (ou sem o `chat`, de que ele depende), o calendário mostra um aviso no padrão do aviso de permissão da Agenda.
- **API:** `GET /api/calendar` ganha `scheduleSynced` e, em cada dia, `classes`: a grade semanal expandida em todo dia entre as datas De e Até de cada turma, sem considerar feriados.
- **Interface:** a partir de 1024 px, um painel à direita da grade mostra as aulas e o cardápio do RU do dia selecionado, com hoje selecionado ao abrir e todo dia clicável. Abaixo de 1024 px, aulas e RU viram as primeiras seções do pop-up do dia. O dia segue a ordem fixa Aulas, Restaurante Universitário, Prazos, Agenda, Anotações. O visual vem do design novo `docs/designs/calendario/calendario-aulas.html`, gerado do app real da `dev` (DOM, CSS compilado e fundo de nuvens) com só o painel e as seções novas acrescentados. Ele é aprovado junto com esta change e portado literalmente.
- **Mock:** o `mock-unipampa` ganha uma grade sintética com as mesmas classes `mh_*` e o mesmo texto literal da página real. O Histórico do mock ganha as linhas de docente no layout real. O mock também ganha a rota `people:searchDirectoryPeople` com um diretório fictício. Tudo com dados fictícios.

## Non-Goals

- Calendário acadêmico, feriados ou recessos: nenhuma fonte disponível tem esses dados. O painel mostra uma legenda fixa dizendo isso.
- Participantes do Moodle e qualquer chamada nova ao Moodle.
- Seletor de outro semestre (o POST de Meus Horários com `cmbAno`/`cmbSemestre`). Vale só o termo que o GET já traz.
- Marcar na grade do mês os dias com aula, ou mostrar aulas no Início.
- Cruzar a aula com a frequência do diário ou com o Moodle.
- Escrever em qualquer sistema real. O app só faz GET no GURI e na People API.

## Evidence And Scope

| Evidence | Status | Implication |
|---|---|---|
| `packages/core/src/sync/guri-sync.ts:105` baixa `/pta/painel/meusHorarios/` uma vez e passa o HTML direto a `parseCurrentTerm` | VERIFIED | O parser da grade reaproveita esse HTML. Nenhuma requisição nova. |
| `.research/live-probe.md` (2026-12-14): grade em `div.mh_tabela_horarios`, textos literais de dia, horário, De/Até, código e sala, rótulos `mh_label_*`; sem docente e sem e-mail na página | VERIFIED (sondagem ao vivo, fora do repo) | Define o parser e a fixture sintética (design §3). |
| `packages/core/src/guri/parsers/historico.ts:16`: "Docentes e tipo de CH nunca são lidos" | VERIFIED | É preciso estender o parser (design §4). |
| Sondagem ao vivo: as tentativas "Matrícula" têm um cabeçalho "Docente (Titulação)" de 4 células e uma linha de 4 células por docente | VERIFIED (sondagem) | O layout do mock (`historico.html:19`, 2 células) diverge do real e é corrigido. |
| `packages/core/src/google/oauth.ts:15-18`: `directory.readonly` está no bloco `pessoas`; `google/sync.ts:88`: `pessoas` só roda com `chat` concedido | VERIFIED | A busca do e-mail entra no runner `pessoas`. O aviso cobre `pessoas` e `chat`. |
| `packages/core/src/google/people.ts:146`: a única chamada à People API é `people.get?personFields=photos`; o mock só tem essa rota (`mock server.ts:583-590`) | VERIFIED | `searchDirectoryPeople` é chamada nova, no core e no mock. |
| Sondagem ao vivo: nome completo dá 1 resultado com e-mail `@unipampa.edu.br`; primeiro e último nome dão 2 resultados | VERIFIED (sondagem) | A regra é resultado único com nome igual (design §6). |
| `packages/core/src/queries/calendar.ts:60-108` e `api-types.ts:232-234` | VERIFIED | `classes` e `scheduleSynced` entram no `CalendarResponse`. |
| `apps/web/src/routes/app/CalendarPage.tsx:53,164,177`: `selected` começa `null`; dia sem dado fica `disabled` | VERIFIED | Muda a seleção e o clique (design §8). |
| `docs/design-system.md:7` e `:24` (depois do PR #96): o visual está no código, e `docs/designs/` não tem design de tela | VERIFIED | `calendario-aulas.html` é a única fonte visual desta change, por decisão do operador (design D4 e D7). |
| `packages/mock-unipampa/fixtures/guri/meus-horarios.html` não tem nenhuma classe `mh_*` | VERIFIED | O mock ganha a grade sintética (design §9). |

## Impact

- Capability nova: `class-schedule`.
- Código afetado:
  - core: parsers do GURI, `guri-sync`, migrations M13, repositórios, `google/people.ts`, `google/sync.ts`, `queries/calendar.ts`, `api-types.ts`;
  - mock: fixtures e rotas do GURI e do Google;
  - web: `CalendarPage.tsx` e os E2E `calendar.spec.ts`, `google-calendar.spec.ts` e `ru-menu.spec.ts`;
  - docs: `docs/arquitetura.md`. `docs/design-system.md` não muda (design D7).
- Banco: migração M13 com 2 tabelas novas e 1 coluna nova. Não há dado a migrar: o primeiro sync depois do deploy preenche tudo.
- Google: uma chamada nova da People API, com o mesmo escopo e o mesmo throttle de 100 ms, até 30 por execução.
- Operação: nada muda no deploy. Os usuários que conectaram o Google antes do bloco `pessoas` veem o aviso de reconexão no calendário.
