## Fingerprint desta change

O fingerprint aprovado é calculado assim, e o executor o confere na task 0.2 antes de qualquer código:

1. Para cada arquivo sob `openspec/changes/add-chat-mail-attachments/`, ler o conteúdo como UTF-8 e converter CRLF em LF.
2. Só no `tasks.md`, antes do hash, trocar cada ocorrência da regex multiline `^(\s*[-*] )\[[xX]\]` por `$1[ ]`.
3. Calcular o SHA-256 do conteúdo resultante (bytes UTF-8), em hex minúsculo.
4. Cada linha do manifest é `<hash hex minúsculo><dois espaços><path relativo à pasta da change, com />`.
5. Ordenar as linhas por path (ordem de código de caractere) e pôr `\n` depois de cada linha, inclusive a última.
6. Fingerprint = `sha256:` + SHA-256 em hex minúsculo dos bytes UTF-8 do manifest.

Comando que faz exatamente isso, no Git Bash, na raiz do repositório:

```
node -e "const fs=require('fs'),p=require('path'),c=require('crypto');const root='openspec/changes/add-chat-mail-attachments';const walk=d=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(p.join(d,e.name)):[p.join(d,e.name)]);const lines=walk(root).map(f=>{const rel=p.relative(root,f).split(p.sep).join('/');let t=fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n');if(rel==='tasks.md')t=t.replace(/^(\s*[-*] )\[[xX]\]/gm,(m,a)=>a+'[ ]');return c.createHash('sha256').update(t,'utf8').digest('hex')+'  '+rel;}).sort((a,b)=>{const x=a.slice(66),y=b.slice(66);return x<y?-1:x>y?1:0;});console.log('sha256:'+c.createHash('sha256').update(lines.map(l=>l+'\n').join(''),'utf8').digest('hex'))"
```

## Regras para todas as tasks

- Executor: só executa. Toda decisão está em `design.md` (a §14 prevalece em tudo que é multiusuário). Se algo do design não puder ser feito como escrito, ou se um comando de `Verify` não puder rodar, parar e reportar em vez de escolher outra solução.
- Comando de teste focado: `pnpm exec vitest run <arquivos>` na raiz do repositório. Cada task termina com o `Verify` dela verde (código de saída 0 e nenhum teste falhando ou pulado além dos que já eram pulados) e com `pnpm typecheck` verde, exceto onde a task diz o contrário.
- Commits em Conventional Commits, um por task, na primeira pessoa quando houver corpo, sem `Co-Authored-By` e sem mencionar ferramenta de IA em commit, PR ou código.
- Nenhum teste automático fala com o Google, o Moodle ou o GURI reais nem escreve neles: todo teste usa o `packages/mock-unipampa`.
- Nenhuma dependência nova entra no projeto. Sem Docker. Sem Playwright (`@playwright/test`, Playwright MCP, `@axe-core/playwright`): browser só pelo agent-browser no WSL (distro Ubuntu), que o `pnpm e2e` já usa.
- Dados de teste só fictícios (`ALUNO TESTE`, matrícula `0000000000`, `0000000001`, os arquivos de `apps/web/e2e/fixtures/`). Nenhum dado pessoal real, token ou credencial em código, fixture, log, screenshot ou commit.
- E2E: usa as portas 4317 (app) e 4400 (mock). Nunca rodar dois E2E ao mesmo tempo, nem com outro clone ou outra sessão usando essas portas; antes de rodar, conferir que as duas estão livres (`netstat -ano | findstr ":4317 :4400"` sem linha `LISTENING`). Processo `node` só se encerra pelo PID (`taskkill /PID <pid> /F` ou `kill <pid>`), nunca por nome.
- Arquivos que a change `add-multi-course-curricula` também altera (`packages/mock-unipampa/src/server.ts`, `packages/mock-unipampa/src/scenarios.ts`, `packages/core/src/api-types.ts`, `packages/core/src/index.ts`, `docs/arquitetura.md`): só acrescentar rotas, campos, tipos, exports e as linhas citadas no design. Não reordenar, renomear, reformatar nem mover código existente desses arquivos.

## 0. Aprovação e preparo

- [x] 0.1 Obter aprovação explícita do operador para proposal, design e specs antes de qualquer código.
  - Verify: a mensagem de aprovação do operador cita o fingerprint `sha256:` desta change.
- [x] 0.2 `git fetch origin` e criar a branch `feat-chat-mail-attachments` a partir de `origin/dev`. Todo o trabalho desta change vai nela.
  - Verify: `git rev-parse --abbrev-ref HEAD` imprime `feat-chat-mail-attachments`; o comando de fingerprint acima imprime exatamente o fingerprint aprovado (diferente: parar e reportar).
- [x] 0.3 Confirmar que a migração M12 está livre.
  - Verify: `git grep -n "// M12" -- packages/core/src/db/migrations.ts` não imprime nada e `git grep -n "// M11" -- packages/core/src/db/migrations.ts` imprime uma linha. Se M12 já existir, parar e reportar.

## 1. Core: base

- [x] 1.1 Constantes e regras de arquivo (design §2), incluindo a troca da limpeza de `attachmentDisposition` por `cleanFilename`.
  - Covers: `google-chat-attachments :: Send One Chat Attachment :: Blocked file type`, `gmail-attachments :: Send E-mail With Attachments :: Blocked file type`
  - Touch: `packages/core/src/google/attachments.ts` (novo), `google/attachments.test.ts` (novo), `google/mime.ts`, `google/mime.test.ts`, `packages/core/src/index.ts` (só a linha `export * from './google/attachments';`, logo depois de `export * from './google/chat';`, `index.ts:56`; design §2)
  - Verify: `pnpm exec vitest run packages/core/src/google/attachments.test.ts packages/core/src/google/mime.test.ts` verde, com os testes de design §11.1 para `attachments.test.ts` (a tabela de 11 nomes, `cleanFilename` e `cleanMimeType`) e os testes existentes de `attachmentDisposition` (`mime.test.ts:245-254`) sem alteração; `git diff -U0 origin/dev -- packages/core/src/index.ts` mostra uma linha acrescentada só, `+export * from './google/attachments';`, num trecho `@@` que começa logo depois da linha 56 de `origin/dev`.
- [x] 1.2 HTTP com `PUT` e corpo `Uint8Array` (design §3).
  - Covers: suporte a `google-chat-attachments :: Chat Attachments Stream Without Storage`
  - Touch: `packages/core/src/http/types.ts`, `http/fetch-client.test.ts`
  - Verify: `pnpm exec vitest run packages/core/src/http` verde, com o teste novo de `PUT` de 3 bytes (`content-length: 3`).
- [x] 1.3 `GoogleClient`: `send` interno, `startResumableUpload`, `uploadChunk`, `getRange`, `postMultipartRelated`; `GoogleEndpoints.chatUpload` e `gmailUpload` (design §4).
  - Covers: suporte a `google-chat-attachments :: Chat Attachments Stream Without Storage`, `gmail-attachments :: Send E-mail With Attachments`
  - Touch: `packages/core/src/google/client.ts`, `google/client.test.ts`, `google/oauth.ts`, `google/oauth.test.ts` (os dois `toEqual` de `:143-160`)
  - Verify: `pnpm exec vitest run packages/core/src/google/client.test.ts packages/core/src/google/oauth.test.ts` verde, com os testes de `client.test.ts` de design §11.1; os dois `toEqual` de `googleEndpoints` em `oauth.test.ts:143-160` incluem `chatUpload` e `gmailUpload` com os valores de design §4.3; nenhum outro teste existente de `client.test.ts` foi alterado (`git diff origin/dev -- packages/core/src/google/client.test.ts` só acrescenta linhas).
- [x] 1.4 Mock: upload retomável com `sub`, `media` com `Range`, `messages.create` com anexo, `accessTokenSubs`, fixtures de `g4`, cenários `google-chat-upload-reject`, `google-gmail-send-reject` (os dois de uma vez só) e `google-mail-inline-image`, envio do Gmail por upload `multipart` com `sub`, `parseSentRaw` com anexos (design §9 e §14.6).
  - Covers: suporte aos cenários das duas capabilities; `google-chat-attachments :: Chat Attachments Belong To One Student`
  - Touch: `packages/mock-unipampa/src/server.ts`, `chat-data.ts`, `gmail-data.ts`, `scenarios.ts`, `google-mock.test.ts` (inclusive o `toEqual` de `:311`, que ganha `attachments: []`)
  - Verify: `pnpm exec vitest run packages/mock-unipampa` verde, com testes novos em `google-mock.test.ts`: início do upload devolve `location`; dois PUTs com `content-range` contíguo terminam em 200 com `attachmentDataRef`; PUT fora de ordem 400; `media` sem `range` 200 e com `range` 206 com `content-range`; `messages.create` sem texto com anexo enviado 200 e sem anexo 400; upload `multipart` do Gmail grava em `sent` com `sub` e `parseSentRaw` devolve os anexos; os dois cenários de recusa respondem 400 uma vez e a chamada seguinte funciona; com `google-mail-inline-image` o `format=full` da mensagem 2 traz a parte `image/png` com `Content-ID`; o `describe('anexos do Chat: contas separadas')` de design §14.6 com os 2 casos.

## 2. Core: Chat e Gmail

- [x] 2.1 Chat: migração M12, `attachments_json` no repositório, `parseChatAttachments`, `toChatMessageInput` sem `[anexo]`, `ChatAttachment` na API, `chatPreviewText` na lista e na notificação, `getChatMessage` (design §5.1 a §5.3).
  - Covers: `google-chat-attachments :: View Chat Attachments :: Received attachments in a group message`, `Chat Attachment Preview Text :: Group preview with three attachments`
  - Touch: `packages/core/src/db/migrations.ts`, `db/migrations.test.ts`, `db/repositories/chat-messages.ts`, `google/chat.ts`, `google/chat.test.ts`, `api-types.ts` (só o campo e o tipo novos), `apps/web/src/lib/chat.test.ts:6`
  - Verify: `pnpm exec vitest run packages/core/src/db packages/core/src/google/chat.test.ts` verde, com os testes de design §11.1 sobre `g4`, `chatPreviewText`, notificação e migração (versão final 12). O typecheck pode ficar vermelho só em `apps/server` e `apps/web` até as tasks 3.2 e 4.3.
- [x] 2.2 Chat: `uploadChatAttachment`, `AttachmentLengthMismatch` (mensagem fixa `'attachment_length_mismatch'`), `createChatMessage` com anexo, `openChatMedia` (design §5.4 a §5.6 e §14.5).
  - Covers: `google-chat-attachments :: Chat Attachments Stream Without Storage :: Upload in blocks`, `Declared length mismatch`, `Send One Chat Attachment :: Attachment without text`
  - Touch: `packages/core/src/google/chat.ts`, `google/chat.test.ts`, `packages/core/src/errors.ts`
  - Verify: `pnpm exec vitest run packages/core/src/google/chat.test.ts` verde, com os testes de design §11.1 sobre upload (3 blocos para 20 MiB + 5 bytes), criação (as três linhas de §5.5) e download (3 faixas e 1 faixa). O typecheck pode ficar vermelho só em `apps/server/src/routes/chat.ts` até a task 3.2.
- [x] 2.3 Gmail: `isAttachmentPart`, `contentId`/`mimeType` nos anexos, teto `GMAIL_MAX_DOWNLOAD_BYTES` de 25 MiB, `base64UrlDecode` em fatias de `BASE64_DECODE_CHUNK_CHARS`, `buildRawMessage` com anexos, `bytesToBase64` em blocos, `sendMailWithAttachments` (design §6).
  - Covers: `gmail-attachments :: Send E-mail With Attachments :: New e-mail with two files`, `Plain e-mail unchanged`, `Reply with attachment stays in the thread`, `View E-mail Attachments :: Attachment above the download ceiling`, `Inline E-mail Images :: Inline logo appears`
  - Touch: `packages/core/src/google/mime.ts`, `google/mime.test.ts`, `google/gmail.ts`, `google/gmail.test.ts`, `google/oauth.ts` (a constante `BASE64_DECODE_CHUNK_CHARS` e o corpo de `base64UrlDecode`, `:88-92`, trocado pelo corpo exato de design §6.1; os chamadores `gmail.ts:218`, `mime.ts:159` e `oauth.ts:139` não mudam), `google/oauth.test.ts` (o `describe('base64UrlDecode em fatias')` de design §11.1), `api-types.ts` (só o tipo do anexo de `MailDetail`, `:315`), `apps/server/src/routes/mail-routes.test.ts:147` (a lista completa de testes existentes que mudam está em design §6.1)
  - Verify: `pnpm exec vitest run packages/core/src/google/mime.test.ts packages/core/src/google/gmail.test.ts packages/core/src/google/oauth.test.ts apps/server/src/routes/mail-routes.test.ts` verde, com os testes de design §11.1 (inclusive, no `describe('base64UrlDecode em fatias')`, a igualdade com `naive` para comprimentos 0 a 64 e para os três restos de preenchimento, a fronteira de fatia com 4.194.304 + 1, + 2 e + 3 caracteres e o decode de 30 MiB com zero divergências); os testes existentes de `buildRawMessage` e de `base64UrlDecode` passam sem alteração; `git grep -n "Uint8Array.from" -- packages/core/src/google/oauth.ts` não imprime nada. O typecheck pode ficar vermelho só em `apps/server/src/routes/chat.ts` (chamada antiga de `createChatMessage`) até a task 3.2.

## 3. Servidor

- [x] 3.1 Vagas de transferência: `chatTransferSlots` (4) e `gmailAttachmentSlots` (1) no `ServerContext` e em `AppContext.slots`; `release-stream.ts` com `releaseWhenSettled` (com `highWaterMark: 0`), `RELEASE_DEADLINE_MS`, `guardBodyIdle`, `BODY_IDLE_MS` e `BodyReadError` (design §14.2 e §14.4).
  - Covers: `google-chat-attachments :: Attachment Transfers Share Server Capacity :: Stalled download frees its slot`, `Stalled upload frees its slot` (a guarda) e a base dos outros cenários
  - Touch: `apps/server/src/server-context.ts` (`:37-38` e `:97-98`), `apps/server/src/context.ts` (`:51` e `:196`), `apps/server/src/release-stream.ts` e `release-stream.test.ts` (novos)
  - Verify: `pnpm typecheck` verde exceto em `apps/server/src/routes/chat.ts` (chamada antiga de `createChatMessage`, corrigida na task 3.2), e `pnpm exec vitest run apps/server/src/release-stream.test.ts apps/server/src/semaphore.test.ts apps/server/src/sync.test.ts apps/server/src/google/scheduler.test.ts` verde, com o caso 8 do Chat de design §14.6 (fim, falha, cancelamento, `highWaterMark: 0`, prazo e os quatro casos de `guardBodyIdle`) e as vagas da M iguais.
- [x] 3.2 Rotas do Chat: upload com `enterChatTransfer` e `guardBodyIdle`, envio com anexo e `issuedRefs`, download com `enterChatTransfer` e `releaseWhenSettled`; `isAttachmentRejected` e os códigos de erro novos, inclusive 429 `chat_transfer_busy` e 400 `invalid_body` para corpo interrompido (design §7.2 a §7.5, §14.1 a §14.4).
  - Covers: `google-chat-attachments :: Send One Chat Attachment` (todos os cenários do servidor), `Chat Attachments Stream Without Storage`, `View Chat Attachments :: Download response is never rendered by the server type`, `Drive attachment cannot be downloaded through the app`, `Chat Attachment Preview Text`, `Chat Attachments Belong To One Student` (os quatro cenários), `Attachment Transfers Share Server Capacity :: Fifth Chat transfer waits`, `Cancelled download frees its slot`, `Second Chat transfer of the same student is refused`, `Interrupted upload body`
  - Touch: `apps/server/src/routes/chat.ts`, `routes/mail.ts` (só `isAttachmentRejected`), `routes/chat-routes.test.ts`
  - Verify: `pnpm exec vitest run apps/server/src/routes/chat-routes.test.ts` verde, com os testes de design §11.2 para o Chat (inclusive "nada novo em `dataDir`" pela árvore inteira, §10) e o `describe('anexos: isolamento entre alunos')` de design §14.6 com os casos 1 a 7, 9 e 10 (o 8 está na task 3.1); `git grep -n "ctx.slots.chatTransfer.acquire" -- apps/server/src/routes/chat.ts` imprime uma linha só, dentro de `enterChatTransfer`.
- [x] 3.3 Envio de e-mail multipart com `content-length` obrigatório (411 no middleware da rota, antes de `mailBodyLimit`), vaga e `guardBodyIdle`; teto e vaga no download (design §7.6, §7.7, §14.1, §14.2 e §14.4).
  - Covers: `gmail-attachments :: Send E-mail With Attachments` (cenários do servidor), `View E-mail Attachments :: Attachment above the download ceiling`, `E-mail Attachments Belong To One Student` (os três cenários), `google-chat-attachments :: Attachment Transfers Share Server Capacity :: Second Gmail attachment operation waits`, `Interrupted upload body` (lado do e-mail)
  - Touch: `apps/server/src/routes/mail.ts`, `routes/mail-send.test.ts`, `routes/mail-routes.test.ts`
  - Verify: `pnpm exec vitest run apps/server/src/routes/mail-send.test.ts apps/server/src/routes/mail-routes.test.ts` verde, com os testes de design §11.2 para o Gmail e os dois `describe('anexos: isolamento entre alunos')` de design §14.6 (4 casos em `mail-routes.test.ts`, 6 em `mail-send.test.ts`).
- [x] 3.4 `requestTimeout` de 1 hora, `RunningServer.requestTimeoutMs` e log de acesso sem ids (design §7.1 e §14.5).
  - Covers: suporte a `google-chat-attachments :: Send One Chat Attachment`; `Chat Attachments Stream Without Storage :: Access log hides identifiers`
  - Touch: `apps/server/src/main.ts`, `apps/server/src/security.ts` (`:81`), `apps/server/src/app.test.ts`
  - Verify: `pnpm exec vitest run apps/server/src/app.test.ts` verde, com `running.requestTimeoutMs === 3_600_000` no teste de `app.test.ts:398-411` e o teste de `accessLog` com os quatro exemplos de design §14.5.

## 4. Front

- [ ] 4.1 Regras puras e gravador: `lib/attachments.ts` (com `CHAT_TRANSFER_BUSY_TEXT` e `serialLane`), `lib/recorder.ts` com o hook, `RecorderBar` com as classes de design §8.8 (design §8.2, §8.3 e §8.8).
  - Covers: `google-chat-attachments :: Record Audio In The App` (nome do arquivo, limite, microfone negado), regras de recusa das duas capabilities
  - Touch: `apps/web/src/lib/attachments.ts`, `lib/attachments.test.ts`, `lib/recorder.ts` (funções puras, `RecorderSession` e o hook), `lib/recorder.test.ts`, `routes/app/RecorderBar.tsx` (todos novos)
  - Verify: `pnpm exec vitest run apps/web/src/lib/attachments.test.ts apps/web/src/lib/recorder.test.ts` verde, com os testes de design §11.3, inclusive `RecorderSession` (negado, auto-stop em 300 s, menos de 1 s, cancelar).
- [ ] 4.2 API do front (com `onAuthFailure` em todo helper novo e as filas `chatLane`/`mailLane`) e `AttachmentCard` com `errorText` e as classes de design §8.8 (design §8.1, §8.4 e §8.8).
  - Covers: `google-chat-attachments :: View Chat Attachments`, `gmail-attachments :: View E-mail Attachments :: PDF opens in the app`, `Attachment above the download ceiling` (texto do leitor)
  - Touch: `apps/web/src/lib/api.ts`, `routes/app/AttachmentCard.tsx` (novo)
  - Verify: `pnpm lint` verde; `pnpm typecheck` verde exceto em `apps/web/src/routes/app/ChatTab.tsx` (chamada de `sendChatMessage` sem `attachment`) até a task 4.3; `git grep -n "onAuthFailure(" -- apps/web/src/lib/api.ts` mostra uma linha dentro de cada uma das quatro funções `uploadChatAttachment`, `sendMailWithAttachments`, `fetchChatAttachment` e `fetchMailAttachment`; `git grep -n "chatLane(\|mailLane(" -- apps/web/src/lib/api.ts` mostra uma linha dentro de `uploadChatAttachment`, uma dentro de `fetchChatAttachment` e uma dentro de `fetchMailAttachment`, e nenhuma outra.
- [ ] 4.3 Conversa do Chat com anexos, compositor com arquivo e gravação, `attachment_expired` e `chat_transfer_busy` (design §8.5, §8.8 e §14.3).
  - Covers: `google-chat-attachments :: Send One Chat Attachment :: Attachment without text`, `Google rejects the attachment`, `View Chat Attachments :: Received attachments in a group message`, `Chat Attachments Belong To One Student :: Reference from before a restart` (lado do front)
  - Touch: `apps/web/src/routes/app/ChatTab.tsx`
  - Verify: `pnpm typecheck` e `pnpm lint` verdes; `git grep -n "CHAT_TRANSFER_BUSY_TEXT" -- apps/web/src/routes/app/ChatTab.tsx apps/web/src/routes/app/AttachmentCard.tsx` mostra pelo menos uma linha em cada arquivo.
- [ ] 4.4 Compositor e leitor de e-mail com anexos, imagens `cid:`, o texto novo e o `errorText` do Gmail (design §8.6, §8.7 e §8.8).
  - Covers: `gmail-attachments :: Send E-mail With Attachments` (textos do compositor), `View E-mail Attachments :: PDF opens in the app`, `Attachment above the download ceiling` (texto do leitor), `Inline E-mail Images :: Inline logo appears`
  - Touch: `apps/web/src/routes/app/Composer.tsx`, `routes/app/MailReader.tsx`
  - Verify: `pnpm typecheck` e `pnpm lint` verdes; `git grep -n "Não consegui baixar o anexo. Tente de novo ou abra no Gmail." -- apps/web/src/routes/app/MailReader.tsx` mostra uma linha só, a do `errorText`.

## 5. E2E

- [ ] 5.1 Fixtures `apps/web/e2e/fixtures/nota.txt` e `pixel.png`; mudanças e testes novos em `chat.spec.ts`, `mail.spec.ts` e `mail-send.spec.ts` (design §11.4). Chamadas à API do app nos specs usam `apiFetch` da fixture da M; o Google é conectado pelo `connectGoogle()` da fixture.
  - Covers: `google-chat-attachments :: Send One Chat Attachment :: Attachment without text`, `Google rejects the attachment`, `View Chat Attachments :: Received attachments in a group message`, `gmail-attachments :: Send E-mail With Attachments :: New e-mail with two files`, `Gmail rejects the message`, `View E-mail Attachments :: PDF opens in the app`, `Inline E-mail Images :: Inline logo appears`
  - Touch: `apps/web/e2e/chat.spec.ts`, `e2e/mail.spec.ts`, `e2e/mail-send.spec.ts`, `e2e/fixtures/nota.txt` e `e2e/fixtures/pixel.png` (novos)
  - Verify: com 4317 e 4400 livres e nenhum outro E2E rodando, `pnpm e2e apps/web/e2e/chat.spec.ts apps/web/e2e/mail.spec.ts apps/web/e2e/mail-send.spec.ts` verde, com os testes novos de design §11.4 listados na saída.

## 6. Documentação

- [ ] 6.1 `docs/arquitetura.md` e `docs/design-system.md` (design §12), com edição localizada.
  - Covers: rastreabilidade da change
  - Touch: `docs/arquitetura.md`, `docs/design-system.md`
  - Verify: `git grep -n "attachments_json" docs/arquitetura.md` acha a linha nova do Chat em §5.6; `git grep -n "gmailAttachmentSlots" docs/arquitetura.md` acha a frase nova de §5.2; `git grep -n "AttachmentCard" docs/design-system.md` acha a linha nova; em `git diff -U0 origin/dev -- docs/arquitetura.md`, todo trecho `@@` começa dentro de §5.2 mais a linha seguinte à tabela (`docs/arquitetura.md:161-190` em `origin/dev`) ou de §5.6 (`:234-246`).

## 7. Validação

- [ ] 7.1 Testes focados de todas as tasks juntos.
  - Verify: `pnpm exec vitest run packages/core/src/google packages/core/src/http packages/core/src/db packages/mock-unipampa apps/server/src/routes/chat-routes.test.ts apps/server/src/routes/mail-send.test.ts apps/server/src/routes/mail-routes.test.ts apps/server/src/app.test.ts apps/server/src/release-stream.test.ts apps/server/src/isolation.test.ts apps/web/src/lib` verde.
- [ ] 7.2 Gates, cada um com código de saída 0.
  - Verify: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` e `pnpm check:secrets`, nessa ordem, todos verdes. A saída real de cada um vai para o corpo do PR.
- [ ] 7.3 E2E completo, uma execução só, com 4317 e 4400 livres e nenhum outro E2E na máquina.
  - Verify: `pnpm e2e` verde (todos os arquivos de `apps/web/e2e`). Duração esperada perto de 70 minutos.
- [ ] 7.4 Validação estrita da change.
  - Verify: `npx openspec validate add-chat-mail-attachments --strict --no-interactive` imprime `Change 'add-chat-mail-attachments' is valid`.

## 8. Entrega

- [ ] 8.1 Push da branch e PR para `dev`, nunca para `main`. Corpo na primeira pessoa do singular ("implementei", "testei"), listando as tasks feitas e a saída real dos gates de 7.2 e 7.3, sem menção a ferramenta de IA. Não fazer merge: merge só por ordem do operador.
  - Verify: `gh pr view --json baseRefName,state` mostra `"baseRefName":"dev"` e `"state":"OPEN"`.

## 9. Verificação real (com o operador presente, depois do deploy na VPS)

Destino único das mensagens reais: o próprio aluno operador. No Chat, uma conversa só com ele mesmo; no Gmail, um e-mail para o próprio endereço. Nunca colega, professor ou grupo. Nenhuma outra conta de aluno é usada.

- [ ] 9.1 Confirmar com o operador qual conversa do Chat é só dele e que o deploy da VPS está na versão do merge.
  - Verify: o operador confirma por escrito as duas coisas; o hash de `git -C /opt/faculdoug rev-parse HEAD` na VPS é o do merge em `main`.
- [ ] 9.2 Na VPS, pelo navegador do operador: enviar no Chat (para ele mesmo) um PDF pequeno sem texto, uma imagem com texto e um arquivo de cerca de 150 MB; abrir os três no app (imagem aparece, PDF abre, o grande baixa inteiro com o mesmo tamanho); enviar um e-mail para ele mesmo com dois anexos que somem perto de 20 MB e um em resposta; abrir os anexos recebidos no app. Anotar o pico de memória do serviço (`systemctl status faculdoug`, linha `Memory`, lida durante a operação) em quatro momentos: upload do arquivo de 150 MB, download dele, envio do e-mail de cerca de 20 MB e download no app de um anexo recebido de cerca de 24 MB (o mais perto possível do teto de 25 MiB, sem passar dele; o operador manda esse e-mail para si mesmo pelo Gmail oficial antes; se o Gmail oficial recusar ou converter em link do Drive um anexo de 24 MB, o operador usa o maior anexo que ele aceitar como anexo comum, e o tamanho real vai para o PR).
  - Verify: cada resultado e as quatro leituras de memória registrados no PR, com a saída de `journalctl -u faculdoug --since today | grep -c "heap out of memory"` (esperado `0`). Pico acima de 500 MB em qualquer leitura, ou contagem diferente de 0: parar e reportar no PR, sem mudar código (design §13). Recusa do Google em qualquer envio: parar e reportar, sem mudar código.
- [ ] 9.3 No celular do operador (iPhone) e no Chrome do computador: gravar um áudio de 10 s no Chat e outro no e-mail, enviar para ele mesmo e ouvir os dois no app e no Google Chat/Gmail oficiais. No iPhone, abrir também o arquivo de cerca de 150 MB da task 9.2 pelo "Baixar" e registrar se a aba aguentou.
  - Verify: os quatro áudios ouvidos e o resultado do iPhone registrados no PR.
