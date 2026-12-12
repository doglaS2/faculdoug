## Why

Hoje o Chat do app só envia texto e mostra qualquer anexo recebido como o texto `[anexo]` (`packages/core/src/google/chat.ts:44`, `chat.ts:283-285`). O Gmail do app envia só texto simples (`packages/core/src/google/mime.ts:258-271`) e só baixa anexos recebidos, sem mostrar nada dentro do app (`apps/server/src/routes/mail.ts:104-130`). O aluno quer enviar e ver arquivos, imagens, vídeos e áudios no Chat e no e-mail, gravar áudio no próprio app e ter os mesmos limites do Google, sem que o servidor guarde arquivo nenhum.

## What Changes

- Chat: enviar um anexo por mensagem (arquivo escolhido ou áudio gravado), com ou sem texto, até 200 MB, recusando os tipos que o Google Chat bloqueia.
- Chat: anexos recebidos e enviados aparecem na conversa. Imagem aparece direto; áudio, vídeo e PDF abrem no app por botão; todo anexo enviado pelo Chat tem "Baixar"; anexo do Google Drive vira o link "Abrir no Drive".
- Chat: a prévia da conversa e a notificação mostram "Anexo: <nome>" quando a mensagem só tem anexo.
- Gmail: anexar até 20 arquivos (ou áudio gravado) em e-mail novo e em resposta, somando no máximo 25 MB, recusando os tipos que o Gmail bloqueia; o corpo pode ficar vazio quando há anexo.
- Gmail: anexos recebidos de imagem, áudio, vídeo e PDF abrem no app; imagens embutidas no HTML (`cid:`) passam a aparecer; o limite de download continua 25 MB, e a decodificação do anexo deixa de montar uma lista intermediária na memória.
- Gravação de áudio no app (até 5 minutos) nos compositores do Chat e do e-mail. O áudio sai como arquivo comum no formato que o navegador grava.
- O servidor só repassa bytes entre o navegador e o Google: nenhum arquivo é gravado em disco ou no banco. Uploads e downloads do Chat passam em blocos de 8 MiB.
- Nenhum escopo OAuth novo: `chat.messages.create`, `chat.messages.readonly` e `gmail.modify` já cobrem tudo.
- Multiusuário (fase M): cada rota nova atende só o aluno do cookie, com a base e o token Google dele; sem sessão responde 401. A referência de um upload só vale para o aluno que subiu o arquivo. Vagas globais limitam as transferências simultâneas de todos os alunos (4 do Chat, 1 operação pesada do Gmail), cada aluno tem no máximo 1 transferência do Chat por vez (a segunda recebe 429), e um corpo de upload que fica 60 s sem byte é encerrado com 400 e libera a vaga. Logs e log de acesso sem nome de arquivo, id de mensagem ou de espaço, e-mail ou `userId`.

## Non-Goals

- Baixar o conteúdo de anexos do Google Drive (exigiria escopo do Drive). Eles viram link.
- Converter anexo de e-mail acima de 25 MB em link do Drive, como o Gmail do site faz.
- Encaminhar e-mail com os anexos originais.
- Mais de um anexo por mensagem do Chat.
- Recuperar os anexos de mensagens do Chat sincronizadas antes desta change (continuam como `[anexo]`).
- Miniaturas geradas no servidor, transcodificação de áudio ou vídeo, inspeção do conteúdo de arquivos compactados.
- Retomar upload interrompido.

## Evidence And Scope

| Evidência | Status | Implicação |
|---|---|---|
| `packages/core/src/google/chat.ts:44` troca anexo por `'[anexo]'` e descarta os metadados | VERIFIED | Precisa guardar metadados do anexo |
| `chat.ts:283-285` cria mensagem só com `{ text }`; `apps/server/src/routes/chat.ts:23` exige `text` de 1 a 4096 | VERIFIED | Corpo e esquema mudam |
| `packages/core/src/google/client.ts:135-182`: só `getJson`/`postJson`, corpo JSON, resposta JSON | VERIFIED | `GoogleClient` ganha métodos de upload e de download por faixa |
| `packages/core/src/http/types.ts:2-5`: método só `GET`/`POST`, corpo sem bytes; `fetch-client.ts:61` lê a resposta inteira | VERIFIED | `HttpRequest` aceita `PUT` e `Uint8Array`; blocos de 8 MiB evitam stream de saída |
| `deploy/vps/faculdoug.service:23` `MemoryMax=700M` | VERIFIED | 200 MB não podem ficar inteiros na memória; a memória é dividida entre os alunos |
| `apps/server/src/dispatch.ts:36-52` resolve o aluno pelo cookie (401 sem sessão, 403 sem termos) e repassa `c.req.raw` intacto ao app do aluno (`dispatch.ts:48`); `student-app.ts:34-35` monta `mailRoutes(ctx)` e `chatRoutes(ctx)` por aluno | VERIFIED | Rotas novas dentro de `chatRoutes`/`mailRoutes` herdam o isolamento; o upload em fluxo passa pelo despacho |
| `apps/server/src/google/account.ts:127-131` `apiClient()` usa o token do cofre do próprio aluno | VERIFIED | Única fonte de cliente Google das rotas novas |
| `apps/server/src/server-context.ts:97-98` semáforos de 2 vagas só para sincronização (`account.ts:143`, `context.ts:131`) | VERIFIED | Transferências longas não tomam essas vagas; ganham vagas próprias |
| `apps/server/src/security.ts:81` o log de acesso grava o caminho com id de mensagem e de espaço | VERIFIED | O log de acesso passa a mascarar esses ids |
| Mock do Google guarda o `sub` só no refresh token; access token é um `Set` (`packages/mock-unipampa/src/scenarios.ts:169-220`, `server.ts:417-418`) | VERIFIED | O mock passa a ligar access token a `sub` para provar o isolamento de uploads |
| `node_modules/@hono/node-server` 2.1.11 cria o corpo da requisição com `Readable.toWeb(incoming)` e aceita `serverOptions` | VERIFIED | O corpo do navegador pode ser lido em fluxo; o timeout de requisição pode ser ajustado |
| `@hono/node-server` 2.1.11 `dist/index.mjs:801-808`: ao escrever um `ReadableStream` na resposta, só pede o próximo pedaço depois do `drain` do socket | VERIFIED | Com `highWaterMark: 0`, a vaga de um download só volta depois que os bytes saíram do processo |
| `hono` 4.13.22 `dist/middleware/body-limit/index.js:45` só confere o cabeçalho quando há `content-length`; sem ele, junta o corpo inteiro (`:62`) | VERIFIED | O envio de e-mail multipart exige `content-length` (411 sem ele) |
| `packages/core/src/google/oauth.ts:88-92` `base64UrlDecode` troca caracteres e chama `atob` sobre a string inteira e usa `Uint8Array.from(bin, fn)`, que monta uma lista intermediária de um valor por byte; `gmail.ts:218` a usa no download de anexo | VERIFIED | O decode passa a fatias de 4.194.304 caracteres escritas num `new Uint8Array`, e o teto do download fica em 25 MiB |
| `deploy/vps/faculdoug.service:11` roda `node` sem `--max-old-space-size`, sob `MemoryMax=700M` (`:23`), numa VM de 1 GB (`docs/guia-de-configuracao.md:131`) | VERIFIED; o limite de heap resultante (esperado perto de 175 MB pelo cgroup) não foi medido | Com o decode em fatias, o pico de heap estimado fica perto de 70 MB. A task 9.2 confere o journal por `heap out of memory` só como confirmação |
| `packages/core/src/db/migrations.ts:55-62`: última migração é M11 | VERIFIED | A nova é M12 |
| `mime.ts:183-199` e `mime.ts:337-348`: parte sem `filename` e não texto é descartada | VERIFIED | Imagens `cid:` hoje somem |
| `apps/web/src/lib/mail-html.ts:33-35`: CSP do iframe já permite `img-src data:` | VERIFIED | Imagem `cid:` pode virar `data:` sem mudar a CSP |
| Google Chat `media.upload`: `POST /upload/v1/{parent}/attachments:upload`, até 200 MB, autenticação de usuário com `chat.messages.create` ([referência](https://developers.google.com/workspace/chat/api/reference/rest/v1/media/upload)) | VERIFIED (doc oficial) | Sem escopo novo |
| Discovery do Chat v1 (`https://chat.googleapis.com/$discovery/rest?version=v1`, consultado em 2026-12-11), `resources.media.methods.upload`: `supportsMediaUpload: true`, `mediaUpload.maxSize` `"209715200"`, `accept` `["*/*"]`, e `mediaUpload.protocols` com duas chaves, `simple` (`path` `/upload/v1/{+parent}/attachments:upload`, `multipart: true`) e `resumable` (`path` `/resumable/upload/v1/{+parent}/attachments:upload`, `multipart: true`) | VERIFIED (discovery oficial) | O protocolo retomável existe; o upload em blocos de 8 MiB fica. O app usa `/upload/v1/...?uploadType=resumable`; a aceitação dessa URL pelo Google é provada na task 9.2 (design §13) |
| Google Chat `media.download`: `GET /v1/media/{resourceName}?alt=media`, `chat.messages.readonly`, aceita `Range`, não baixa arquivo do Drive ([referência](https://developers.google.com/workspace/chat/api/reference/rest/v1/media/download)) | VERIFIED (doc oficial) | Download por faixas; Drive vira link |
| Exemplo oficial cria mensagem com `text` e `attachment: [<resposta do upload>]` ([guia](https://developers.google.com/workspace/chat/upload-media-attachments)); `Message.text` é opcional ([referência](https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces.messages)) | VERIFIED (doc oficial) | Mensagem só com anexo é enviada sem `text` |
| A página de `messages.create` diz que, com autenticação de usuário, "the content of message can only contain text" | VERIFIED (doc oficial), conflita com o guia | Risco aceito; a verificação real (task 9.2) prova o caminho |
| Gmail `messages.send` por `/upload` aceita `message/*` até 36700160 bytes (discovery da API) e `gmail.modify` | VERIFIED (doc oficial) | 25 MB de anexos em base64 cabem |
| Gmail bloqueia 54 extensões e o Chat 38 ([Gmail](https://support.google.com/mail/answer/6590), [Chat](https://support.google.com/chat/answer/7651457)) | VERIFIED (doc oficial) | Duas listas fixas no core |
| `tailscale serve` na frente do servidor (`docs/guia-de-configuracao.md:176`) sem limite de corpo configurado no repo | UNKNOWN | A verificação real envia um arquivo de 150 MB pela VPS |

## Impact

- Affected capabilities: `google-chat-attachments` (nova), `gmail-attachments` (nova). O repositório não tem specs vigentes; o comportamento atual do Chat e do Gmail está em `docs/arquitetura.md` §5.6.
- Affected code: `packages/core` (HTTP, `GoogleClient`, endpoints, Chat, MIME, Gmail, migração M12, tipos da API, notificação), `apps/server` (rotas do Chat e do e-mail, `main.ts`, `server-context.ts` e `context.ts` só pelas duas vagas novas, `security.ts` só pelo log de acesso), `apps/web` (API, compositores, conversa, leitor, componente de anexo, gravador), `packages/mock-unipampa`, testes e docs.
- Concorrência com outra change: `add-multi-course-curricula` (branch `feat-multi-course`) mexe em `packages/mock-unipampa/src/server.ts`, `scenarios.ts`, `packages/core/src/api-types.ts`, `packages/core/src/index.ts` e `docs/arquitetura.md`. As tasks desta change só acrescentam rotas, campos, tipos e exports nesses arquivos, sem reordenar nem reformatar o que existe.
- Database/access-policy impact: migração aditiva M12 (`chat_messages.attachments_json`) na base de cada aluno, aplicada quando o contexto dele abre. Sem dados de arquivo no banco. O registro global (`registry.db`) não muda.
- Operational impact: nenhuma variável nova. O timeout de requisição do servidor sobe para 1 hora. Deploy pelo fluxo normal (PR para `dev`, `dev` para `main`, auto-deploy).
