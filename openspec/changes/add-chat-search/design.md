# Design: add-chat-search

## 1. Contexto e decisões do operador

A aba Chat (`apps/web/src/routes/app/ChatTab.tsx`) mostra as conversas guardadas pela sincronização (`chat_spaces`) e a conversa de `?space=`. Ela não tem busca, e o app não tem como começar conversa. O operador fechou as decisões abaixo na rodada de perguntas de 2026-12-15.

- **D1 Bloco OAuth novo:** `chat.spaces.create` entra num bloco novo, `conversas`, e não no bloco `chat`. Quem não reconectar mantém o Chat, o filtro, a busca de pessoas e a abertura de DMs existentes. Só o rascunho de uma conversa nova pede reconexão.
- **D2 A DM nasce no primeiro envio:** escolher uma pessoa sem DM abre um rascunho local. `spaces.setup` e `messages.create` só rodam quando o aluno envia a primeira mensagem. Quem só olha não cria conversa vazia no Google. A primeira mensagem é só texto.
- **D3 Um campo só:** um campo "Buscar conversas ou pessoas" no topo da lista. Ele filtra as conversas na hora e, a partir de 3 letras, mostra a seção "Pessoas da Unipampa" abaixo da lista.
- **D4 Foto só do cache:** um resultado da busca mostra a foto só se `google_people` já tiver `photo_status = 'photo'` para aquela pessoa. Sem isso, mostra a inicial. A busca não baixa foto.
- **D5 Design:** `docs/designs/inbox/chat-busca.html`, gerado do app real da `dev` a92dc01 rodando com o `mock-unipampa`. Ele leva o DOM e o CSS compilado de `/app/caixa/chat?space=dm-colega` em 1440×900, com as fontes embutidas, e o fundo de nuvens com o VS e o FS lidos de `apps/web/src/components/app/CloudBackdrop.tsx`. Os elementos novos levam `data-chat-new`. O hash da URL escolhe o estado; `#base` remove tudo que é novo e mostra a tela de hoje. O arquivo é aprovado junto com esta change e portado literalmente (§6). Nenhum design antigo é usado.
- **D6 Fonte da busca:** a mesma chamada do e-mail dos docentes, `people:searchDirectoryPeople` com `sources=DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE`, escopo `directory.readonly` (bloco `pessoas`). A busca da API é por prefixo (doc oficial: https://developers.google.com/people/api/rest/v1/people/searchDirectoryPeople).
- **D7 Parâmetros:** 300 ms de debounce, mínimo de 3 caracteres depois de `trim`, máximo de 100, `pageSize=10` na API e no máximo 8 pessoas mostradas. Só e-mail terminado em `@unipampa.edu.br`. O próprio aluno nunca aparece.
- **D8 Sem migração:** as tabelas `chat_spaces`, `chat_space_members` e `google_people` bastam.

## 2. Escopo OAuth (`packages/core/src/google/oauth.ts`)

- `GOOGLE_FEATURES` ganha, depois de `pessoas`:
  ```ts
  conversas: ['https://www.googleapis.com/auth/chat.spaces.create'], // add-chat-search
  ```
- `IMPLEMENTED_FEATURES = ['agenda', 'email', 'chat', 'pessoas', 'conversas']`.
- `FEATURE_ORDER` segue `Object.keys(GOOGLE_FEATURES)`, então `requestedScopes()` termina em `…/chat.spaces.create`.
- `packages/core/src/google/sync.ts` não muda. `conversas` não tem runner, e `RUNNERS` já é `Partial`.
- `apps/web/src/lib/google.ts`:
  - `FEATURE_LABEL.conversas = 'Conversas novas no Chat'`;
  - `API_NAME.conversas = 'Google Chat'`;
  - `FEATURE_ARTICLE.conversas = 'as conversas novas no Chat'`;
  - a regex de `apiDisabledText` passa a ser `/^api_disabled:(agenda|email|chat|pessoas|conversas)$/`.
- `apps/web/src/components/app/settings/GoogleSection.tsx:19`: `FEATURE_ICON` ganha `conversas: MessageCirclePlus`, importado de `lucide-react`. Sem isso, o chip de `[data-google-features]` não tem ícone para o bloco novo.
- O aluno que conectou antes desta change tem um token sem o escopo novo. `conversas` cai em `missingFeatures`, e Configurações mostra "Há funcionalidades novas. Reconecte para liberar: Conversas novas no Chat." pelo `missingFeaturesText` de hoje.
- O projeto OAuth do admin é Interno (`docs/guia-de-configuracao.md:48`), e `chat.spaces.create` é escopo sensível (https://developers.google.com/workspace/chat/api/guides/auth). O guia não lista escopos e não muda.

## 3. Core

### 3.1 Tipos (`packages/core/src/api-types.ts`, junto de `ChatSpace`)

```ts
/** Pessoa do diretório da Unipampa na busca do Chat (change add-chat-search). */
export interface ChatPerson {
  /** Só dígitos: o `{id}` de `people/{id}`, igual ao de `users/{id}` no Chat. */
  userId: string;
  displayName: string;
  /** Minúsculo, sempre terminado em `@unipampa.edu.br`. */
  email: string;
  /** Data URL de `google_people` com `photo_status = 'photo'`, ou `null`. */
  avatar: string | null;
  /** `ChatSpace.id` da DM guardada no banco com essa pessoa, ou `null`. */
  spaceId: string | null;
}

/** Resposta de `POST /api/chat/direct-messages/lookup`. */
export interface DirectMessageLookup {
  spaceId: string | null;
}

/** Resposta de `POST /api/chat/direct-messages`. */
export interface DirectMessageSent {
  spaceId: string;
  message: ChatMessage;
}
```

### 3.2 Repositórios

Em `packages/core/src/db/repositories/chat-spaces.ts`:

```ts
/**
 * DM achada ou criada fora da sincronização (add-chat-search §3.3), na transação do chamador: insere só se ainda não
 * existe, com `api_display_name = ''`, `first_synced_at = now` e cursores nulos. Nunca apaga outras conversas.
 */
export async function insertChatSpace(db: Exec, s: { name: string; type: ChatSpaceType; displayName: string }, now: number): Promise<void> {
  await db.run(
    `INSERT INTO chat_spaces (name, space_type, display_name, first_synced_at, api_display_name) VALUES (?, ?, ?, ?, '')
     ON CONFLICT(name) DO NOTHING`,
    [s.name, s.type, s.displayName, now],
  );
}
```

Em `packages/core/src/db/repositories/chat-people.ts`:

```ts
/**
 * DM guardada cujo único participante além de `selfId` é `userId` (`users/<id>`). Com mais de uma, a de menor `name`.
 */
export async function findLocalDirectMessage(db: Exec, userId: string, selfId: string): Promise<string | null> {
  const row = await db.get<{ name: string }>(
    `SELECT s.name FROM chat_spaces s
     WHERE s.space_type = 'DIRECT_MESSAGE'
       AND EXISTS (SELECT 1 FROM chat_space_members m WHERE m.space_name = s.name AND m.user_id = ?)
       AND (SELECT COUNT(*) FROM chat_space_members o WHERE o.space_name = s.name AND o.user_id <> ?) = 1
     ORDER BY s.name LIMIT 1`,
    [userId, selfId],
  );
  return row?.name ?? null;
}

/** Foto guardada de cada `user_id` pedido, só com `photo_status = 'photo'`. */
export async function cachedPhotos(db: Exec, userIds: readonly string[]): Promise<Map<string, string>> { … }
```

`cachedPhotos` faz um `SELECT user_id, photo_data_url FROM google_people WHERE photo_status = 'photo' AND user_id IN (…)`, com um `?` por id. Com lista vazia, devolve um mapa vazio sem consultar o banco.

### 3.3 Diretório e DMs (`packages/core/src/google/chat-directory.ts`, novo, exportado em `packages/core/src/index.ts`)

```ts
export const CHAT_PEOPLE_MIN_QUERY = 3;
export const CHAT_PEOPLE_MAX_QUERY = 100;
export const CHAT_PEOPLE_PAGE_SIZE = 10;
export const CHAT_PEOPLE_LIMIT = 8;
const UNIPAMPA_DOMAIN = '@unipampa.edu.br';
const PERSON_ID = /^people\/(\d{1,30})$/;
const SPACE_NAME = /^spaces\/[A-Za-z0-9_-]{1,128}$/;
```

**`searchChatPeople(db: Exec, client: GoogleClient, query: string, signal?: AbortSignal): Promise<ChatPerson[]>`**

1. Faz `GET ${client.endpoints.people}/people:searchDirectoryPeople?query=${encodeURIComponent(query)}&readMask=names,emailAddresses&sources=DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE&pageSize=10` com `client.getJson('people', …)`. Um `nextPageToken` é ignorado.
2. Se `res.people` vier e não for array, lança `GoogleParseError('pessoas')`. Se `res.people` faltar, trata como lista vazia.
3. Cada pessoa da ordem devolvida é tratada assim:
   - sem `resourceName` que case com `PERSON_ID`, ela é pulada;
   - `displayName` é o primeiro `names[].displayName` string com `trim()` não vazio, já com `trim()`. Sem nenhum, ela é pulada;
   - `email` é o primeiro `emailAddresses[].value` que, com `trim().toLowerCase()`, termine em `UNIPAMPA_DOMAIN`. Sem nenhum, ela é pulada;
   - `userId` igual ao `google_sub` do aluno (`getMeta(db, 'google_sub')`) é pulado;
   - `userId` repetido é pulado.
4. Para no oitavo aceito (`CHAT_PEOPLE_LIMIT`).
5. Preenche `avatar` com `cachedPhotos(db, ids.map((id) => \`users/${id}\`))` e `spaceId` com `findLocalDirectMessage(db, \`users/${id}\`, \`users/${sub}\`)`, sem o prefixo `spaces/`.
6. `GoogleApiError` com `code === 'unexpected_status'` devolve `[]`. Isso cobre o 400 que o Google dá para consulta que ele não aceita. Qualquer outro erro sobe.

Nome, e-mail e consulta nunca vão para log.

**`findDirectMessage(client: GoogleClient, userId: string, signal?: AbortSignal): Promise<string | null>`**

- Faz `GET ${client.endpoints.chat}/spaces:findDirectMessage?name=${encodeURIComponent(\`users/${userId}\`)}` com `client.getJson('chat', …)`.
- `GoogleApiError('unexpected_status', 404)` devolve `null`.
- Resposta sem `name` que case com `SPACE_NAME`, ou com `spaceType !== 'DIRECT_MESSAGE'`, lança `GoogleParseError('chat')`.
- Senão, devolve o `name`.

**`setupDirectMessage(client: GoogleClient, userId: string, requestId: string, signal?: AbortSignal): Promise<string>`**

- Faz `POST ${client.endpoints.chat}/spaces:setup` com `client.postJson('chat', …)` e este corpo:
  ```json
  { "space": { "spaceType": "DIRECT_MESSAGE" }, "requestId": "<requestId>", "memberships": [{ "member": { "name": "users/<userId>", "type": "HUMAN" } }] }
  ```
- A resposta é validada como em `findDirectMessage`. Devolve o `name`.

**`adoptDirectMessage(db: DbAdapter, spaceName: string, person: { userId: string; displayName: string }, now: number): Promise<void>`**

Numa transação:

1. `insertChatSpace(tx, { name: spaceName, type: 'DIRECT_MESSAGE', displayName: person.displayName }, now)`.
2. Se a conversa não tiver nenhuma linha em `chat_space_members`, `replaceChatSpaceMembers(tx, spaceName, [{ user_id: \`users/${person.userId}\`, display_name: person.displayName }])`.
3. `refreshChatSpaceName(tx, spaceName, \`users/${sub}\`)`, com `sub = (await getMeta(tx, 'google_sub')) ?? ''`, como `selfIdOf` de `chat.ts:197`.

Como `members_synced_at` fica 0, a próxima sincronização com `last_active_at` relê os participantes reais (`spacesNeedingMembers`).

## 4. Servidor (`apps/server/src/routes/chat.ts`)

As três rotas entram no mesmo `chatRoutes(ctx)`, que é montado por aluno (`apps/server/src/student-app.ts:35`). Todo estado fica no fechamento desse aluno.

### 4.1 Pessoas emitidas

- `issuedPeople = new Map<string, { displayName: string; expires: number }>()`, com chave `userId` (só dígitos).
- `GET /api/chat/people` registra cada pessoa devolvida, com validade de `PERSON_TTL_MS = 3_600_000`.
- Antes de cada registro, apaga as vencidas. Com `MAX_ISSUED_PEOPLE = 200`, apaga a mais antiga.
- As duas rotas de DM só aceitam um `userId` registrado e ainda válido. Senão respondem 404 `{ error: 'not_found' }`. Um aluno nunca usa uma pessoa que só outro aluno procurou.

### 4.2 `GET /api/chat/people?q=<texto>`

- Query `z.object({ q: z.string() }).strict()`. `q.trim()` com menos de 3 ou mais de 100 caracteres responde 400 `{ error: 'invalid_query' }`.
- Sem `hasFeature('chat')` ou sem `hasFeature('pessoas')`, responde 409 `{ error: 'feature_unavailable' }`.
- `apiClient()` nulo responde 502 `{ error: 'google_unreachable' }`.
- `searchChatPeople(ctx.db, client, q.trim())`, sem `signal`, como o `refreshChatSpace` da rota `refresh=1` de hoje. As rotas de DM também não passam `signal`. Uma falha do Google passa por `unreachable(c, err, 'chat_people_failed')` e responde 502.
- Responde 200 `ChatPerson[]`.
- Em toda resposta das três rotas, `spaceId` é o id sem o prefixo `spaces/` (o mesmo `ChatSpace.id` de hoje), por exemplo `dm-criada-1`.

### 4.3 `POST /api/chat/direct-messages/lookup`

- Corpo `z.object({ userId: z.string().regex(/^\d{1,30}$/) }).strict()`. Inválido responde 400 `{ error: 'invalid_body' }`.
- Sem `hasFeature('chat')`, responde 409 `feature_unavailable`. Pessoa não emitida responde 404 `not_found`.
- Com `findLocalDirectMessage`, responde 200 `{ spaceId }` sem chamar o Google.
- `apiClient()` nulo responde 502.
- `findDirectMessage`:
  - `null` responde 200 `{ spaceId: null }`;
  - com nome, chama `adoptDirectMessage` e depois `refreshChatSpace(ctx.db, client, name, now)`, que traz o histórico. Responde 200 `{ spaceId }`.
- Falha do Google no `findDirectMessage` passa por `unreachable(c, err, 'chat_lookup_failed')`.
- Falha no `refreshChatSpace` só gera o log `chat_refresh_failed` (nome do erro). A resposta continua 200 `{ spaceId }`, e a conversa aberta tenta de novo pelo `refresh=1` a cada 10 s.

### 4.4 `POST /api/chat/direct-messages`

- Corpo `z.object({ userId: z.string().regex(/^\d{1,30}$/), text: z.string().max(4096), clientId: z.string().uuid() }).strict()`, com `text.trim() !== ''`. Inválido responde 400 `invalid_body`.
- Sem `hasFeature('chat')` ou sem `hasFeature('conversas')`, responde 409 `feature_unavailable`. Pessoa não emitida responde 404 `not_found`.
- Com `getChatMessageByClientId(ctx.db, clientId)`, responde 201 `{ spaceId: row.space_name.slice('spaces/'.length), message: toChatMessage(row, sub) }` sem chamar o Google.
- `apiClient()` nulo responde 502.
- Passos, em ordem:
  1. `findLocalDirectMessage`;
  2. sem DM local, `findDirectMessage`;
  3. sem nenhuma, `setupDirectMessage(client, userId, clientId)`;
  4. `adoptDirectMessage(ctx.db, name, { userId, displayName }, now)`, com o `displayName` emitido;
  5. `createChatMessage(client, name, { text, attachment: null }, clientId)`;
  6. `saveSentChatMessage(ctx.db, name, created, clientId)`.
- Responde 201 `DirectMessageSent`.
- Erros:
  - `GoogleApiError` com `code === 'unexpected_status'` e `status` 400, 403 ou 404 no passo 3 responde 422 `{ error: 'dm_refused' }`. O log é `{ event: 'chat_dm_refused', error: err.name, status }`;
  - outra falha do Google nos passos 2 e 3 passa por `unreachable(c, err, 'chat_dm_failed')`;
  - falha no passo 5 passa por `unreachable(c, err, 'chat_send_failed')`. A conversa já adotada fica no banco, e o reenvio com o mesmo `clientId` a acha no passo 1.

## 5. Web

### 5.1 API e queries

`apps/web/src/lib/api.ts`, na seção do Chat:

```ts
export const searchChatPeople = (q: string) => request<ChatPerson[]>('GET', `/api/chat/people?q=${encodeURIComponent(q)}`);
export const lookupDirectMessage = (userId: string) => request<DirectMessageLookup>('POST', '/api/chat/direct-messages/lookup', { userId });
export const sendDirectMessage = (input: { userId: string; text: string; clientId: string }) =>
  request<DirectMessageSent>('POST', '/api/chat/direct-messages', input);
```

`apps/web/src/lib/queries.ts`:

- `queryKeys.chatPeople = (q: string) => ['chat', 'people', q] as const`;
- `useChatPeople(q: string, enabled: boolean)` é `useQuery({ queryKey: queryKeys.chatPeople(q), queryFn: () => searchChatPeople(q), enabled, staleTime: 300_000, retry: false })`.

`GOOGLE_RUN_KEYS` já invalida `['chat']`, e isso inclui as buscas.

### 5.2 Funções puras (`apps/web/src/lib/chat.ts`)

```ts
export const CHAT_SEARCH_DEBOUNCE_MS = 300;
export const CHAT_PEOPLE_MIN_QUERY = 3;
/** Sem acento, minúsculo (pt-BR), espaços colapsados. */
export const normalizeSearch = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ').trim();
/** Conversas cujo nome contém a busca; busca vazia devolve todas, na mesma ordem. */
export function filterChatSpaces(spaces: readonly ChatSpace[], query: string): ChatSpace[];
/** Pessoas sem DM entre as conversas mostradas. */
export function visiblePeople(people: readonly ChatPerson[], shownSpaceIds: ReadonlySet<string>): ChatPerson[];
/** Estado da seção "Pessoas da Unipampa" (§5.4). */
export function peopleSectionState(input: {
  query: string; // busca com trim
  debounced: string; // useDebounced(query, 300)
  peopleAllowed: boolean;
  isPending: boolean;
  isError: boolean;
  visibleCount: number;
}): 'none' | 'scope' | 'hint' | 'loading' | 'error' | 'empty' | 'list';
```

```ts
/** Desfecho de uma falha do envio do rascunho (§5.5), pelo `ApiError.code`. */
export function draftFailure(code: string | null): 'refused' | 'expired' | 'scope' | 'failed';
```

`draftFailure`: `'dm_refused'` dá `refused`, `'not_found'` dá `expired`, `'feature_unavailable'` dá `scope` e qualquer outro código, ou `null`, dá `failed`.

`peopleSectionState`, na ordem:

1. `query === ''` dá `none`;
2. `!peopleAllowed` dá `scope`;
3. `query.length < 3` dá `hint`;
4. `debounced !== query || isPending` dá `loading`;
5. `isError` dá `error`;
6. `visibleCount === 0` dá `empty`;
7. senão, `list`.

### 5.3 `ChatTab.tsx`

- Estado novo:
  - `const [search, setSearch] = useState('')`;
  - `const query = search.trim()`;
  - `const debounced = useDebounced(query, CHAT_SEARCH_DEBOUNCE_MS)`;
  - `const [draftPerson, setDraftPerson] = useState<ChatPerson | null>(null)`;
  - `const pessoa = params.get('pessoa')`.
- `peopleAllowed = status?.grantedFeatures.includes('pessoas') === true`.
- `useChatPeople(debounced, allowed && peopleAllowed && debounced.length >= 3)`.
- `open(id)` passa a apagar também `pessoa`. Um novo `openDraft(person)` apaga `space` e grava `pessoa=<userId>`.
- A `<section data-chat-list>` fica assim:
  1. `<ChatSearchField value={search} onChange={setSearch} />`, sempre;
  2. o bloco de hoje (carregando, erro, "Nenhuma conversa ainda."). Com `spaces.length > 0`, usa `filtered = filterChatSpaces(spaces, query)`:
     - `filtered.length === 0` mostra `<p data-chat-filter-empty className="p-5 text-[14px]" style={{ color: 'var(--text-muted)' }}>Nenhuma conversa com esse nome.</p>`;
     - senão, a `<ul>` com `filtered`. A `className` é a de hoje sem busca e `lg:max-h-[calc(100vh-200px)] lg:overflow-y-auto` com busca;
  3. `<ChatPeople …/>` quando `query !== ''`.
- `shownSpaceIds` é o conjunto dos ids de `filtered`.
- Os hooks novos (`useState` da busca e de `draftPerson`, `useDebounced`, `useChatPeople` e a `useRef` de `pessoa`) ficam junto de `useChatSpaces`, antes do `return` antecipado do aviso de escopo (`ChatTab.tsx:95`), por causa da regra `react-hooks/rules-of-hooks`.
- `pickPerson(person)`:
  - com `person.spaceId`, chama `open(person.spaceId)`;
  - senão, chama `lookupDirectMessage(person.userId)`:
    - com `spaceId`, faz `await queryClient.refetchQueries({ queryKey: queryKeys.chatSpaces })`, `void queryClient.invalidateQueries({ queryKey: ['chat', 'people'] })` (a pessoa agora tem DM e sai da seção) e `open(spaceId)`;
    - com `spaceId: null`, faz `setDraftPerson(person)` e `openDraft(person)`;
    - com `ApiError.code === 'not_found'`, chama `queryClient.invalidateQueries({ queryKey: ['chat', 'people'] })` e mostra `toast('A busca dessa pessoa expirou. Procure de novo.')`;
    - com outro erro, mostra `toast('Não consegui abrir a conversa. Tente de novo em instantes.')`.
  - Um `useRef<boolean>` ignora um segundo clique enquanto a consulta roda.
- `const threadOpen = selected !== null || pessoa !== null` substitui `selected` nos três pontos de hoje: `useMobileViewport(threadOpen)` (`ChatTab.tsx:82`), a `className` da `<section aria-label="Conversa">` (`:138`) e o `style` com `mobileVv` (`:142`). Assim o rascunho abre por cima no celular e acompanha o teclado virtual como a conversa. Com `pessoa`:
  - `draftPerson?.userId === pessoa` renderiza `<ChatDraft key={pessoa} person={draftPerson} canCreate={status?.grantedFeatures.includes('conversas') === true} onBack={…} onSent={…} />`;
  - senão, renderiza o mesmo bloco de hoje de "Conversa não encontrada.", com "Voltar" abaixo de 1024 px.
- `onBack` faz `setDraftPerson(null)` e `open(null)`.
- `onSent({ spaceId, message })` faz, em ordem:
  1. `queryClient.setQueryData(queryKeys.chatMessages(spaceId), [message])`;
  2. `await queryClient.refetchQueries({ queryKey: queryKeys.chatSpaces })` e `void queryClient.invalidateQueries({ queryKey: ['chat', 'people'] })`;
  3. `setDraftPerson(null)`;
  4. `open(spaceId)`, só se `params.get('pessoa')`, lido no momento da resposta por uma `useRef` atualizada a cada render, ainda for o `userId` enviado. Se o aluno saiu do rascunho durante o envio, a conversa só aparece na lista, sem puxar a tela.
- A busca digitada continua no campo depois de abrir uma conversa ou um rascunho.

### 5.4 `apps/web/src/routes/app/ChatSearch.tsx` (novo)

- `ChatSearchField({ value, onChange })` renderiza a marcação de `[data-chat-search-bar]` do design. `onChange` recebe `e.target.value`.
- `PersonAvatar({ person, size }: { person: Pick<ChatPerson, 'displayName' | 'avatar'>; size: 36 | 24 })`:
  - com `avatar`, renderiza `<img data-chat-avatar src alt="" width={size} height={size} className={\`${box} shrink-0 rounded-full object-cover\`} />`;
  - senão, renderiza o `<span data-chat-avatar-initial>` do design, com a inicial calculada como `initialOf` de `ChatTab.tsx`, que passa para `apps/web/src/lib/chat.ts` e é exportada de lá.
- `ChatPeople({ state, people, selectedId, onPick })` renderiza `[data-chat-people]` e, conforme `state`, um destes:

| `state` | Conteúdo |
|---|---|
| `scope` | `<p data-chat-people-status="scope">Reconecte sua conta Google em Configurações para procurar pessoas da Unipampa. <Link to="/app/configuracoes">Reconectar</Link></p>` |
| `hint` | `<p data-chat-people-status="hint">Digite 3 letras ou mais para procurar pessoas da Unipampa.</p>` |
| `loading` | `<p data-chat-people-status="loading">Procurando…</p>` |
| `error` | `<p data-chat-people-status="error">Não consegui procurar agora. Tente de novo em instantes.</p>` |
| `empty` | `<p data-chat-people-status="empty">Ninguém encontrado no diretório da Unipampa.</p>` |
| `list` | `<ul>` com um `<li><button data-chat-person={userId}>` por pessoa, com avatar, `[data-chat-person-name]` e `[data-chat-person-email]`. Com `selectedId === userId`, o botão leva `aria-current="true"` e fundo `var(--surface-2)`; os outros, `transparent`. |

- Ordem e textos exatos estão em §5.2 e no design.
- `ChatTab` passa:
  - `state = peopleSectionState(...)`;
  - `people = visiblePeople(data ?? [], shownSpaceIds)`;
  - `selectedId = pessoa`.

### 5.5 `apps/web/src/routes/app/ChatDraft.tsx` (novo)

`ChatDraft({ person, canCreate, onBack, onSent })` lê `const { data: status } = useGoogleStatus()` para o aviso do rodapé e renderiza `<article data-chat-draft={person.userId}>` com a marcação do design:

- **Cabeçalho:** "Voltar" (`data-chat-back`, só abaixo de 1024 px), `PersonAvatar` de 24, `<h2 data-chat-thread-name>` e `<p data-chat-draft-email>`.
- **Corpo** (`aria-live="polite"`): sem envio pendente, mostra `<p data-chat-draft-empty>Vocês ainda não têm uma conversa no Chat. Ela começa quando você enviar a primeira mensagem.</p>`.
- **Envio pendente:** no máximo um, no estado `pending: { clientId; text; status: 'sending' | 'failed'; refused: boolean; expired: boolean } | null`.
  - O balão é o mesmo de `Thread`.
  - `sending`: o balão e "Enviando…".
  - `failed`: o botão `data-chat-retry` "Não enviada. Tentar de novo", que reenvia com o mesmo `clientId`.
  - `refused`: "O Google não deixou começar uma conversa com essa pessoa." e o botão `data-chat-discard` "Descartar", que zera `pending`.
- **Rodapé com `canCreate`:** o `<form>` do design.
  - `<textarea data-chat-input aria-label="Mensagem" placeholder="Escreva a primeira mensagem" maxLength={4096}>`, com as mesmas classes, `rows={composerRows(draft)}` e o mesmo Enter/Shift+Enter de `Thread`.
  - `<button type="submit" data-chat-send>`, desabilitado com texto vazio ou com `pending` não nulo. Durante o envio, mostra o `Loader2` girando.
  - Sem botões de anexar e de gravar.
- **Rodapé sem `canCreate`:** `<div data-chat-draft-scope role="status">` com `featureScopeWarning(status, 'conversas')`, que é "Reconecte sua conta Google em Configurações para liberar as conversas novas no Chat.", e o link "Reconectar" para `/app/configuracoes`, com as classes do aviso de `ChatTab`.
- **Envio:** `sendDirectMessage({ userId, text, clientId })`. A falha é classificada por `draftFailure(err instanceof ApiError ? err.code : null)`.
  - Sucesso chama `onSent(resultado)`.
  - `ApiError.code === 'dm_refused'` muda para `failed` com `refused: true`.
  - `feature_unavailable` muda para `failed` e chama `queryClient.invalidateQueries({ queryKey: queryKeys.googleStatus })`. Com o status novo, o rodapé vira o aviso.
  - `not_found` (a pessoa emitida expirou em 1 h ou o servidor reiniciou) muda para `failed` com `expired: true` e chama `queryClient.invalidateQueries({ queryKey: ['chat', 'people'] })`. O balão mostra `<span data-chat-draft-expired>A busca dessa pessoa expirou. Procure de novo.</span>` e o botão `data-chat-discard` "Descartar", com as classes da recusa.
  - Qualquer outro erro muda para `failed`. Nada é reenviado sozinho.

## 6. Fonte visual (`docs/designs/inbox/chat-busca.html`)

- **Aprovação:** é a fonte aprovada de marcação e medidas. O SHA-256 aprovado, calculado sem CR, está em `tasks.md` 0.2.
- **O que é novo:** tudo com `data-chat-new`, ou seja, o campo, o filtro vazio, a seção de pessoas e o rascunho. O resto é a tela atual da `dev` a92dc01.
- **Estados pelo hash:**
  - busca: `#lista`, `#busca` ("col"), `#busca-curta` ("co"), `#busca-vazia` ("zzz") e `#busca-sem-permissao`;
  - rascunho: `#rascunho`, `#rascunho-enviando`, `#rascunho-falhou`, `#rascunho-recusado`, `#rascunho-expirou` e `#rascunho-sem-permissao`;
  - `#base`: só a tela de hoje.
- **Adaptações permitidas no porte, e só estas:**
  - **A1:** `data-chat-new`, `data-design-slot` e `data-design-noop` não vão para o app.
  - **A2:** os `href="#"` de "Reconectar" viram `<Link to="/app/configuracoes">`.
  - **A3:** os atributos booleanos `data-*="true"` são escritos como props booleanas do React.
  - **A4:** o `<input data-chat-search>` é controlado (`value`/`onChange`), sem o `value=""` literal.
  - **A5:** `disabled` do botão Enviar segue §5.5.
  - **A6:** os ícones são os componentes `lucide-react` de mesmo nome (`Search`, `ArrowLeft`, `Send`, `Loader2`, `AlertTriangle`).
- Nada de trocar cor, espaçamento ou contraste.

## 7. Mock (`packages/mock-unipampa`)

### 7.1 Diretório (`src/google-data.ts`)

- `DirectoryPerson` ganha `resourceName: string`.
- `DIRECTORY` vira uma lista. As duas pessoas de `add-class-schedule` mantêm nome e e-mail:

| resourceName | Nome | E-mail |
|---|---|---|
| `people/200000000000000000011` | Docente Fictícia Dois | docente.ficticia.dois@unipampa.edu.br |
| `people/200000000000000000012` | Docente Fictício Três | docente.ficticio.tres@unipampa.edu.br |
| `people/200000000000000000013` | Docente Fictício Três Filho | docente.ficticio.tres.filho@unipampa.edu.br |
| `people/100000000000000000001` | Aluno Teste | aluno.teste@unipampa.edu.br |
| `people/200000000000000000001` | Colega Fictício | colega.ficticio@unipampa.edu.br |
| `people/200000000000000000002` | Colega Dois | colega.dois@unipampa.edu.br |
| `people/200000000000000000006` | Colega Novo Exemplo | colega.novo@unipampa.edu.br |
| `people/200000000000000000007` | Colega Com Conversa | colega.conversa@unipampa.edu.br |
| `people/200000000000000000008` | Colega Externo | colega.externo@exemplo.org |

- `directoryResource(query)` casa por prefixo, como o Google. Cada palavra de `directoryKey(query)`, separada por `[^A-Z0-9]+`, precisa ser começo de uma palavra do nome ou da parte local do e-mail, sob a mesma `directoryKey`. A ordem é a da tabela, e consulta sem palavras não devolve ninguém.
- As consultas de `add-class-schedule` não mudam de resultado. "DOCENTE FICTÍCIA DOIS" dá 1 pessoa, "DOCENTE FICTÍCIO TRÊS" dá 2, e um nome desconhecido dá `{}`.
- `CONVERSAS_SCOPES = ['https://www.googleapis.com/auth/chat.spaces.create'] as const`.

### 7.2 Chat (`src/chat-data.ts` e `src/server.ts`)

- `MockSpace` ganha `members?: MockMember[]` e `createdAtMs?: number`.
  - `spaceMembers(s)` devolve `s.members` quando existe.
  - `spaceResource` usa `createdAtMs` como `lastActiveTime` de espaço sem mensagem.
- `REMOTE_DM_SPACE = 'spaces/dm-remota'` tem como membros o aluno e Colega Com Conversa (`users/200000000000000000007`). A única mensagem é "Oi, achei você pelo diretório.", do colega, com `createdAtMs = state.google.remoteDmAt`.
- `currentSpaces(state)` monta, logo depois de `baseSpaces()` e antes do laço de `chatCreated` e do filtro `chatHidden`:
  - o espaço `REMOTE_DM_SPACE`, criado por uma função `remoteDmSpace(state)` que devolve um objeto novo a cada chamada, quando `state.google.remoteDmAt !== null`;
  - uma cópia de cada espaço de `state.google.chatSetupSpaces`, como `{ ...s, members: [...s.members!], messages: [...s.messages] }`.
  - Nada disso é constante de módulo mutável. As mensagens enviadas continuam só em `chatCreated`, e o laço de hoje as acrescenta à cópia.
- `app.get('/google/chat/v1/*')`, registrado antes das rotas `spaces/:id`, trata só `c.req.path === '/google/chat/v1/spaces:findDirectMessage'`. Nos outros caminhos, chama `next()`.
  - com `state.google.chatFindDown`, responde 500 (§7.3);
  - `name` fora de `^users/\d+$` responde 400 `INVALID_ARGUMENT`.
  - Com uma DM de `currentSpaces` cujos membros incluem `name`, devolve `spaceResource` dela.
  - Senão, responde 404 `NOT_FOUND`.
- `app.post('/google/chat/v1/*')` trata só `/google/chat/v1/spaces:setup`, e faz:
  1. incrementa `counters.chatSetupCalls`;
  2. com `state.google.chatSetupReject`, responde 403 `{ error: { code: 403, message: 'The caller does not have permission', status: 'PERMISSION_DENIED' } }`, sem `details`;
  3. corpo fora de `{ space: { spaceType: 'DIRECT_MESSAGE' }, memberships: [ { member: { name: /^users\/\d+$/, type: 'HUMAN' } } ] }`, com exatamente 1 membership, responde 400 `INVALID_ARGUMENT`;
  4. com DM existente com o membro, devolve ela;
  5. com `requestId` já visto em `state.google.chatSetupRequests`, devolve o mesmo espaço;
  6. pessoa fora do diretório responde 404 `NOT_FOUND`;
  7. senão, cria `spaces/dm-criada-<n>` (n a partir de 1), com `spaceType: 'DIRECT_MESSAGE'`, `displayName: ''`, `members` = aluno e a pessoa (nome do diretório), `messages: []` e `createdAtMs = state.clockNow ?? Date.now()`. Guarda em `state.google.chatSetupSpaces` e devolve o `spaceResource`.
- `GET /__state` passa a expor `counters.chatSetupCalls`.

### 7.3 Cenários (`src/scenarios.ts`)

- `google-remote-dm`: `state.google.remoteDmAt = state.clockNow ?? Date.now()`.
- `google-chat-setup-reject`: `state.google.chatSetupReject = true`.
- `google-chat-find-down`: `state.google.chatFindDown = true`. O `spaces:findDirectMessage` responde 500 `{ error: { code: 500, message: 'Internal error', status: 'INTERNAL' } }`.
- `google-no-conversas-scope`: `state.google.noConversasScopeNext = true`. Na próxima troca de código, o token sai sem `CONVERSAS_SCOPES`, como `noPeopleScopeNext`.
- O reset zera `remoteDmAt`, `chatSetupReject`, `chatFindDown`, `noConversasScopeNext`, `chatSetupSpaces`, `chatSetupRequests` e `counters.chatSetupCalls`.

## 8. Testes

### 8.1 Unitários e integração (Vitest)

- `packages/core/src/google/oauth.test.ts`: `GOOGLE_FEATURES.conversas`; `requestedScopes()` terminando em `chat.spaces.create`; `grantedFeatures` sem `chat.spaces.create` não inclui `conversas`; as listas existentes ganham o escopo novo.
- `packages/core/src/google/chat-directory.test.ts` (novo, com o `GoogleClient` contra o mock como em `people.test.ts`):
  - "col" devolve 001, 002, 006 e 007, nessa ordem (a do diretório do mock). Com as DMs `dm-colega` e `dm-antiga` no banco, 001 e 002 vêm com `spaceId`. Nunca devolve 008 (domínio).
  - "aluno" devolve `[]`: o diretório do mock só traz o próprio aluno (`100000000000000000001`), que é pulado. O teste grava `setMeta(db, 'google_sub', MOCK_ACCOUNT.sub)` antes.
  - `avatar` só vem com `photo_status = 'photo'`.
  - `people` que não é array lança `GoogleParseError`.
  - 400 do Google devolve `[]`.
  - Com 9 aceitos, só volta 8.
  - Os casos "9 aceitos", "`people` que não é array", "400 do Google devolve `[]`" e "`findDirectMessage` com `spaceType` errado" usam um `HttpClient` de teste que devolve a resposta HTTP montada à mão, porque o mock não produz essas respostas. Os outros casos usam o mock.
  - `findDirectMessage`: DM existente, 404 dá `null` e `spaceType` errado lança.
  - `setupDirectMessage`: o corpo exato, o mesmo `requestId` dá o mesmo espaço e o 403 do cenário sobe como `GoogleApiError('unexpected_status', 403)`.
  - `adoptDirectMessage`: insere sem apagar outras conversas, grava o participante, o nome vira "Colega Novo Exemplo", e chamar de novo não duplica nem troca o participante.
- `packages/core/src/db/repositories/chat-people.test.ts`: `findLocalDirectMessage` acha a DM com 1 outro participante e ignora grupo, DM com 2 outros e o próprio aluno. `cachedPhotos` com lista vazia não consulta.
- `packages/core/src/db/repositories/chat-spaces.test.ts` (novo): `insertChatSpace` cria a linha com `api_display_name = ''` e cursores nulos, e não altera uma linha que já existe.
- `apps/server/src/routes/chat-people-routes.test.ts` (novo, montado como `chat-routes.test.ts`):
  - 400 com `q` de 2 e de 101 caracteres.
  - 409 com o cenário `google-no-people-scope`.
  - 200 com a lista.
  - `lookup`: 404 com `userId` não emitido; local sem Google, com o `__state.googleRequests` sem `findDirectMessage`; remoto com `google-remote-dm`, quando a conversa entra no banco com a mensagem do colega; `null` sem DM.
  - `direct-messages`:
    - 409 com `google-no-conversas-scope`;
    - 201 com `chatSetupCalls` 1 e `chatCreateCalls` 1;
    - reenvio com o mesmo `clientId` dá 201 igual, sem chamada nova;
    - 422 `dm_refused` com `google-chat-setup-reject`;
    - texto só com espaços dá 400.
  - Pessoa expirada: com `vi.useFakeTimers({ toFake: ['Date'] })`, avançar o relógio 3_600_001 ms depois do `GET /api/chat/people`. As duas rotas de DM respondem 404 `not_found`.
  - Google fora: com `google-people-disabled`, `GET /api/chat/people` responde 502 `google_unreachable`. Com `google-chat-find-down`, `lookup` responde 502 `google_unreachable`.
  - Isolamento: um segundo aluno (`t.addStudent(TEST_STUDENT_2.username)`, conectado ao Google como em `connect()`) recebe 404 nas duas rotas de DM com um `userId` emitido só para o primeiro.
  - Nenhum log contém "Colega" ou "@unipampa".
- `packages/mock-unipampa/src/google-mock.test.ts`: busca por prefixo ("col", "colega novo", "COLEGA.NOVO"); os casos do diretório de `add-class-schedule` sem mudança de asserção; `findDirectMessage` (200, 404, 400 e 500 com `google-chat-find-down`); `spaces:setup` (cria, idempotente por `requestId`, DM existente, 400 com 2 memberships e 403 no cenário).
- `apps/web/src/lib/chat.test.ts`:
  - `normalizeSearch`;
  - `filterChatSpaces` ("dois" dá dm-antiga, "FICTICIO" dá dm-colega, busca vazia mantém a ordem);
  - `visiblePeople`;
  - `peopleSectionState`, um caso por saída, inclusive `scope` com 1 letra;
  - `draftFailure`, um caso por código, mais `null`;
  - `initialOf`.
- `apps/web/src/lib/google.test.ts`: `missingFeaturesText(['conversas'])`, `featureScopeWarning(…, 'conversas')` e `apiDisabledText('api_disabled:conversas')`.
- `apps/server/src/routes/google-routes.test.ts:129` e `:137`: a lista de escopos e `implementedFeatures`/`grantedFeatures` com `conversas`.

### 8.2 E2E (`apps/web/e2e/chat-search.spec.ts`, novo)

Todos com `connectGoogle()`. Exceto onde dito, a viewport é 1440×900.

1. **Filtro.**
   - "dois" deixa só `dm-antiga`, e "ficticio" deixa só `dm-colega`.
   - "zzz" mostra `[data-chat-filter-empty]` "Nenhuma conversa com esse nome." e `[data-chat-people-status="empty"]`.
   - Apagar o campo volta às 4 conversas na ordem de hoje.
   - axe.
2. **Pessoas.**
   - "co" mostra o `hint`.
   - "col" mostra os `data-chat-person` `['200000000000000000006', '200000000000000000007']`, com nomes e e-mails.
   - `__state.googleRequests.filter((r) => r.startsWith('/google/people/v1/people:searchDirectoryPeople?query=col&'))` tem tamanho 1, e o filtro com `query=co&` tem tamanho 0. O sync do bloco `pessoas` também consulta o diretório, pelos docentes, e essas consultas não entram na conta.
   - axe e `snap('chat-busca')` nos temas claro e escuro.
3. **DM remota.**
   - Com `mockScenario('google-remote-dm')` depois do connect, "col" e o clique em 007 levam a `?space=dm-remota`.
   - A conversa mostra "Oi, achei você pelo diretório.", e a lista ganha "Colega Com Conversa".
   - Com "col" ainda no campo, `[data-chat-person="200000000000000000007"]` some da seção.
4. **Rascunho e envio.**
   - "col" e o clique em 006 levam a `?pessoa=200000000000000000006`, com `[data-chat-draft]`, o e-mail, o texto vazio e sem `[data-chat-attach]` nem `[data-chat-record]`.
   - Com o rascunho aberto e antes do envio, `chatSetupCalls` e `chatCreateCalls` são 0.
   - Com texto e Enter, a URL vai para `?space=dm-criada-1`, o balão próprio aparece em `[data-chat-thread="dm-criada-1"]` e a lista ganha "Colega Novo Exemplo".
   - `chatSetupCalls` e `chatCreateCalls` são 1.
   - Com "col" ainda no campo, `[data-chat-person="200000000000000000006"]` some da seção.
   - `snap('chat-rascunho')`.
5. **Recusa.** Com `google-chat-setup-reject`, o envio mostra "O Google não deixou começar uma conversa com essa pessoa.", e "Descartar" volta ao texto vazio.
6. **Sem `conversas`.**
   - Com `mockScenario('google-no-conversas-scope')` antes do connect, o rascunho de 006 mostra `[data-chat-draft-scope]` com o texto de §5.5.
   - Clicar em 007 com `google-remote-dm` ainda abre a DM.
   - `/app/configuracoes` mostra "Há funcionalidades novas. Reconecte para liberar: Conversas novas no Chat.".
7. **Sem `pessoas`.** Com `google-no-people-scope`, "col" filtra as conversas e mostra `[data-chat-people-status="scope"]`. `__state.googleRequests` não tem nenhum `searchDirectoryPeople`, porque sem `pessoas` nem o sync consulta o diretório.
8. **Falhas.**
   - Com `google-chat-find-down`, "col" e o clique em 006 mostram o toast "Não consegui abrir a conversa. Tente de novo em instantes.", e a URL não muda.
   - Com `google-people-disabled`, "col" mostra `[data-chat-people-status="error"]` "Não consegui procurar agora. Tente de novo em instantes.".
9. **Celular (390×844).**
   - "col" e o clique em 006 abrem o rascunho por cima, com "Voltar".
   - "Voltar" volta à lista com "col" ainda no campo.
   - axe.

Mudanças em E2E existentes:

- `apps/web/e2e/mail.spec.ts:345` passa a esperar "Há funcionalidades novas. Reconecte para liberar: E-mail, Chat, Nomes e fotos no Chat, Conversas novas no Chat.";
- `apps/web/e2e/google-account.spec.ts:163` passa a esperar `['agenda', 'email', 'chat', 'conversas']`. O cenário `google-no-people-scope` tira só os escopos de `pessoas`, então `chat.spaces.create` continua concedido. As linhas 164-167 não mudam.
- `apps/web/e2e/google-account.spec.ts`, no teste da linha 63, ganha `expect(await count('[data-google-feature="conversas"]')).toBe(1)`.

## 9. Documentação (`docs/arquitetura.md`)

- §4.5: `oauth.ts` lista também `conversas`. Uma linha nova para `chat-directory.ts`: busca de pessoas, `findDirectMessage`, `spaces:setup` e adoção da DM.
- §5.2, linha da tabela de `chat.ts`: acrescentar "`/chat/people`, `/chat/direct-messages/lookup` e `/chat/direct-messages` (pessoas emitidas por aluno, 1 h)".
- §5.6: "Conversas novas: `chat.spaces.create`, só para criar DM no primeiro envio."

## 10. Falhas e idempotência

- **Reenvio:** o envio repetido com o mesmo `clientId` é idempotente em três pontos:
  - `getChatMessageByClientId` no banco;
  - `requestId` no `spaces:setup`, que o Google devolve igual;
  - `requestId` no `messages.create`.
- **Falha depois do `setup`:** a DM já foi adotada no banco. O reenvio a acha localmente, e a lista mostra a conversa vazia até a mensagem sair.
- **Conversa criada no Google entre a busca e o envio:** é tratada por `findDirectMessage` e, em último caso, pelo próprio `spaces:setup`, que devolve a DM existente.
- **Sincronização:** a próxima sincronização relista as conversas. A DM nova aparece no `spaces.list` do Google, e o `upsertChatSpaces` de hoje mantém a linha. Se o Google ainda não a listar, ela some até a sincronização seguinte. Isso é aceito: o histórico volta pela primeira busca de mensagens.
- **Busca:** uma busca que falha mostra o erro da seção. Nada é guardado, e a próxima tecla tenta de novo.

## 11. Segurança, privacidade e isolamento

- **Isolamento:** tudo roda no app do aluno, com o token Google dele, o banco dele e o `issuedPeople` dele (§4.1). O teste de §8.1 cobre o caso de outro aluno.
- **Escritas:** o app só escreve no Google com ação explícita do aluno, o envio. Busca e abertura são leituras.
- **Logs:** nome, e-mail, consulta e texto nunca vão para log. O log leva só evento, nome do erro e status.
- **Banco:** nada novo é guardado além da conversa e do participante, como a sincronização já faz. Os resultados da busca não são gravados.
- **Validação:** `userId` só com dígitos e só se emitido. A consulta é limitada a 3–100 caracteres. O corpo fica no limite de 256 KiB de hoje, e o limite por aluno de hoje continua valendo.
- **Testes:** os testes automáticos nunca chamam o Google real. `GOOGLE_BASE_URL` do E2E já é obrigado a ser o mock (`assertMockGoogle`).

## 12. Rollout e rollback

- **Deploy:** normal, sem migração.
- **Depois do deploy:** quem já conectou o Google vê o aviso de reconexão em Configurações. Só o rascunho fica bloqueado até reconectar.
- **Rollback:** reverter o commit. Um token com `chat.spaces.create` continua válido para o código antigo, porque `grantedFeatures` ignora escopo a mais.
- **Verificação em produção:** feita pelo operador, com a própria conta (tasks 6.1).

## 13. Alternativas descartadas

- **`chat.spaces.create` no bloco `chat`:** todo aluno conectado perderia a aba Chat até reconectar.
- **Sem escopo novo**, só abrindo DMs existentes: não cumpre a parte 2 do pedido.
- **`spaces.setup` no clique:** cria uma DM vazia no Google quando o aluno desiste.
- **Botão "Nova conversa" com diálogo próprio:** duplica o campo de busca.
- **Baixar a foto de cada resultado:** até 8 downloads por busca, para um ganho só visual.
- **Filtrar as conversas no servidor:** a lista inteira já está no navegador.

## 14. Pontos que só a produção confirma

- **Alunos no diretório:** ainda não se sabe se `DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE` traz alunos, além de docentes e servidores. Depende do compartilhamento de diretório que a STIC configurou. Se não trouxer, a busca acha só servidores, e o resto do comportamento não muda. A task 6.1 confere com a conta do operador.
- **Domínio do e-mail dos alunos:** o filtro aceita só `@unipampa.edu.br`, como o e-mail dos docentes (`people.ts:170`). Se algum aluno usar subdomínio, ele fica de fora. A task 6.1 anota o domínio dos resultados, sem nomes.
- **ID do diretório no Chat:** a doc oficial afirma que o `{id}` de `people/{id}` é o mesmo de `users/{id}` (https://developers.google.com/workspace/chat/identify-reference-users), mas isso nunca foi exercitado com a conta real. A task 6.1 confere.
