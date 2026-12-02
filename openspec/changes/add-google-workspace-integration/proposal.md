# Change: Integrar a conta Google da Unipampa (Agenda, E-mail e Chat)

## Why

O e-mail institucional da Unipampa (`@unipampa.edu.br`) é Google Workspace: o MX aponta para `aspmx.l.google.com`. Nele chegam três coisas que o faculdoug ainda não mostra:

- os eventos e convites do Google Agenda, como calls marcadas e reuniões para as quais alguém convidou o aluno;
- os e-mails de professores, coordenação, direção e secretaria, misturados na mesma caixa sem separação;
- as conversas do Google Chat (DMs e grupos), que só aparecem dentro do Gmail.

A sondagem de 30/11/2026, só de leitura, foi feita com um projeto Google Cloud de app "Interno" dentro da organização `unipampa.edu.br`. Ela confirmou que:

- o fluxo OAuth de app para computador funciona (redirect loopback `http://127.0.0.1:<porta aleatória>/` com PKCE) e emite refresh token;
- os escopos `gmail.readonly`, `calendar.readonly`, `chat.spaces.readonly` e `chat.messages.readonly` são concedidos;
- Gmail, Agenda (eventos, convites e links de call) e Chat (espaços e mensagens) devolvem dados.

O MVP (`build-faculdoug-app`) está fechado. Esta é uma change separada.

## What Changes

Quatro etapas, executadas e auditadas uma por vez, na ordem pedida pelo aprovador:

- **G1, Conta Google e Agenda:**
  - em Configurações, o aluno carrega o JSON do próprio cliente OAuth e conecta a conta Google;
  - o cliente e o refresh token ficam só no chaveiro do sistema;
  - os eventos e convites das agendas visíveis entram no Calendário e no "Calendário da Semana" do Início, com link da call;
  - convite novo vira notificação;
  - o README ganha o passo a passo para cada colega criar o próprio projeto Google Cloud.
- **G2, Caixa de entrada (leitura):**
  - nova tela Caixa de entrada, aba E-mail, com os e-mails da caixa de entrada do Gmail;
  - classificação em Professores (por cadeira), Coordenação/Direção, Secretaria/Institucional e Outros, por regras editáveis;
  - filtros e busca;
  - leitura segura do HTML;
  - marcar como lido no Gmail ao abrir;
  - notificação para e-mail novo de professor ou da coordenação.
- **G3, Envio de e-mail:** escrever, responder e responder a todos, em texto simples, com envio só por clique explícito.
- **G4, Chat:**
  - aba Chat na Caixa de entrada, com DMs, grupos e espaços do Google Chat;
  - ler e enviar mensagens;
  - atualização a cada 10 s com a conversa aberta;
  - notificação de mensagem nova em DM e grupo.

Cada colega cria o próprio projeto Google Cloud. O repositório nunca contém client ID, client secret ou token.

## Non-Goals

- Responder convites (aceitar ou recusar), criar ou editar eventos do Google Agenda.
- Anexos: enviar ou pré-visualizar. Baixar entrou por emenda da auditoria G2–G4: o arquivo é baixado sem ser aberto no app.
- E-mail em HTML ou com formatação no envio, rascunhos, arquivar, apagar, marcar como não lido, mover entre marcadores, pastas além da caixa de entrada.
- Reações, edição ou exclusão de mensagens do Chat, criar espaços, cards, anexos no Chat, chamadas do Meet.
- Responder dentro de uma thread específica de um espaço (SPACE) com threads. Em DM e grupo a conversa é linear, então enviar já é responder; num espaço com threads a mensagem enviada entra como mensagem nova.
- Projeto Google Cloud compartilhado ou app OAuth "Externo" publicado. Cada aluno usa o próprio projeto "Interno".
- Descobrir automaticamente o e-mail dos professores pelo Moodle (a origem desse dado não foi verificada). Os professores são reconhecidos por regras: assunto que cita a cadeira, ou remetente classificado pelo aluno.
- Notificação push em tempo real (Pub/Sub, webhooks). A atualização é por consulta periódica.
- Android (Fase 6 de `build-faculdoug-app`).
- Redesenho visual. As telas novas usam os tokens e componentes atuais, e o aprovador pode redesenhar depois por emenda.

## Evidence And Scope

| Evidência | Status | Implicação |
|---|---|---|
| Sondagem 30/11/2026 (`probe.mjs`, fora do repo): escopos concedidos, refresh token emitido, Gmail/Agenda/Chat 200 | VERIFIED | Leitura viável com app Interno e loopback de porta aleatória na raiz `/` |
| Docs OAuth native-app: cliente Desktop é público, PKCE obrigatório, refresh token sempre emitido, autorização incremental **não** suportada para installed apps | VERIFIED | Etapa com escopo novo (G2, G4) pede reconexão com a lista inteira de escopos |
| Docs OAuth: expiração de 7 dias vale para External em Testing; o token também expira após 6 meses sem uso; limite de 100 refresh tokens por conta e cliente | VERIFIED | App Interno não tem limite de 7 dias; o app trata `invalid_grant` como "reconectar" |
| Docs Gmail: `messages.get` metadata custa 20 unidades; o limite por usuário é 6.000 unidades/min; resposta em thread exige `threadId`, `In-Reply-To`, `References` e o mesmo `Subject` | VERIFIED | Janela inicial limitada e throttle no Gmail; MIME de resposta especificado |
| Docs Calendar: `syncToken` não combina com `timeMin`/`timeMax`; quota de 600 req/min por usuário | VERIFIED | Agenda por retrato de janela fixa, sem `syncToken` |
| Docs Chat: leitura com `chat.messages.readonly`; envio com `chat.messages.create`; sem sync token (consulta com filtro `createTime`); `sender.displayName` só vem em DM ou para membro do espaço | VERIFIED | Consulta periódica; nome do remetente resolvido pela própria mensagem |
| Docs Chat: os exemplos de user auth pedem configurar o "Chat app" no console | UNKNOWN se é obrigatório para enviar | Spike com o aprovador presente na G4; PARKED se falhar |
| Docs Workspace admin: o admin pode bloquear até apps internos | VERIFIED | Erro de consentimento bloqueado ganha mensagem própria |
| `apps/server/src/credentials.ts:16`: chaveiro com uma entrada fixa `faculdoug`/`unipampa` | VERIFIED | Precisa de entradas novas para o cliente e o token Google |
| `packages/core/src/db/migrations.ts:8`: `sync_runs.source CHECK IN ('moodle','guri')` | VERIFIED | M6 reconstrói a tabela |
| `apps/server/src/context.ts:125`: o agendador depende da credencial da Unipampa | VERIFIED | Agendador Google próprio |
| `packages/core/src/api-types.ts:219`, `apps/web/src/lib/home.ts:40`: calendário só com prazos e post-its | VERIFIED | Contrato do calendário ganha `events` |
| `packages/core/src/http/types.ts:2`: `HttpRequest.method` só GET e POST | VERIFIED | Todas as chamadas Google usadas são GET ou POST; o tipo não muda |

## Impact

- Capabilities novas: `google-account`, `google-calendar`, `mail-inbox`, `google-chat`.
- Código afetado:
  - `packages/core`: novo `src/google/*`, migrations M6, M7 e M8, `api-types.ts`, `queries/calendar.ts` e `notification-rules.ts`;
  - `apps/server`: `credentials.ts`, `config.ts`, `context.ts`, `scheduler.ts`, `security.ts` (redação de log) e rotas novas;
  - `apps/web`: Configurações, Calendário, Início, a rota nova `/app/caixa`, shell, `api.ts` e queries;
  - `packages/mock-unipampa`: prefixo `/google/*`;
  - README.
- Banco: M6 reconstrói `sync_runs` e cria `google_events`; M7 cria `mail_messages` e `mail_rules`; M8 cria `chat_spaces` e `chat_messages`. Sem perda de dados existentes.
- Operacional:
  - o aluno precisa criar um projeto Google Cloud (cerca de 10 min, passo a passo no README);
  - as etapas G2 e G4 pedem reconexão da conta Google (a G3 usa o escopo da G2);
  - "Sair e apagar dados" passa a apagar também o cliente e o token Google.
- Efeitos externos reais (marcar como lido, enviar e-mail, enviar mensagem no Chat) só são testados com o aprovador presente, autorizando a ação específica.
