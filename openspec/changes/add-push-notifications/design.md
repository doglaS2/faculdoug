# Design — add-push-notifications

Este documento é o contrato de execução. Quem implementa não toma decisão: o que não estiver aqui ou divergir do código citado é `PARKED_SPEC_DRIFT`.

## 1. Contexto

- O servidor sincroniza cada aluno em segundo plano, sem navegador aberto: `Students.openAllAtStartup` abre todos os alunos com termos atuais (`apps/server/src/students.ts:126-136`) e liga os agendadores. A Unipampa roda a cada 30 min enquanto houver sessão salva (`context.ts:240`), e o Google a cada 5 min enquanto houver token sem pausa (`google/account.ts:107-109`).
- As novidades já são detectadas com baseline: atividade nova (`moodle-sync.ts:247-264`), feedback (`moodle-sync.ts:340`) e mensagem de Chat (`google/chat.ts:256`). Os avisos internos usam `dedupe_key UNIQUE` (`notifications.ts:21-28`).
- O aviso só chega com o app aberto: polling de 60 s (`apps/web/src/lib/queries.ts:113-114`).
- Não há service worker. A CSP da página tem `worker-src 'none'` (`apps/server/src/public-headers.ts:37`).
- Fuso: `America/Sao_Paulo` (`packages/core/src/domain/time.ts:6`), sem horário de verão. Carimbos em segundos Unix.

## 2. Decisões

| # | Decisão | Alternativa descartada e motivo |
|---|---|---|
| D1 | Web Push implementado no core sobre WebCrypto (`crypto.subtle`): `aes128gcm` (RFC 8291) e JWT ES256 do VAPID (RFC 8292). Nenhuma dependência nova. | Pacote `web-push`: 4.0.0 é uma major de 2026-11-10 (ESM novo, 1 mês de uso) e 3.6.7 traz `minimist`, `asn1.js`, `jws` e `https-proxy-agent`. O protocolo é pequeno, tem vetor de teste oficial (RFC 8291 §5), e o envio próprio permite a lista fechada de endpoints (D5). |
| D2 | Chave VAPID = arquivo PEM EC P-256 gerado na VPS com `openssl`, entregue por `LoadCredential` em `FACULDOUG_VAPID_KEY_FILE`. A chave pública é derivada da privada. `sub` do JWT = `FACULDOUG_PUBLIC_ORIGIN`. | Script próprio de geração: o projeto já gera a chave mestra com `openssl` (`docs/guia-de-configuracao.md:188`). E-mail no `sub`: poria um dado pessoal em configuração; RFC 8292 aceita `https:`. |
| D3 | Inscrições no registro (`registry.db`, tabela `push_subscriptions`), com `endpoint UNIQUE` e `user_id` em cascata. | Base do aluno: o mesmo aparelho usado por dois alunos ficaria com o endpoint nas duas bases, e o aluno A receberia aviso no aparelho do aluno B. |
| D4 | Eventos de push gravados pela sincronização, na mesma transação da novidade (`push_events`); avisos por horário calculados do banco local por um relógio único do servidor de 5 min (§17), com marcas (`push_marks`). | Ler a tabela `notifications` por cursor: ela não guarda a nota anterior, o tipo de espaço do Chat nem o `modname`, e a nota do GURI nem vira notificação. |
| D5 | O servidor só envia para `https://` na porta 443 de `fcm.googleapis.com`, `updates.push.services.mozilla.com`, `*.push.apple.com` e `*.notify.windows.com`. | Aceitar qualquer endpoint: o endpoint vem do navegador, e o servidor faria POST para qualquer URL (SSRF). |
| D6 | "Não avisar com o app aberto" é decidido no servidor, por presença: o app visível envia `POST /api/push/presence` a cada 60 s, só quando o aluno tem push ativo com mensagens diretas ligadas. Com presença nos últimos 150 s, a mensagem direta não gera push. | Suprimir no service worker: o Safari exige que todo push vire notificação e revoga a inscrição de quem não mostra (WebKit, "Meet Web Push"). |
| D7 | Um aviso por tipo por rodada do despachante. Itens do mesmo tipo pendentes juntos viram a variante "vários itens" do protótipo. | Um push por item: vira enxurrada depois do horário de silêncio e contraria os protótipos. |
| D8 | Sem reenvio. Cada aviso é tentado uma vez por aparelho, e o serviço de push guarda pelo `TTL`. | Fila com reenvio: mais estado para um caso raro. Falha passageira só perde aquele aviso, e o log registra. |
| D9 | `public/sw.js` em JavaScript puro, sem import e sem handler `fetch`. Testado por Vitest carregando o arquivo com `self` falso. | Service worker pelo Vite como segunda entrada: muda o build e o `check-chunks`. Um arquivo pequeno não precisa disso. |
| D10 | A página nova é `/app/push`, com o título "Avisos no celular" (decisão do operador, 2026-12-16), logo abaixo de Configurações. A lista do sino continua "Notificações". | Repetir o nome "Notificações": `/app/notificacoes` já é a lista do sino (`router.tsx:94`), e o menu teria dois itens iguais. |
| D11 | O aviso 4 (Pergamum) entra com uma conta do Meu Pergamum por aluno: login com matrícula e senha durante o login do app, só o refresh token guardado no cofre, sincronização dos empréstimos em segundo plano e renovação só a pedido do aluno (§16). | Ficar fora: o operador mandou segurar e entregar os 7 juntos. Login OIDC: a sondagem mostrou que o login direto funciona e não é obrigatório passar pelo OIDC. |

## 3. O que funciona com o app fechado

A senha da Unipampa não é guardada (`openspec/project.md`, Important Constraints). O servidor só tem os cookies salvos no cofre do aluno.

| Fonte | O que dá para checar em segundo plano | Por quanto tempo |
|---|---|---|
| Moodle | Prazos, tarefas novas, notas de tarefa, com os cookies salvos | Enquanto o Moodle aceitar a sessão. Medido em 2026-12-10/11: viva por 18 h com uso a cada 30 min e 0 expiração em 16 h de produção. O limite absoluto do servidor da universidade é desconhecido. Recusada uma vez, a fonte pausa (`engine.ts:98-106`) e os cookies são anulados (`context.ts:124`). |
| GURI | Notas do Histórico | Igual ao Moodle (`TEMPO_SESSAO_TOTAL=14400` ocioso, mantida pelo sync de 30 min). |
| Grade semanal (GURI) | Aulas do dia | O retrato em `guri_schedule_slots` continua válido depois que a sessão cai; ele muda pouco no semestre. |
| Google | Mensagens diretas e a própria conexão | Pelo refresh token. O cliente é Interno (sem expiração de 7 dias). Para com revogação, troca de senha ou `invalid_grant`, que grava `reconnect_required` (`google/sync.ts:107-112`). |
| Pergamum (Meu Pergamum) | Empréstimos ativos e data de devolução | Pelo refresh token, que roda a cada uso (sondagem de 2026-12-16, §16.1). A vida do refresh token é desconhecida (token opaco). Refresh recusado pausa a biblioteca até o próximo login no app, e o aviso 7 avisa. |

Comportamento de cada aviso com a fonte parada:

| Aviso | Moodle parado | GURI parado | Google parado |
|---|---|---|---|
| 1 Prazo | Não sai se o último sync bem-sucedido do Moodle tem mais de 24 h, porque o aviso afirma "não entregue" | — | — |
| 2 Tarefa nova | Para (não há sync) | — | — |
| 3 Nota | Para a parte do Moodle | Para a parte do GURI | — |
| 4 Biblioteca | — | — | — |
| 5 Mensagem direta | — | — | Para |
| 6 Resumo | Sai só com as aulas; a frase de prazos some se o Moodle está sem sync bem-sucedido há mais de 24 h | Aulas do último retrato | — |
| 7 Conexão | Avisa | Avisa | Avisa |

O aviso 7 é o que cobre a sessão expirada: o aluno precisa entrar de novo para os avisos 1, 2 e 3 voltarem.

## 4. Componentes

```
sync Moodle/GURI (core) --grava--> push_events (base do aluno)
sync Google (core)      --grava--> push_events
                                       |
relógio do servidor (5 min) -+         v
fim de sync Unipampa ---------+--> PushDispatcher do aluno --lê--> deadlines, guri_schedule_slots,
fim de sync Google -----------+         |                            sync_runs, meta, chat_spaces
                                        | compõe (core/push/messages.ts)
                                        v
                               PushSender (servidor) --lê--> push_subscriptions (registro)
                                        |  aes128gcm + VAPID (core/push/webpush.ts)
                                        v
                         serviço de push do navegador --> sw.js --> notificação
```

### 4.1 Core (`packages/core/src/push/`)

- `webpush.ts`:
  - `vapidKeysFromJwk(jwk)`: importa a chave privada P-256 (`ECDSA`, `sign`) e devolve `{ privateKey: CryptoKey, publicKey: string }`, com a pública como ponto não comprimido de 65 bytes em base64url.
  - `encryptPayload(plaintext: Uint8Array, p256dh: string, auth: string, opts?: { salt?: Uint8Array; serverKeys?: CryptoKeyPair })`: RFC 8291 com `aes128gcm`, registro único, `rs = 4096`, delimitador `0x02`. `salt` e `serverKeys` só são passados pelo teste do vetor da RFC.
  - `vapidAuthorization(endpoint: string, keys, subject: string, now: number)`: `vapid t=<jwt>, k=<chave pública>`, com `aud` = origem do endpoint, `exp` = `now + 43200` e `sub` = `subject`.
  - `buildPushRequest({ subscription, payload, keys, subject, now, ttl, urgency, topic })`: devolve `{ url, headers, body }` com `Content-Encoding: aes128gcm`, `Content-Type: application/octet-stream`, `TTL`, `Urgency`, `Topic` e `Authorization`.
  - Tudo com `crypto.subtle` e `Uint8Array`, sem `Buffer` nem `node:*`.
- `messages.ts`: funções puras que devolvem `PushMessage` (§7). Formatação de hora e data com `formatTz` de `domain/time.ts`.
- `planner.ts`: funções que leem o banco e devolvem candidatos por tipo (§6), sem rede. Recebem `{ now, prefs, hasSession: boolean, authProblem: AuthProblem }`, calculados pelo despachante: `hasSession = ctx.sessions.load() !== null` (as sessões ficam no cofre, não no banco) e uma cópia de `ctx.authProblem`. O problema de credencial vem da memória do contexto, e não das metas `auth_problem_*`, porque `syncWithSlot` atualiza `ctx.authProblem` (`context.ts:167-168`) sem chamar `saveAuthProblem`; ao abrir o contexto, a memória vem das metas (`context.ts:232`). Os testes do planner passam os dois explícitos.
- `endpoint.ts`: `isAllowedPushEndpoint(url, testOrigin: string | null)` (§5.2).
- `types.ts`: `PushKind`, `PushMessage`, `PushPrefs`, `PushEventRow`.
- `db/repositories/push.ts`: `insertPushEvent` (`ON CONFLICT(dedupe_key) DO NOTHING`), `pendingPushEvents(kind)`, `markPushEventsHandled(ids, now)`, `insertPushMark(key, now)` (devolve `true` só quando cria), `hasPushMark(key)`, `prunePushTables(now)`, `getPushPrefs`, `setPushPrefs`, `getPushActive`, `setPushActive(active)` (com `false`, apaga na mesma transação os eventos pendentes e as marcas `cx:` e `cxs:`, §6.1).
- `queries/calendar.ts`: `classesByDay` passa a ser exportada sem mudar o comportamento.

### 4.2 Servidor (`apps/server/src/push/`)

- `vapid.ts`: `loadVapidKey(file)` lê o PEM com `node:crypto` (`createPrivateKey`), confere `asymmetricKeyType === 'ec'` e curva `prime256v1`, e exporta como JWK. Erro de leitura ou de formato faz o servidor falhar na subida com mensagem fixa, sem o caminho e sem o conteúdo.
- `subscriptions.ts`: repositório da tabela do registro (§9).
- `sender.ts`: `PushSender.send(userId, message, opts?: { deviceId?: string })` (§5). Com `deviceId`, envia só àquele aparelho (o teste); sem ele, a todos os aparelhos do aluno.
- `dispatcher.ts`: `PushDispatcher` de cada aluno (§8).
- `presence.ts`: mapa em memória `userId -> último POST de presença` no `ServerContext`.
- `routes/push.ts`: rotas do aluno (§9.3).

Ligações:

- `config.ts`: `vapidKeyFile: string | null` de `FACULDOUG_VAPID_KEY_FILE` e `pushTestOrigin: string | null` de `FACULDOUG_PUSH_TEST_ORIGIN` (§5.2). O push fica ligado só com `vapidKeyFile` e `publicOrigin` presentes. Com `vapidKeyFile` e sem `publicOrigin`, a subida falha com `FACULDOUG_VAPID_KEY_FILE exige FACULDOUG_PUBLIC_ORIGIN`.
- `main.ts`: carrega a chave junto da chave mestra e põe `push` (sender, presença, relógio) no `ServerContext`. O relógio é um único `setInterval` de 5 min para o servidor inteiro, que chama `dispatch` só dos alunos do conjunto ativo (§17), e para no fechamento ordenado.
- `context.ts`: o `AppContext` ganha `push: PushDispatcher | null`. `syncWithSlot` chama `ctx.push?.dispatch()` no fim, depois de atualizar `ctx.authProblem` (`context.ts:167-168`), sem esperar a rede de push dentro do slot da Unipampa (a chamada é `void`, com erro logado).
- `google/account.ts`: o tipo `GoogleHost` (`account.ts:79`) ganha `push: PushDispatcher | null`, e depois de `runGoogleSync` a conta chama `void this.host.push?.dispatch()`.
- `students.ts`: nada novo. A exclusão em cascata do registro apaga as inscrições (`users.ts:70-72`).
- `routes/session.ts`: `POST /api/session/logout-all` apaga todas as inscrições do aluno antes de responder.

### 4.3 CSP e `/sw.js`

- A CSP da página troca `worker-src 'none'` por `worker-src 'self'`. O resto da política fica igual. Isso diverge do requirement "App Page Content Security Policy" de `openspec/changes/harden-public-surface/specs/public-surface/spec.md:36`. A harden já está em produção e não foi arquivada; esta change registra a troca no requirement "Minimal Service Worker" e atualiza `public-headers.test.ts:48,54`. A change `port-scrollcraft-landing` (design.md:175, proposal.md:40) também cita `worker-src 'none'`; as duas ficam com esse trecho superado por esta.
- `GET /sw.js` responde com `Content-Type: text/javascript; charset=utf-8`, `Cache-Control: no-cache`, `Service-Worker-Allowed: /` e CSP `default-src 'none'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'`. O `connect-src 'self'` é só para "Marcar como lida", e o `img-src 'self'` é para o ícone e o selo da notificação. O caminho é tratado em `public-headers.ts`, antes do `serveStatic`.
- `Permissions-Policy` não muda: não existe diretiva padronizada para notificações.

### 4.4 Web

- `apps/web/public/sw.js` (§10.4) e `apps/web/public/badge-96.png`, cópia de `docs/designs/inbox/badge-96.png`. O SVG mestre vai para `docs/brand/faculdoug-notification-badge.svg`, cópia de `docs/designs/inbox/badge-96.svg`, com uma linha nova na tabela de `docs/brand/README.md`.
- `src/lib/push.ts`: detecção de suporte, ativação, desativação, ressincronização e rótulo do aparelho (§10.2).
- `src/routes/app/PushPage.tsx`: a página (§10.1).
- `src/components/app/AppShell.tsx`: item `PUSH_ITEM = { to: '/app/push', label: 'Avisos no celular', icon: BellRing }` depois de `SETTINGS_ITEM` em `RAIL_ITEMS` e no menu lateral aberto. No celular, o item entra em `MORE_ITEMS` depois de Configurações. Um efeito no shell faz a presença (§8.6), a ressincronização (§10.2) e escuta o `postMessage` do service worker para navegar.
- `nav.ts`: `PAGE_TITLES['/app/push'] = 'Avisos no celular'` e `/app/push` em `MORE_NAV_PATHS`. `screen.ts`: `ScreenId` ganha `'push'`, igual a `configuracoes` em tudo: `waveDuration` 460 ms, `mainColumnClass` com `lg:pb-10`, dentro de `WIDE_DOCK_SCREENS` e de `CLIP_X_SCREENS`; `syncToast` cai no `default`.
- `router.tsx`: rota `push`, carregada com `React.lazy`, dentro de `RequireSession`/`AppShell`.
- `CalendarPage.tsx`: lê `?dia=AAAA-MM-DD` válido uma vez ao montar. O mês vira o do dia. A partir de 1024 px, `panelDate` vira o dia; abaixo, `selected` vira o dia (o pop-up abre se o dia tiver conteúdo). Valor inválido é ignorado.
- `GoogleSection.tsx`: `id="google"` na `<section>`. `SettingsPage.tsx`: ao montar com `location.hash === '#google'`, rola até a seção com `scrollIntoView({ block: 'start' })`.
- `SettingsPage.tsx`, nas ações de sair, e `TermsPage.tsx:41` (recusa de termos novos): antes de `logoutKeep()`, `logoutAll()` e `logout()`, chama `forgetThisDevice()` de `lib/push.ts` (§10.2), sem bloquear a saída se falhar.

## 5. Envio

### 5.1 Requisição

- `POST` para o endpoint, com `fetch` global (nunca o proxy do Moodle), `redirect: 'manual'` e timeout de 5 s. Os aparelhos de um aviso são enviados em lote de no máximo 4 por vez.
- Corpo: o JSON do `PushMessage` (§7.1) cifrado. O JSON tem no máximo 3000 bytes em UTF-8; acima disso, o corpo do aviso é cortado até caber. Corpo cifrado de até 4096 bytes nunca recebe 413 (RFC 8030).
- Cabeçalhos por tipo:

| Tipo | `TTL` (s) | `Urgency` |
|---|---|---|
| resumo da manhã | 14400 | `low` |
| prazo 24 h | 21600 | `normal` |
| prazo 2 h | segundos até o prazo, mínimo 60 | `high` |
| tarefa nova | 86400 | `normal` |
| nota | 86400 | `normal` |
| mensagem direta | 3600 | `high` |
| conexão | 86400 | `normal` |
| biblioteca | 43200 | `normal` |
| teste | 60 | `high` |

- `Topic` = os 32 primeiros caracteres do SHA-256 em base64url da `tag` do aviso. Aviso pendente com o mesmo `Topic` é substituído no serviço de push.

### 5.2 Endpoints aceitos

`isAllowedPushEndpoint` aceita só URL com até 1024 caracteres, sem usuário, senha nem fragmento, e:

- `https:`, porta vazia ou 443, e host igual a `fcm.googleapis.com` ou `updates.push.services.mozilla.com`, ou terminado em `.push.apple.com` ou `.notify.windows.com`; ou
- origem igual a `FACULDOUG_PUSH_TEST_ORIGIN`. `loadConfig` só aceita essa variável no formato `http://127.0.0.1:<porta>`; outro valor faz a subida falhar. Só o E2E e os testes a definem.

A regra vale na inscrição (`400 invalid_endpoint`) e de novo no envio.

### 5.3 Respostas

| Resposta | Efeito |
|---|---|
| 201, 202 ou 200 | `last_success_at = now` |
| 404 ou 410 | apaga a inscrição |
| 3xx, 400, 401, 403, 413, 429, 5xx, timeout, erro de rede | nada no registro; log `push_send_failed` com `status` (ou `network`/`timeout`) e `kind` |

O log nunca tem endpoint, chaves, corpo, título, texto nem matrícula. Cada envio grava `push_sent` com `kind`, `devices`, `ok` e `gone`.

## 6. Detecção

### 6.1 Migração M14 (base do aluno)

```sql
CREATE TABLE push_events (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL CHECK (kind IN ('new_activity','grade','chat_dm')), dedupe_key TEXT NOT NULL UNIQUE, data_json TEXT NOT NULL, created_at INTEGER NOT NULL, handled_at INTEGER);
CREATE INDEX idx_push_events_pending ON push_events(kind, handled_at);
CREATE INDEX idx_push_events_handled ON push_events(handled_at) WHERE handled_at IS NOT NULL;
CREATE TABLE push_marks (key TEXT PRIMARY KEY, created_at INTEGER NOT NULL);
CREATE INDEX idx_push_marks_created ON push_marks(created_at);
```

As preferências ficam em `meta.push_prefs` (§8.2). `prunePushTables` roda em cada `dispatch` e apaga eventos tratados e marcas com mais de 30 dias, exceto as marcas `cx:` e `cxs:` (§6.7), que só são apagadas quando o problema delas se resolve.

Os eventos só são gravados com `meta.push_active = '1'` (§17): a sincronização lê essa meta uma vez por execução e, sem ela, não insere nada. Ao sair do conjunto ativo, o servidor grava `push_active = '0'` e apaga os eventos pendentes e as marcas `cx:` e `cxs:`. Assim, ligar o push não dispara aviso do passado e aluno sem aparelho não acumula linhas.

### 6.2 Tarefa ou avaliação nova

Em `syncContents` (`moodle-sync.ts:262-264`), no mesmo `if (wasSynced && !known.has(a.cmid))`, quando `a.modname` é `assign` ou `quiz`:

- `dedupe_key = new:<cmid>`;
- `data_json = { cmid, courseId, name, modname }`.

### 6.3 Nota nova

- Moodle, no laço de `moodle-sync.ts:320-340`: com `previous` presente, `view.grade` não vazio depois de `trim()` e `view.grade !== previous.grade`:
  - `dedupe_key = grade:m:<cmid>:<now>` (o carimbo da sincronização; o evento só nasce quando a nota mudou, e a chave nunca usa o valor);
  - `data_json = { source: 'moodle', cmid, courseId, name }` (nome da atividade, ou do prazo, como o aviso interno usa).
- GURI, em `guri-sync.ts`, na transação do Histórico (`:227`), antes de `replaceAcademicAttempts`: lê as tentativas atuais. Se a meta `ACADEMIC_ATTEMPTS_SYNCED_AT` já existia antes desta troca (baseline; vale também para Histórico vazio, como o do primeiro semestre), para cada tentativa nova com `grade` não nulo cuja chave `(code, term_year, term_period)` não existia, ou existia com `grade` nulo ou diferente:
  - `dedupe_key = grade:g:<code>:<term_year>:<term_period>:<now>`;
  - `data_json = { source: 'guri', code, name }`.
- O valor da nota nunca entra em `data_json` nem em `dedupe_key`.

### 6.4 Mensagem direta

Em `syncChat` (`google/chat.ts:256`), para `r.type === 'DIRECT_MESSAGE'`, sem `r.first` e com `r.fresh.length > 0` (as mesmas condições do aviso interno):

- `dedupe_key = dm:<name da última mensagem>`;
- `data_json = { space: <id depois de "spaces/">, sender: <sender_name da última>, count: r.fresh.length, lastCreateTime: <create_time da última>, lastMessage: <name da última> }`.

O texto da mensagem não entra no evento. O trecho, quando ligado, é lido de `chat_messages` na hora do envio.

### 6.5 Prazos (por horário)

Candidato: linha de `deadlines` com `modname = 'assign'`, `due_at > now` e sem `assignment_status.submitted = 1` para o `cmid`. Dia do prazo `D` = data de `due_at` no fuso de São Paulo.

- **Frescor:** nenhum aviso de prazo sai se não houver linha de `sync_runs` com `source = 'moodle'`, `ok = 1` e `finished_at >= now - 86400`.
- **2 h:** `due_at - now <= 7200` e sem marca `p2:<event_id>:<due_at>`. Grava `p2:…` e também `p24:<event_id>:<due_at>`.
- **24 h:** `due_at - now <= 86400`, sem marca `p24:<event_id>:<due_at>` e fora da regra da madrugada.
- **Regra da madrugada** (decisão do operador, 2026-12-16: só vale com o horário de silêncio ligado):
  - momento do aviso `m = due_at - 86400`;
  - com o silêncio desligado, não há regra: o aviso sai em `m`, mesmo de madrugada;
  - com o silêncio ligado e `m` dentro da janela configurada, o aviso fica em espera até a hora do resumo `S` da manhã em que a janela termina (§6.6). Se o resumo dessa manhã sair, ele grava `p24:…` desses prazos, e eles não saem sozinhos. Se não sair (tipo desligado, sem conteúdo enviado ou hora-limite), eles saem como aviso de 24 h a partir de `S`.
- Ao sair o aviso de 24 h de um prazo do dia `D`, ele agrupa todos os candidatos do dia `D` com `due_at - now <= 86400`, inclusive os que já tinham marca. Grava `p24:…` de todos. A `tag` é por dia, então o aviso novo substitui o anterior do mesmo dia.
- Mudou a data do prazo: a marca nova tem outro `due_at`, então sai aviso novo.

### 6.6 Resumo da manhã (por horário)

- Uma vez por dia local `D`, marca `resumo:<D>`.
- Hora do resumo `S` de `D`: 07:00, ou o fim do silêncio quando ele está ligado e a janela contém 07:00. Sai na primeira rodada do despachante a partir de `S`.
- Hora-limite: 12:00 local. Uma rodada a partir das 12:00 de `D` sem a marca grava `resumo:<D>` sem enviar (servidor reiniciado à tarde, push ativado à tarde). Os prazos em espera pela regra da madrugada saem então como aviso de 24 h.
- Aulas: `classesByDay(db, [D])`, ordenadas por início.
- Prazos: candidatos de §6.5 com `now < due_at <= now + 604800`, só com o frescor de §6.5 atendido.
- Sem aula e sem prazo: grava a marca e não envia.
- Ao enviar, grava `p24:…` dos prazos em espera pela regra da madrugada de §6.5.
- Com o tipo "Resumo da manhã" desligado, nada é gravado, e os prazos em espera saem como aviso de 24 h a partir de `S`.

### 6.7 Conexão (por horário)

Problemas calculados a cada rodada, por fonte:

| Fonte | Problema | Condição | Desde |
|---|---|---|---|
| `moodle`, `guri` | `auth` | `authProblem[fonte]` não nulo e `hasSession` (§4.1) (depois de "Sair", `signOutStudent` apaga as sessões, `context.ts:276-279`, e não há aviso; numa expiração real o objeto continua, com a fonte em `null`, `context.ts:124`) | `finished_at` da última linha de `sync_runs` da fonte com `error_code` de credencial (`invalid_credentials`, `captcha_required`, `session_expired`); sem linha, o `created_at` da marca `cxs:` |
| `moodle`, `guri`, `google` | `failing` | as 3 últimas linhas terminadas de `sync_runs` da fonte têm `ok = 0` e nenhuma é de credencial (para `google`, `reconnect_required` também conta como credencial) | `started_at` da linha mais antiga do trecho contínuo de linhas terminadas com `ok = 0`, contado para trás a partir da última, sem limite de 3 |
| `pergamum` | `auth` | `meta.pergamum_auth_problem = 'reconnect_required'` (§16.3) e `hasSession` | `meta.pergamum_auth_since`; sem ela, o `created_at` da marca `cxs:` |
| `pergamum` | `failing` | `meta.pergamum_fail_streak >= 3` (§16.3) e `hasSession` | `meta.pergamum_fail_since` |
| `google` | `auth` | `meta.google_auth_problem = 'reconnect_required'` | `finished_at` da última linha `google` com `error_code = 'reconnect_required'`; sem linha, o `created_at` da marca `cxs:` |

- `auth` avisa já na primeira vez: a fonte para de rodar depois da pausa, então nunca chega à terceira falha.
- `failing` avisa só a partir da 3ª falha seguida.
- Marca de início `cxs:<fonte>:<problema>`: gravada (`insertPushMark`) na primeira rodada em que o problema aparece. Na primeira rodada em que ele não aparece mais, o planner apaga `cxs:<fonte>:<problema>` e todas as `cx:<fonte>:<problema>:*`.
- Marca `cx:<fonte>:<problema>:<D>`: no máximo um aviso por problema por dia, e no máximo 3 avisos do mesmo problema contínuo: um problema com 3 marcas `cx:<fonte>:<problema>:*` não entra mais até se resolver. O aviso sai quando existe ao menos um problema sem marca no dia, e lista todos os problemas presentes. Todos recebem marca.
- Problema resolvido antes do envio (por exemplo, no fim do silêncio) não entra.

## 7. Textos

Fonte aprovada: `docs/designs/inbox/push-*.html`. Os destinos dos protótipos (`/app/cadeiras/calc2?tarefa=…`, `?aba=notas`, `?conversa=…`) são ilustrativos; os reais estão abaixo. Nada de nome de pessoa, cadeira ou tarefa real nos testes.

### 7.1 Formato

```ts
interface PushMessage {
  kind: 'deadline_24h' | 'deadline_2h' | 'new_activity' | 'grade' | 'library' | 'chat_dm' | 'morning' | 'connection' | 'test'; // chave em types: deadline_24h e deadline_2h → deadline, morning → morning, o resto igual
  title: string;            // até 60 caracteres
  body: string;             // até 180 caracteres
  tag: string;
  url: string;              // caminho relativo começando com /app ou /login
  actions: { action: string; title: string; url?: string; post?: string }[]; // no máximo 2
  silent?: true;
  renotify?: true;
  requireInteraction?: true;
}
```

- Texto mais longo que o limite é cortado com `…`. Nome de cadeira até 28 caracteres e nome de tarefa até 48, cortados com `…` antes de montar a frase.
- Hora: `8h`, `10h30`, `23h59` (hora sem zero à esquerda; minutos omitidos quando `00`). Data: `17/12`.
- Lista: "A", "A e B", "A, B e C", e acima de 3: "A, B, C e mais N".
- `quando` de um prazo: `hoje`, `amanhã` ou `em 17/12`.
- Nome da cadeira: `courseNameMap` (`moodle-sync.ts:68-71`). Nome da tarefa: `activities.name` do `cmid`, senão `deadlines.name`. Nome da aula: o `name` de `classesByDay`. Nome da disciplina do GURI: `name` da tentativa.

### 7.2 Resumo da manhã (`push-resumo-manha.html`)

- Título: `Bom dia · 1 aula hoje`, `Bom dia · N aulas hoje` ou, sem aula, `Bom dia · nenhuma aula hoje`.
- Corpo = frase das aulas + frase dos prazos, separadas por espaço:
  - aulas: 1 → `<Aula> às <hora>.`; 2 ou mais → `Primeira: <Aula> às <hora>.`; 0 → sem frase;
  - prazos: 0 → `Nenhum prazo nesta semana.`; 1 → `1 prazo na semana, <quando> às <hora>.`; N → `N prazos na semana, o próximo <quando> às <hora>.`; sem frescor → sem frase.
- Ações: `Ver o dia` (`/app`) e, com prazo, `Prazos` (`/app/calendario`). Toque: `/app`.
- `tag = resumo-<D>`, `silent: true`.

### 7.3 Prazo (`push-prazo.html`)

- 24 h, um prazo no dia: título `Prazo <hoje|amanhã> às <hora>`; corpo `<Cadeira> · <Tarefa>. Ainda não entregue.`; ações `Abrir tarefa` (`/app/cadeiras/<courseId>`) e `Calendário` (`/app/calendario?dia=<D>`); toque: `/app/cadeiras/<courseId>`.
- 24 h, vários no dia: título `N prazos <hoje|amanhã>`; corpo = lista de `<Cadeira> às <hora>` em ordem de horário + `. Nenhum entregue.`; ação `Ver prazos` (`/app/calendario?dia=<D>`); toque: o mesmo.
- `tag = prazo-<D>` nos dois.
- 2 h: título `Faltam <resto> · <Tarefa>`, com `<resto>` = `2 h` se faltam mais de 90 min, `1 h` se faltam de 31 a 90 min, e `<m> min` (arredondado para cima) até 30 min; corpo `<Cadeira>. Vence <hoje|amanhã> às <hora> e ainda não foi entregue.`; ação `Abrir tarefa`; toque: `/app/cadeiras/<courseId>`; `tag = prazo-<event_id>-2h`; `renotify: true`.

### 7.4 Tarefa ou avaliação nova (`push-tarefa-nova.html`)

- Um item: título `Tarefa nova · <Cadeira>` (`assign`) ou `Avaliação nova · <Cadeira>` (`quiz`); corpo `<Nome>. Entrega em <dd/MM> às <hora>.`, ou só `<Nome>.` sem prazo futuro do `cmid` em `deadlines`; ação `Abrir tarefa` (`/app/cadeiras/<courseId>`); `tag = nova-<cmid>`.
- Vários: título `N atividades novas`; corpo = lista por cadeira, na ordem dos eventos, de `<Cadeira> (<k>)` ou, quando todos os itens daquela cadeira são `quiz`, `<Cadeira> (<k> avaliação)` / `(<k> avaliações)`, seguida de `.` e, havendo prazo futuro, ` A mais próxima vence em <dd/MM>.`; ação `Ver todas` (`/app/notificacoes`); `tag = nova-lote`.

### 7.5 Nota nova (`push-nota.html`)

- Um item do Moodle: título `Nota nova em <Cadeira>`; corpo `<Atividade> foi corrigida. Toque para ver.`; ação `Ver nota` (`/app/cadeiras/<courseId>`); `tag = nota-<cmid>`.
- Um item do GURI: título `Nota nova em <Disciplina>`; corpo `Nota lançada no GURI. Toque para ver.`; ação `Ver nota` (`/app/grade`); `tag = nota-guri-<code>`.
- Vários: título `N notas novas`; corpo = lista dos nomes (cadeira do Moodle ou disciplina do GURI, sem repetir) + `, no GURI` quando todos são do GURI + `. Toque para ver.`; ação `Ver notas` (`/app/cadeiras`); `tag = nota-lote`.
- O valor, o conceito e a situação nunca aparecem.

### 7.6 Mensagem direta (`push-chat-dm.html`)

- Uma conversa: título `<Remetente>`; corpo `Mensagem nova no Chat.` com 1 mensagem, ou `<k> mensagens novas no Chat.` com mais. Com "Mostrar trecho" ligado e 1 mensagem, o corpo é `chatPreviewText(text, attachments_json)` da mensagem, cortado em 100 caracteres. Ações `Abrir conversa` (`/app/caixa/chat?space=<id>`) e `Marcar como lida` (`post: /api/chat/spaces/<id>/seen`); `tag = dm-<id>`.
- Várias conversas: título `N mensagens novas` (soma); corpo `De <A> (<k>) e <B> (<k>).`, com a lista da §7.1; ação `Abrir Chat` (`/app/caixa/chat`); `tag = dm-lote`.

### 7.7 Conexão (`push-conexao.html`)

- `desde`: `<hora>` se for hoje, senão `<dd/MM> às <hora>`.
- Só Google `auth`: título `Reconecte sua conta Google`; corpo `O login expirou. E-mail, Chat e Agenda estão parados desde <desde>.`; ação `Reconectar` (`/app/configuracoes#google`).
- Só Moodle ou GURI `auth`: título `Entre de novo no FaculDoug`; corpo `A sessão do Moodle expirou. Prazos, tarefas e notas estão parados desde <desde>.` ou `A sessão do GURI expirou. Notas e frequência estão parados desde <desde>.`; ação `Entrar` (`/login?reauth=1`). Texto novo, aceito pelo operador (§15.3).
- Só uma fonte `failing`: título `<Fonte> parado`; corpo `A sincronização falha desde <desde>.`; ação `Resolver` (`/app/configuracoes`). Texto novo, aceito pelo operador (§15.3).
- Só a biblioteca `auth`: título `Entre de novo no FaculDoug`; corpo `O login da biblioteca expirou. Os avisos de empréstimo estão parados desde <desde>.`; ação `Entrar` (`/login?reauth=1`). Só a biblioteca `failing`: título `Biblioteca parada`; corpo `A sincronização falha desde <desde>.`; ação `Resolver` (`/app/configuracoes`).
- Vários problemas: título `N conexões paradas`; corpo = um trecho por problema, na ordem Google, Moodle, GURI, Biblioteca (no trecho, `Biblioteca: login expirou.` ou `Biblioteca: sincronização falha desde <desde>.`): `Google: login expirou.`, `<Fonte>: sessão expirou.` ou `<Fonte>: sincronização falha desde <desde>.`; ação `Resolver` (`/app/configuracoes`).
- `tag = conexao` e `requireInteraction: true` em todos.

### 7.8 Teste

Título `Teste do FaculDoug`; corpo `Os avisos chegam neste aparelho.`; toque `/app/push`; sem ação; `tag = teste`.

## 8. Despachante

### 8.1 Rodada

`PushDispatcher.dispatch()` roda sob uma trava própria do aluno; chamada durante uma rodada é descartada. Passos:

1. Guarda, antes de tocar o banco: dispatcher já fechado, push desligado no servidor ou aluno fora do conjunto ativo (§17): sai sem consultar nada. O `PushDispatcher` é criado com `isActive: () => boolean`, ligado ao `ServerContext.push.active` do aluno. `closeStudentContext` chama `ctx.push.close()`, que marca o dispatcher como fechado e espera só o corpo da rodada em curso (os passos 1 a 7) antes de fechar a base. A trava de rodada é solta no fim desse corpo, antes de qualquer reavaliação do conjunto ativo; a reavaliação pós-rodada (§17) roda desacoplada, como `void push.refreshActive(userId).catch(log)`, fora da promessa que `close()` aguarda, e `dispatch()` nunca a aguarda. Erros de uma rodada são logados (`push_dispatch_failed`, só com o nome do erro) e engolidos.
2. Sob `pushSlots` (§17): `prunePushTables(now)`.
3. Calcula `hasSession` (§4.1) e lê `meta.push_prefs`.
4. Dentro do horário de silêncio: sai sem tratar nada.
5. Compõe, nesta ordem, no máximo um aviso de cada: conexão, resumo, biblioteca, prazo de 2 h (um por prazo), prazo de 24 h (um por dia `D`), tarefa nova, nota, mensagem direta.
6. Tipo desligado: eventos dele marcados como tratados, sem envio; avisos por horário dele não são avaliados e não gravam marca. Com "Conexão parada" desligado, a limpeza de problemas resolvidos de §6.7 roda assim mesmo.
7. Para cada aviso composto: grava as marcas e marca os eventos como tratados na mesma transação, e só depois envia (`PushSender.send`). Uma falha no envio não volta atrás (D8).

### 8.2 Preferências (`meta.push_prefs`)

```json
{ "types": { "deadline": true, "new_activity": true, "grade": true, "library": true, "chat_dm": true, "morning": true, "connection": true },
  "chatExcerpt": false,
  "quiet": { "enabled": false, "start": "22:00", "end": "07:00" } }
```

- Ausente ou inválido: vale o padrão acima. O silêncio vem desligado (decisão do operador, 2026-12-16); ao ligar, a página propõe 22:00–07:00.
- `start` e `end` em passos de 30 min, `HH:MM` de `00:00` a `23:30`, diferentes entre si. A janela pode passar da meia-noite.
- Valem para todos os aparelhos do aluno.

### 8.3 Horário de silêncio

- Dentro da janela, nada sai. Só o botão "Enviar teste" ignora o silêncio, porque é pedido do aluno.
- No fim da janela, a primeira rodada trata tudo o que ficou pendente, já agrupado. O que deixou de valer não sai: prazo vencido ou entregue, conversa vista (§8.5), problema de conexão resolvido.

### 8.4 Agrupamento

- Eventos pendentes de um tipo (e que passaram pelos filtros) viram um aviso só: 1 item, variante "um item"; 2 ou mais, variante "vários itens".
- Mensagem direta: agrupa por conversa. Uma conversa só, variante de uma conversa com `k` = soma de `count` e remetente do evento mais novo.

### 8.5 Filtros da mensagem direta

Um evento de mensagem direta é tratado sem envio quando:

- a presença do aluno (§8.6) é de menos de 150 s; ou
- `chat_spaces.seen_at >= lastCreateTime` da conversa; ou
- o evento tem mais de 12 h.

### 8.6 Presença

- O shell, com `document.visibilityState === 'visible'`, envia `POST /api/push/presence` ao montar, a cada 60 s e no `visibilitychange` para visível, só quando `GET /api/push/settings` (já no cache do React Query) mostra este aparelho inscrito e `types.chat_dm` ligado. Com a aba escondida, para.
- O servidor guarda só o horário, em memória, por aluno. Reinício zera.

## 9. Inscrições

### 9.1 Migração R2 do registro

```sql
CREATE TABLE push_subscriptions (
  id TEXT PRIMARY KEY,                 -- SHA-256 hex do endpoint
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  label TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_success_at INTEGER
);
CREATE INDEX push_subscriptions_user ON push_subscriptions(user_id);
```

### 9.2 Regras

- `p256dh`: base64url de 65 bytes começando com `0x04`. `auth`: base64url de 16 bytes. `label`: até 40 caracteres.
- Inscrever um endpoint que já é de outro aluno troca o dono (`user_id`) e as chaves. Quem tem o endpoint é o navegador.
- No máximo 10 inscrições por aluno; a 11ª apaga a mais antiga por `created_at`.
- O `AppContext` do aluno só recebe funções presas ao próprio `userId` (`list`, `upsert`, `remove(id)`, `removeAll`). O app do aluno continua sem acesso ao registro.

### 9.3 API (todas sob o app do aluno, com `X-Faculdoug: 1`)

| Rota | Corpo | Resposta |
|---|---|---|
| `GET /api/push/config` | — | `200 { enabled, publicKey }` (`publicKey` nulo com o push desligado) |
| `GET /api/push/settings` | — | `200 { prefs, devices: [{ id, label, createdAt, lastSuccessAt }] }` |
| `PUT /api/push/settings` | `prefs` completo | `200 { prefs }`; inválido `400 invalid_prefs` |
| `POST /api/push/subscriptions` | `{ endpoint, keys: { p256dh, auth }, label }` | `201 { id }` nova, `200 { id }` já era do aluno; `400 invalid_endpoint` ou `invalid_keys`; `503 push_disabled` |
| `DELETE /api/push/subscriptions/:id` | — | `204`; de outro aluno ou inexistente `404` |
| `POST /api/push/test` | `{ id }` | `202 { delivered }` (`delivered` = o serviço de push aceitou); `404`; `429 too_soon` com menos de 30 s do último teste do aluno; `503 push_disabled` |
| `POST /api/push/presence` | — | `204` |

Corpos validados com `zod` `strict`, como as outras rotas.

## 10. Interface

### 10.1 Página `/app/push`

Visual: `docs/designs/inbox/notificacoes.html`, cópia literal do que está marcado com `data-push-new` (o resto é a tela atual). Estados no design pelo hash: `#ativo`, `#desligado`, `#negado`, `#iphone`, `#sem-suporte`, `#servidor`, `#teste`.

Layout em `main` com a mesma largura de Configurações (`max-w-[980px]`), seções `glass-surface rounded-[14px] p-6`:

1. **Este aparelho** (`Smartphone`), com o estado de §10.2:
   - `off`: texto `Receba os avisos com o app fechado, na tela de bloqueio.` e botão `Ativar neste aparelho`;
   - `on`: interruptor `Avisos neste aparelho` ligado, `Ativo desde <dd/MM>.`, botão `Enviar teste`; depois do teste, `Teste enviado. Deve chegar em alguns segundos.` ou, com `delivered: false`, `O serviço de push não aceitou o teste. Desative e ative de novo neste aparelho.`;
   - `denied`: `As notificações estão bloqueadas para o FaculDoug neste navegador. Libere nas configurações do site, no ícone ao lado do endereço, e volte aqui.`;
   - `ios-install`: `No iPhone e no iPad, os avisos só chegam pelo app na Tela de Início, com iOS 16.4 ou mais novo.` e os passos `Toque em Compartilhar no Safari.`, `Escolha Adicionar à Tela de Início.`, `Abra o FaculDoug pelo ícone novo e volte a esta página.`;
   - `unsupported`: `Este navegador não recebe notificações push. Use Chrome, Edge, Firefox ou Safari atualizados.`;
   - `server-off`: `O servidor ainda não foi configurado para enviar notificações push. Fale com quem administra o FaculDoug.`
2. **Aparelhos** (`MonitorSmartphone`): lista de `devices` com o rótulo, a etiqueta `este aparelho` quando o `id` é o do navegador, `Último aviso <dd/MM>` ou `Nenhum aviso ainda`, e o botão `Remover` (nos outros aparelhos). Sem aparelho: `Nenhum aparelho inscrito.` No estado `server-off`, a seção não aparece.
3. **O que avisar** (`BellRing`), um interruptor por tipo, com título e linha de apoio:
   - `Prazos de tarefas` · `24 h e 2 h antes, se ainda não entregue.`
   - `Tarefas e avaliações novas` · `Quando o professor posta no Moodle.`
   - `Notas novas` · `Do Moodle e do GURI. O valor só aparece no app.`
   - `Mensagens diretas no Chat` · `Só conversas individuais. Não avisa com o app aberto.`, e abaixo, recuado, `Mostrar trecho da mensagem` · `Aparece na tela de bloqueio. Desligado, mostra só quem mandou.` (desabilitado com o tipo desligado)
   - `Livros da biblioteca` · `Um dia antes da devolução.` (entre `Notas novas` e `Mensagens diretas no Chat`)
   - `Resumo da manhã` · `Às 7 h: aulas do dia e prazos da semana.`
   - `Conexão parada` · `Quando o login expira ou a sincronização para.`
4. **Horário de silêncio** (`Moon`): interruptor `Silenciar à noite` (desligado por padrão), dois `GlassSelect` (`Das`, `Até`) com as 48 opções de 30 min, desabilitados com o interruptor desligado, e a linha `Os avisos desse período chegam juntos quando ele acaba. Prazo de 24 h que cairia nesse período entra no resumo da manhã.`
5. Rodapé: `As preferências valem para todos os seus aparelhos.`

Textos que o protótipo da página não mostra e que fazem parte desta aprovação: `Nenhum aparelho inscrito.`, `Nenhum aviso ainda`, `O serviço de push não aceitou o teste. Desative e ative de novo neste aparelho.` e, para `429 too_soon`, o toast `Espere alguns segundos para testar de novo.` A frase do horário de silêncio é estática.

As seções 3 e 4 aparecem em todos os estados com o servidor ligado; mudar um controle grava na hora (`PUT /api/push/settings`) e mostra `toast('Preferências salvas')`. Interruptores são o `Switch` de `components/ui/switch.tsx`; seletores, o `GlassSelect`.

### 10.2 `lib/push.ts`

- `pushSupport()`:
  - `ios-install` quando o navegador é iOS ou iPadOS (`/iPhone|iPad|iPod/` no `userAgent`, ou `MacIntel` com `maxTouchPoints > 1`), não está em modo standalone (`navigator.standalone !== true` e `matchMedia('(display-mode: standalone)')` falso) e não tem `PushManager`;
  - `unsupported` sem `serviceWorker`, `PushManager` ou `Notification`;
  - senão `supported`.
- Estado da página: `server-off` (config `enabled: false`) > suporte > `denied` (`Notification.permission === 'denied'`) > `on` (há inscrição no navegador e o `id` dela está em `devices`) > `off`.
- `enableThisDevice()`, só no clique: `Notification.requestPermission()`; se não for `granted`, para. Depois registra `/sw.js` com `scope: '/'`, espera `ready`, `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey })`, envia `POST /api/push/subscriptions` com `label = deviceLabel(navigator.userAgent)` e grava `localStorage['faculdoug.push.owner'] = SHA-256 hex da matrícula da sessão`, `['faculdoug.push.key'] = publicKey` e `['faculdoug.push.id'] = id do aparelho`.
- `disableThisDevice()`: `DELETE /api/push/subscriptions/<id>`, `subscription.unsubscribe()` e limpa as duas chaves.
- `forgetThisDevice()`: igual a `disableThisDevice`, sem lançar erro.
- `resyncThisDevice()` (efeito do shell, uma vez por carga de `/app`), com uma inscrição no navegador:
  - dono gravado diferente da matrícula atual: `unsubscribe()` e limpa as três chaves;
  - chave gravada diferente da `publicKey` atual: `unsubscribe()` e, com permissão `granted`, inscreve de novo como em `enableThisDevice`;
  - senão, lê `GET /api/push/settings`. O `id` do navegador está em `devices`: reenvia `POST /api/push/subscriptions` (chaves novas). O `id` do navegador é diferente do `id` gravado (o navegador trocou o endpoint): reenvia o `POST` e grava o `id` novo. O `id` do navegador é igual ao gravado e não está em `devices` (removido em outro aparelho, por "Sair de todos os aparelhos" ou por 404/410): `unsubscribe()` e limpa as três chaves, sem reinscrever.
- `deviceLabel(ua)`: `iPhone`, `iPad`, `Android`, ou `<Windows|Mac|Linux> · <Chrome|Edge|Firefox|Safari|Opera>`; senão `Navegador`.
- `id` do aparelho = SHA-256 hex do endpoint, calculado com `crypto.subtle`.

### 10.3 Destinos

`url` e `actions[].url` são caminhos da própria origem que começam com `/app` ou `/login`. O service worker recusa outro valor e usa `/app`. `actions[].post` só é aceito no formato `/api/chat/spaces/<id>/seen`, com `<id>` de letras, números, `_` e `-`; outro valor é ignorado e a ação vira um toque comum.

### 10.4 `sw.js`

- `push`: lê `event.data.json()`. Chama `self.registration.showNotification(title, { body, tag, icon: '/icon-192.png', badge: '/badge-96.png', data: { url, actions }, actions: actions.map(({ action, title }) => ({ action, title })), silent, renotify, requireInteraction })`, omitindo opções indefinidas. Sem dados válidos, mostra `FaculDoug` com `Abra o app para ver.` (o Safari exige uma notificação por push).
- `notificationclick`: fecha a notificação. Ação com `post`: `fetch(post, { method: 'POST', headers: { 'X-Faculdoug': '1' }, credentials: 'same-origin' })`, sem abrir janela. Senão a URL é a da ação ou a de `data.url`. Procura janela da origem com `clients.matchAll({ type: 'window', includeUncontrolled: true })`: se existe, `focus()` e `postMessage({ type: 'faculdoug:navigate', url })`; se não, `clients.openWindow(url)`.
- `pushsubscriptionchange`: não faz nada. A ressincronização do app cobre (§10.2).
- `install`: `skipWaiting()`. `activate`: `clients.claim()`. Nenhum `fetch` handler, nenhum cache.

## 11. Privacidade

- O conteúdo cifrado passa pelos serviços de push do Google, da Apple, da Mozilla ou da Microsoft, que não conseguem ler. Eles veem o endpoint, o tamanho e o horário.
- Na tela bloqueada aparecem só os textos da §7: nome de cadeira, tarefa e remetente. Nunca valor de nota, texto de e-mail, sala ou horário de todas as aulas, título de livro ou mensagem de erro técnica. O trecho do Chat só com a opção ligada pelo aluno.
- O registro ganha o endpoint e as chaves públicas do navegador, ligados ao `user_id`, apagados com a conta.
- Nenhum log, fixture, screenshot, commit ou PR com dado real. As fixtures usam "ALUNO TESTE", matrícula `0000000000` e nomes fictícios.

## 12. Testes

### 12.1 Unitários (Vitest)

- `push/webpush.test.ts`: o vetor da RFC 8291 §5 reproduz o corpo cifrado exato; o JWT tem `aud`, `exp` e `sub` certos e assinatura que `crypto.subtle.verify` aceita com a chave pública; `buildPushRequest` monta os cabeçalhos de §5.1.
- `push/messages.test.ts`: cada variante de §7 com os exemplos dos protótipos, com nomes fictícios; corte com `…`; lista; formatação de hora.
- `push/planner.test.ts` sobre banco em memória: regras de §6.5 (2 h, 24 h, madrugada com o silêncio ligado e desligado, frescor, entregue, data mudada), §6.6 (vazio, sem frescor, silêncio cobrindo 07:00, hora-limite) e §6.7 (`auth` imediato, `failing` na 3ª, marca diária, resolvido).
- `push/endpoint.test.ts`: aceita os quatro serviços; recusa `http:`, outra porta, usuário na URL, host parecido (`fcm.googleapis.com.exemplo.org`), mais de 1024 caracteres; aceita a origem de teste só quando passada.
- Sync: `moodle-sync`, `guri-sync` e `google/chat` gravam os eventos de §6.2 a §6.4 só com baseline; nada no primeiro sync; grupo e `SPACE` não geram `chat_dm`; nota igual não gera evento.
- Servidor: `push/sender.test.ts` contra um servidor HTTP local (`test-server.ts`): 201, 410 apaga, 500 mantém, timeout, redirect não seguido, log sem endpoint. `push/dispatcher.test.ts`: §8 (sem inscrição, silêncio, tipo desligado, presença, conversa vista, agrupamento, ordem). `routes/push.test.ts`: §9.3, isolamento (aluno A não lista nem apaga do B), troca de dono, limite de 10, `logout-all` apaga tudo, exclusão de conta apaga em cascata. `config.test.ts`: as variáveis novas. `public-headers.test.ts`: `worker-src 'self'` e os cabeçalhos de `/sw.js`.
- Web: `lib/push.test.ts` (`pushSupport`, `deviceLabel`, estado da página) e `sw.test.ts`, que carrega `public/sw.js` num `vm` com `self`, `clients` e `registration` falsos.

Nenhum teste envia push a serviço real.

### 12.2 Mock

`packages/mock-unipampa` ganha o serviço de push fictício:

- `POST /push/:id` grava `{ id, ttl, urgency, topic, encoding, length }` (nunca o corpo) e responde 201; com o cenário `push-gone` ativo para aquele `id`, responde 410;
- `GET /__push` lista o que chegou; `DELETE /__push` limpa.

### 12.3 E2E (`apps/web/e2e/push.spec.ts`)

O `global-setup.ts` gera uma chave P-256 temporária com `node:crypto`, grava o PEM na pasta temporária do servidor e passa `FACULDOUG_VAPID_KEY_FILE` e `FACULDOUG_PUSH_TEST_ORIGIN=http://127.0.0.1:4400` ao servidor.

O Chromium do agent-browser não pode falar com o FCM. Antes de cada ativação, o spec injeta por `evalJs` substitutos de `Notification.requestPermission`, `Notification.permission`, `ServiceWorkerContainer.prototype.register`/`ready` e `PushManager.prototype.subscribe`/`getSubscription`, com uma inscrição de endpoint `http://127.0.0.1:4400/push/e2e-<n>` e chaves P-256 reais geradas no navegador.

Jornadas:

1. Menu: o item "Avisos no celular" aparece logo abaixo de Configurações (desktop e "Mais" no celular) e abre `/app/push`.
2. Ativar: o aparelho aparece na lista como "este aparelho".
3. Enviar teste: o mock registra um push para `e2e-1` com `TTL: 60` e `Urgency: high`.
4. Preferências: desligar "Notas novas", recarregar, continua desligado; o silêncio vem desligado; ligar e mudar para 23:00–06:00.
5. Inscrição morta: com `push-gone`, "Enviar teste" faz o aparelho sumir da lista.
6. Estados: `Notification.permission = 'denied'` mostra o texto de bloqueio; sem `PushManager` e com user agent de iPhone mostra os passos da Tela de Início.
7. `?dia=` no calendário seleciona o dia; `/app/configuracoes#google` rola até a Conta Google.
8. Acessibilidade da página com o axe, nos temas claro e escuro.

## 13. Implantação

Passos com o operador presente, na VPS, depois que o deploy automático trouxer o código:

1. `sudo openssl ecparam -name prime256v1 -genkey -noout -out /etc/faculdoug/vapid.pem` e `sudo chmod 600 /etc/faculdoug/vapid.pem`. O arquivo nunca sai da VPS e nunca entra no repositório.
2. Copiar `deploy/vps/faculdoug.service` atualizado (`LoadCredential=vapid-key:/etc/faculdoug/vapid.pem` e `Environment=FACULDOUG_VAPID_KEY_FILE=%d/vapid-key`) para `/etc/systemd/system/`, `systemctl daemon-reload` e `systemctl restart faculdoug`. O deploy automático não instala unidade.
3. Conferir: `curl -s -H 'x-faculdoug: 1' https://<origem>/api/health` responde `ok: true`; a página `/app/push` mostra "Ativar neste aparelho".
4. Teste real com o operador: ativar no PC e no iPhone (pelo app da Tela de Início) e usar "Enviar teste". Conferir que o ícone do app aparece no aviso e, no Android se houver, o selo monocromático.
5. Saída de rede: a VM sai pela 443 (`ufw default allow outgoing`, guia:287). Se o teste no iPhone falhar com `network`, conferir a saída para `*.push.apple.com`.

Rollback: voltar a unidade anterior e reiniciar. O push fica desligado; as tabelas novas ficam vazias e inofensivas.

Trocar a chave VAPID invalida todas as inscrições. A ressincronização (§10.2) inscreve de novo os aparelhos com permissão concedida na próxima vez que o app abrir. Só trocar em caso de vazamento.

O guia (`docs/guia-de-configuracao.md`) ganha uma seção com os passos 1 a 3.

## 14. Riscos

| Risco | Mitigação |
|---|---|
| A sessão do Moodle ou do GURI cai e os avisos 1 a 3 param sem o aluno perceber | Aviso 7 imediato na pausa por credencial |
| Aviso de prazo com "não entregue" errado por retrato velho | Frescor de 24 h (§6.5) |
| Enxurrada depois do silêncio ou do primeiro sync | Baseline na detecção, eventos descartados sem aparelho, um aviso por tipo |
| Aparelho compartilhado recebe aviso de outro aluno | Endpoint único com troca de dono; o navegador apaga a inscrição ao sair e ao entrar com outra matrícula |
| SSRF pelo endpoint | Lista fechada (§5.2) |
| iOS revoga inscrição sem notificação | O service worker sempre mostra notificação; a supressão é no servidor |
| GURI em manutenção de madrugada gera 3 falhas seguidas | Com o silêncio ligado, ele segura o aviso, e problema resolvido antes do envio não entra. Com o silêncio desligado (padrão), o aviso pode chegar de madrugada; a página oferece o silêncio |

## 15. Decisões do operador (2026-12-16)

1. **Aviso 4 (biblioteca):** entra nesta change; os 7 avisos são entregues juntos. A sondagem e o desenho estão em §16.
2. **Nome da página:** "Avisos no celular", em `/app/push`, logo abaixo de Configurações. A lista do sino continua "Notificações".
3. **Textos fora dos protótipos:** aceitos os de §7 e §10.1.
4. **Conexão:** avisa já na pausa por sessão expirada; a regra da 3ª falha seguida vale só para falha passageira.
5. **Horário de silêncio:** desligado por padrão. A regra que leva o prazo de 24 h ao resumo da manhã só vale com o silêncio ligado (§6.5).

6. **Visual da seção de empréstimos:** `docs/designs/biblioteca/emprestimos.html`, gerado nesta rodada, vai para aprovação junto com o fingerprint (task 0.1).

## 16. Biblioteca (Meu Pergamum)

### 16.1 Sondagem de 2026-12-16 (read-only)

Feita com GETs públicos, leitura do JavaScript do catálogo (`https://unipampa.pergamum.com.br`) e um login real do operador, sem renovar nada:

| Fato | Fonte | Status |
|---|---|---|
| `POST /api/login` com JSON `{ username, password }` devolve `{ token_type: "Bearer", expires_in: 7200, access_token, refresh_token }`; access é JWT de 7200 s; refresh é opaco | login real | VERIFIED |
| O aluno entra com a matrícula e a senha da Unipampa (`msg_login` de `GET /api/parametros/instituicao`) | config pública | VERIFIED |
| Login sem captcha: atividade 93 ("Desabilitar Captcha na autenticação dos usuários") ligada, 1120 (reCAPTCHA no formulário) ausente em `GET /api/parametros/funcionalidades` | config pública | VERIFIED |
| `usaOAuth: true` existe, mas o login direto funcionou; OIDC não é obrigatório | login real | VERIFIED |
| `POST /api/login` `{ grant_type: "refresh_token", scope: "", refresh_token }` devolve um par novo; o refresh antigo passa a dar 401 (rotação) | login real | VERIFIED |
| `GET /api/emprestimo/titulos-pendentes?showDetails=0` com `Authorization: Bearer` devolve `{ titulos, numRenovacoesPermitidas }` (10 na Unipampa) | login real | VERIFIED |
| Campos de cada título: `codExemplar`, `codBibliotecaExemplar`, `descricao`, `tipoObra`, `dataDevolucaoPrevista` (`dd/MM/yyyy`), `qtdeRenovacoes`, `reservado`, `descBiblioteca` | JavaScript do catálogo (o operador não tinha empréstimo) | INFERRED |
| `POST /api/emprestimo/renovacao` com `[{ codExemplar, codBibliotecaExemplar }]` devolve `[{ sucesso, exemplar, mensagem }]`; o catálogo só oferece renovar sem reserva, sem atraso e com `qtdeRenovacoes < numRenovacoesPermitidas` | JavaScript do catálogo | INFERRED |
| Renovação pela internet ligada (atividade 17) e com e-mail automático ao aluno (atividade 117) | config pública | VERIFIED |
| Vida do refresh token | — | UNKNOWN |

### 16.2 Conta do Meu Pergamum por aluno

- Core: `packages/core/src/pergamum/account.ts`, cliente separado do de acervo, com `HttpClient` próprio (throttle de 300 ms, timeout de 15 s, sem cookie e sem seguir redirect), sobre `PERGAMUM_BASE_URL`:
  - `login(matricula, senha)`, `refresh(refreshToken)`, `loans(accessToken)` e `renew(accessToken, items)`;
  - erros: `PergamumAuthError` (400/401 no login ou no refresh), `PergamumApiError` (outros status), `ParseError('pergamum_loans')`; falha de transporte continua `HttpTransportError`;
  - `loans` converte `dataDevolucaoPrevista` para `AAAA-MM-DD` e rejeita item sem `codExemplar`, `codBibliotecaExemplar` ou data válida.
- `ServerContext` ganha `createPergamumAccountClient()`, ao lado de `createMoodleClient()`.
- Cofre: entrada `pergamum-token` (`users/<userId>/vault/pergamum-token.enc`, mesmo cofre e mesma chave do `SessionStore`), com `{ refresh: string, savedAt: number }`. Nunca a senha nem o access token. Classe `PergamumTokenStore` em `credentials.ts`, no molde do `SessionStore`.
- Trava: o `AppContext` ganha `pergamumLock` (`createLock` de `db/adapter.ts`). Tudo que lê ou grava o token passa por ela: login, sincronização, renovação, "Sair" e exclusão. A ordem é sempre `students.withLock` por fora e `pergamumLock` por dentro, nunca o inverso.
- Login do app (`routes/session.ts`): depois do `classify` de `:131-132`, só se o login for aceito, o servidor chama `pergamum.login(username, password)` com teto de 5 s (passado o teto, conta como falha). A senha não é usada depois disso. Nunca muda o aceite do login. Dentro do `withLock` de `:180-196`, o servidor espera a `pergamumLock` por no máximo 5 s; passado esse teto (uma leitura ou renovação em curso segura a trava), o refresh novo é descartado, com log `pergamum_login_failed` e `timeout`, e o login do app segue aceito. Com a trava obtida: com sucesso, grava o `refresh_token` no cofre e apaga `pergamum_auth_problem`, `pergamum_auth_since`, `pergamum_fail_streak` e `pergamum_fail_since`; os empréstimos são lidos na sincronização que o login já dispara (§16.3). O `access_token` do login é descartado. Falha: só o log `pergamum_login_failed` com o status ou `timeout`.
- "Sair" (`signOutStudent`) e `deleteStudent`, sob a `pergamumLock`: apagam a entrada `pergamum-token` e as quatro metas `pergamum_*` de problema.
- Quem já estava logado antes do deploy não tem token: a biblioteca e o aviso 4 só começam depois do próximo login no app. A página mostra o estado `not_connected` (§16.6).

### 16.3 Sincronização dos empréstimos

- `PergamumLoans` é um campo do `AppContext`, sem agendador nem timer próprio: pega carona na sincronização da Unipampa (a cada 30 min). Em `performSync` (`context.ts:137-146`), depois do `finally` que solta a vaga da Unipampa e só no caminho que adquiriu a vaga, chama `await ctx.pergamumLoans.maybeRun(now)`. Sem sessões (`:138`, só depois de "Sair", que já apagou o token) ou com a vaga abortada (`:140`), não roda; fica para a próxima sincronização. Se `syncWithSlot` lançar, `maybeRun` também não roda. `maybeRun` captura qualquer exceção e só loga (`pergamum_loans_failed`, só com o nome do erro), para nunca derrubar o runner do agendador. Ele só roda quando há token e `meta.pergamum_loans_synced_at` é nulo, tem mais de 6 h, ou é de antes das 06:30 de hoje com `now` depois das 06:30. Na prática: até 4 leituras por dia e uma logo depois das 06:30, que a sincronização das 06:30–07:00 apanha antes do aviso das 07:00. Essa leitura roda para todo aluno com token, com ou sem aparelho de push, porque alimenta a página `/app/biblioteca`; não depende do conjunto ativo (§17).
- O login já dispara `ctx.scheduler.trigger('session')` (`session.ts:208`); como `pergamum_loans_synced_at` é nulo ou antigo, essa sincronização lê os empréstimos. O `trigger()` próprio de §16.2 sai: no login, basta isso.
- `closeStudentContext` (`context.ts:266-270`) e `deleteStudent` (`students.ts:144-166`) esperam a `pergamumLock` antes de fechar a base.
- Sem token no cofre ou com `pergamum_auth_problem`, uma execução não faz nada.
- Uma execução, toda sob a `pergamumLock`:
  1. lê o token do cofre (`T`);
  2. `refresh(T)`;
  3. grava o refresh novo no cofre antes de qualquer outra chamada;
  4. `loans` com o access novo;
  5. substitui o retrato `library_loans` numa transação e grava `meta.pergamum_loans_synced_at = now` e `pergamum_fail_streak = 0`.
- Erros:
  - `PergamumAuthError` no passo 2: se o cofre ainda guarda `T`, apaga o token e grava `meta.pergamum_auth_problem = 'reconnect_required'` e `meta.pergamum_auth_since = now`; se o token mudou, ignora. O próximo login no app conserta.
  - Outro erro: `pergamum_fail_streak + 1` e, se era 0, `pergamum_fail_since = now`. Se o erro veio depois do passo 3, o token novo já está salvo.
  - Resposta do refresh perdida na rede: o Pergamum já rodou o token e o cofre guarda o antigo, então a próxima execução recebe 401 e vira `reconnect_required`. Risco aceito; o aviso 7 avisa.
- Migração M14 ganha a tabela:

```sql
CREATE TABLE library_loans (cod_exemplar TEXT NOT NULL, cod_biblioteca_exemplar TEXT NOT NULL, title TEXT NOT NULL, kind TEXT NOT NULL, library TEXT NOT NULL, due_date TEXT NOT NULL, renewals INTEGER NOT NULL, renewals_allowed INTEGER NOT NULL, reserved INTEGER NOT NULL, PRIMARY KEY (cod_exemplar, cod_biblioteca_exemplar));
```

- Renovável = `reserved = 0`, `due_date >= hoje` e `renewals < renewals_allowed` (a mesma regra do catálogo).

### 16.4 Renovação só a pedido do aluno

- Rota do aluno `POST /api/library/loans/renew` `{ items: [{ codExemplar, codBibliotecaExemplar }] }`, de 1 a 20 itens. Cada item precisa estar no retrato e ser renovável; senão `400 not_renewable`, sem chamar o Pergamum.
- Sob a `pergamumLock`: lê o token (`T`), `refresh(T)`, grava o token novo, `renew` uma vez com os itens, depois `loans` e troca o retrato.
- Respostas:
  - `200 { results: [{ codExemplar, ok, message }] }`, com `message` cortada em 200 caracteres;
  - sem token ou com `pergamum_auth_problem`: `409 pergamum_reconnect`;
  - `PergamumAuthError` no refresh: faz o mesmo que no sync (se o cofre ainda guarda `T`) e responde `409 pergamum_reconnect`;
  - falha de rede, timeout ou 5xx no refresh: `502 pergamum_unavailable`, nada foi renovado;
  - falha de rede, timeout ou 5xx no `renew`: `502 pergamum_renew_unknown` (o resultado é desconhecido; a página diz `Não deu para confirmar a renovação. Confira seus empréstimos.` e recarrega a lista);
  - falha no `loans` depois de um `renew` bem-sucedido: `200` com os `results` e o retrato antigo (a próxima sincronização corrige).
  - Erros da renovação não mexem em `pergamum_fail_streak`. Não há novo envio automático.
- Só a página chama a rota, depois de o aluno tocar em "Renovar" ou "Renovar todos" e confirmar no diálogo. A ação "Renovar" do aviso não renova: ela abre `/app/biblioteca?emprestimos=renovar`, que abre o mesmo diálogo (protótipo `push-biblioteca.html`: "o toque abre /app/biblioteca com o botão Renovar em destaque").
- Log: só `pergamum_renew` com a quantidade de itens e de sucessos. Nunca título nem código.
- O Pergamum manda um e-mail ao aluno a cada renovação (atividade 117).
- **Testes automatizados nunca renovam de verdade:** `renew` só é chamado contra o mock nos testes; `smoke:live` e qualquer script de auditoria não chamam a renovação, e um teste confere isso (`apps/server/scripts/smoke-live.ts` sem a string `renovacao`). A verificação real da renovação é manual, com o operador presente e escolhendo o empréstimo.

### 16.5 Aviso "Livro vence amanhã" (`push-biblioteca.html`)

- Uma vez por dia local `D`, marca `biblio:<D>`, na primeira rodada a partir de `S` (a hora do resumo, §6.6). `kind = 'library'`, chave de preferência `types.library`.
- Só com `meta.pergamum_loans_synced_at >= now - 86400`. Com retrato velho, nada é gravado; a partir das 12:00 (hora-limite, como o resumo), a marca é gravada sem enviar.
- Itens: `library_loans` com `due_date` = `D + 1 dia`. Sem item: grava a marca e não envia.
- Um item: título `Livro vence amanhã`; corpo `1 empréstimo da biblioteca vence em <dd/MM>. Renove para não ficar bloqueado.`; ações `Renovar` (`/app/biblioteca?emprestimos=renovar`) e `Ver empréstimos` (`/app/biblioteca?emprestimos`) se for renovável, senão só `Ver empréstimos` e o corpo `1 empréstimo da biblioteca vence em <dd/MM>. Devolva na biblioteca.`
- Vários: título `N livros vencem amanhã`; corpo `Empréstimos da biblioteca vencem em <dd/MM>. Renove todos de uma vez.`; ações `Renovar todos` e `Ver empréstimos` se ao menos um for renovável, senão só `Ver empréstimos` e o corpo `Empréstimos da biblioteca vencem em <dd/MM>. Devolva na biblioteca.`
- Toque: `/app/biblioteca?emprestimos`. `tag = biblio-<D+1>`. Nunca o título do livro.
- Os corpos com "Devolva na biblioteca." são texto novo, no padrão aprovado em §15.3.

### 16.6 Interface

- Visual: `docs/designs/biblioteca/emprestimos.html`, aprovado junto com esta change, cópia literal do que está marcado com `data-loans-new`. Estados pelo hash: `#lista`, `#confirmar`, `#resultado`, `#vazio`, `#sem-conta`.
- `/app/biblioteca` ganha a seção "Empréstimos", no topo da página, antes do conteúdo atual:
  - cada empréstimo: título, biblioteca, `Devolver até <dd/MM>`, `Renovações <n> de <limite>`, etiqueta `Vence amanhã`, `Reservado` ou `Atrasado` quando for o caso, e botão `Renovar` se for renovável;
  - `Renovar todos` no cabeçalho da seção quando houver mais de um renovável;
  - confirmação: diálogo `Renovar <n> empréstimo(s) no Pergamum?` com o texto `O Pergamum manda um e-mail a cada renovação.` e os botões `Renovar` e `Cancelar`;
  - resultado: a lista por item com `Renovado até <dd/MM>` ou a `message` do Pergamum;
  - sem empréstimo: `Nenhum empréstimo ativo.`; `not_connected` ou `reconnect_required`: `Entre de novo no app para ver seus empréstimos.` com o botão `Entrar` (`/login?reauth=1`).
- `?emprestimos` rola até a seção; `?emprestimos=renovar` também abre o diálogo com os renováveis que vencem amanhã.
- API: `GET /api/library/loans` → `200 { status: 'ok' | 'not_connected' | 'reconnect_required', syncedAt, loans: [...] }`; `loans` é `[]` quando `status` não é `ok`.

### 16.7 Testes

- Mock (`mock-unipampa`): `POST /pergamum/api/login` (senha do `ALUNO TESTE` aceita, refresh que roda e recusa o antigo com 401), `GET /pergamum/api/emprestimo/titulos-pendentes` com 3 empréstimos fictícios (um amanhã renovável, um amanhã reservado, um daqui a 10 dias), `POST /pergamum/api/emprestimo/renovacao` que só altera o estado do mock e conta as chamadas, e o cenário `pergamum-refresh-denied`.
- Unitários: `account.test.ts` (conversão de data, erros, refresh rotativo), `pergamum-loans.test.ts` (ordem gravar-antes-de-usar, falha depois do refresh mantém o token novo, 401 vira `reconnect_required`, duas execuções paralelas viram uma de cada vez), planner do aviso 4, rota de renovação (item não renovável, sem token, contagem de chamadas no mock), conexão com a fonte `pergamum`, e o teste de que `smoke-live.ts` não tem `renovacao`.
- E2E: a jornada 9 de `push.spec.ts` abre `/app/biblioteca?emprestimos=renovar`, confirma e vê o mock registrar uma renovação. Tudo contra o mock.

## 17. Leveza (requisito do operador, 2026-12-16)

A VPS é pequena (B2ats_v2, `MemoryMax=700M` em `deploy/vps/faculdoug.service`). A change não pode pesar:

- **Carona nas sincronizações que já existem.** Nada de loop novo por aluno: os eventos nascem na sincronização do Moodle, do GURI e do Google (§6.2–§6.4); os empréstimos vêm no fim da sincronização da Unipampa (§16.3); o despachante roda no fim dessas sincronizações. O único relógio novo é um `setInterval` de 5 min para o servidor inteiro, para os avisos por horário (prazos, resumo, biblioteca, conexão). Atraso máximo: 5 min.
- **Conjunto ativo.** `ServerContext.push.active: Set<userId>` = alunos com ao menos uma inscrição e ao menos um tipo ligado. Montado na subida (uma consulta `SELECT DISTINCT user_id FROM push_subscriptions` mais `meta.push_prefs` de cada um ao abrir o contexto) e atualizado na inscrição, na remoção, no 404/410, em `logout-all`, na exclusão, em `PUT /api/push/settings` e no job diário que apaga inscrições antigas. Todos chamam a mesma `push.refreshActive(userId)`, que reavalia o aluno e grava `push_active` sob `students.withLock`. Exceção: o 404/410 visto dentro de uma rodada não toma lock nem espera nada; só marca o aluno como pendente, na memória. Depois que o corpo da rodada termina e solta a trava de rodada, o despachante dispara `void push.refreshActive(userId).catch(log)`, desacoplado: nem `dispatch()` nem `close()` aguardam essa promessa (§8.1). Assim, `closeStudentContext` (chamado com o lock do aluno em `students.ts:113-118` e `:145`) nunca espera nada que espere esse mesmo lock.
- **`refreshActive` nunca abre contexto.** `withLock` abre o contexto quando ele não está no mapa (`students.ts:96-110`, via `openLocked`, `:40-56`); se `refreshActive` usasse esse caminho depois de um `closeLocked` (que tira a entrada do mapa em `:117` e fecha a base), reabriria o contexto, que vazaria fora do `closeAll`, ou gravaria numa base fechada. Por isso o `StudentContexts` ganha `withLockIfOpen(userId, fn: (ctx: AppContext | null) => Promise<T>)`: toma o mesmo lock do aluno e passa só a entrada que já está no mapa, ou `null`, sem chamar `openLocked`. `refreshActive` usa esse caminho e, como primeira coisa dentro do lock, retorna sem tocar a base se o contexto é `null` ou se o seu dispatcher está fechado. Fora disso, recalcula o aluno e grava `meta.push_active`.
- **A abertura reconcilia.** Ao abrir o contexto (`openStudentContext`), o servidor calcula se o aluno está no conjunto ativo (tem inscrição no registro e ao menos um tipo ligado), atualiza o Set e, se `meta.push_active` diverge do calculado, grava o valor certo; ao gravar `'0'`, apaga na mesma transação os eventos pendentes e as marcas `cx:` e `cxs:` (`setPushActive(false)`, §4.1). Assim, uma reavaliação perdida no fechamento é corrigida na próxima abertura. Ao entrar ou sair, grava `meta.push_active` (§6.1). Fora do conjunto: nenhum evento gravado, nenhuma rodada, nenhuma presença enviada pelo app, nenhum timer. A única exceção é a leitura de empréstimos (§16.3), que alimenta a página da biblioteca e roda para todo aluno com token; o teto da VPS (task 10.2) a cobre.
- **Nada por inscrição.** Nenhum timer nem conexão por aparelho; a inscrição é só uma linha no registro.
- **Serializado por aluno e limitado no servidor.** Uma rodada por aluno de cada vez (§8.1) e no máximo 2 rodadas ao mesmo tempo no servidor inteiro (`pushSlots`, um semáforo como os de sincronização). O relógio passa pelos alunos ativos um por vez dentro desse limite.
- **Envio enxuto.** Até 4 aparelhos por vez, timeout de 5 s, uma tentativa só (§5).
- **Intervalos conservadores.** Relógio de 5 min; empréstimos no máximo a cada 6 h (mais a leitura das 06:30); presença a cada 60 s só com a aba visível e só para quem tem mensagens diretas ligadas; teste no máximo a cada 30 s.
- **Índices e limpeza.** `push_events` tem índice por `(kind, handled_at)` e por `handled_at`; `push_marks` por `created_at`; `push_subscriptions` por `user_id` e `endpoint UNIQUE`; `library_loans` pela chave primária. Eventos tratados e marcas com mais de 30 dias são apagados em cada rodada (§6.1). O job diário (`registry/daily.ts`) apaga inscrições sem envio bem-sucedido há 90 dias (`COALESCE(last_success_at, created_at) < now - 90 d`) e chama `push.refreshActive(userId)` para cada aluno afetado.
- **Sem dependência nova** (D1).
- **Teto de custo**, medido em teste e na VPS:
  - teste `apps/server/src/push/budget.test.ts`, com um aluno de banco realista (300 prazos, 2000 mensagens de Chat, 500 marcas, 10 aparelhos) e o `PushSender` trocado por um fake sem rede e sem criptografia (o envio é conferido pela contagem de chamadas; a criptografia tem teste próprio em §12.1). Medidas:
    - CPU: `process.cpuUsage()` antes e depois de cada rodada; 3 rodadas de aquecimento e depois a mediana de 20 rodadas, com teto de 50 ms (o alvo esperado é bem menor; o teto já é a margem para CI compartilhado);
    - memória: o `gc` é exposto por `poolOptions.forks.execArgv: ['--expose-gc']` só para esse arquivo (projeto `budget` no `vitest.config.ts`); `gc()` antes e depois de 100 rodadas, com teto de 5 MB de crescimento de `heapUsed`;
    - aluno fora do conjunto ativo: a rodada não toca o banco (adaptador espião com zero chamadas);
    - relógio: com 200 alunos abertos e 10 ativos e `Date.now` injetado, o relógio chama `dispatch` só para os 10 ativos e abre só os bancos deles (contagem, sem tempo de parede);
  - na VPS (task 10.2): 24 h antes e 24 h depois do deploy, `systemctl show faculdoug -p MemoryCurrent` e o tempo de CPU do serviço; teto de +30 MB de memória média e +1 ponto percentual de CPU média. Acima disso, o operador decide se volta atrás.
