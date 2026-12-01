## ADDED Requirements

### Requirement: Google Calendar Snapshot

Com a funcionalidade `agenda` concedida, a sincronização SHALL ler os eventos das agendas marcadas como visíveis no Google Agenda (`selected` e não `hidden`), de hoje − 31 dias até hoje + 180 dias, com recorrências expandidas. SHALL descartar eventos cancelados e convites recusados, e substituir o retrato local numa transação, preservando `first_seen_at` (`design.md` §7.1).

#### Scenario: Só agendas visíveis

- **GIVEN** o mock com duas agendas selecionadas e uma não selecionada
- **WHEN** a sincronização Google roda
- **THEN** `google_events` contém os eventos das duas selecionadas e nenhum da não selecionada

#### Scenario: Cancelado e recusado somem

- **WHEN** a sincronização roda com o evento cancelado e o convite recusado do mock
- **THEN** nenhum dos dois aparece no Calendário

#### Scenario: Evento apagado no Google

- **GIVEN** um evento guardado
- **WHEN** ele some da resposta do Google e a sincronização roda
- **THEN** a linha é apagada

### Requirement: Events In App Calendar

`GET /api/calendar` SHALL incluir `events: GoogleEvent[]` em cada dia. O Calendário SHALL mostrar o indicador de evento na grade e a seção "Agenda" no painel do dia, antes dos prazos, com horário ou "Dia inteiro", título, nome da agenda, selo de convite, "Entrar na call" quando houver link e "Abrir no Google Agenda" (`design.md` §12.3).

#### Scenario: Evento com call

- **GIVEN** "Reunião do PET" amanhã 14:00–15:00 com `hangoutLink`
- **WHEN** o aluno abre o dia de amanhã no Calendário
- **THEN** o painel lista "14:00–15:00 · Reunião do PET" com o botão "Entrar na call" apontando para o link, em nova aba

#### Scenario: Dia inteiro de vários dias

- **GIVEN** um evento de dia inteiro com `start.date = D` e `end.date = D+2`
- **WHEN** o aluno abre o mês
- **THEN** o evento aparece nos dias D e D+1 e não aparece em D+2

#### Scenario: Link que não é https

- **GIVEN** o cenário `google-bad-link`
- **WHEN** a sincronização roda e o aluno abre o dia do evento
- **THEN** o evento aparece sem o botão "Entrar na call"

#### Scenario: Sem conta Google

- **WHEN** não há conta conectada
- **THEN** `events` é um array vazio em todos os dias e o Calendário continua como antes

### Requirement: Invitations Visible

Convites em que o aluno não é organizador SHALL mostrar o estado da resposta: "Convite pendente" para `needsAction` e "Talvez" para `tentative`. Convite pendente novo SHALL gerar a notificação `calendar_invite` ("Convite: {title}"), exceto na primeira sincronização da Agenda (`design.md` §8).

#### Scenario: Convite novo notifica

- **GIVEN** a Agenda já sincronizada uma vez
- **WHEN** o cenário `google-new-invite` é aplicado e a sincronização roda
- **THEN** uma notificação "Convite: …" é criada, e uma segunda sincronização não cria outra

#### Scenario: Convite recorrente notifica uma vez

- **GIVEN** a Agenda já sincronizada uma vez
- **WHEN** o cenário `google-recurring-invite` é aplicado e a sincronização roda duas vezes, a segunda com o relógio do mock 7 dias à frente
- **THEN** existe exatamente uma notificação "Convite: Monitoria semanal"

#### Scenario: Primeira sincronização não notifica

- **WHEN** a conta é conectada e a primeira sincronização encontra "Call do TCC" pendente
- **THEN** o painel do dia mostra o selo "Convite pendente" e nenhuma notificação `calendar_invite` é criada

### Requirement: Events In Home Week

O "Calendário da Semana" do Início SHALL listar os eventos do Google de cada dia com a etiqueta "Agenda", antes de prazos e anotações, abrindo o link da call (ou do evento) em nova aba ao clicar, sem estado de "feito" (`design.md` §12.3).

#### Scenario: Evento na semana

- **WHEN** o aluno seleciona amanhã no Calendário da Semana
- **THEN** o primeiro item é "Reunião do PET" com a etiqueta "Agenda"
