# Design: add-chat-read-sync

## 1. Contexto e decisões do operador

O Faculdoug guarda "vista" por conversa em `chat_spaces.seen_at` e não sabe nada do estado de leitura do Google Chat. O operador fechou as decisões abaixo em 2026-12-17.

- **D1 Bloco OAuth novo:** `chat.users.readstate` entra num bloco novo, `leitura`. Quem não reconectar segue igual a hoje e vê o aviso de reconexão que já existe.
- **D2 Abrir escreve no Google:** o `POST /api/chat/spaces/:id/seen` grava o `seen_at` local, responde 204 como hoje e dispara 1 `updateSpaceReadState` sem esperar por ele. A falha do Google só vai para o log, e o app não agenda nova tentativa (as repetições internas do `GoogleClient`, refresh em 401 e backoff em 429, continuam valendo).
- **D3 Sincronizar lê do Google:** 1 `getSpaceReadState` por espaço em que o ciclo trouxe mensagem nova de outra pessoa. O `seen_at` local fica com o maior entre ele e o `lastReadTime`. Mensagem já lida no Google não vira contador, notificação nem push.
- **D4 Chave:** "Marcar como lida no Google ao abrir a conversa", na seção Conta Google de Configurações, visível só com `leitura` concedido. Começa ligada. Desligada, o `/seen` não escreve no Google; a leitura na sincronização continua.
- **D5 Leve:** no máximo 1 GET por espaço com atividade por ciclo e 1 PATCH por `/seen`, e nenhum PATCH quando o `lastReadTime` não avançou (§4.3).
- **D6 Sem "visualizado pelo outro":** a API só dá o estado do próprio usuário (`users/me`).
- **D7 Limitação aceita:** o GET só roda no ciclo em que a mensagem chega. Se o aluno ler no Google Chat oficial depois desse ciclo, o contador do Faculdoug fica até ele abrir a conversa no app, porque os ciclos seguintes não têm atividade naquele espaço. A notificação daquela mensagem já terá saído. Cobrir isso exigiria GET também nos espaços com não vistas, fora da regra de D5.

## 2. Escopo OAuth

- `packages/core/src/google/oauth.ts`, `GOOGLE_FEATURES`, depois de `conversas`:
  ```ts
  leitura: ['https://www.googleapis.com/auth/chat.users.readstate'], // add-chat-read-sync
  ```
- `IMPLEMENTED_FEATURES = ['agenda', 'email', 'chat', 'pessoas', 'conversas', 'leitura']`. `requestedScopes()` passa a terminar em `…/chat.users.readstate`.
- `packages/core/src/google/sync.ts`: `leitura` não tem runner e não entra em `ORDER`. O runner `chat` passa `{ readState: opts.features.includes('leitura') }` para `syncChat` (§4.4).
- `apps/web/src/lib/google.ts`:
  - `FEATURE_LABEL.leitura = 'Leitura sincronizada no Chat'`;
  - `API_NAME.leitura = 'Google Chat'`;
  - `FEATURE_ARTICLE.leitura = 'a leitura sincronizada do Chat'`;
  - a regex de `apiDisabledText` passa a ser `/^api_disabled:(agenda|email|chat|pessoas|conversas|leitura)$/`.
- Quem conectou antes tem token sem o escopo. `leitura` cai em `missingFeatures`, e Configurações mostra "Há funcionalidades novas. Reconecte para liberar: Leitura sincronizada no Chat." pelo `missingFeaturesText` de hoje.

## 3. Banco (M16)

`packages/core/src/db/migrations.ts` ganha, depois da M15:

```sql
-- M16 (change add-chat-read-sync, design §3)
ALTER TABLE chat_spaces ADD COLUMN google_read_at INTEGER;
```

- `google_read_at`: segundos Unix do `lastReadTime` mais novo que o app sabe estar no Google, seja porque o PATCH dele deu certo, seja porque o GET o leu. `NULL` = desconhecido.
- `ChatSpaceRow` ganha `google_read_at: number | null`. `upsertChatSpaces` e `insertChatSpace` não mexem na coluna.

## 4. Core

### 4.1 Cliente HTTP

- `packages/core/src/http/types.ts`: `HttpRequest.method` passa a aceitar `'PATCH'`. `fetch-client.ts` já manda corpo em todo método diferente de `GET`, e não muda.
- `packages/core/src/google/client.ts`: o tipo do `method` do `send` privado (`client.ts:247`, hoje `'GET' | 'POST' | 'PUT'`) passa a aceitar `'PATCH'`, e entra `patchJson<T>(service, url, body, signal)`, igual ao `postJson` com `method: 'PATCH'`. O resto do `send` (refresh em 401, backoff em 429, retry só de `GET` no `fetch-client`) não muda.

### 4.2 `packages/core/src/google/chat-read-state.ts` (novo)

Cabeçalho: estado de leitura do próprio usuário no Google Chat (change add-chat-read-sync). Nunca loga nome de espaço nem horário.

- URL: `${client.endpoints.chat}/users/me/${spaceName}/spaceReadState`, com `spaceName = 'spaces/<id>'`.
- `fetchSpaceReadTime(client, spaceName, signal): Promise<number | null>`
  - `client.getJson('chat', url, signal)`;
  - `lastReadTime` ausente ou vazio: `null`;
  - `lastReadTime` que `Date.parse` não entende: `GoogleParseError('chat')`;
  - senão `Math.floor(Date.parse(lastReadTime) / 1000)`.
- `applySpaceReadTime(db, spaceName, readAt): Promise<void>`, na transação ou no `db` do chamador, com duas instruções:
  ```sql
  UPDATE chat_spaces SET seen_at = ? WHERE name = ? AND ? > COALESCE(seen_at, first_synced_at);
  UPDATE chat_spaces SET google_read_at = ? WHERE name = ? AND (google_read_at IS NULL OR google_read_at < ?);
  ```
  O `seen_at` só sobe e nunca fica abaixo de `first_synced_at`. Sem esse cuidado, um `lastReadTime` antigo numa conversa sem `seen_at` faria mensagens anteriores à primeira sincronização contarem como não vistas (a contagem usa `COALESCE(seen_at, first_synced_at)`, `chat.ts:306`).
- `pushSpaceReadState(db, client, spaceName, signal): Promise<'sent' | 'skipped'>`
  1. `newest = SELECT MAX(create_time) FROM chat_messages WHERE space_name = ?`. Sem mensagem: `'skipped'`.
  2. `target = newest + 1`. O `create_time` é guardado em segundos truncados, e o `createTime` real da mensagem fica antes de `newest + 1`. O Google ajusta um `lastReadTime` posterior para o `createTime` da última mensagem (doc oficial), então o `+ 1` marca tudo como lido sem ir além disso.
  3. `google_read_at !== null && google_read_at >= target`: `'skipped'` (debounce de D5).
  4. `client.patchJson('chat', `${url}?updateMask=lastReadTime`, { lastReadTime: new Date(target * 1000).toISOString() }, signal)`.
  5. `UPDATE chat_spaces SET google_read_at = ? WHERE name = ? AND (google_read_at IS NULL OR google_read_at < ?)` com `target`, e `'sent'`.
  - Erro de rede ou do Google sobe sem tocar em `google_read_at`. Quem chama decide o que fazer (§5.1).
- Preferência da chave (D4), na tabela `meta`, chave `chat_mark_read_google`:
  - `getChatMarkRead(db): Promise<boolean>`: `true` salvo quando o valor é `'0'`;
  - `setChatMarkRead(db, enabled)`: grava `'1'` ou `'0'`.
- Exportar as cinco funções em `packages/core/src/index.ts`.

### 4.3 Regra de "não repetir"

O PATCH só sai quando `newest + 1 > google_read_at`. Abrir a mesma conversa de novo sem mensagem nova não chama o Google. Depois de um GET, `google_read_at` é o `lastReadTime` truncado, que é igual a `newest` quando o Google já está em dia. Então o primeiro `/seen` depois disso pode mandar 1 PATCH (para `newest + 1`). Isso é intencional: cobre a mensagem que chegou no mesmo segundo da última lida.

Borda aceita: depois de um PATCH, uma mensagem nova com o mesmo segundo truncado da `newest` anterior dá o mesmo `target` e não gera PATCH. Ela fica não lida no Google até chegar outra mensagem. O caso exige duas mensagens no mesmo segundo com o aluno abrindo a conversa entre elas.

Duas chamadas de `/seen` seguidas na mesma conversa, com a primeira ainda em voo, não mandam dois PATCH: a rota guarda os espaços com PATCH em andamento (§5.1).

### 4.4 Sincronização (`packages/core/src/google/chat.ts`)

- Assinatura: `syncChat(db, client, now, signal?, opts: { readState?: boolean } = {})`.
- No laço de `syncChat`, troca a linha `if (!r || r.first || r.fresh.length === 0 || r.type === 'SPACE') continue;` por:
  ```ts
  if (!r) continue;
  let readAt: number | null = null;
  if (opts.readState && !r.first && r.fresh.length > 0) readAt = await readSpaceState(db, client, s.name, signal);
  const unread = readAt === null ? r.fresh : r.fresh.filter((m) => m.create_time > readAt);
  if (r.first || unread.length === 0 || r.type === 'SPACE') continue;
  ```
  e daí em diante usa `unread` no lugar de `r.fresh` (no `last` e nos dois `count`).
- `readSpaceState` (privada, no mesmo arquivo ou em `chat-read-state.ts`):
  ```ts
  try {
    const readAt = await fetchSpaceReadTime(client, spaceName, signal);
    if (readAt !== null) await applySpaceReadTime(db, spaceName, readAt);
    return readAt;
  } catch (err) {
    if (err instanceof SyncAborted || err instanceof GoogleAuthError || signal?.aborted) throw err;
    return null; // best effort (D2): o Chat sincroniza como hoje
  }
  ```
  `GoogleAuthError` sobe para a sincronização tratar como hoje (reconexão). Qualquer outro erro (`GoogleApiError`, inclusive `scope_missing` e `rate_limited`, `GoogleParseError`, erro de transporte) é engolido.
- Só os espaços que já passam pelo filtro de hoje (`chat.ts:253-256`) chegam a `fetchSpace`. Desses, só fazem o GET os que não estão na primeira busca e trouxeram pelo menos uma mensagem nova de outra pessoa (`r.fresh.length > 0`). Na primeira busca, a contagem já começa em zero (`first_synced_at`), e o GET seria gasto à toa na conexão. Espaço do tipo `SPACE` entra, porque a contagem de não vistas vale para ele também.
- Mensagem no mesmo segundo de `readAt`: o `create_time` truncado fica igual a `readAt` e conta como lida, igual à contagem de não vistas. É o mesmo arredondamento de hoje.
- O planner de push (`planner.ts:536`) já descarta eventos com `seen_at >= lastCreateTime`. Com o `seen_at` atualizado, um evento gravado num ciclo anterior também não vira push.

## 5. Servidor

### 5.1 `POST /api/chat/spaces/:id/seen` (`apps/server/src/routes/chat.ts`)

```ts
// no corpo de chatRoutes(ctx), antes do `return new Hono()`:
const readStateInFlight = new Set<string>();

.post('/api/chat/spaces/:id/seen', async (c) => {
  const space = await spaceOf(c);
  if (!space) return c.body(null, 204);
  await markChatSpaceSeen(ctx.db, space.name, Math.floor(Date.now() / 1000));
  const client = ctx.google.apiClient();
  if (client && ctx.google.hasFeature('leitura') && !readStateInFlight.has(space.name) && (await getChatMarkRead(ctx.db))) {
    readStateInFlight.add(space.name);
    void pushSpaceReadState(ctx.db, client, space.name)
      .catch((err: unknown) => {
        ctx.logger.warn({ event: 'chat_read_state_failed', error: err instanceof Error ? err.name : 'unknown', status: err instanceof GoogleApiError ? err.status : undefined }, 'o Google Chat recusou o estado de leitura');
      })
      .finally(() => readStateInFlight.delete(space.name));
  }
  return c.body(null, 204);
})
```

- A resposta não espera o Google. O `GoogleClient` não repassa o `signal` ao HTTP (`client.ts:253-264`), tem timeout de 30 s (`client.ts:29`) e backoff em 429, então esperar atrasaria o 204 por segundos.
- `chatRoutes(ctx)` é montado uma vez por aluno (`createStudentApp(ctx)`, `apps/server/src/students.ts:55` e `student-app.ts:38`). O conjunto `readStateInFlight` fica no fechamento da função e nunca mistura alunos.
- Os testes de rota esperam o PATCH chegar ao mock com polling curto em `/__state` (até 2 s), e não pela resposta do `/seen`.
- O log não leva espaço, horário nem texto.
- A ação "Marcar como lida" do push (`messages.ts:298`) usa este mesmo `/seen` e passa a marcar como lida no Google também, com a chave ligada.

### 5.2 Chave

- `GoogleStatus` (`packages/core/src/api-types.ts`) ganha `chatMarkRead: boolean`. `GoogleAccount.status()` (`apps/server/src/google/account.ts`) lê `getChatMarkRead(this.host.db)`.
- `apps/server/src/routes/google.ts`: `PUT /api/google/chat-mark-read`, com o middleware `smallBody()` (`routes/small-body.ts`, como em `routes/push.ts:46`) e o corpo `z.object({ enabled: z.boolean() }).strict()` lido com `safeParse` como em `routes/push.ts:57-58`.
  - Corpo inválido: 400 `{ error: 'invalid_body' }`;
  - válido: `setChatMarkRead` e 204.
- Desconectar o Google não apaga a preferência.

## 6. Web

- `apps/web/src/lib/api.ts`: `setChatMarkRead = (enabled: boolean) => request<void>('PUT', '/api/google/chat-mark-read', { enabled })`.
- `apps/web/src/components/app/settings/GoogleSection.tsx`, dentro de `[data-google-state="connected"]`, logo depois do cartão "Conectado como" e antes do aviso de token revogado, só quando `s.grantedFeatures.includes('leitura')`:
  ```tsx
  <div data-google-chat-mark-read className="flex items-start justify-between gap-4 rounded-[12px] p-3.5" style={{ backgroundColor: 'var(--surface-2)' }}>
    <div className="min-w-0">
      <p className="text-[14px] font-semibold">Marcar como lida no Google ao abrir a conversa</p>
      <p className="mt-0.5 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>A outra pessoa pode ver no Google Chat que você visualizou a conversa.</p>
    </div>
    <Switch checked={s.chatMarkRead} onCheckedChange={…} disabled={busy} aria-label="Marcar como lida no Google ao abrir a conversa" data-google-chat-mark-read-switch />
  </div>
  ```
  - importar `Switch` de `@/components/ui/switch`, o mesmo de `PushPage.tsx`;
  - a troca chama `setChatMarkRead` pelo `run(...)` da seção, com a mensagem de erro "Não consegui salvar. Tente de novo.", e invalida o status do Google com o helper `refresh` que a seção já tem;
  - sem `leitura` concedido, a linha não aparece. O aviso de funcionalidade faltando cobre esse caso.
- Nada muda no `ChatTab.tsx`: ele já chama o `/seen` ao abrir e a cada mensagem nova de outra pessoa.

## 7. Mock (`packages/mock-unipampa`)

- `google-data.ts`: `LEITURA_SCOPES = ['https://www.googleapis.com/auth/chat.users.readstate'] as const`, junto de `CONVERSAS_SCOPES`.
- Estado do Google:
  - `readStates: Map<string, number>` (nome do espaço para ms);
  - `readStateUpdates: { space: string; lastReadTime: string }[]`;
  - `readStateDown: boolean`;
  - `noLeituraScopeNext: boolean`.
  - Tudo volta ao inicial no `/__reset`.
- Rotas, registradas antes das rotas genéricas de `/google/chat/v1/*` e contadas em `state.google.requests` como as outras:
  - as duas rotas conferem nesta ordem: validação (só o PATCH), espaço desconhecido, `readStateDown`;
  - `GET /google/chat/v1/users/me/spaces/:id/spaceReadState`:
    - espaço desconhecido: 404;
    - `readStateDown`: 500;
    - senão `{ name: 'users/me/spaces/<id>/spaceReadState', lastReadTime }`, com `lastReadTime` omitido quando não há registro.
  - `PATCH` no mesmo caminho:
    - sem `updateMask=lastReadTime`, ou `lastReadTime` que não é data: 400;
    - espaço desconhecido: 404;
    - `readStateDown`: 500;
    - senão guarda o menor entre o enviado e o `createTime` da mensagem mais nova do espaço (o ajuste do Google), registra `{ space: 'spaces/<id>', lastReadTime }` com o valor enviado e responde o estado guardado.
- Troca de código: `if (state.google.noLeituraScopeNext) scopes = scopes.filter(…LEITURA_SCOPES…)`, e a flag volta a `false`, como `noConversasScopeNext`.
- Cenários novos em `scenarios.ts`:
  - `google-chat-read-elsewhere`: cada espaço de `currentSpaces(state)` fica lido até a mensagem mais nova dele, como se o aluno tivesse lido no Google Chat oficial. Use o mesmo cálculo de `createTime` da rota de mensagens;
  - `google-chat-readstate-down`: `readStateDown = true`;
  - `google-no-leitura-scope`: `noLeituraScopeNext = true`.
- `/__state` ganha `readStateUpdates`.
- Só dados fictícios.

## 8. Testes

### 8.1 Unitários (core)

- `oauth.test.ts`: `requestedScopes()` termina em `chat.users.readstate`; `grantedFeatures` com e sem o escopo; `missingFeatures` de um token sem o escopo contém `leitura`.
- `chat-read-state.test.ts` (novo):
  - `fetchSpaceReadTime`: horário com fração, ausente e inválido;
  - `applySpaceReadTime`: sobe o `seen_at`; não desce; não fica abaixo de `first_synced_at` quando `seen_at` é nulo; `google_read_at` só sobe;
  - `pushSpaceReadState`: sem mensagem, `'skipped'` sem chamada; PATCH com `updateMask=lastReadTime` e `lastReadTime = newest + 1`; segunda chamada sem mensagem nova, `'skipped'`; mensagem nova, outro PATCH; erro do Google sobe e `google_read_at` não muda;
  - `getChatMarkRead`: `true` por padrão, `false` depois de `setChatMarkRead(false)`.
- `chat.test.ts` (`syncChat`):
  - com `readState` e o Google lido até a última mensagem: `seen_at` igual ao `lastReadTime`, contagem 0, nenhuma notificação `chat_message`, nenhum evento `chat_dm`;
  - lido só até a metade: notificação e evento com a contagem só das não lidas;
  - `readState` desligado: nenhum GET de estado de leitura;
  - primeira busca de um espaço: nenhum GET;
  - espaço sem atividade no ciclo: nenhum GET;
  - GET com 500: a sincronização termina ok, com notificação e evento como hoje;
  - espaço com mensagem nova só do próprio aluno: nenhum GET;
  - GET abortado: `SyncAborted` sobe; GET com `GoogleAuthError`: sobe.
- `migrations.test.ts`: toda asserção e título que fixa a versão 15 ("M1 a M15", `toBe(15)`) passa a 16, e um caso novo confere a coluna `google_read_at`.
- Fixtures de teste que montam `ChatSpaceRow` à mão (por exemplo em `chat.test.ts`) ganham `google_read_at: null` se o `typecheck` pedir.

### 8.2 Integração (servidor, contra o mock)

- `chat-routes.test.ts`:
  - `/seen` com `leitura` e chave ligada: 204, e 1 PATCH chega a `readStateUpdates`; segundo `/seen` sem mensagem nova: nenhum PATCH novo;
  - dois `/seen` simultâneos na mesma conversa: 1 PATCH;
  - chave desligada: 204, `seen_at` gravado, nenhum PATCH;
  - conexão com `google-no-leitura-scope`: 204, nenhum PATCH;
  - `google-chat-readstate-down`: 204 e a conversa sai das não vistas.
- `google-routes.test.ts`: `status().chatMarkRead` é `true` por padrão; `PUT` com `false` muda para `false`; corpo inválido, 400; `google-no-leitura-scope` põe `leitura` em `missingFeatures`.
- `google-mock.test.ts`: GET e PATCH, ajuste ao `createTime` mais novo, `updateMask` obrigatório, `readStateDown`, cenário `google-chat-read-elsewhere`.

### 8.3 E2E (agent-browser, só os afetados)

- `chat.spec.ts`, dois testes novos:
  - "mensagem lida no Google Chat não conta": conecta, espera 1,1 s, `google-new-chat`, `google-chat-read-elsewhere`, sincroniza. `dm-colega` fica sem `[data-chat-unseen]`, e `/app/notificacoes` não tem "Colega Fictício no Chat";
  - "abrir marca como lida no Google uma vez": conecta, espera 1,1 s, `google-new-chat`, sincroniza, abre `dm-colega`. `readStateUpdates` tem 1 entrada de `spaces/dm-colega`. Recarregar e abrir de novo mantém 1.
- `google-account.spec.ts`:
  - as listas esperadas de `grantedFeatures` e `missingFeatures` ganham `leitura` onde couber;
  - `[data-google-chat-mark-read-switch]` aparece ligado, e desligar persiste depois de recarregar;
  - com `google-no-leitura-scope`, a chave não aparece e `[data-google-missing]` contém "Leitura sincronizada no Chat".
- `apps/web/e2e/support/fixture.ts:136-137`: o tipo do status ganha `chatMarkRead: boolean`.
- Antes de rodar, procurar outras asserções de lista de funcionalidades em `apps/web/e2e` e incluir o spec que tiver.

## 9. Segurança e privacidade

- Só o estado do próprio usuário (`users/me`), só de espaços que já estão no banco do aluno (`spaceOf`).
- O corpo do `PUT` é validado e estrito. A rota segue as proteções das outras rotas mutáveis.
- Logs sem espaço, horário, nome ou texto.
- A chave avisa que a outra pessoa pode ver a leitura. Desligada, nada é escrito no Google.

## 10. Docs

`docs/arquitetura.md`:
- na parte do Chat, um parágrafo curto com o bloco `leitura`, o PATCH no `/seen`, o GET na sincronização e a coluna `google_read_at`;
- as listas de funcionalidades e escopos (hoje em `:105` e `:259`) ganham `leitura` e `chat.users.readstate`.
