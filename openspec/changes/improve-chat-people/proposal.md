# Change: Nomes e fotos das pessoas no Chat

## Why

Na aba Chat (`/app/caixa/chat`), várias DMs aparecem como "Conversa", sem prévia e com o painel vazio. Elas existem no Google Chat, com nome e mensagens. A causa está em duas regras de `add-google-workspace-integration` §7.4:

- **Janela de 30 dias:** a primeira busca de um espaço só lê mensagens dos últimos 30 dias (`packages/core/src/google/chat.ts:18`, `FIRST_FETCH_DAYS = 30`). Uma DM cuja última mensagem é mais antiga fica sem mensagem guardada.
- **Nome pelos remetentes:** a API do Chat não dá nome para DM. O app nomeia a DM pelos remetentes das mensagens guardadas e, sem mensagem, usa "Conversa" (`chat.ts:61-65`, `chat-spaces.ts:41`).
- **Sem nova busca:** um espaço já conhecido só é buscado de novo quando `lastActiveTime` avança (`chat.ts:183`). Uma DM antiga e parada nunca é corrigida.

O aprovador também pediu as fotos de perfil das pessoas.

Em 03/12/2026 fiz uma sondagem só de leitura na conta real, com uma concessão OAuth separada e o token só em memória:

- `GET spaces/<id>/members` (escopo `chat.memberships.readonly`) devolveu `member.displayName` de todos os participantes nas 23 conversas sem nome (22 DMs e 1 grupo), inclusive nas DMs sem mensagem recente.
- `GET spaces/<id>/messages?pageSize=1&orderBy=createTime desc`, sem filtro de data, devolveu a última mensagem nas 23. A mais antiga é de 2024-06.
- A People API `GET people/<id>?personFields=photos` (escopo `directory.readonly`), com o id numérico de `users/<id>` do Chat, funcionou depois que a People API foi ativada no projeto Google Cloud. Antes, devolvia 403 em tudo. Das 26 pessoas: 12 com foto real, 11 com o avatar padrão do Google (`default: true`), 1 sem foto (o próprio aluno) e 2 com 404.
- A URL da foto (`lh3.googleusercontent.com`, sufixo `=s96`) baixa sem autenticação: JPEG de cerca de 4 KB, com `cache-control: max-age=86400`.

## What Changes

Uma etapa, **G5**:

- **Primeira busca sem janela:** a primeira busca de um espaço lê as últimas 50 mensagens, sem filtro de data. Um espaço já conhecido que ainda não tem cursor de mensagens é buscado de novo na próxima sincronização.
- **Nova funcionalidade Google `pessoas`:** escopos `chat.memberships.readonly` e `directory.readonly`, separada de `chat`. Sem ela o Chat continua como hoje, e Configurações mostra "Há funcionalidades novas. Reconecte para liberar: Nomes e fotos no Chat.".
- **Participantes:** para DMs e grupos sem nome, a sincronização lê os participantes e guarda o nome de cada um. O nome da conversa passa a vir dos participantes, depois dos remetentes e, por último, "Conversa".
- **Fotos:** a sincronização lê a foto de cada participante pela People API e guarda uma cópia local de até 32 KB, com nova leitura a cada 7 dias. Foto padrão do Google, pessoa sem foto ou 404 não baixam nada.
- **Tela:** na lista e no cabeçalho da conversa, a DM mostra a foto da outra pessoa, ou a inicial do nome num círculo quando não há foto. Grupos e espaços continuam com o ícone de hoje.
- **README:** o passo 3 da seção Conta Google passa a pedir a People API.

## Non-Goals

- **Foto nas mensagens:** os balões da conversa não ganham foto do remetente.
- **Foto de grupo:** grupos e espaços não ganham mosaico de fotos.
- **Foto do próprio aluno:** nem no Chat nem no resto do app.
- **Contatos e diretório:** não há busca de pessoas nem lista de contatos.
- **E-mail e Agenda:** remetentes de e-mail e organizadores de evento não ganham foto.
- **Histórico completo:** a primeira busca continua sendo uma página de 50 mensagens. Mensagens mais antigas que isso não são lidas.
- **Android.**

## Evidence And Scope

| Evidência | Status | Implicação |
|---|---|---|
| `chat.ts:18` `FIRST_FETCH_DAYS = 30` e filtro `createTime >` em `chat.ts:96` | VERIFIED | causa das DMs vazias |
| `chat.ts:183`: espaço conhecido só é buscado quando `lastActiveAt` avança | VERIFIED | DM antiga nunca é corrigida sem regra nova |
| `chat.ts:61-65` `conversationName` usa só remetentes; `chat-spaces.ts:41` grava "Conversa" | VERIFIED | nome muda para participantes |
| Sondagem: `spaces/<id>/members` devolve `displayName` nas 23 conversas sem nome | verificado em 03/12/2026 | nome sem depender de mensagem |
| Sondagem: People API devolve foto para 12 de 26 pessoas, `default: true` para 11 e 404 para 2 | verificado em 03/12/2026 | três desfechos para tratar |
| Sondagem: a foto baixa sem token, cerca de 4 KB | verificado em 03/12/2026 | cópia local pequena, sem mandar token para outro host |
| `oauth.ts:7-17` `GOOGLE_FEATURES`, `grantedFeatures` e `missingFeatures` | VERIFIED | funcionalidade nova sem quebrar quem não reconectou |
| As rotas `/api/*` exigem o cabeçalho `X-Faculdoug` | VERIFIED (`apps/server/src/app.test.ts:125`) | `<img src="/api/...">` não manda o cabeçalho, então a foto vai na própria resposta como data URL |

## Impact

- **Specs:** nova capability `chat-people`. Os requisitos de Chat de `add-google-workspace-integration` ganham o comportamento descrito aqui (ADDED nesta change, sem MODIFIED, porque aquela change ainda não foi arquivada).
- **Código:**
  - `packages/core`: `google/oauth.ts`, `google/client.ts`, `google/chat.ts`, `google/people.ts` (novo), `google/sync.ts`, migration M10, repositórios de chat e `deleteGoogleData`;
  - `packages/mock-unipampa`: participantes, People API, foto fictícia e uma DM antiga;
  - `apps/web`: aba Chat e textos de Configurações;
  - `README.md`: passo 3.
- **Operação:** o aluno ativa a People API no projeto Google Cloud e reconecta a conta uma vez. Sem isso, o Chat segue como hoje.
- **Dependência:** nenhuma nova.
