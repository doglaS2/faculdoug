# Design: improve-chat-people

As regras de `add-google-workspace-integration/design.md` continuam valendo, exceto onde esta change diz o contrário. As referências "§7.4 G" e "§12.5 G" apontam para aquele design.

## 1. Funcionalidade `pessoas`

`packages/core/src/google/oauth.ts`:

```ts
export const GOOGLE_FEATURES = {
  agenda: [...],
  email: [...],
  chat: [...],
  pessoas: [
    'https://www.googleapis.com/auth/chat.memberships.readonly',
    'https://www.googleapis.com/auth/directory.readonly',
  ], // G5
} as const;
export const IMPLEMENTED_FEATURES: GoogleFeature[] = ['agenda', 'email', 'chat', 'pessoas'];
```

- `pessoas` só sincroniza quando `chat` também está concedido, porque lê os espaços que o Chat gravou.
- Quem conectou antes da G5 continua com `chat` concedido e `pessoas` em `missingFeatures`. Configurações mostra o aviso existente: "Há funcionalidades novas. Reconecte para liberar: Nomes e fotos no Chat."
- `apps/web/src/lib/google.ts`:
  - `FEATURE_LABEL.pessoas = 'Nomes e fotos no Chat'`;
  - `API_NAME.pessoas = 'People'`;
  - `FEATURE_ARTICLE.pessoas = 'os nomes e as fotos do Chat'`;
  - a regex de `apiDisabledText` aceita `pessoas`.
- `FEATURE_ICON.pessoas` em `GoogleSection.tsx` usa `UserRound` do `lucide-react`, que já é dependência.
- A aba Chat não mostra `featureScopeWarning('pessoas')`. O aviso fica só em Configurações.

## 2. Endpoints e HTTP

- `GoogleEndpoints.people`:
  - real: `https://people.googleapis.com/v1`;
  - com `GOOGLE_BASE_URL`: `${base}/people/v1`.
- `GoogleService` ganha `'people'`, e `GoogleHttp` ganha `people` e `photos`, cada um com `withThrottle` de 100 ms. `singleGoogleHttp` usa o mesmo cliente para tudo.
- `photos` é uma instância própria de `createFetchHttpClient`, com o cookie jar dela, chamada direto pelo `send`, **sem** o `GoogleClient`. O token de acesso nunca vai para o host da foto.
- `HttpRequest` (`packages/core/src/http/types.ts`) ganha `redirect?: 'follow' | 'error'`, com default `'follow'`, o comportamento de hoje. Com `'error'`, `fetch-client.ts` lança `HttpTransportError('unexpected_redirect')` em qualquer status de redirect com `location`, sem segui-lo. O download da foto usa `'error'`.
- `RunGoogleSyncOptions` (`sync.ts`) ganha `photos: HttpClient`. `apps/server/src/google/account.ts` preenche esse campo com o `photos` do `GoogleHttp` que já cria. Nos testes, `singleGoogleHttp` usa o mesmo cliente.

## 3. Banco: M10

```sql
ALTER TABLE chat_spaces ADD COLUMN api_display_name TEXT NOT NULL DEFAULT '';
ALTER TABLE chat_spaces ADD COLUMN members_synced_at INTEGER;
CREATE TABLE chat_space_members (
  space_name TEXT NOT NULL REFERENCES chat_spaces(name) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  PRIMARY KEY (space_name, user_id)
);
CREATE TABLE google_people (
  user_id TEXT PRIMARY KEY,
  photo_status TEXT NOT NULL CHECK (photo_status IN ('photo','default','none','not_found')),
  photo_data_url TEXT,
  fetched_at INTEGER NOT NULL
);
```

- A M10 também roda `UPDATE chat_spaces SET api_display_name = display_name WHERE space_type <> 'DIRECT_MESSAGE' AND display_name <> 'Conversa';`, para que um `refresh=1` antes da primeira sincronização depois do deploy não renomeie um grupo ou espaço com nome.
- `api_display_name` guarda o `displayName` que a lista de espaços devolveu, vazio inclusive. `upsertChatSpaces` grava esse valor a cada sincronização. Com isso, o `refresh=1`, que não lê a lista, sabe se um grupo tem nome, e o caso `apiDisplayName === null` de `refreshName` (`chat.ts:136`) deixa de existir.
- `photo_data_url` é `data:<content-type>;base64,<bytes>`, montado no servidor só a partir de bytes validados (§6.3). Fica nulo quando `photo_status` não é `photo`.
- `deleteGoogleData` passa a apagar também `google_people`. `chat_space_members` vai junto com `chat_spaces`, por cascata.
- `migrations.test.ts` aplica M1–M10 sem perder linhas. Grupos e espaços antigos com nome ganham `api_display_name` pelo `UPDATE`, e as DMs ficam com `''`.

## 4. Mensagens (muda §7.4 G passo 3)

- **Primeira busca** (`last_synced_create_time` nulo): `GET spaces/<id>/messages?pageSize=50&orderBy=createTime desc`, uma página, **sem** `filter`. `FIRST_FETCH_DAYS` sai do código.
- **Quais espaços buscar:** os de hoje (novos, ou com `lastActiveTime` maior que o guardado), mais os já conhecidos com `last_synced_create_time` nulo. Uma DM antiga que ficou vazia antes da G5 é lida na primeira sincronização depois do deploy.
- Um espaço realmente vazio continua com cursor nulo e custa uma chamada por sincronização. É aceitável: a sondagem não achou nenhum.
- A busca de um espaço conhecido com cursor nulo é uma primeira busca (`first: true`) e não gera notificação `chat_message` (§7.4 G passo 5).
- O restante do passo 3 (incremental, limite de 500, mutex e `refresh=1`) não muda.

## 5. Nome da conversa (muda §7.4 G passo 2)

```ts
export function conversationName(
  type: ChatSpaceType,
  apiDisplayName: string,
  members: readonly { user_id: string; display_name: string }[],
  senders: readonly { sender_id: string; sender_name: string }[],
  selfId: string,
): string
```

Em ordem:

1. `SPACE` e `GROUP_CHAT` com `apiDisplayName` não vazio (depois de `trim`) usam esse valor.
2. Nomes distintos dos participantes guardados, exceto `selfId`, por ordem de `display_name` (`localeCompare` com `'pt-BR'`), unidos por ", ".
3. Sem participantes guardados: a regra de hoje, com os remetentes distintos exceto `selfId` e o nome de reserva "Alguém".
4. Sem nenhum: "Conversa".

`refreshName` usa essa função com `api_display_name` e `chat_space_members` do banco, tanto na sincronização quanto no `refresh=1`. O passo 7 do §6.1 grava o nome depois de gravar os participantes.

## 6. Sincronização `pessoas`

Novo módulo `packages/core/src/google/people.ts`, com o runner `pessoas` em `sync.ts`. `ORDER` passa a ser `['agenda', 'email', 'chat', 'pessoas']`. Na `runGoogleSync`, o runner só roda se `features` incluir `chat` e `pessoas`. Como as outras funcionalidades, falha de `pessoas` grava o `errorCode` e não desfaz o que o Chat gravou.

### 6.1 Participantes

Para cada espaço `DIRECT_MESSAGE`, ou `GROUP_CHAT` com `api_display_name = ''`, onde `members_synced_at` é nulo, ou `last_active_at` não é nulo e é maior que `members_synced_at`. `members_synced_at` guarda o `last_active_at` do espaço no momento da leitura, e não o relógio local, então a releitura só acontece quando o `lastActiveTime` do Google avançou:

1. `GET chat/v1/<space>/members?pageSize=100`, paginando por `nextPageToken`.
2. Guarda cada `membership.member` com `type === 'HUMAN'`, `name` começando com `users/` e `displayName` não vazio, incluindo o próprio aluno.
3. `membership.member` que não seja `HUMAN` (app ou bot) é ignorado.
4. Formato inesperado (lista que não é array, membro sem `name`) gera `GoogleParseError('pessoas')`.
5. Um 404 no espaço (o espaço sumiu entre a lista e a leitura) pula o espaço.
6. Numa transação: troca os participantes do espaço e grava `members_synced_at = COALESCE(last_active_at, 0)`.
7. Recalcula o nome da conversa (§5).

Espaços `SPACE` e grupos com nome não leem participantes.

### 6.2 Fotos

1. **Candidatos:** `user_id` distintos de `chat_space_members`, exceto `users/<google_sub>`, sem linha em `google_people` ou com `fetched_at < now − 7 × 86400`. A ordem é pelo maior `last_active_at` dos espaços da pessoa, e no máximo **30** por execução. O resto fica para a próxima.
2. **Leitura:** a seleção do passo 1 é separada da leitura. `people.ts` exporta uma função que recebe a lista de `user_id`, faz os passos 2 a 6 para cada um e grava o desfecho em `google_people`. É ela que `people.test.ts` chama direto com ids fora de `chat_space_members`. Cada id: `GET people/v1/people/<id>?personFields=photos`, onde `<id>` é o número de `users/<id>`. O token vai pelo `GoogleClient`, serviço `people`.
3. **Foto escolhida:** `photos[]` com `metadata.primary === true`, ou a primeira.
4. **Desfechos:**
   - sem foto: `none`;
   - `default === true`: `default`, sem baixar;
   - `GoogleApiError` `unexpected_status`, qualquer status (404 na sondagem, mas 400 ou 403 sem razão são possíveis para contas externas): `not_found`;
   - foto real: baixa conforme §6.3. Se a validação recusar, fica `none`.
5. Grava a linha com `fetched_at = now`. Em `default`, `none` e `not_found`, `photo_data_url` é nulo.
6. Sobem e viram o `errorCode` da funcionalidade só `api_disabled`, `scope_missing`, `rate_limited`, `server_error`, `HttpTransportError` e `GoogleAuthError` (por exemplo `api_disabled:pessoas`). Isso interrompe as fotos da execução, e as pessoas já gravadas nela ficam.

### 6.3 Download da foto

- **URL aceita:**
  - sem `GOOGLE_BASE_URL`: só `https:` com host `googleusercontent.com` ou terminado em `.googleusercontent.com`;
  - com `GOOGLE_BASE_URL` (testes e E2E): só a origem de `endpoints.people`.
  - Qualquer outra URL é recusada sem requisição.
- **Tamanho:** no `pathname` da URL, troca o sufixo que casa com `=[^/?#=]*$` por `=s96-c`, ou acrescenta `=s96-c` ao `pathname` se não houver. Query e fragmento ficam como vieram.
- **GET** pelo `photos` do §2, com `redirect: 'error'` e sem cabeçalho `Authorization`.
- **Validação:** status 200, `content-type` (sem parâmetros) igual a `image/jpeg`, `image/png` ou `image/webp`, e corpo entre 1 byte e 32 KB (a sondagem mediu cerca de 4 KB em 96 px). O corpo é lido inteiro antes da checagem, o que é aceitável porque o host já foi restrito ao do Google.
- Qualquer falha nesse download, incluindo `HttpTransportError`, deixa a pessoa como `none`, sem falhar a funcionalidade. Ela é tentada de novo em 7 dias.
- A URL da foto nunca vai para log nem para o banco.

## 7. API

`ChatSpace` (`packages/core/src/api-types.ts`) ganha `avatar: string | null`.

- **DM:** `photo_data_url` do único participante guardado que não é o aluno, quando `photo_status = 'photo'`.
- **Nos demais casos** (grupo, espaço, DM sem participantes ou sem foto): `null`.
- `chatSpacesQuery` faz o `LEFT JOIN` necessário.
- A ordem e os outros campos não mudam.

## 8. Front (muda §12.5 G)

`apps/web/src/routes/app/ChatTab.tsx`:

- **Lista, DM com `avatar`:** `<img data-chat-avatar src={avatar} alt="">`, com 36 px e `rounded-full`, no lugar do quadrado com ícone.
- **Lista, DM sem `avatar`:** círculo de 36 px com `data-chat-avatar-initial`, mostrando a primeira letra do primeiro nome em maiúscula, com fundo `var(--accent)` e texto `var(--accent-2)`. Se o nome for "Conversa", mantém o ícone `User` de hoje.
- **Grupos e espaços:** sem mudança.
- **Cabeçalho da conversa:** a mesma regra, com 24 px, no lugar do ícone.
- A imagem é decorativa (`alt=""`), porque o nome já está escrito ao lado.

## 9. Mock (`packages/mock-unipampa`)

- **DM antiga** `spaces/dm-antiga` com "Colega Dois", `displayName` vazio e uma única mensagem dele com 60 dias, "Mandei o relatório por e-mail.". `lastActiveTime` = a hora dessa mensagem.
- O middleware de Bearer e registro (`server.ts`, hoje `['calendar', 'gmail', 'chat']`) passa a incluir `people`. As chamadas de participantes e da People API ficam em `state.google.requests`.
- **Participantes:** `GET /google/chat/v1/spaces/:id/members` devolve `{ memberships: [{ name, member: { name, displayName, type } }] }`, com paginação por `pageSize`/`pageToken` igual à lista de espaços, e 404 para espaço desconhecido. Conteúdo:
  - `dm-colega`: o aluno e "Colega Fictício";
  - `dm-antiga`: o aluno, "Colega Dois" e um membro `BOT` ("Bot Exemplo"), que o app ignora;
  - grupos com nome e espaços respondem com o aluno e os remetentes, mas o app não deve chamá-los.
- **People API:** `GET /google/people/v1/people/:id` com `personFields=photos`:
  - "Colega Fictício": foto real em `${MOCK_URL}/google/photos/colega=s200`;
  - "Colega Dois": `default: true`;
  - `users/200000000000000000005`: 403 com corpo de erro sem `reason`, também fora de qualquer espaço;
  - `users/200000000000000000004`: 404. Esse id não é membro de nenhum espaço do mock; `people.test.ts` exercita o 404 chamando a leitura de fotos de `people.ts` direto com ele, sem passar por `chat_space_members`.
- **Fotos:** rota `GET /google/photos/:file`, fora do middleware de Bearer. O nome é a parte de `:file` antes do primeiro `=`. Cada GET grava em `state.google.photoAuth` o cabeçalho `authorization` recebido, ou `null`, e soma em `state.counters.photoCalls`.
  - `colega`: PNG fictício de 2×2 px gerado no código (bytes constantes, sem pessoa real), `content-type: image/png`;
  - `grande`: 32 KB + 1 byte, `image/png`;
  - `html`: `<p>x</p>`, `text/html`;
  - `redireciona`: 302 para `https://exemplo.org/x.png`;
  - outro nome: 404.
  - Os testes de foto recusada chamam a função de download de `people.ts` direto com essas URLs.
- **Cenário `google-people-disabled`:** a People API devolve 403 com `reason: 'SERVICE_DISABLED'`. `__reset` zera.
- **Cenário `google-chat-empty`:** `spaces/dm-colega/messages` devolve lista vazia, para o teste de "primeira busca vazia mantém o cursor nulo" (`chat.test.ts:99-104`), que hoje depende da janela de 30 dias. `__reset` zera.
- **Cenário `google-no-people-scope`:** a próxima troca de código devolve os escopos pedidos sem `chat.memberships.readonly` e `directory.readonly`, como numa conexão anterior à G5. `__reset` zera. O cenário `google-narrow-scope` não muda.
- Nenhum dado pessoal real. Só nomes fictícios.

## 10. README

O passo 3 da seção "Conta Google" passa a ser: "Em 'APIs e serviços' → 'Biblioteca', ative a **Gmail API**, a **Google Calendar API**, a **Google Chat API** e a **Google People API**." Depois do passo de reconectar, entra uma nota: "Quem já tinha conectado antes precisa reconectar uma vez para ver nomes e fotos no Chat."

## 11. Segurança e privacidade

- **Escopos:** os dois escopos novos são só de leitura. `directory.readonly` vê o diretório do domínio, mas o app só consulta os ids que já aparecem nas conversas do aluno.
- **Token:** o token não sai para o host da foto. A URL da foto é validada antes da requisição (§6.3), e o resultado é limitado a 32 KB de imagem.
- **Sem HTML:** a data URL é montada a partir dos bytes e do `content-type` validados. Nenhum texto do Google vira HTML.
- **Dados locais:** fotos e nomes ficam no SQLite local e saem com "Desconectar e apagar" (`deleteGoogleData`).
- **Repositório:** nenhum log, fixture ou screenshot com pessoa real. A verificação real (G5.A) não salva screenshot no repositório.

## 12. Falhas e idempotência

- Rodar `pessoas` duas vezes seguidas não faz nova chamada: os participantes ficam marcados por `members_synced_at`, e as fotos por `fetched_at`.
- `pessoas` não concedida: nenhuma chamada a participantes nem à People API. O nome vem dos remetentes, como hoje.
- **People API desligada:** os participantes são gravados e os nomes corrigidos. As fotos ficam de fora, a execução termina com `api_disabled:pessoas`, e Configurações mostra "A API People não está ativada no seu projeto. Veja o passo 3 do README.".
- **Abort:** o `signal` é verificado entre espaços e entre pessoas, e o abort segue a regra de hoje (`SyncAborted`).

## 13. Testes

- **`oauth.test.ts`:**
  - `requestedScopes()` inclui os dois escopos;
  - `grantedFeatures` com só os escopos antigos não inclui `pessoas`, e `missingFeatures` devolve `['pessoas']`.
- **`fetch-client.test.ts`:** `redirect: 'error'` lança `unexpected_redirect` num 302 sem seguir; sem a opção, o comportamento não muda.
- **`chat.test.ts`:**
  - a primeira busca não manda `filter`;
  - um espaço conhecido com cursor nulo é buscado e não notifica;
  - `conversationName` nos quatro passos do §5, com a ordem `pt-BR` e o aluno excluído.
- **`people.test.ts`** (novo, contra o mock):
  - participantes da DM antiga, com o `BOT` ignorado, e nome "Colega Dois";
  - nenhuma chamada a participantes de `SPACE` nem de grupo com nome;
  - 2ª execução sem chamadas novas;
  - foto do Colega Fictício gravada como `data:image/png;base64,…`;
  - Colega Dois `default` sem download (`photoCalls` 1);
  - id 404 `not_found`, e um 403 sem razão para um id também vira `not_found` sem interromper as outras fotos;
  - `google-people-disabled` dá `api_disabled:pessoas`, com participantes gravados;
  - URL de foto fora da origem permitida é recusada sem requisição (`photoCalls` não muda);
  - `grande`, `html` e `redireciona` viram `none`, e `redireciona` não chega a `exemplo.org`;
  - `state.google.photoAuth` só tem `null`;
  - troca de sufixo: `.../a/X=s200` vira `.../a/X=s96-c`, e `.../a/X` vira `.../a/X=s96-c`;
  - o limite de 30 candidatos por execução.
- **`migrations.test.ts`:** M1–M10.
- **`google-events` / disconnect:** `deleteGoogleData` apaga `google_people` e os participantes.
- **`chat-routes.test.ts`:** `avatar` da DM com foto e `null` nas outras. As contagens existentes passam de 3 para 4 espaços, por causa da DM antiga.
- **`google-mock.test.ts`:** participantes, People API, foto e cenário.
- **`chat.spec.ts`** (E2E, agent-browser):
  - a DM "Colega Fictício" mostra `img[data-chat-avatar]` com `src` começando por `data:image/png;base64,`;
  - a DM antiga aparece como "Colega Dois", com `data-chat-avatar-initial` = "C" e a prévia "Colega Dois: Mandei o relatório por e-mail.";
  - o cabeçalho da DM antiga mostra a inicial;
  - axe sem violação;
  - screenshots dos dois temas.
  - O teste existente "3 conversas" passa a esperar 4, com a DM antiga por último.
- **Testes existentes que mudam** (ajustar, não apenas manter verdes):
  - `packages/core/src/google/chat.test.ts:71-87` (3 espaços para 4; a primeira busca sem `filter`), `:99-104` (passa a usar `google-chat-empty`) e `:215-219` (nova assinatura de `conversationName`);
  - `packages/core/src/google/google-sync.test.ts:234` (contagem de espaços);
  - `packages/core/src/google/oauth.test.ts:82`, `:106`, `:110-116`, `:122-130` e `:170` (`IMPLEMENTED_FEATURES`, `missingFeatures` e `googleEndpoints` com `people`);
  - `packages/core/src/db/migrations.test.ts` (versão 9 para 10);
  - `apps/server/src/routes/google-routes.test.ts:196` (`grantedFeatures` e `implementedFeatures` com `pessoas`);
  - `apps/web/e2e/mail.spec.ts:310` (o texto passa a ser "Reconecte para liberar: E-mail, Chat, Nomes e fotos no Chat.");
  - qualquer outra contagem de espaços do mock achada pelo executor entra no relatório.
- **`google-account.spec.ts` / Configurações:** com a conta conectada sob o cenário `google-no-people-scope`, aparece "Reconecte para liberar: Nomes e fotos no Chat".

## 14. Etapa e entrega

- **Branch:** `chat-people`, a partir de `main`.
- **Etapa única G5.** Gate com `FACULDOUG_PHASE=g5`, e screenshots em `docs/phase-reports/fase-g5/`, que a regex do smoke já aceita.
- **Relatório:** `docs/phase-reports/chat-people.md`.
- **Verificação real** (G5.A, auditor, com o aprovador presente):
  1. ativar a People API;
  2. reconectar;
  3. sincronizar;
  4. conferir que as DMs antigas têm nome e prévia, que as pessoas com foto aparecem com foto e as outras com a inicial, e que nenhuma conversa aparece como "Conversa".
