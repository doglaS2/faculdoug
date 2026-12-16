## Fingerprint desta change

O executor confere o fingerprint aprovado na task 0.2, antes de escrever qualquer código. O cálculo é este:

1. Para cada arquivo sob `openspec/changes/add-push-notifications/`, ler o conteúdo como UTF-8 e converter CRLF em LF.
2. Só no `tasks.md`, antes do hash, trocar cada ocorrência da regex multiline `^(\s*[-*] )\[[xX]\]` por `$1[ ]`.
3. Calcular o SHA-256 do conteúdo resultante (bytes UTF-8), em hex minúsculo.
4. Cada linha do manifest é `<hash hex minúsculo><dois espaços><path relativo à pasta da change, com />`.
5. Ordenar as linhas por path (ordem de código de caractere) e pôr `\n` depois de cada linha, inclusive a última.
6. O fingerprint é `sha256:` seguido do SHA-256, em hex minúsculo, dos bytes UTF-8 do manifest.

Comando que faz exatamente isso, no Git Bash, na raiz do repositório:

```
node -e "const fs=require('fs'),p=require('path'),c=require('crypto');const root='openspec/changes/add-push-notifications';const walk=d=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(p.join(d,e.name)):[p.join(d,e.name)]);const lines=walk(root).map(f=>{const rel=p.relative(root,f).split(p.sep).join('/');let t=fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n');if(rel==='tasks.md')t=t.replace(/^(\s*[-*] )\[[xX]\]/gm,(m,a)=>a+'[ ]');return c.createHash('sha256').update(t,'utf8').digest('hex')+'  '+rel;}).sort((a,b)=>{const x=a.slice(66),y=b.slice(66);return x<y?-1:x>y?1:0;});console.log('sha256:'+c.createHash('sha256').update(lines.map(l=>l+'\n').join(''),'utf8').digest('hex'))"
```

## Regras para todas as tasks

- **Só executar.** Toda decisão está em `design.md`. Parar com `PARKED_SPEC_DRIFT` e reportar, em vez de escolher outra solução, quando:
  - algo do design não puder ser feito como escrito;
  - um trecho citado não existir no código;
  - um comando de `Verify` não puder rodar.
- **Fontes visuais aprovadas** (só leitura, com os SHA-256 da task 0.2):
  - página: `docs/designs/inbox/notificacoes.html`, cópia literal do que está marcado com `data-push-new`;
  - empréstimos: `docs/designs/biblioteca/emprestimos.html`, cópia literal do que está marcado com `data-loans-new`;
  - avisos: `docs/designs/inbox/push-{resumo-manha,prazo,tarefa-nova,nota,biblioteca,chat-dm,conexao}.html`, com os textos já transcritos em design §7 e §16.5;
  - selo: `docs/designs/inbox/badge-96.png` e `badge-96.svg`, copiados sem mudança.
  - Nada de corrigir contraste, trocar cor ou mexer em espaçamento.
- **Shell:** todo comando roda no Git Bash, na raiz de um clone novo da `dev` (task 0.2).
- **Testes por task:** `pnpm exec vitest run <arquivos>` na raiz. Cada task termina com o `Verify` dela verde (saída 0, nenhum teste falhando e nenhum pulado além dos que já eram pulados) e com `pnpm typecheck` verde.
- **TDD:** comportamento novo segue red-green. O teste da task é escrito primeiro e precisa falhar pelo motivo esperado antes do código.
- **Commits:** Conventional Commits, um por task, sem `Co-Authored-By` e sem atribuição a ferramenta de geração de código em commit, PR ou código.
- **PR:** só para `dev`, com texto na primeira pessoa do singular. Merge só por ordem do operador.
- **Dependências:** nenhuma nova e nenhuma atualização (design D1). Sem Docker. Sem Playwright (`@playwright/test`, Playwright MCP, `@axe-core/playwright`): navegador só pelo agent-browser no WSL, que o `pnpm e2e` já usa.
- **Sistemas reais:** nunca acessar GURI, Moodle, Google, Pergamum, a VPS ou um serviço de push real (FCM, Mozilla, Apple, Microsoft). Tudo roda contra o `mock-unipampa`.
- **Renovação:** nenhum teste, script ou verificação do executor chama a renovação real do Pergamum (design §16.4). Renovar só contra o mock.
- **Segredos:** nenhuma chave VAPID, PEM ou chave privada em arquivo versionado. Chave de teste só gerada em memória ou em pasta temporária.
- **Dados:** nenhum dado pessoal real, nome real de pessoa, cadeira de aluno real, e-mail real, matrícula, senha ou credencial em código, fixture, log, screenshot, commit ou PR.
- **Vagas de navegador:** toda execução do agent-browser ocupa uma vaga criada de forma atômica em `C:\faculdoug-clones\browser-slots` (`mkdir slot1` ou `mkdir slot2`, com `owner.txt`). Se as duas existirem, esperar. Apagar a própria vaga ao terminar. No máximo 2 navegadores ao mesmo tempo, sempre headless.
- **Portas do E2E:**
  - o E2E usa as portas 4317 (app) e 4400 (mock), e nunca roda dois ao mesmo tempo;
  - antes de cada E2E, rodar `netstat -ano | findstr ":4317 :4400"`. Sem linha `LISTENING`, seguir. Com linha `LISTENING`, não encerrar nada, esperar 5 minutos e conferir de novo, por até 2 horas. Passadas 2 horas, parar e reportar;
  - processo só se encerra pelo PID que este executor iniciou.
- **Escopo do E2E:** só os specs listados na task 9.2, nunca a suíte inteira. `FACULDOUG_PHASE=push1` em todo `pnpm e2e` desta change.
- **Arquivos:** novos e editados em LF.

## 0. Aprovação e preparo

- [x] 0.1 Obter aprovação explícita do operador para proposal, design, spec, `docs/designs/inbox/notificacoes.html`, `docs/designs/biblioteca/emprestimos.html` e o selo.
  - Verify: a mensagem de aprovação cita o fingerprint `sha256:` desta change.
- [x] 0.2 Clonar a `dev` atualizada num diretório novo em `C:\faculdoug-clones\`, criar a branch `feat-push-notifications` e conferir as âncoras.
  - Verify: o comando de fingerprint acima imprime o fingerprint aprovado.
  - Verify: `for f in docs/designs/inbox/notificacoes.html docs/designs/biblioteca/emprestimos.html docs/designs/inbox/push-*.html docs/designs/inbox/badge-96.svg; do printf '%s  %s\n' "$(tr -d '\r' < "$f" | sha256sum | cut -c1-64)" "$f"; done; printf '%s  %s\n' "$(sha256sum < docs/designs/inbox/badge-96.png | cut -c1-64)" docs/designs/inbox/badge-96.png` imprime:
    - `fac481e2c9b67bfb9cae9bf3ae4939417e598513c36f04c12ce695ec837d4e1c  docs/designs/inbox/notificacoes.html`
    - `1077b390a9a3b43d6615ef343cf9437e4e00f0a4b7752de31a6007c2e14c66ac  docs/designs/biblioteca/emprestimos.html`
    - `bdd3728170e99f5b724465d4832a7f462e220f2e68c9cc5f7171206c5e52f64e  docs/designs/inbox/push-biblioteca.html`
    - `d10d6275d411ccb8999e7161990d3ce3382f98392ee07dc0c080c3c69edfbffe  docs/designs/inbox/push-chat-dm.html`
    - `ca3a074362e1211fa3554ec7a162e22885ec2ec5c5277e5d5dbd7d5696ceefa9  docs/designs/inbox/push-conexao.html`
    - `4a9bd4a815d65e7cf3a0d5133de3088d7e2f9ffd9f676e016993c0d3756508ad  docs/designs/inbox/push-nota.html`
    - `1923279371bf18e1e869c43e41e539efc492039966e0f93003a62eb7393fbd14  docs/designs/inbox/push-prazo.html`
    - `d2d40d93db0c948c96c533c3c92ee27f12bab8aaeb812d08f3aa0d7418f8dc2b  docs/designs/inbox/push-resumo-manha.html`
    - `23d8722c586bdce3611d42c00577c49e2f0fc25c6afcab6ba99bf0d58d72333b  docs/designs/inbox/push-tarefa-nova.html`
    - `0e970740e1c506d26c325ac4db65c5fad501b72b76fc42d806a9356851898934  docs/designs/inbox/badge-96.svg`
    - `54ac0af24a913b92f61ff7105f330d7e3185b78e6e99092fabc9465dc43a4f38  docs/designs/inbox/badge-96.png`
  - Divergência em qualquer uma: `PARKED_SPEC_DRIFT`.

## 1. Core: protocolo

- [x] 1.1 `push/webpush.ts` e `push/types.ts` (design §4.1, §5.1).
  - Covers: `push-notifications :: Web Push Message Encryption`
  - Touch: `packages/core/src/push/webpush.ts`, `push/types.ts`, `push/webpush.test.ts`, `packages/core/src/index.ts`
  - Verify: `pnpm exec vitest run packages/core/src/push/webpush.test.ts` verde, com o vetor da RFC 8291 §5 byte a byte, a verificação do JWT e os cabeçalhos de §5.1 (`TTL`, `Urgency`, `Topic` de 32 caracteres).
- [x] 1.2 `push/endpoint.ts` (design §5.2).
  - Covers: `push-notifications :: Closed List Of Push Endpoints :: Unknown host refused`
  - Touch: `packages/core/src/push/endpoint.ts`, `push/endpoint.test.ts`, `packages/core/src/index.ts`
  - Verify: `pnpm exec vitest run packages/core/src/push/endpoint.test.ts` verde com os casos de design §12.1.

## 2. Core: dados e detecção

- [ ] 2.1 M14, repositório de push, preferências e `classesByDay` exportada (design §4.1, §6.1, §8.2).
  - Touch: `packages/core/src/db/migrations.ts`, `migrations.test.ts`, `db/repositories/push.ts`, `db/repositories/push.test.ts`, `queries/calendar.ts`, `packages/core/src/index.ts`
  - Verify: `pnpm exec vitest run packages/core/src/db packages/core/src/queries/calendar.test.ts` verde; o teste do repositório cobre deduplicação, `insertPushMark` devolvendo `false` na repetição, `prunePushTables`, `setPushActive(false)` apagando eventos pendentes e marcas `cx:`/`cxs:`, e preferências inválidas voltando ao padrão.
- [ ] 2.2 Eventos de tarefa nova e de nota do Moodle (design §6.2, §6.3).
  - Covers: `push-notifications :: Push Event Detection Without Duplicates :: First sync creates no event`, `Same grade read again`
  - Touch: `packages/core/src/sync/moodle-sync.ts`, `sync/moodle-sync.test.ts`
  - Verify: `pnpm exec vitest run packages/core/src/sync` verde, com evento para `assign` e `quiz` novos, nenhum para outro `modname`, nenhum no primeiro sync, nota nova gera e nota igual não gera; os testes ligam `meta.push_active = '1'` antes, e sem a meta nenhum evento é gravado.
- [ ] 2.3 Eventos de nota do GURI (design §6.3).
  - Covers: `push-notifications :: Push Event Detection Without Duplicates :: GURI grade appears`
  - Touch: `packages/core/src/sync/guri-sync.ts`, `sync/guri-sync.test.ts`
  - Verify: `pnpm exec vitest run packages/core/src/sync/guri-sync.test.ts` verde, com primeira leitura do Histórico sem evento, Histórico vazio já lido gerando evento na primeira nota, nota nova com evento sem o valor (nem na chave), nota igual sem evento; sem `meta.push_active = '1'`, nenhum evento.
- [ ] 2.4 Eventos de mensagem direta (design §6.4).
  - Covers: `push-notifications :: Push Event Detection Without Duplicates :: Group messages are ignored`
  - Touch: `packages/core/src/google/chat.ts`, `google/chat.test.ts`
  - Verify: `pnpm exec vitest run packages/core/src/google` verde, com DM gerando um evento por conversa e por execução, sem o texto; grupo, `SPACE` e primeira busca sem evento; sem `meta.push_active = '1'`, nenhum evento.

## 3. Core: textos e planejamento

- [ ] 3.1 `push/messages.ts` (design §7).
  - Covers: `push-notifications :: New Activity Notice`, `New Grade Notice Without The Value`, `Direct Message Notice :: Neutral body by default`, `Excerpt turned on`, `Morning Summary :: Light day`, `Busy day`, `Connection Problem Notice :: Google expired`, `Two problems`
  - Touch: `packages/core/src/push/messages.ts`, `push/messages.test.ts`, `packages/core/src/index.ts`
  - Verify: `pnpm exec vitest run packages/core/src/push/messages.test.ts` verde, com uma asserção por variante de §7 usando nomes fictícios e a asserção de que nenhum texto de nota contém o valor.
- [ ] 3.2 `push/planner.ts` (design §6.5 a §6.7).
  - Covers: `push-notifications :: Deadline Reminders`, `Morning Summary :: Nothing to say`, `Connection Problem Notice :: Passing failure is quiet`, `Third failure`, `One notice per day`
  - Touch: `packages/core/src/push/planner.ts`, `push/planner.test.ts`, `packages/core/src/index.ts`
  - Verify: `pnpm exec vitest run packages/core/src/push/planner.test.ts` verde com os casos de design §12.1, inclusive a regra da madrugada, o frescor de 24 h, a hora-limite das 12:00 do resumo, "Sair" sem aviso de conexão e o teto de 3 avisos por problema contínuo (com `desde` estável, marcas `cxs:` e limpeza ao resolver) e `reconnect_required` fora da sequência `failing` do Google.

## 3B. Biblioteca (design §16)

- [ ] 3B.1 Mock do Meu Pergamum (design §16.7).
  - Touch: `packages/mock-unipampa/src/server.ts`, `src/scenarios.ts`, `src/pergamum-account-mock.test.ts`
  - Verify: `pnpm exec vitest run packages/mock-unipampa` verde: login do `ALUNO TESTE`, refresh rotativo com o antigo dando 401, 3 empréstimos fictícios, renovação que só muda o mock e conta chamadas, cenário `pergamum-refresh-denied`.
- [ ] 3B.2 `pergamum/account.ts`, `library_loans` na M14 e repositório (design §16.2, §16.3).
  - Covers: `push-notifications :: Library Loan Sync`
  - Touch: `packages/core/src/pergamum/account.ts`, `pergamum/account.test.ts`, `packages/core/src/db/migrations.ts`, `db/repositories/library-loans.ts`, `db/repositories/library-loans.test.ts`, `packages/core/src/index.ts`
  - Verify: `pnpm exec vitest run packages/core/src/pergamum packages/core/src/db` verde.
- [ ] 3B.3 Login no Pergamum no login do app, cofre `pergamum-token`, `PergamumLoans` com `pergamumLock`, limpeza em "Sair" e na exclusão (design §16.2, §16.3).
  - Covers: `push-notifications :: Library Account Without Stored Password`
  - Touch: `apps/server/src/routes/session.ts`, `credentials.ts`, `context.ts`, `students.ts`, `server-context.ts`, `apps/server/src/pergamum-loans.ts`, `pergamum-loans.test.ts`, `routes/session.test.ts`
  - Verify: `pnpm exec vitest run apps/server/src/pergamum-loans.test.ts apps/server/src/routes` verde, com gravar-antes-de-usar, 401 virando `reconnect_required`, duas execuções paralelas serializadas, login concorrente com sync sem perder o token novo, "Sair" limpando token e metas, a leitura das 06:30 por carona, nenhuma leitura sem sessões ou com a vaga abortada, exceção dentro de `maybeRun` sem derrubar o agendador, sync segurando a `pergamumLock` com o login do app aceito em até ~5 s, o login aceito com o Pergamum fora do ar e o teto de 5 s.
- [ ] 3B.4 Aviso 4 no planner e nos textos, e a fonte `pergamum` na conexão (design §6.7, §7.7, §16.5).
  - Covers: `push-notifications :: Library Loan Notice`, `Connection Problem Notice`
  - Touch: `packages/core/src/push/planner.ts`, `push/messages.ts`, `push/planner.test.ts`, `push/messages.test.ts`
  - Verify: `pnpm exec vitest run packages/core/src/push` verde, com item renovável, reservado, vários, snapshot velho e nenhum título de livro no texto.
- [ ] 3B.5 Rotas `GET /api/library/loans` e `POST /api/library/loans/renew` e o teste de que `smoke-live.ts` não tem `renovacao` (design §16.4, §16.6).
  - Covers: `push-notifications :: Loan Renewal Only On The Student's Request`
  - Touch: `apps/server/src/routes/library.ts`, `routes/library-loans.test.ts`, `apps/server/scripts/smoke-live.test.ts`
  - Verify: `pnpm exec vitest run apps/server/src/routes/library-loans.test.ts apps/server/scripts` verde, com a contagem de renovações do mock igual a 1 no caso confirmado e 0 nos recusados, e os status 409, 502 `pergamum_unavailable` e 502 `pergamum_renew_unknown`.

## 4. Servidor: chave, registro e envio

- [ ] 4.1 `FACULDOUG_VAPID_KEY_FILE`, `FACULDOUG_PUSH_TEST_ORIGIN` e `push/vapid.ts` (design §4.2).
  - Covers: `push-notifications :: VAPID Key From The Server Host`, `Closed List Of Push Endpoints :: Test origin only on loopback`
  - Touch: `apps/server/src/config.ts`, `config.test.ts`, `apps/server/src/push/vapid.ts`, `push/vapid.test.ts`, `main.ts`, `server-context.ts`
  - Verify: `pnpm exec vitest run apps/server/src/config.test.ts apps/server/src/push/vapid.test.ts` verde; o teste do erro confere que a mensagem não tem o caminho.
- [ ] 4.2 Migração R2 e `push/subscriptions.ts` (design §9.1, §9.2).
  - Covers: `push-notifications :: Push Subscriptions Per Student And Device :: Shared device changes owner`, `Eleventh device`
  - Touch: `apps/server/src/registry/migrations.ts`, `registry/migrations.test.ts`, `apps/server/src/push/subscriptions.ts`, `push/subscriptions.test.ts`
  - Verify: `pnpm exec vitest run apps/server/src/registry apps/server/src/push/subscriptions.test.ts` verde, com cascata ao apagar o aluno.
- [ ] 4.3 `push/sender.ts` (design §5).
  - Covers: `push-notifications :: Expired Subscription Cleanup`
  - Touch: `apps/server/src/push/sender.ts`, `push/sender.test.ts`
  - Verify: `pnpm exec vitest run apps/server/src/push/sender.test.ts` verde contra o servidor HTTP local: 201, 410, 404, 503, timeout, 302 sem seguir, log sem endpoint.

## 5. Servidor: despachante e API

- [ ] 5.1 `push/dispatcher.ts`, `push/presence.ts`, relógio de 5 min e ganchos em `context.ts` e `google/account.ts` (design §4.2, §8).
  - Covers: `push-notifications :: Push Preferences And Quiet Hours :: Quiet night`, `Type off`, `One Message Per Type Per Run`, `Direct Message Notice :: App open and visible`, `Push Event Detection Without Duplicates :: Enabling push does not replay the past`
  - Touch: `apps/server/src/push/dispatcher.ts`, `push/dispatcher.test.ts`, `push/presence.ts`, `context.ts`, `google/account.ts` (inclusive o tipo `GoogleHost`), `main.ts`, `server-context.ts`
  - Verify: `pnpm exec vitest run apps/server/src/push` verde com os casos de design §12.1 e com `close()` esperando a rodada em curso.
- [ ] 5.2 `routes/push.ts`, `student-app.ts` e `logout-all` (design §9.3).
  - Covers: `push-notifications :: Push Subscriptions Per Student And Device :: Another student's device is not reachable`, `Sign out of all devices`, `VAPID Key From The Server Host :: Push disabled without a key`, `Push Preferences And Quiet Hours :: Invalid preferences refused`, `Notification Push Page :: Send test`
  - Touch: `apps/server/src/routes/push.ts`, `routes/push.test.ts`, `student-app.ts`, `routes/session.ts`, `isolation.test.ts`
  - Verify: `pnpm exec vitest run apps/server/src/routes/push.test.ts apps/server/src/isolation.test.ts apps/server/src/routes` verde.
- [ ] 5.3 CSP `worker-src 'self'` e cabeçalhos de `/sw.js` (design §4.3).
  - Covers: `push-notifications :: Minimal Service Worker :: Worker allowed by the page policy`
  - Touch: `apps/server/src/public-headers.ts`, `public-headers.test.ts`, `app.ts`, `app.test.ts`
  - Verify: `pnpm exec vitest run apps/server/src/public-headers.test.ts apps/server/src/app.test.ts` verde, com `/sw.js` respondendo os quatro cabeçalhos de §4.3.

- [ ] 5.4 Conjunto ativo, `meta.push_active`, `pushSlots`, relógio único de 5 min, limpeza diária de inscrições e o teste de custo (design §17).
  - Covers: `push-notifications :: Lightweight Operation`
  - Touch: `apps/server/src/push/active.ts`, `push/dispatcher.ts`, `push/budget.test.ts`, `server-context.ts`, `students.ts` (`withLockIfOpen`), `context.ts` (reconciliação na abertura), `main.ts`, `registry/daily.ts`, `registry/daily.test.ts`, `vitest.config.ts`
  - Verify: `pnpm exec vitest run apps/server/src/push apps/server/src/registry` verde, com o `budget.test.ts` dentro dos tetos de design §17 (o teste imprime a mediana de CPU e o crescimento do heap), o guarda de §8.1 antes de `prunePushTables` e o `daily.test.ts` tirando do conjunto ativo o aluno que perdeu a última inscrição, exclusão ou fechamento do aluno durante uma rodada com 410 terminando sem travar, `close()` sem aguardar a reavaliação pós-rodada, `refreshActive` pendente durante `closeLocked` sem reabrir o contexto (o mapa continua sem a entrada) e sem gravar na base fechada, e a reabertura reconciliando `meta.push_active` com o calculado (com `'0'`, eventos pendentes e marcas `cx:`/`cxs:` apagados).

## 6. Mock

- [ ] 6.1 Serviço de push fictício (design §12.2).
  - Touch: `packages/mock-unipampa/src/server.ts`, `src/scenarios.ts`, `src/push-mock.test.ts`
  - Verify: `pnpm exec vitest run packages/mock-unipampa` verde: `POST /push/:id` grava sem o corpo, `push-gone` responde 410, `GET /__push` e `DELETE /__push`.

## 7. Web

- [ ] 7.1 `public/sw.js` e `public/badge-96.png` (design §10.3, §10.4); SVG mestre em `docs/brand/faculdoug-notification-badge.svg` e linha nova em `docs/brand/README.md`.
  - Covers: `push-notifications :: Minimal Service Worker :: Tap opens the destination`, `Foreign URL refused`, `Invalid payload still shows`, `Direct Message Notice :: Mark as read from the notification`
  - Touch: `apps/web/public/sw.js`, `apps/web/public/badge-96.png`, `apps/web/src/sw.test.ts`, `docs/brand/faculdoug-notification-badge.svg`, `docs/brand/README.md`
  - Verify: `pnpm exec vitest run apps/web/src/sw.test.ts` verde; `cmp docs/designs/inbox/badge-96.png apps/web/public/badge-96.png` e `cmp docs/designs/inbox/badge-96.svg docs/brand/faculdoug-notification-badge.svg` sem saída.
- [ ] 7.2 `lib/push.ts`, `lib/api.ts` e `lib/queries.ts` (design §10.2).
  - Covers: `push-notifications :: Device Ownership On The Browser`
  - Touch: `apps/web/src/lib/push.ts`, `lib/push.test.ts`, `lib/api.ts`, `lib/queries.ts`
  - Verify: `pnpm exec vitest run apps/web/src/lib/push.test.ts` verde, com `pushSupport` (iPhone fora da Tela de Início, iPadOS, sem suporte, suportado), `deviceLabel` e a ordem de estados.
- [ ] 7.3 Página `/app/push`, menu e rota (design §4.4, §10.1), porte literal de `notificacoes.html`.
  - Covers: `push-notifications :: Notification Push Page`
  - Touch: `apps/web/src/routes/app/PushPage.tsx`, `components/app/AppShell.tsx`, `components/app/nav.ts`, `components/app/screen.ts`, `router.tsx`
  - Verify: `pnpm typecheck`, `pnpm lint` e `pnpm --filter @faculdoug/web build` verdes, e `node apps/web/scripts/check-chunks.mjs` verde.
- [ ] 7.4 Presença, ressincronização e navegação pelo service worker no shell; `forgetThisDevice` nas saídas de Configurações (design §4.4, §8.6, §10.2).
  - Covers: `push-notifications :: Device Ownership On The Browser :: Sign out`, `Another student signs in on the same browser`, `Device removed elsewhere stays removed`
  - Touch: `apps/web/src/components/app/AppShell.tsx`, `routes/app/SettingsPage.tsx`, `routes/terms/TermsPage.tsx`, `lib/push.ts`, `lib/push.test.ts`
  - Verify: `pnpm exec vitest run apps/web/src/lib/push.test.ts` verde, com a regra de `resyncThisDevice` (outro dono, chave nova, aparelho listado, endpoint trocado, aparelho removido em outro lugar).
- [ ] 7.5 `?dia=` no calendário e `#google` em Configurações (design §4.4).
  - Covers: `push-notifications :: Deep Links For Notice Destinations`
  - Touch: `apps/web/src/routes/app/CalendarPage.tsx`, `routes/app/SettingsPage.tsx`, `components/app/settings/GoogleSection.tsx`
  - Verify: `pnpm typecheck` e `pnpm lint` verdes; o comportamento é conferido no E2E da task 8.1.

- [ ] 7.6 Seção "Empréstimos" em `/app/biblioteca`, com `?emprestimos` e o diálogo de renovação (design §16.6). Porte literal de `docs/designs/biblioteca/emprestimos.html` (o que está marcado com `data-loans-new`).
  - Covers: `push-notifications :: Loan Renewal Only On The Student's Request :: Notification action does not renew`
  - Touch: `apps/web/src/routes/app/LibraryPage.tsx`, `lib/api.ts`, `lib/queries.ts`
  - Verify: `pnpm typecheck`, `pnpm lint` e `pnpm --filter @faculdoug/web build` verdes; comportamento na jornada 9 da task 8.1.

## 8. E2E

- [ ] 8.1 `apps/web/e2e/push.spec.ts` e o `global-setup.ts` com a chave temporária e `FACULDOUG_PUSH_TEST_ORIGIN` (design §12.3, jornadas 1 a 8, e a jornada 9 de design §16.7, depois da 7.6).
  - Covers: cenários de interface de `Notification Push Page`, `Expired Subscription Cleanup :: Gone subscription removed` e `Deep Links For Notice Destinations`
  - Touch: `apps/web/e2e/push.spec.ts`, `apps/web/e2e/support/global-setup.ts`
  - Verify: na task 9.2.

## 9. Documentação e validação

- [ ] 9.1 `openspec/project.md` (a linha do Pergamum em External Dependencies passa a citar o Meu Pergamum com login), `docs/arquitetura.md` (push, tabelas `push_events`, `push_marks`, `push_subscriptions`, `library_loans`, cofre `pergamum-token`, rotas, CSP), `docs/guia-de-configuracao.md` (design §13, passos 1 a 3) e `deploy/vps/faculdoug.service` (`LoadCredential=vapid-key:/etc/faculdoug/vapid.pem` e `Environment=FACULDOUG_VAPID_KEY_FILE=%d/vapid-key`).
  - Verify: `rg -n "push_subscriptions|FACULDOUG_VAPID_KEY_FILE" docs/arquitetura.md docs/guia-de-configuracao.md deploy/vps/faculdoug.service` com pelo menos uma linha em cada arquivo; `pnpm exec vitest run scripts` verde (testes dos scripts de deploy).
- [ ] 9.2 Gates:
  - `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` e `pnpm check:secrets` verdes;
  - E2E só dos afetados: `FACULDOUG_PHASE=push1 pnpm e2e apps/web/e2e/push.spec.ts apps/web/e2e/settings.spec.ts apps/web/e2e/calendar.spec.ts apps/web/e2e/notifications.spec.ts apps/web/e2e/journey.spec.ts`, verde;
  - `npx openspec validate add-push-notifications --strict --no-interactive` verde.
  - Verify: as saídas dos sete comandos no relatório.
- [ ] 9.3 Conferência visual do porte em 1440 px e 390 px, nos dois temas, contra `notificacoes.html`:
  - com o agent-browser em `set media <tema> reduced-motion`, gravar em `.e2e-screenshots/push1/` a `/app/push` portada (com o mock do E2E, estados `on` e `ios-install`) e o `notificacoes.html` aberto por `file://` com `#ativo` e `#iphone`;
  - comparar cada par visualmente; diferença de marcação no que é `data-push-new` é `PARKED_SPEC_DRIFT`.
  - Verify: lista das diferenças encontradas (vazia) no relatório.
- [ ] 9.4 Push da branch e PR para `dev`, com corpo em português na primeira pessoa, citando o fingerprint.
  - Verify: `gh pr view --json baseRefName` devolve `dev`.

## 10. Implantação (com o operador presente)

- [ ] 10.1 Depois do merge na `main` e do deploy automático, seguir design §13 passos 1 a 5 na VPS. O executor não faz esta task.
  - Verify: o operador recebe "Teste do FaculDoug" no PC e no iPhone (app da Tela de Início).

- [ ] 10.2 Medir o custo na VPS, com o operador (design §17): 24 h antes e 24 h depois do deploy, `systemctl show faculdoug -p MemoryCurrent` a cada hora e o `CPUUsageNSec` no começo e no fim. O executor não faz esta task.
  - Verify: aumento de no máximo 30 MB de memória média e 1 ponto percentual de CPU média.

## Cobertura

| Requirement | Tasks |
|---|---|
| VAPID Key From The Server Host | 4.1, 5.2 |
| Web Push Message Encryption | 1.1 |
| Closed List Of Push Endpoints | 1.2, 4.1, 4.3 |
| Push Subscriptions Per Student And Device | 4.2, 5.2 |
| Expired Subscription Cleanup | 4.3, 8.1 |
| Push Event Detection Without Duplicates | 2.2, 2.3, 2.4, 5.1 |
| Deadline Reminders | 3.1, 3.2 |
| New Activity Notice | 3.1 |
| New Grade Notice Without The Value | 3.1 |
| Direct Message Notice | 3.1, 5.1, 7.1 |
| Morning Summary | 3.1, 3.2 |
| Connection Problem Notice | 3.1, 3.2 |
| Push Preferences And Quiet Hours | 5.1, 5.2 |
| One Message Per Type Per Run | 5.1 |
| Notification Push Page | 5.2, 7.3, 8.1 |
| Device Ownership On The Browser | 7.2, 7.4 |
| Minimal Service Worker | 5.3, 7.1 |
| Deep Links For Notice Destinations | 7.5, 8.1 |
| Library Account Without Stored Password | 3B.3 |
| Library Loan Sync | 3B.2, 3B.3 |
| Library Loan Notice | 3B.4 |
| Loan Renewal Only On The Student's Request | 3B.5, 7.6, 8.1 |
| Lightweight Operation | 5.4, 10.2 |
