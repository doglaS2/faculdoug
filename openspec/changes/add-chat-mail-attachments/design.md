# Design: anexos no Chat e no Gmail

Toda decisão desta change está fechada aqui. O executor não escolhe nada: onde um valor, nome, texto ou ordem aparece, ele é o contrato. Textos de interface vão exatamente como estão entre aspas.

## 1. Contexto e meta

- Chat hoje: só texto na ida; anexo recebido vira `[anexo]` (`packages/core/src/google/chat.ts:44`).
- Gmail hoje: envio só `text/plain` (`packages/core/src/google/mime.ts:258-271`); anexos recebidos só são baixados (`apps/server/src/routes/mail.ts:104-130`), com teto de 25 MB (`packages/core/src/google/gmail.ts:196`).
- Meta: enviar e ver anexos nos dois, gravar áudio no app, limites do Google, servidor sem guardar arquivo.
- Restrição de memória: a VPS roda com `MemoryMax=700M` (`deploy/vps/faculdoug.service:23`), dividido entre todos os alunos desde a fase M. Nenhum caminho pode segurar um arquivo do Chat inteiro na memória. O Gmail (até 25 MiB por envio e 25 MiB por download) pode, um por vez no servidor (§14.2), com o pico estimado em §13.
- Multiusuário: desde a fase M (change `add-multi-user-sessions`, release #67) cada aluno tem conta, base, cofre e token Google próprios, e as rotas de aluno rodam num app Hono por aluno. A §14 fecha como cada rota desta change resolve o aluno, o token, as vagas, os logs e os testes de isolamento.

## 2. Limites e constantes (core, `packages/core/src/google/attachments.ts`, arquivo novo)

```ts
export const CHAT_MAX_ATTACHMENT_BYTES = 209_715_200;   // 200 MiB, limite do media.upload
export const GMAIL_MAX_ATTACHMENTS_BYTES = 26_214_400;  // 25 MiB, soma dos anexos de um e-mail
export const GMAIL_MAX_ATTACHMENT_COUNT = 20;
export const GMAIL_MAX_DOWNLOAD_BYTES = 26_214_400;     // 25 MiB, teto do app para baixar anexo do Gmail (o mesmo de hoje)
export const CHAT_CHUNK_BYTES = 8_388_608;              // 8 MiB (múltiplo de 256 KiB), bloco de upload e de download
export const MAX_FILENAME_LENGTH = 255;
export const RECORDING_MAX_SECONDS = 300;

/** Extensões que o Google Chat recusa (support.google.com/chat/answer/7651457), minúsculas, sem ponto. */
export const CHAT_BLOCKED_EXTENSIONS: ReadonlySet<string> = new Set([
  'ade','adp','apk','bat','cab','chm','cmd','com','cpl','dll','dmg','exe','hta','ins','isp','jar','js','jse','lib',
  'lnk','mde','msc','msi','msp','mst','nsh','pif','scr','sct','shb','sys','vb','vbe','vbs','vxd','wsc','wsf','wsh',
]);

/** Extensões que o Gmail recusa (support.google.com/mail/answer/6590), minúsculas, sem ponto. */
export const GMAIL_BLOCKED_EXTENSIONS: ReadonlySet<string> = new Set([
  'ade','adp','apk','appx','appxbundle','bat','cab','chm','cmd','com','cpl','diagcab','diagcfg','diagpkg','dll','dmg',
  'ex','ex_','exe','hta','img','ins','iso','isp','jar','jnlp','js','jse','lib','lnk','mde','mjs','msc','msi','msix',
  'msixbundle','msp','mst','nsh','pif','ps1','scr','sct','shb','sys','vb','vbe','vbs','vhd','vxd','wsc','wsf','wsh','xll',
]);
```

Funções do mesmo arquivo:

```ts
/**
 * `true` quando o nome termina numa extensão bloqueada, ou numa bloqueada seguida de `.gz` ou `.bz2`
 * (`setup.exe`, `setup.EXE.gz`). Regra exata: `n = filename.toLowerCase()`; `segs = n.split('.').slice(1)`
 * (o que vem antes do primeiro ponto nunca conta, então `.exe` dá `segs = ['exe']` e é bloqueado, e `semponto`
 * dá `[]`); `last = segs.at(-1)`; bloqueado se `last` está na lista, ou se `last` é `gz`/`bz2` e `segs.at(-2)`
 * está na lista. `a.exe.` dá `last = ''` e não é bloqueado.
 * O conteúdo de `.zip`/`.tgz` não é inspecionado: quem recusa é o Google (§9.3).
 */
export function isBlockedFilename(filename: string, service: 'chat' | 'gmail'): boolean;

/** A extensão bloqueada encontrada (minúscula, sem ponto), ou `null`. `isBlockedFilename` é `blockedExtension(...) !== null`. */
export function blockedExtension(filename: string, service: 'chat' | 'gmail'): string | null;

/**
 * Nome de arquivo seguro para cabeçalho e para o Google: troca cada U+0000–U+001F, U+007F, `"`, `/` e `\` por `_`
 * (a mesma troca que `attachmentDisposition` faz hoje em `mime.ts:357`), faz `trim`, corta em
 * `MAX_FILENAME_LENGTH` caracteres (code points) e devolve `'anexo'` se sobrar vazio.
 */
export function cleanFilename(name: string): string;

/** MIME no formato `tipo/subtipo` (regex `/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i`), em minúsculas e sem parâmetros; senão `'application/octet-stream'`. */
export function cleanMimeType(value: string | null | undefined): string;
```

`cleanMimeType` primeiro corta no primeiro `;` e faz `trim`. Exemplos que os testes cobrem: `'Image/PNG'` → `'image/png'`; `'audio/webm;codecs=opus'` → `'audio/webm'`; `''`, `null`, `'texto'` → `'application/octet-stream'`.

`attachmentDisposition` (`mime.ts:354-363`) passa a usar `cleanFilename` em vez da limpeza própria e mantém o mesmo formato de saída (`attachment; filename="<ascii>"; filename*=UTF-8''<encoded>`), com o corte em 200 caracteres trocado por 255. Os exemplos existentes de `attachmentDisposition` em `mime.test.ts:245-253` continuam válidos sem alteração (nenhum deles passa de 200 caracteres).

Exportar tudo em `packages/core/src/index.ts` com uma linha só, `export * from './google/attachments';`, inserida imediatamente depois de `export * from './google/chat';` (`packages/core/src/index.ts:56`). É a única linha nova do `index.ts` nesta change: os outros símbolos novos do core ficam em arquivos que o `index.ts` já exporta (`./google/chat`, `./google/gmail`, `./google/mime`, `./google/client`, `./google/oauth`, `./errors`, `./api-types`). A change `add-multi-course-curricula` acrescenta exports no fim do arquivo; esta não toca o fim.

## 3. Core: HTTP

`packages/core/src/http/types.ts`:

- `HttpRequest.method`: `'GET' | 'POST' | 'PUT'`.
- `HttpRequest.body`: `string | URLSearchParams | FormData | Uint8Array<ArrayBuffer>`. O parâmetro `<ArrayBuffer>` é obrigatório: com `lib: DOM` e TypeScript 5.9, `BodyInit` não aceita `Uint8Array<ArrayBufferLike>` (o repo já contorna isso em `packages/core/src/moodle/submission.ts:150`). Todo `Uint8Array` desta change que vai para `body` (`send`, `uploadChunk`, `postMultipartRelated`) tem esse tipo e nasce de `new Uint8Array(n)` (preenchido com `.set`), de `TextEncoder.encode` ou de `.slice()`.

`packages/core/src/http/fetch-client.ts`: nenhuma mudança de lógica além dos tipos. O `fetch` global já aceita `Uint8Array` e `PUT`. A regra de redirect atual vale também para `PUT` (307/308 entre origens recusados, 303 vira `GET`). Uma resposta 308 sem `location` já volta como resposta normal (`fetch-client.ts:60-62`), o que o upload em blocos usa (§4.2). `http/throttle.ts` não muda.

Teste novo em `http/fetch-client.test.ts`: `PUT` com corpo `Uint8Array` de 3 bytes chega ao servidor de teste com método `PUT`, os 3 bytes e `content-length: 3`.

## 4. Core: `GoogleClient`

### 4.1 Refatoração interna

`client.ts:144-181` vira um método privado que devolve a resposta 2xx inteira, com a mesma lógica de token, 401, 403, 429 e 5xx de hoje:

```ts
private async send(
  service: GoogleService,
  req: { method: 'GET' | 'POST' | 'PUT'; url: string; body?: string | Uint8Array<ArrayBuffer>; headers?: Record<string, string>; okStatuses?: readonly number[] },
  signal?: AbortSignal,
): Promise<HttpResponse>
```

- Cabeçalhos enviados: `authorization: Bearer <token>`, depois `req.headers` (que podem trazer `content-type`). Quando `req.body` é `string` e `req.headers` não tem `content-type`, envia `content-type: application/json` (comportamento atual de `postJson`).
- Sucesso: `200 <= status < 300`, ou `status` contido em `req.okStatuses`.
- `getJson` e `postJson` passam a chamar `send` e fazer o `JSON.parse` de hoje (resposta vazia vira `{}`; JSON inválido lança `GoogleApiError('unexpected_status', status)`). O comportamento observável deles não muda; os testes de `client.test.ts` continuam verdes sem alteração.

### 4.2 Métodos novos

```ts
/**
 * Início de upload retomável: POST com corpo JSON `metadata` e os cabeçalhos `x-upload-content-type` e
 * `x-upload-content-length`. Devolve o cabeçalho `location` da resposta 200. Sem `location`: GoogleApiError('unexpected_status', status).
 */
startResumableUpload(service: GoogleService, url: string, metadata: unknown, media: { contentType: string; length: number }, signal?: AbortSignal): Promise<string>;

/**
 * Um bloco de upload retomável: PUT em `sessionUrl` com `content-type: application/octet-stream` e
 * `content-range: bytes <start>-<start+chunk.length-1>/<total>`. 308 devolve `{ done: false }`; 200 ou 201 devolve
 * `{ done: true, json }` com o JSON da resposta. Depois de 429, o mesmo bloco é reenviado com o backoff de `send` (o de hoje, `client.ts:171-175`); 5xx lança `GoogleApiError('server_error', status)` sem reenvio (`client.ts:177`), e o upload falha com 502.
 */
uploadChunk<T>(service: GoogleService, sessionUrl: string, chunk: Uint8Array<ArrayBuffer>, start: number, total: number, signal?: AbortSignal): Promise<{ done: false } | { done: true; json: T }>;

/**
 * GET de uma faixa de bytes com `range: bytes=<start>-<end>`. Aceita 200 e 206. Devolve os bytes, o status e o
 * total: em 206, o número depois da `/` de `content-range` (`*` ou ausente: GoogleApiError('unexpected_status', 206));
 * em 200, `bytes.length`.
 */
getRange(service: GoogleService, url: string, start: number, end: number, signal?: AbortSignal): Promise<{ status: 200 | 206; bytes: Uint8Array; total: number }>;

/** POST de `multipart/related` (upload `uploadType=multipart`): parte 1 JSON `metadata`, parte 2 `mediaType` com `media`. */
postMultipartRelated<T>(service: GoogleService, url: string, metadata: unknown, mediaType: string, media: Uint8Array<ArrayBuffer>, signal?: AbortSignal): Promise<T>;
```

Formato exato do corpo de `postMultipartRelated`, com `B = 'faculdoug-' + crypto.randomUUID()` e CRLF entre linhas:

```
--B
Content-Type: application/json; charset=UTF-8

<JSON.stringify(metadata)>
--B
Content-Type: <mediaType>

<bytes de media>
--B--
```

O cabeçalho da requisição é `content-type: multipart/related; boundary=B`. O corpo é montado como um `Uint8Array` (prefixo e sufixo codificados com `TextEncoder`, bytes da mídia copiados sem conversão).

`uploadChunk` e `getRange` usam `okStatuses` (`[308]` e `[206]`). A resposta 308 do upload não traz `location`; se trouxer, o `fetch-client` a trata como redirect e o upload falha com o erro de transporte de hoje, o que é aceito.

- `uploadChunk` com 308: o cabeçalho `range` tem de ser exatamente `bytes=0-<start+chunk.length-1>`. Valor diferente ou ausente lança `GoogleApiError('unexpected_status', 308)`; o app não reenvia pedaço que faltou.
- `startResumableUpload` recusa `location` cuja origem (`new URL(location).origin`) seja diferente da origem de `url`, com `GoogleApiError('unexpected_status', 200)`. Assim o token nunca vai para outro host.

### 4.3 Endpoints

`GoogleEndpoints` (`packages/core/src/google/oauth.ts:47-55`) ganha `chatUpload` e `gmailUpload`:

| Campo | Sem `GOOGLE_BASE_URL` | Com base `b` |
|---|---|---|
| `chatUpload` | `https://chat.googleapis.com/upload/v1` | `${b}/chat/upload/v1` |
| `gmailUpload` | `https://gmail.googleapis.com/upload/gmail/v1` | `${b}/gmail/upload/v1` |

O download do Chat usa `endpoints.chat` (`${chat}/media/<resourceName>?alt=media`). Os dois caminhos do mock ficam sob `/google/chat/*` e `/google/gmail/*`, cobertos pelo middleware de autenticação e de cenários do mock (`packages/mock-unipampa/src/server.ts:447-492`).

## 5. Core: Chat

### 5.1 Metadados guardados

Migração **M12** (anexada ao fim de `MIGRATIONS`, com o comentário `// M12 (change add-chat-mail-attachments, design §5.1)`):

```sql
ALTER TABLE chat_messages ADD COLUMN attachments_json TEXT NOT NULL DEFAULT '[]';
```

`ChatMessageRow` (`packages/core/src/db/repositories/chat-messages.ts:6-15`) ganha `attachments_json: string`. `upsertChatMessages` (`chat-messages.ts:35-39`) inclui a coluna no `INSERT` e no `ON CONFLICT ... DO UPDATE SET attachments_json = excluded.attachments_json`.

Tipo guardado (JSON de um array), em `packages/core/src/google/chat.ts`:

```ts
export interface StoredChatAttachment {
  contentName: string;          // cleanFilename(contentName) ou 'anexo'
  contentType: string;          // cleanMimeType(contentType)
  source: 'uploaded' | 'drive' | 'other';
  resourceName: string | null;  // attachmentDataRef.resourceName, só quando source = 'uploaded'
  driveFileId: string | null;   // driveDataRef.driveFileId, só quando source = 'drive'
}
```

`toChatMessageInput` (`chat.ts:41-55`):

- `text` passa a ser `typeof m.text === 'string' ? m.text : ''`. O fallback `'[anexo]'` sai.
- `attachments_json = JSON.stringify(parseChatAttachments(m.attachment))`.
- `parseChatAttachments(value: unknown): StoredChatAttachment[]`: não array vira `[]`; item que não é objeto é ignorado; `source === 'DRIVE_FILE'` com `driveDataRef.driveFileId` string não vazia vira `drive`; `source === 'UPLOADED_CONTENT'` (ou `source` ausente) com `attachmentDataRef.resourceName` string não vazia vira `uploaded`; qualquer outro caso vira `other` com `resourceName` e `driveFileId` nulos.

`ApiMessage.attachment` passa a ser `unknown` como hoje; o parse acima é a única leitura.

### 5.2 Leitura para a API

`ChatMessage` (`packages/core/src/api-types.ts:353-360`) ganha:

```ts
attachments: ChatAttachment[];

export interface ChatAttachment {
  index: number;                         // posição em attachments_json
  name: string;                          // contentName
  mimeType: string;                      // contentType
  kind: 'uploaded' | 'drive' | 'unavailable';
  driveUrl: string | null;               // `https://drive.google.com/file/d/${encodeURIComponent(driveFileId)}/view`, só em drive
}
```

`other` vira `unavailable`. `resourceName` nunca sai do servidor. `toChatMessage` recebe também `attachments_json` e monta a lista; JSON inválido na coluna vira lista vazia.

### 5.3 Prévia e notificação

Função nova exportada `chatPreviewText(text: string, attachmentsJson: string): string`:

- `text.trim() !== ''`: devolve `text`.
- Senão, com anexos: `Anexo: <contentName do primeiro>` e, com mais de um, ` e mais <n-1>`.
- Senão: `''`.

Usos:

- `chatSpacesQuery` (`chat.ts:221-255`): seleciona também `l.attachments_json AS last_attachments` e preenche `lastMessage.text` com `chatPreviewText(r.last_text ?? '', r.last_attachments ?? '[]')`.
- `syncChat` (`chat.ts:203`): passa para `chatMessageNotification` o `last` com `text: chatPreviewText(last.text, last.attachments_json)`. `chatMessageNotification` não muda.

As linhas antigas com texto `[anexo]` e `attachments_json = '[]'` continuam como estão.

### 5.4 Upload

```ts
/**
 * Upload em blocos de CHAT_CHUNK_BYTES (§4.2): inicia a sessão em
 * `${endpoints.chatUpload}/${spaceName}/attachments:upload?uploadType=resumable` com metadata `{ filename }`,
 * lê `source` acumulando blocos exatos de CHAT_CHUNK_BYTES (o último com o resto) e envia cada um com `uploadChunk`.
 * Devolve `attachmentDataRef` da resposta final.
 */
export async function uploadChatAttachment(
  client: GoogleClient,
  spaceName: string,
  file: { filename: string; contentType: string; length: number; source: ReadableStream<Uint8Array> },
  signal?: AbortSignal,
): Promise<ChatAttachmentRef>;

export interface ChatAttachmentRef { resourceName?: string; attachmentUploadToken?: string }
```

Regras:

- Lê o `source` com `getReader()`. Mantém no máximo um bloco em memória: um `new Uint8Array(tamanho do bloco)` preenchido com `.set` a partir dos pedaços lidos (o pedaço que atravessa o fim do bloco é dividido com `subarray` e o resto começa o bloco seguinte).
- Depois do último bloco, mais uma leitura de `source` tem de devolver `done: true`; senão, `AttachmentLengthMismatch`.
- Erro lançado por `reader.read()` de `source` (por exemplo o `BodyReadError` de §14.4) é relançado sem troca de classe e sem enviar o bloco em montagem.
- Bytes lidos acima de `file.length`: aborta com `AttachmentLengthMismatch` (classe nova em `packages/core/src/errors.ts`, `name = 'AttachmentLengthMismatch'`). Fim do stream antes de `file.length`: mesmo erro. Nesse caso a sessão de upload no Google é abandonada (expira sozinha).
- `uploadChunk` devolvendo `done: true` antes do último bloco, ou `done: false` no último: `GoogleApiError('unexpected_status', 200)`.
- Resposta final sem objeto `attachmentDataRef`, ou com ele sem `resourceName` e sem `attachmentUploadToken` strings: `GoogleParseError('chat')`.
- Devolve só os campos string presentes de `attachmentDataRef`.

### 5.5 Criação da mensagem

`createChatMessage` (`chat.ts:283-285`) passa a ser:

```ts
export async function createChatMessage(client: GoogleClient, spaceName: string, input: { text: string; attachment: ChatAttachmentRef | null }, requestId: string, signal?: AbortSignal): Promise<ApiMessage>
```

Corpo enviado:

| `text.trim()` | `attachment` | Corpo |
|---|---|---|
| não vazio | `null` | `{ text }` |
| não vazio | ref | `{ text, attachment: [{ attachmentDataRef: ref }] }` |
| vazio | ref | `{ attachment: [{ attachmentDataRef: ref }] }` |

Texto vazio sem anexo nunca chega aqui (a rota recusa antes).

### 5.6 Download

```ts
/**
 * Stream do conteúdo de um anexo enviado ao Chat, em faixas de CHAT_CHUNK_BYTES via `getRange` em
 * `${endpoints.chat}/media/${resourceName.split('/').map(encodeURIComponent).join('/')}?alt=media`.
 * A primeira faixa é pedida antes de devolver (descobre `total`); as seguintes, no `pull` do stream.
 * Resposta 200 na primeira faixa: o stream entrega esses bytes e fecha.
 */
export async function openChatMedia(client: GoogleClient, resourceName: string, signal?: AbortSignal): Promise<{ total: number; stream: ReadableStream<Uint8Array> }>;
```

- Faixa 0: `bytes=0-<CHAT_CHUNK_BYTES-1>`. Faixa `k >= 1`: `start = k * CHAT_CHUNK_BYTES`, `end = min(start + CHAT_CHUNK_BYTES, total) - 1`.
- Toda faixa 206 precisa ter o início do `content-range` igual a `start` e `bytes.length === min(end, total-1) - start + 1`; senão o stream falha com `GoogleApiError('unexpected_status', 206)`.
- Uma faixa seguinte que volta 200, ou com `total` diferente do primeiro: o stream falha com `GoogleApiError('unexpected_status', status)`.
- O `cancel` do stream (navegador fechou) e o `signal` abortado impedem só as faixas seguintes: a faixa em andamento termina ou estoura o timeout de 30 s do `HttpClient`, e os bytes dela são descartados. O mesmo vale para o upload: um navegador que desconecta faz a leitura de `source` falhar e nenhum bloco novo é enviado.

## 6. Core: Gmail

### 6.1 Leitura

`ParsedBody.attachments` e `MailDetail.attachments` (`mime.ts:20`, `api-types.ts:315`) passam a:

```ts
{ filename: string; size: number; mimeType: string; contentId: string | null }
```

`parseMessageBody` e `attachmentParts` usam o mesmo predicado `isAttachmentPart(p)`:

- `p.filename` não vazio; **ou**
- `mimeType` (minúsculo) começa com `image/`, a parte tem cabeçalho `Content-ID` não vazio e tem `body.attachmentId` ou `body.data`.

Campos: `filename` = `p.filename` não vazio, senão `imagem-<n>.<ext>` com `n` = posição 1-based entre os anexos e `ext` = subtipo do MIME (`image/png` → `png`, `image/jpeg` → `jpeg`); `mimeType` = `cleanMimeType(p.mimeType)`; `contentId` = valor do `Content-ID` sem `<` e `>` nas pontas e com `trim`, ou `null`. A ordem do percurso continua a mesma das duas funções, então o índice `n` da rota de download continua apontando para a mesma parte que a tela lista.

`MAX_ATTACHMENT_BYTES` (`gmail.ts:196`) é removido e `fetchAttachmentBytes` passa a usar `GMAIL_MAX_DOWNLOAD_BYTES`, com o mesmo valor de hoje (25 MiB). Acima dele nada muda no servidor: `fetchAttachmentBytes` lança `GoogleParseError('email')` (`gmail.ts:203` e `:222`), a rota responde 502 `google_unreachable` pelo `unreachable` de `mail.ts:76-81`, e o leitor mostra o texto que já existe hoje em `apps/web/src/routes/app/MailReader.tsx:44`, exatamente: "Não consegui baixar o anexo. Tente de novo ou abra no Gmail." (§8.4 e §8.7).

`base64UrlDecode` (`packages/core/src/google/oauth.ts:88-92`), que `fetchAttachmentBytes` usa para decodificar o anexo (`gmail.ts:218`), passa a decodificar em fatias, sem nenhuma string do tamanho da entrada inteira além da própria entrada. Constante nova e corpo exato, em `oauth.ts`:

```ts
/** Caracteres de base64url decodificados por vez em base64UrlDecode (múltiplo de 4): cada string intermediária fica perto de 4 MB. */
export const BASE64_DECODE_CHUNK_CHARS = 4_194_304;

export function base64UrlDecode(s: string): Uint8Array {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 61) end -= 1; // '=' do fim, sem copiar a string
  // comprimento % 4 === 1 não é base64 válido: o atob de 1 caractere lança o mesmo InvalidCharacterError de hoje
  if (end % 4 === 1) atob(s.slice(end - 1, end));
  const out = new Uint8Array(Math.floor((end * 3) / 4));
  let offset = 0;
  for (let start = 0; start < end; start += BASE64_DECODE_CHUNK_CHARS) {
    const stop = Math.min(start + BASE64_DECODE_CHUNK_CHARS, end);
    let part = s.slice(start, stop).replace(/-/g, '+').replace(/_/g, '/');
    if (stop === end) part += '='.repeat((4 - (part.length % 4)) % 4);
    const bin = atob(part);
    for (let i = 0; i < bin.length; i++) out[offset++] = bin.charCodeAt(i);
  }
  if (offset !== out.length) throw new DOMException('The string to be decoded is not correctly encoded.', 'InvalidCharacterError');
  return out;
}
```

Regras que esse corpo garante:

- Tamanho de saída: `floor(end * 3 / 4)`, em que `end` é o comprimento sem os `=` do fim. Resto 0 dá `end / 4 * 3`; resto 2 dá mais 1 byte; resto 3 dá mais 2 bytes.
- Só a última fatia recebe `=`. As outras têm comprimento múltiplo de 4 e decodificam sem preenchimento.
- Comprimento (sem os `=` do fim) com `% 4 === 1` lança o `DOMException` `InvalidCharacterError` do próprio `atob`, como o corpo de hoje, que completava com três `=` e deixava o `atob` lançar. Caractere fora do alfabeto lança o mesmo erro, vindo do `atob` da fatia. Espaço em branco, que o `atob` ignoraria, deixa `offset` menor que o tamanho calculado e lança o mesmo erro na última linha.
- Diferença aceita: entrada com `=` sobrando no fim (por exemplo `abc==`), que o corpo de hoje recusava, passa a ser decodificada. Nenhum chamador produz isso.
- Os chamadores não mudam: `gmail.ts:218` (anexo), `mime.ts:159` (corpo da mensagem) e `oauth.ts:139` (payload do `id_token`).

Motivo: o corpo de hoje, `Uint8Array.from(bin, (ch) => ch.charCodeAt(0))`, monta antes uma lista intermediária com um valor JavaScript por byte (cerca de 8 bytes de heap por byte do arquivo), além de três strings do tamanho do anexo inteiro (as duas trocas de caractere e a com `=`) e da string binária do `atob`. Com 25 MiB, isso dava cerca de 340 MB de heap. Em fatias, o decode segura de uma vez só a entrada (cerca de 35 MB) e uma fatia, num processo que todos os alunos dividem sob `MemoryMax=700M`.

Testes existentes que mudam por causa desta seção e de §5.1 (e só nisto):

- `packages/core/src/google/gmail.test.ts:13` e `:183`: o import e o uso de `MAX_ATTACHMENT_BYTES` passam a `GMAIL_MAX_DOWNLOAD_BYTES` (de `./attachments`). O valor é o mesmo, então as asserções não mudam.
- `packages/core/src/google/mime.test.ts:98-105`: os anexos esperados ganham `mimeType: 'application/pdf'`/`'text/plain'` e `contentId: null`.
- `apps/server/src/routes/mail-routes.test.ts:147`: o anexo esperado ganha `mimeType: 'application/pdf'` e `contentId: null`.
- `packages/core/src/db/migrations.test.ts`: toda asserção de versão ou de quantidade de migrações igual a 11 passa a 12 (inclusive títulos de `it`).
- `packages/core/src/google/chat.test.ts:93-98`: o teste do `[anexo]` passa a afirmar `text === ''` e os três anexos de `g4` (§11.1).
- `packages/core/src/google/oauth.test.ts:143-160`: os dois `toEqual` de `googleEndpoints` ganham `chatUpload` e `gmailUpload` com os valores de §4.3 (task 1.3).
- `packages/mock-unipampa/src/google-mock.test.ts:311`: o item esperado de `gmailSent` ganha `attachments: []` (task 1.4).
- `apps/web/src/lib/chat.test.ts:6`: o helper `m` ganha `attachments: []` (task 2.1).

### 6.2 Envio com anexos

`OutgoingMail` (`mime.ts:243-255`) ganha `attachments?: readonly { filename: string; contentType: string; bytes: Uint8Array }[]`.

`buildRawMessage`:

- Sem anexos (ausente ou vazio): saída idêntica byte a byte à de hoje.
- Com anexos: os mesmos cabeçalhos de topo até `MIME-Version: 1.0`, depois `Content-Type: multipart/mixed; boundary="<B>"` com `B = 'faculdoug-' + crypto.randomUUID()`, sem `Content-Transfer-Encoding` no topo, `In-Reply-To`/`References` na mesma posição de hoje, linha vazia e o corpo:

```
--B
Content-Type: text/plain; charset="UTF-8"
Content-Transfer-Encoding: base64

<corpo em base64, linhas de 76>
--B
Content-Type: <contentType>; name="<ascii>"
Content-Disposition: attachment; filename="<ascii>"; filename*=UTF-8''<encoded>
Content-Transfer-Encoding: base64

<bytes em base64, linhas de 76>
--B--
```

`<ascii>` e `<encoded>` vêm da mesma regra de `attachmentDisposition` aplicada a `cleanFilename(filename)`; extraia a parte comum numa função interna `filenameParams(filename): { ascii: string; encoded: string }` usada pelos dois. Uma parte por anexo, na ordem recebida. Corpo vazio vira a parte de texto com base64 vazio (uma linha vazia).

`bytesToBase64` (`mime.ts:211-215`) passa a converter em blocos de 32768 bytes com `String.fromCharCode(...bloco)` antes do `btoa`, com o mesmo resultado.

`sendMail` (`gmail.ts:184-193`) ganha a variante com anexos:

```ts
export async function sendMailWithAttachments(client: GoogleClient, raw: string, threadId: string | null, signal?: AbortSignal): Promise<{ id: string; threadId: string }>
```

Ela chama `client.postMultipartRelated('gmail', `${endpoints.gmailUpload}/users/me/messages/send?uploadType=multipart`, threadId ? { threadId } : {}, 'message/rfc822', new TextEncoder().encode(raw))` e valida `id`/`threadId` como `sendMail`. `sendMail` continua igual e segue sendo usado quando não há anexo.

## 7. Servidor

### 7.1 Timeout de requisição

`listen` (`apps/server/src/main.ts:57-63`) passa `serverOptions: { requestTimeout: SERVER_REQUEST_TIMEOUT_MS }` ao `serve`, com `export const SERVER_REQUEST_TIMEOUT_MS = 3_600_000` em `main.ts`. `RunningServer` (`main.ts:26-32`) ganha o campo `requestTimeoutMs: number`. No objeto devolvido por `startServer` (`main.ts:115-118`) ele é preenchido com `server.requestTimeout`, em que `server` é a variável local `let server: Server` do servidor HTTP em escuta (`main.ts:96`), não o campo `server: ServerContext` do mesmo objeto. O valor vale para o servidor inteiro, todos os alunos. Motivo: o padrão do Node (300 s) cortaria um upload de 200 MB numa conexão lenta.

O `requestTimeout` de 1 hora não protege a vaga contra um corpo que para no meio. Esse caso é coberto pela guarda de inatividade de §14.4 (`guardBodyIdle`, 60 s sem byte enquanto a rota espera o próximo pedaço), aplicada ao corpo do upload do Chat (§7.3) e ao do envio de e-mail multipart (§7.6).

### 7.2 Erros comuns

Função nova em `apps/server/src/routes/mail.ts`, exportada e usada pelas duas rotas:

```ts
/** 400 do Google num envio com anexo: o Google recusou o conteúdo (tipo bloqueado dentro de arquivo compactado, etc.). */
export function isAttachmentRejected(err: unknown): boolean {
  return err instanceof GoogleApiError && err.code === 'unexpected_status' && err.status === 400;
}
```

Respostas de erro novas (corpo `{ error: <código> }`):

| Código | Status | Quando |
|---|---|---|
| `length_required` | 411 | upload do Chat ou envio de e-mail multipart sem `content-length` numérico |
| `file_too_large` | 413 | arquivo do Chat acima de `CHAT_MAX_ATTACHMENT_BYTES`; corpo do e-mail acima do `bodyLimit` |
| `attachments_too_large` | 413 | soma dos anexos do e-mail acima de `GMAIL_MAX_ATTACHMENTS_BYTES` |
| `too_many_attachments` | 400 | mais de `GMAIL_MAX_ATTACHMENT_COUNT` arquivos |
| `blocked_file_type` | 422 | nome bloqueado por `isBlockedFilename` |
| `attachment_rejected` | 422 | `isAttachmentRejected(err)` no upload, na criação da mensagem do Chat ou no envio do e-mail com anexo |
| `attachment_expired` | 409 | envio do Chat com uma `attachment` que não está no `issuedRefs` deste aluno (§14.3) |
| `chat_transfer_busy` | 429 | upload ou download do Chat enquanto outra transferência do Chat do mesmo aluno está em andamento ou na fila (§14.2) |

Corpo da requisição que falha durante a leitura (conexão interrompida, erro do stream) ou que fica 60 s sem byte enquanto a rota espera (§14.4) responde 400 `invalid_body`, o código que já existe, nunca 500, e não gera log.

Respostas que vêm da M e valem para todas as rotas desta change sem código novo nelas: `401 not_authenticated` sem sessão e `403 terms_required` com termos desatualizados (`apps/server/src/dispatch.ts:36-52`, §14.1). Fila de vaga abandonada pelo navegador: `499` sem corpo (§14.2).

Log: regra de §14.5 (base: `chat.ts:34-39` e `mail.ts:76-81`). Eventos novos: `chat_upload_failed`, `chat_attachment_failed`, `chat_attachment_rejected`, `mail_attachment_rejected`, cada um exatamente com `{ event, error: err.name }`.

### 7.3 Upload do Chat

`POST /api/chat/spaces/:id/attachments`, em `apps/server/src/routes/chat.ts`:

- Corpo: os bytes crus do arquivo (não é multipart). Cabeçalhos: `content-length`, `content-type` (MIME do arquivo) e `x-file-name` (nome com `encodeURIComponent`).
- Ordem das verificações:
  1. `ctx.google.hasFeature('chat')` falso: 409 `feature_unavailable`.
  2. Espaço por `spaceOf`: 404 `not_found`.
  3. `content-length` ausente ou não inteiro (`/^\d+$/`): 411 `length_required`. Igual a 0: 400 `invalid_body`. Acima de `CHAT_MAX_ATTACHMENT_BYTES`: 413 `file_too_large`.
  4. `x-file-name` ausente ou `decodeURIComponent` lança: 400 `invalid_body`. `filename = cleanFilename(decodificado)`.
  5. `isBlockedFilename(filename, 'chat')`: 422 `blocked_file_type`.
  6. `ctx.google.apiClient()` nulo: 502 `google_unreachable`.
  7. `c.req.raw.body` nulo: 400 `invalid_body`.
  8. `const release = await enterChatTransfer(c.req.raw.signal)` (§14.2); `'busy'`: `return c.json({ error: 'chat_transfer_busy' }, 429)`; `null`: `return new Response(null, { status: 499 })`. Daqui em diante, `release()` num `finally`.
- Chama `uploadChatAttachment(client, space.name, { filename, contentType: cleanMimeType(content-type), length, source: guardBodyIdle(c.req.raw.body) }, c.req.raw.signal)` (`guardBodyIdle` de §14.4).
- Sucesso: grava o ref em `issuedRefs` (§14.3) e responde 201 `{ ref: ChatAttachmentRef }`, sem nenhum outro campo.
- Erros: `AttachmentLengthMismatch` ou `BodyReadError` (§14.4) → 400 `invalid_body`, sem log; `isAttachmentRejected` → 422 `attachment_rejected` (log `chat_attachment_rejected`); demais `isGoogleFailure` → 502 `google_unreachable` (log `chat_upload_failed`); o resto é relançado. `uploadChatAttachment` relança como está (sem trocar a classe) todo erro que vem da leitura de `source` (§5.4).
- Proibido nesta rota: `c.req.arrayBuffer()`, `c.req.blob()`, `c.req.parseBody()`, `c.req.formData()` e `bodyLimit`. O teste da task 3.2 cobre por busca no arquivo.

### 7.4 Envio da mensagem do Chat

`SendBody` (`chat.ts:23`) passa a:

```ts
const Ref = z.object({ resourceName: z.string().min(1).max(2048).optional(), attachmentUploadToken: z.string().min(1).max(8192).optional() })
  .strict()
  .refine((r) => r.resourceName !== undefined || r.attachmentUploadToken !== undefined);
const SendBody = z
  .object({ text: z.string().max(4096), clientId: z.string().uuid(), attachment: Ref.nullable().default(null) })
  .strict()
  .refine((b) => b.text.trim() !== '' || b.attachment !== null);
```

Ordem da rota: corpo (400), `spaceOf` (404), `clientId` já conhecido (201 com a mensagem gravada, como hoje), checagem de `issuedRefs` quando `attachment !== null` (409 `attachment_expired`, §14.3), `apiClient()` (502), Google. A rota chama `createChatMessage(client, space.name, { text: parsed.data.text, attachment: parsed.data.attachment }, parsed.data.clientId)`. Sucesso com anexo: `issuedRefs.delete(refKey(attachment))`. `isAttachmentRejected` com `attachment !== null` → 422 `attachment_rejected` (log `chat_attachment_rejected`). O resto da rota (502, `saveSentChatMessage`) não muda. O corpo antigo `{ text, clientId }` continua válido. Esta rota não toma vaga (§14.2): ela não transfere arquivo.

### 7.5 Download do Chat

`GET /api/chat/spaces/:id/messages/:msg/attachments/:n`:

1. `hasFeature('chat')` falso: 409 `feature_unavailable`.
2. `spaceOf` nulo, `:msg` fora de `/^[A-Za-z0-9_.-]{1,200}$/` ou `:n` fora de `/^\d{1,3}$/`: 404 `not_found`.
3. Linha `chat_messages` com `name = ${space.name}/messages/${msg}` (função nova `getChatMessage(db, name)` em `chat-messages.ts`); ausente: 404. Anexo `n` de `attachments_json` ausente ou com `source !== 'uploaded'`: 404.
4. `apiClient()` nulo: 502.
5. `const release = await enterChatTransfer(c.req.raw.signal)` (§14.2); `'busy'`: `return c.json({ error: 'chat_transfer_busy' }, 429)`; `null`: `return new Response(null, { status: 499 })`.
6. `openChatMedia(client, resourceName, c.req.raw.signal)`; qualquer erro: `release()`; erro `isGoogleFailure`: 502 (log `chat_attachment_failed`); os outros são relançados.
7. Resposta 200 com o corpo `releaseWhenSettled(media.stream, release)` (§14.4) e os cabeçalhos: `content-type: application/octet-stream`, `content-disposition: attachmentDisposition(contentName)`, `content-length: String(total)`, `x-content-type-options: nosniff`, `cache-control: no-store`.

Nada é gravado: nem bytes, nem nome, nem log com nome.

### 7.6 Envio de e-mail com anexos

`POST /api/mail/send` aceita dois formatos, pelo `content-type`:

- `application/json`: exatamente como hoje (sem anexo).
- `multipart/form-data`: campo `meta` (string JSON) e zero ou mais campos `attachment` (arquivos).

Para o multipart:

- Limite de corpo só para multipart, como middleware da própria rota, antes do handler:

```ts
const mailBodyLimit = bodyLimit({ maxSize: GMAIL_MAX_ATTACHMENTS_BYTES + 1_048_576, onError: (c) => c.json({ error: 'file_too_large' }, 413) });
// ...
.post('/api/mail/send', async (c, next) => {
  if (!(c.req.header('content-type') ?? '').startsWith('multipart/form-data')) return next();
  // antes do bodyLimit: sem content-length, ele juntaria o corpo inteiro na memória antes do handler e fora da vaga
  if (!/^\d+$/.test(c.req.header('content-length') ?? '')) return c.json({ error: 'length_required' }, 411);
  return mailBodyLimit(c, next);
}, async (c) => {
  const multipart = (c.req.header('content-type') ?? '').startsWith('multipart/form-data');
  // multipart: fluxo abaixo; senão, o fluxo JSON de hoje, sem mudança
})
```
- Antes da vaga e antes de ler o corpo, nesta ordem: `ctx.google.hasFeature('email')` falso: 409 `feature_unavailable`; `ctx.google.apiClient()` ou `ctx.google.email` nulo: 502 `google_unreachable`; `c.req.raw.body` nulo: 400 `invalid_body`. Os dois valores do Google lidos aqui são os usados no envio. O 411 `length_required` do multipart sem `content-length` inteiro não fica no handler: ele está no middleware da rota, acima, antes de `mailBodyLimit`. Com `content-length`, o `bodyLimit` só lê o cabeçalho (`hono` 4.13.22, `dist/middleware/body-limit/index.js:45`); sem ele, juntaria o corpo inteiro na memória antes do handler e fora da vaga (`body-limit/index.js:46-62`). O `XMLHttpRequest` do navegador manda `content-length` com `FormData`.
- `const release = await ctx.slots.gmailAttachment.acquire(c.req.raw.signal)` antes de ler o corpo; `null`: `return new Response(null, { status: 499 })` (§14.2). Daqui até a resposta, `release()` num `finally`.
- Logo depois da vaga: `c.req.raw = new Request(c.req.raw, { body: guardBodyIdle(c.req.raw.body), duplex: 'half' } as RequestInit & { duplex: 'half' })` (o mesmo jeito de trocar o corpo que o `bodyLimit` do Hono usa), para que `parseBody` leia pela guarda de §14.4.
- `c.req.parseBody({ all: true })` dentro de `try`: se rejeitar (multipart malformado, conexão interrompida, guarda de inatividade), 400 `invalid_body`, sem log. `meta` ausente ou JSON inválido: 400 `invalid_body`. `meta` validado por `MultipartMeta = SendBody` com `body: z.string().max(50000)` (sem mínimo).
- `attachment` normalizado para lista; item que não é `File`: 400 `invalid_body`. Mais de 20: 400 `too_many_attachments`. Zero anexos e `body.trim() === ''`: 400 `invalid_body`.
- Soma de `file.size` acima de `GMAIL_MAX_ATTACHMENTS_BYTES`: 413 `attachments_too_large`.
- `filename = cleanFilename(file.name)`; `isBlockedFilename(filename, 'gmail')`: 422 `blocked_file_type`.
- Depois disso, o resto da sequência da rota JSON (`clientId` duplicado, `replyToId`, `buildRawMessage`; feature e cliente já foram conferidos antes da vaga), com `attachments: [{ filename, contentType: cleanMimeType(file.type), bytes: new Uint8Array(await file.arrayBuffer()) }]`, e envio por `sendMailWithAttachments` quando há anexo (`sendMail` quando não há).
- `isAttachmentRejected` → 422 `attachment_rejected` (log `mail_attachment_rejected`); o `clientId` é liberado como em qualquer falha.
- Log de sucesso: `{ event: 'mail_sent', reply, attachments: <quantidade> }`.

### 7.7 Download do Gmail

A rota `GET /api/mail/messages/:id/attachments/:n` (`apps/server/src/routes/mail.ts:104-130`) muda em três pontos: o teto novo (§6.1), a vaga e o nome do arquivo. O `content-disposition` passa de `attachmentDisposition(part.filename ?? '')` (`mail.ts:121`) a `attachmentDisposition(parseMessageBody(full.payload).attachments[n]?.filename ?? '')`, para que uma imagem embutida sem nome seja salva como o `imagem-<n>.<ext>` que a tela mostra (§6.1). Depois do `apiClient()` (`mail.ts:110-111`) entra `const release = await ctx.slots.gmailAttachment.acquire(c.req.raw.signal)` (`null`: `return new Response(null, { status: 499 })` (§14.2)). Todo caminho de saída do `try` de `mail.ts:112-129` que não é a resposta 200 (404 da parte, erro do Google, exceção) chama `release()` antes de sair. A resposta 200 passa a ter o corpo `releaseWhenSettled(new ReadableStream<Uint8Array>({ start(ctrl) { ctrl.enqueue(bytes); ctrl.close(); } }), release)` (§14.4), com os mesmos cabeçalhos de hoje, inclusive `content-length: String(bytes.length)`. A vaga volta quando o fim desse stream é lido. O `@hono/node-server` 2.1.11 só pede o próximo pedaço depois que o socket aceitou o anterior (`writable.once("drain", ...)`, `dist/index.mjs:801-808`), e o `highWaterMark: 0` de §14.4 faz o fim ser lido só nesse pedido. Ou seja: a vaga volta depois que os bytes saíram do processo para o socket (não quando o navegador confirma o recebimento), ou quando o navegador desiste, ou quando o prazo de §14.4 vence. Os até 25 MiB não ficam na memória fora da vaga. Imagens `cid:` usam a mesma rota.

## 8. Front

### 8.1 API (`apps/web/src/lib/api.ts`)

```ts
/** XHR com corpo cru (para ter progresso): cabeçalhos X-Faculdoug, content-type do arquivo e x-file-name. */
export function uploadChatAttachment(spaceId: string, file: Blob, filename: string, onProgress?: (fraction: number) => void): Promise<{ ref: ChatAttachmentRef }>;

export const sendChatMessage = (id: string, input: { text: string; clientId: string; attachment: ChatAttachmentRef | null }) => ...; // mesmo POST de hoje

/** Bytes de um anexo do Chat como Blob com o tipo `mimeType` (para mostrar no app ou salvar). */
export function fetchChatAttachment(spaceId: string, messageName: string, index: number, mimeType: string): Promise<Blob>;

/** Igual para o Gmail, pela rota existente. */
export function fetchMailAttachment(id: string, n: number, mimeType: string): Promise<Blob>;

/** Salva um Blob como arquivo (o link temporário de downloadMailAttachment, extraído). */
export function saveBlob(blob: Blob, filename: string): void;

/** Envio de e-mail com anexos: multipart por XHR com progresso; sem anexos continua `sendMail`. */
export function sendMailWithAttachments(input: MailSendInput, files: readonly { blob: Blob; filename: string }[], onProgress?: (fraction: number) => void): Promise<{ id: string }>;
```

- `fetchChatAttachment` usa `messageName.split('/').at(-1)` como `:msg`. As duas funções `fetch*Attachment` fazem `fetch` com `X-Faculdoug: 1` e devolvem `new Blob([await res.blob()], { type: mimeType })` (reaproveita o blob do navegador e só troca o tipo); resposta não ok lança `ApiError(status, error, null)` como `downloadMailAttachment`.
- `downloadMailAttachment` passa a ser `saveBlob(await fetchMailAttachment(id, n, 'application/octet-stream'), filename)`.
- `uploadChatAttachment` e `sendMailWithAttachments` seguem o padrão de `submitAssignment` (`apps/web/src/lib/api.ts:205-242`): `X-Faculdoug: 1`, progresso por `xhr.upload.onprogress`, erro de rede como `ApiError(0, 'network')` e, em resposta não 2xx, `onAuthFailure(xhr.status, p.error ?? null)` antes do `reject` (`api.ts:235`; função em `api.ts:51-55`). `fetchChatAttachment` e `fetchMailAttachment` chamam `onAuthFailure(res.status, payload?.error ?? null)` antes de lançar, como `downloadMailAttachment` faz hoje. Assim um `401 not_authenticated` ou `403 terms_required` leva o aluno ao login ou aos termos. O upload do Chat define `Content-Type` com `file.type || 'application/octet-stream'` e `X-File-Name` com `encodeURIComponent(filename)`.
- `ChatAttachmentRef` e `ChatAttachment` vêm de `@faculdoug/core`.
- Fila de transferências, uma por vez em cada aba. `apps/web/src/lib/attachments.ts` (§8.2) exporta `serialLane`, e `api.ts` a importa e cria as duas filas no nível do módulo:

```ts
/** Executa as chamadas uma de cada vez, na ordem de chegada; a falha de uma não trava as seguintes. */
export function serialLane(): <T>(run: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return <T,>(run: () => Promise<T>) => {
    const next = tail.then(run);
    tail = next.catch(() => undefined);
    return next;
  };
}
// em api.ts:
const chatLane = serialLane();
const mailLane = serialLane();
```

  `uploadChatAttachment` e `fetchChatAttachment` rodam inteiros dentro de `chatLane(...)`; `fetchMailAttachment` dentro de `mailLane(...)`. Assim uma aba nunca tem mais de uma transferência do Chat nem mais de um download do Gmail ao mesmo tempo, e o 429 `chat_transfer_busy` (§14.2) só aparece com duas abas do mesmo aluno abertas.

### 8.2 Regras puras (`apps/web/src/lib/attachments.ts`, arquivo novo)

```ts
export type PreviewKind = 'image' | 'audio' | 'video' | 'pdf' | 'none';
/** image: png, jpeg, gif, webp, bmp, avif; audio/*; video/*; application/pdf; o resto none. SVG é none. */
export function previewKind(mimeType: string): PreviewKind;
/**
 * Imagem carrega sozinha no Chat sempre; no Gmail só com size <= 10_485_760. Quantas ao mesmo tempo: uma por vez
 * em toda a aba (e portanto uma por conversa), pela fila de §8.1 (`chatLane` no Chat, `mailLane` no Gmail); as outras
 * esperam na ordem em que os cards pediram.
 */
export function autoLoadImage(kind: PreviewKind, size: number | null): boolean;
/** Texto para a recusa 429 `chat_transfer_busy` (§14.2). */
export const CHAT_TRANSFER_BUSY_TEXT = 'Outro anexo ainda está sendo transferido. Tente de novo quando ele terminar.';
/** "12,3 MB de 25 MB" para o compositor de e-mail; usa formatSize de lib/mail.ts. */
export function mailAttachmentsUsage(totalBytes: number): string;
/** Mensagem de recusa antes de enviar, ou null: tamanho e tipo bloqueado. */
export function chatFileProblem(file: { name: string; size: number }): string | null;
export function mailFilesProblem(files: readonly { name: string; size: number }[]): string | null;
/** ids citados no HTML como `cid:<id>`, normalizados por `normalizeCid`. */
export function referencedCids(html: string): Set<string>;
/** Troca cada `cid:<id>` cujo id normalizado está no mapa (chaves já normalizadas) pela data URL; os outros ficam. */
export function replaceCids(html: string, dataUrls: ReadonlyMap<string, string>): string;
/** `decodeURIComponent` (se lançar, o texto como veio), sem `<`/`>` nas pontas, `trim`, minúsculas. */
export function normalizeCid(id: string): string;
/** Anexos que a lista mostra, com o índice original: tira os que têm `contentId` citado em `html` (html nulo: todos). */
export function visibleMailAttachments<T extends { contentId: string | null }>(attachments: readonly T[], html: string | null): { item: T; index: number }[];
```

`referencedCids` e `replaceCids` acham as referências com a regex fixa `/cid:([^"'\s)>]+)/gi` e comparam o grupo 1 normalizado com as chaves; nenhum id vira regex. O `MailReader` monta o mapa com `normalizeCid(contentId)` como chave.

Textos de `chatFileProblem` e `mailFilesProblem`:

- Chat com 0 byte: "Arquivo vazio."
- Chat acima de 200 MB: "Arquivo maior que 200 MB, o limite do Google Chat."
- Chat bloqueado: "O Google Chat não aceita arquivos .<ext>." (`<ext>` = `blockedExtension(nome, 'chat')`, então `setup.exe.gz` dá `.exe`)
- Gmail com mais de 20 arquivos: "Até 20 arquivos por e-mail."
- Gmail soma acima de 25 MB: "Os anexos passam de 25 MB, o limite do Gmail."
- Gmail bloqueado: "O Gmail não aceita arquivos .<ext>." (`<ext>` = `blockedExtension(nome, 'gmail')`)

Precedência: `chatFileProblem` confere vazio, tamanho e tipo, nesta ordem; `mailFilesProblem` confere quantidade, soma e tipo (o primeiro arquivo bloqueado na ordem da lista), nesta ordem. A primeira regra que falha dá o texto.

### 8.3 Gravador (`apps/web/src/lib/recorder.ts`, arquivo novo)

Funções puras:

```ts
/** Primeiro tipo suportado em ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'], ou '' (padrão do navegador). */
export function pickRecorderMime(isTypeSupported: (t: string) => boolean): string;
/** Extensão pelo MIME real do MediaRecorder: webm → 'webm', mp4 → 'm4a', ogg → 'ogg', outro → 'webm'. */
export function recordingExtension(mimeType: string): string;
/** `audio-AAAA-MM-DD-HHhMMmSS.<ext>` no horário local. */
export function recordingFileName(d: Date, mimeType: string): string;
/** `m:ss`. */
export function formatDuration(seconds: number): string;
/** Gravação disponível: `navigator.mediaDevices?.getUserMedia` e `window.MediaRecorder` existem. */
export function canRecord(): boolean;
```

Classe testável sem React, no mesmo arquivo, com as dependências injetadas:

```ts
export interface RecorderDeps {
  getUserMedia: (c: MediaStreamConstraints) => Promise<MediaStream>;
  createRecorder: (stream: MediaStream, mimeType: string) => MediaRecorder; // mimeType '' = sem opção
  isTypeSupported: (t: string) => boolean;
  setInterval: typeof globalThis.setInterval;
  clearInterval: typeof globalThis.clearInterval;
  now: () => Date;
}
export class RecorderSession {
  constructor(deps: RecorderDeps, events: { onTick: (seconds: number) => void; onAutoStop: (file: File | null) => void });
  start(): Promise<'recording' | 'denied'>;
  stop(): Promise<File | null>;
  cancel(): void;
}
```

O hook só cria a sessão com as dependências reais (`navigator.mediaDevices.getUserMedia`, `new MediaRecorder`, `MediaRecorder.isTypeSupported`, timers e `new Date()`), guarda `status`/`seconds` em estado e mostra o toast quando `start` devolve `'denied'`.

Hook no mesmo arquivo, com esta assinatura exata:

```ts
export function useAudioRecorder(onAutoStop: (file: File) => void): { status: 'idle' | 'recording'; seconds: number; start(): Promise<void>; stop(): Promise<File | null>; cancel(): void };
```

Ele cria a `RecorderSession` com `{ onTick: setSeconds, onAutoStop: (f) => { volta a idle e zera seconds; if (f) onAutoStop(f); } }`. O compositor passa uma função que trata o arquivo como um escolhido pelo aluno. Um `stop()` que devolve `null` (menos de 1 s) só volta a `idle`, sem chip nem aviso. Regras que o hook e a sessão seguem:

Contrato da `RecorderSession` (o hook só repassa):

- `start`: `getUserMedia({ audio: true })` rejeitado → devolve `'denied'`. `createRecorder(stream, pickRecorderMime(isTypeSupported))` lançando → para as trilhas e devolve `'denied'`. Senão registra `ondataavailable` (guarda `e.data` quando `size > 0`), chama `recorder.start(1000)`, zera `seconds`, arma `setInterval(tick, 1000)` e devolve `'recording'`.
- `tick`: `seconds += 1`, chama `onTick(seconds)`; quando `seconds === RECORDING_MAX_SECONDS`, chama `stop()` e entrega o resultado a `onAutoStop`. A duração é contada só pelos ticks; `now()` serve só para o nome do arquivo.
- `stop`: limpa o intervalo, chama `recorder.stop()` e resolve só no `onstop` do gravador (depois do último `dataavailable`); para todas as trilhas; com `seconds === 0` resolve `null`; senão junta os pedaços num `Blob` de tipo `recorder.mimeType` e resolve `new File([blob], recordingFileName(now(), recorder.mimeType), { type: cleanMimeType(recorder.mimeType) })`.
- `cancel`: limpa o intervalo, remove `onstop`/`ondataavailable`, chama `recorder.stop()` se estiver gravando, para todas as trilhas e descarta os pedaços.
- O hook mostra `toast('Permita o microfone no navegador para gravar áudio.')` quando `start` devolve `'denied'`, chama `cancel` na desmontagem e repassa `onAutoStop` ao componente, que trata o arquivo como um escolhido.

Fake usado nos testes: um objeto com `mimeType = 'audio/webm'`, `state`, `start()`, `stop()` (que chama `ondataavailable({ data: new Blob(['x']) })` e depois `onstop()`), e um stream falso cujo `getTracks()` devolve trilhas com `stop` espionado.

Componente `RecorderBar` (`apps/web/src/routes/app/RecorderBar.tsx`, novo, na mesma pasta de `Composer.tsx` e `ChatTab.tsx` para importar `INBOX_BTN` e `INBOX_BTN_PRIMARY` de `./InboxPage` como `Composer.tsx:8`), mostrado no lugar da área de texto enquanto grava: ponto vermelho (`var(--danger)`), "Gravando" e o tempo `formatDuration(seconds)`, botões "Cancelar" (`data-recorder-cancel`) e "Parar" (`data-recorder-stop`). Raiz com `data-recorder` e `role="status"`. Classes e cores em §8.8.

Botão de microfone: ícone `Mic` do lucide, `aria-label="Gravar áudio"`, escondido quando `canRecord()` é falso.

### 8.4 Componente de anexo (`apps/web/src/routes/app/AttachmentCard.tsx`, novo, na mesma pasta pelo mesmo motivo do `RecorderBar`)

Props: `{ name: string; mimeType: string; size: number | null; load: () => Promise<Blob>; autoLoad: boolean; errorText: string; driveUrl?: string | null; unavailable?: boolean; downloadProps?: Record<string, string> }`.

Comportamento:

- `unavailable`: ícone `FileX`, nome e o texto "Anexo indisponível no app". Sem botões.
- `driveUrl`: ícone `HardDrive`, nome e link "Abrir no Drive" (`target="_blank"`, `rel="noopener noreferrer"`). Sem "Baixar".
- Senão: ícone por `previewKind` (`Image`, `Music`, `Video`, `FileText` para PDF, `File` para o resto), nome, tamanho (`formatSize`) quando `size !== null`, e os botões:
  - `image`: carrega sozinho quando `autoLoad`; senão botão "Ver". Mostra `<img alt={name}>` com altura máxima de 320 px. (O ícone do lucide é importado como `Image as ImageIcon`, para não sombrear o `Image` global.)
  - `audio`: botão "Ouvir"; depois de carregar, `<audio controls src={blobUrl}>`.
  - `video`: botão "Assistir"; depois, `<video controls src={blobUrl}>` com altura máxima de 320 px.
  - `pdf`: botão "Ver"; depois, `<iframe title={name} src={blobUrl}>` com 480 px de altura e largura total.
  - sempre: botão "Baixar" com `aria-label={`Baixar ${name}`}` (`saveBlob` com o mesmo Blob, carregando se ainda não carregou), com os atributos de `downloadProps`.
- Carregando: `Loader2` girando no botão. Falha ao carregar: o texto `errorText` e botão "Tentar de novo"; quando a falha é `ApiError` com código `chat_transfer_busy`, o texto é `CHAT_TRANSFER_BUSY_TEXT` (§8.2) no lugar de `errorText`.
- Erro do elemento de mídia (`onError` de `img`/`audio`/`video`): troca a prévia pelo texto "O navegador não abre este formato. Use Baixar."
- `URL.revokeObjectURL` na desmontagem.
- Raiz com `data-attachment`, `data-attachment-kind={previewKind}`; prévia com `data-attachment-preview`; botões com `data-attachment-view` e `data-attachment-download`.

### 8.5 Conversa do Chat (`apps/web/src/routes/app/ChatTab.tsx`)

- Balão (`ChatTab.tsx:322-336`): texto só quando `m.text !== ''`; abaixo, um `AttachmentCard` por anexo, com `load = () => fetchChatAttachment(space.id, m.name, a.index, a.mimeType)`, `autoLoad = previewKind === 'image'`, `size = null`, `errorText = 'Não consegui abrir o anexo.'`, `driveUrl`, `unavailable = kind === 'unavailable'`.
- `Pending` (`ChatTab.tsx:210-214`) ganha `file: File | null`, `ref: ChatAttachmentRef | null`, `progress: number` (0 a 1). O balão pendente mostra o texto (se houver) e o nome do arquivo; com upload em andamento, "Enviando anexo… <n>%", com `n = Math.round(progress * 100)`.
- `deliver`: se `p.file` e `p.ref === null`, chama `uploadChatAttachment` com progresso e guarda o `ref` no pendente; depois `sendChatMessage(space.id, { text: p.text, clientId: p.clientId, attachment: p.ref })`. Falha em qualquer etapa: status `failed` e "Não enviada. Tentar de novo" como hoje; a nova tentativa reaproveita o `ref` já obtido. Falha com `ApiError` de código `attachment_expired`: `ref` volta a `null` e o status fica `failed` com o texto de sempre, então a nova tentativa sobe o arquivo de novo (§14.3). Falha com `ApiError` de código `blocked_file_type` ou `attachment_rejected`: o balão mostra "O Google recusou este arquivo." no lugar de "Não enviada. Tentar de novo", com o botão "Descartar" (`data-chat-discard`) que remove o pendente. Falha com `ApiError` de código `chat_transfer_busy`: status `failed`, e o balão mostra `CHAT_TRANSFER_BUSY_TEXT` no lugar de "Não enviada. Tentar de novo", clicável do mesmo jeito para tentar de novo.
- Compositor (`ChatTab.tsx:360-397`):
  - Botão `Paperclip` (`aria-label="Anexar arquivo"`, `data-chat-attach`) que abre um `<input type="file" className="sr-only" aria-label="Arquivo do anexo" data-chat-file>` (o mesmo padrão do input de `apps/web/src/components/app/SubmissionDialog.tsx:340-346`, que o helper `upload` do E2E já usa) de um arquivo.
  - Botão `Mic` (§8.3) com `data-chat-record`.
  - Arquivo escolhido ou gravado: `chatFileProblem` não nulo → `toast(problema)` e o arquivo é descartado; senão vira o chip `data-chat-attachment-chip` acima da área de texto, com nome, tamanho e botão `X` (`aria-label="Remover anexo"`). Só um arquivo; escolher outro substitui.
  - "Enviar" habilitado quando `draft.trim() !== '' || file !== null`, sem envio em andamento. `submit` cria o pendente com `file` e limpa texto e chip.
- Prévia na lista de conversas: nenhuma mudança no front (o texto vem pronto do servidor, §5.3).

### 8.6 Compositor de e-mail (`apps/web/src/routes/app/Composer.tsx`)

- Estado `files: { id: string; file: File }[]` (`id = crypto.randomUUID()`).
- Botão "Anexar" com `Paperclip` (`data-mail-composer-attach`) abrindo `<input type="file" multiple className="sr-only" aria-label="Arquivos do anexo" data-mail-composer-file>`; botão `Mic` (`data-mail-composer-record`) com a `RecorderBar` no lugar da linha de botões enquanto grava.
- Lista de chips `data-mail-composer-attachment` (nome, tamanho, `X` com `aria-label="Remover <nome>"`) e a linha `data-mail-composer-usage` com `mailAttachmentsUsage(total)`.
- `mailFilesProblem(files)` não nulo: mostra o texto em `data-mail-composer-files-error` (`role="alert"`) e desabilita "Enviar".
- `canSend` passa a aceitar `draft.body.trim() === ''` quando há pelo menos um arquivo. `dirty` também fica verdadeiro com arquivos.
- `send`: sem arquivos, `sendMail` como hoje; com arquivos, `sendMailWithAttachments` com progresso, e o botão mostra "Enviando… <n>%" (`n = Math.round(fração * 100)`). Falha com `blocked_file_type`, `attachment_rejected` ou `attachments_too_large`: o texto de erro passa a "O Gmail recusou um dos anexos. Remova-o e tente de novo."; qualquer outra falha (inclusive `file_too_large`, `too_many_attachments`, `invalid_body`, rede) mantém o texto atual.

### 8.7 Leitor de e-mail (`apps/web/src/routes/app/MailReader.tsx`)

- Imagens embutidas: com `d.html` e `referencedCids(d.html)` não vazio, para cada anexo com `contentId` citado, `previewKind === 'image'` e `size <= 5_242_880` (no máximo 20), carrega `fetchMailAttachment(d.id, i, mimeType)`, converte em data URL (`FileReader.readAsDataURL`) e monta o `srcdoc` com `replaceCids(d.html, mapa)`. Antes de terminar, o `srcdoc` sai sem a troca. Falha de uma imagem deixa aquela `cid:` como está.
- Lista de anexos: `visibleMailAttachments(d.attachments, d.html)`. Cada item restante, com o índice original `i`, vira um `AttachmentCard` com `load = () => fetchMailAttachment(d.id, i, a.mimeType)`, `autoLoad = autoLoadImage(kind, a.size)`, `size = a.size`, `errorText = 'Não consegui baixar o anexo. Tente de novo ou abra no Gmail.'` (o texto de hoje, `MailReader.tsx:44`) e `downloadProps = { 'data-mail-attachment-download': String(i) }`, dentro de um `li` que mantém `data-mail-attachment`. O botão "Baixar" mantém `aria-label="Baixar <nome>"`. A função `download` e o estado `downloading` (`MailReader.tsx:38-47`) saem, porque o "Baixar" passa a ser do `AttachmentCard`.
- O bloco `data-mail-attachments` só existe quando `visibleMailAttachments` devolve pelo menos um item.
- O texto "O arquivo é baixado sem ser aberto no app." (`MailReader.tsx:123`) vira "Imagens, áudios, vídeos e PDFs abrem aqui. Os outros arquivos são baixados."
- O `div` `data-mail-attachments` (`MailReader.tsx:100`) passa a `className="space-y-1.5"` sem `style`, porque cada `AttachmentCard` já tem o fundo `var(--surface-2)` (§8.8).

### 8.8 Estilo: classes reaproveitadas

Nenhum compositor tem chip hoje (`Composer.tsx` e `ChatTab.tsx` não têm nenhum), então os chips reaproveitam a linha de anexo que o `MailReader` já desenha. Nenhuma classe ou cor nova é criada; o executor copia as strings abaixo exatamente.

| Elemento | `className` | `style` | Origem |
|---|---|---|---|
| Raiz do `AttachmentCard`; lista de chips do Chat e do e-mail | `space-y-1.5 rounded-[12px] p-3` | `{ backgroundColor: 'var(--surface-2)' }` | `MailReader.tsx:100` |
| Linha de título do `AttachmentCard`; cada chip (`li`) | `flex items-center gap-2 text-[13px]` | `{ color: 'var(--text)' }` | `MailReader.tsx:103` |
| Ícone da linha | `h-3.5 w-3.5 shrink-0` | `{ color: 'var(--text-muted)' }` | `MailReader.tsx:104` |
| Nome do arquivo | `truncate font-medium` | nenhum | `MailReader.tsx:105` |
| Tamanho; textos de erro e de aviso do card | `text-[12px]` no texto de erro; nenhuma classe no tamanho | `{ color: 'var(--text-muted)' }` | `MailReader.tsx:106` e `:122` |
| Grupo de botões do `AttachmentCard` | `ml-auto flex shrink-0 gap-1.5` | nenhum | combina o `ml-auto shrink-0` de `MailReader.tsx:113` |
| Botões do `AttachmentCard` ("Ver", "Ouvir", "Assistir", "Baixar", "Tentar de novo"), link "Abrir no Drive" | `focus-ring inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[9px] px-2.5 text-[12px] font-semibold disabled:opacity-60` | `{ backgroundColor: 'var(--surface)', color: 'var(--text)' }` | `MailReader.tsx:113-114`, sem o `ml-auto` |
| Botão `X` de cada chip | `focus-ring ml-auto inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[9px] px-2.5 text-[12px] font-semibold disabled:opacity-60` | `{ backgroundColor: 'var(--surface)', color: 'var(--text)' }` | `MailReader.tsx:113-114` |
| Raiz do `RecorderBar` | `flex min-w-0 flex-1 items-center gap-2 rounded-[12px] px-3 py-2 text-[13px] lg:rounded-[10px]` | `{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }` | forma e cor da área de texto, `ChatTab.tsx:384-385` |
| "Cancelar" do `RecorderBar` | `INBOX_BTN` | `{ backgroundColor: 'var(--surface)', color: 'var(--text)' }` | `InboxPage.tsx:10`, cor de `MailReader.tsx:114` |
| "Parar" do `RecorderBar` | `INBOX_BTN_PRIMARY` | `{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }` | `Composer.tsx:154-155` |
| `Paperclip` e `Mic` do Chat | `` `${INBOX_BTN} h-10 shrink-0 rounded-[12px] lg:rounded-[10px]` `` | `{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }` | forma de `ChatTab.tsx:391`, cor de `ChatTab.tsx:311` |
| "Anexar" e `Mic` do e-mail, na linha de botões antes de "Descartar" | `INBOX_BTN` | `FIELD_STYLE` | `Composer.tsx:146` |
| Linha de uso e texto de erro dos arquivos no e-mail | `text-[12px]` | `{ color: 'var(--text-muted)' }` na linha de uso; o erro usa a classe e o `style` do aviso de `Composer.tsx:141` | `MailReader.tsx:122`, `Composer.tsx:141` |

## 9. Mock da Unipampa

### 9.1 Chat

- `MockChatMessage.attachment` (`chat-data.ts:25`) passa a `{ name: string; contentName: string; contentType?: string; source?: 'UPLOADED_CONTENT' | 'DRIVE_FILE'; attachmentDataRef?: { resourceName: string }; driveDataRef?: { driveFileId: string } }[]`.
- Mensagem `g4` (`chat-data.ts:78`) com três anexos, nesta ordem:
  1. `rascunho.pdf`, `application/pdf`, `UPLOADED_CONTENT`, `resourceName: 'mock-media-g4-pdf'`;
  2. `foto.png`, `image/png`, `UPLOADED_CONTENT`, `resourceName: 'mock-media-g4-png'`;
  3. `planilha.xlsx`, `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, `DRIVE_FILE`, `driveFileId: 'mock-drive-1'`.
- Bytes fixos em `MOCK_CHAT_MEDIA` (export novo de `chat-data.ts`): `mock-media-g4-pdf` = os mesmos bytes de `anexo-docs-3`; `mock-media-g4-png` = um PNG 1×1 válido de 68 bytes, constante `MOCK_PIXEL_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNgAAIAAAUAAen63NgAAAAASUVORK5CYII='` exportada de `chat-data.ts` e decodificada com `Buffer.from(..., 'base64')`.
- `POST /google/chat/upload/v1/spaces/:space/:action` (rota genérica, para o POST e o PUT ficarem no mesmo handler; responde 404 quando `action !== 'attachments:upload'` ou `uploadType !== 'resumable'`. No Hono 4 só o segmento que começa com `:` é parâmetro, `hono` 4.13.22 `dist/utils/url.js:37`, então `attachments:upload` também funcionaria como texto literal; a escolha por `:action` não depende disso): exige JSON com `filename` string não vazia e o cabeçalho `x-upload-content-length` inteiro; guarda a sessão `{ space, filename, contentType: x-upload-content-type, total, received: Uint8Array[] }` em `state.google.chatUploadSessions: Map<string, { space: string; filename: string; contentType: string; total: number; received: Uint8Array[]; sub: string }>` (campo novo de `MockGoogleState`), com a chave `up-<n>` e responde 200 com `location: <origem>/google/chat/upload/v1/spaces/<space>/attachments:upload?uploadType=resumable&upload_id=up-<n>`. Conta `counters.chatUploadStarts`.
- `PUT` na mesma rota com `upload_id`: valida `content-range: bytes a-b/total` contíguo ao que já chegou e igual ao `total` da sessão (fora disso, 400); acumula; antes do fim responde 308 com `range: bytes=0-<recebido-1>`; no fim responde 200 `{ attachmentDataRef: { resourceName: 'mock-upload-<n>', attachmentUploadToken: 'mock-token-<n>' } }` e grava os bytes em `MOCK_CHAT_MEDIA`-equivalente do estado (`state.google.chatUploads: Map<string, { filename: string; contentType: string; bytes: Uint8Array; sub: string; uploadToken: string }>`, chave = `resourceName`). Conta `counters.chatUploadChunks` por PUT.
- Cenário novo `google-chat-upload-reject`, de uma vez só: liga `state.google.chatUploadRejectOnce`; o próximo início de upload responde 400 `{ error: { code: 400, status: 'INVALID_ARGUMENT' } }` e desliga o flag.
- `GET /google/chat/v1/media/*` com `alt=media`: busca o `resourceName` (resto do caminho, decodificado) em `MOCK_CHAT_MEDIA` e em `state.google.chatUploads`; ausente: 404. Sem `range`: 200 com tudo. Com `range: bytes=a-b`: 206 com `content-range: bytes a-<min(b,total-1)>/total`. `content-type` do arquivo. Conta `counters.chatMediaCalls`.
- `messages.create` (`server.ts:572-593`): aceita corpo sem `text` quando há `attachment` com um item cujo `attachmentDataRef.attachmentUploadToken` ou `resourceName` existe em `state.google.chatUploads` (senão 400). A mensagem criada leva `attachment: [{ name: '<msg>/attachments/a1', contentName: filename, contentType, source: 'UPLOADED_CONTENT', attachmentDataRef: { resourceName } }]`. Texto vazio sem anexo continua 400.
- Contas separadas no mock (para os testes de §14.6): `MockGoogleState` (`packages/mock-unipampa/src/scenarios.ts:169-220`) ganha `accessTokenSubs: Map<string, string>` (access token para `sub`), criado vazio em `createGoogleState` (`scenarios.ts:222`). As duas emissões de access token de `/google/oauth/token` gravam nele: a troca de código com `account.sub` (junto de `server.ts:418`) e o refresh com `entry.sub` (junto de `server.ts:433`). O cenário `google-revoked` (`scenarios.ts:345-350`) limpa também `accessTokenSubs`. Função local `subOf(c)` no `server.ts` = `state.google.accessTokenSubs.get(<token do Bearer>) ?? ''`.
- A sessão de upload guarda `sub: subOf(c)` do POST de início. O `PUT` com `subOf(c)` diferente do da sessão responde 404 `{ error: { code: 404, status: 'NOT_FOUND' } }` sem acumular nada. `state.google.chatUploads` guarda também o `sub` de quem terminou o upload, e `messages.create` com um ref cujo upload tem `sub` diferente de `subOf(c)` responde 400 como ref desconhecido. O `GET` de mídia não confere `sub` (no Google real, qualquer membro do espaço baixa).
- Toda estrutura e contador novo deste mock fica em `createGoogleState` e em `counters` de `createState` (`scenarios.ts:222` e `scenarios.ts:277`); o `__reset` (`server.ts:94-95`) já recria o estado inteiro com `resetState` (`scenarios.ts:301-303`), então não muda.
- Edição localizada: o executor só acrescenta rotas novas, campos novos e as linhas de `accessTokenSubs`; não reordena nem reformata rotas existentes do `server.ts` e do `scenarios.ts` (a change `add-multi-course-curricula` mexe nos mesmos arquivos, nas rotas do GURI e em `guriSessions`).

### 9.2 Gmail

- `POST /google/gmail/upload/v1/users/me/messages/send` com `uploadType=multipart`: lê o corpo `multipart/related` (boundary do cabeçalho), parte 1 JSON e parte 2 `message/rfc822`; guarda em `state.google.sent` `{ raw: <rfc822 em base64url>, threadId: metadata.threadId ?? null, id, sub: subOf(c) }` (a rota JSON de `server.ts:595-605` também passa a gravar `sub: subOf(c)`, e o tipo de `sent` em `scenarios.ts:211` ganha `sub: string`); responde `{ id: 'sent-<n>', threadId }`. Conta `gmailSendCalls`. Cenário novo `google-gmail-send-reject`, de uma vez só: liga `state.google.gmailSendRejectOnce`; o próximo envio, por qualquer das duas rotas, responde 400 `{ error: { code: 400, status: 'FAILED_PRECONDITION', message: 'Message rejected' } }` e desliga o flag.
- Cenário novo `google-mail-inline-image`: liga `state.google.mailInlineImage`; com ele, o `format=full` da mensagem `n: 2` devolve `multipart/related` com `htmlPart('<p>O período de ajuste de matrícula vai até sexta.</p><img src="cid:logo-mock" alt="logo">')` e uma parte `image/png` sem `filename`, com cabeçalho `Content-ID: <logo-mock>` e `body.data` = o PNG 1×1 de §9.1 em base64url. A lista e o `format=metadata` não mudam.
- `parseSentRaw` (`gmail-data.ts:238-250`) devolve também `attachments: { filename: string; contentType: string; size: number; sha256: string }[]`. Com `Content-Type: multipart/mixed`, separa as partes pelo boundary, usa a primeira `text/plain` como `body` e cada parte com `Content-Disposition: attachment` como anexo (nome de `filename*=UTF-8''` quando houver, senão de `filename="..."`; bytes do base64). Sem multipart, `attachments: []` e o resto igual.

## 10. Segurança

- Conteúdo de terceiros nunca é exibido com o tipo dele pelo servidor: as duas rotas de download respondem `application/octet-stream`, `attachment`, `nosniff`, `no-store`. O front cria o `Blob` com o tipo dos metadados e só monta `img`, `audio`, `video` e `iframe` de PDF a partir de `blob:`. SVG nunca é pré-visualizado.
- O `resourceName` e o token de upload ficam entre o servidor e o navegador do próprio aluno; o `resourceName` não é exposto na leitura (só índice).
- `x-file-name` e nomes de arquivo passam por `cleanFilename` antes de ir para cabeçalho, Google ou MIME. Cabeçalhos MIME saem de `filenameParams`, que remove CR/LF.
- As rotas novas seguem o middleware atual: `X-Faculdoug: 1` e `Origin` permitido nos POST (`apps/server/src/security.ts:28-43`). A exceção de `X-Faculdoug` da M vale só para `GET /api/google/callback` (`security.ts:37-38`) e não alcança nenhuma rota desta change.
- Nada de arquivo em disco: nenhuma rota grava em `dataDir`; os testes das tasks 3.2 (Chat) e 3.3 (Gmail) listam a árvore inteira de `dataDir` (recursiva, inclusive `users/<id>/` e `vault/`, `apps/server/src/students.ts:160`, `server-context.ts:84`) antes e depois e conferem que nenhum caminho novo apareceu.
- Isolamento entre alunos: §14.
- Microfone: só com o clique do aluno; trilhas sempre paradas ao fim.

## 11. Testes

Comando de teste focado: `pnpm exec vitest run <arquivos>` na raiz. Os testes abaixo são obrigatórios; os nomes são descritivos (o executor escreve o `it(...)` com esse sentido).

### 11.1 Core

- `google/attachments.test.ts` (novo): `blockedExtension` e `isBlockedFilename` com esta tabela (Chat / Gmail): `a.exe` → `exe` / `exe`; `A.EXE` → `exe` / `exe`; `a.EXE.gz` → `exe` / `exe`; `a.exe.bz2` → `exe` / `exe`; `a.iso` → `null` / `iso`; `a.zip` → `null` / `null`; `relatorio.final.pdf` → `null` / `null`; `semponto` → `null` / `null`; `.exe` → `exe` / `exe`; `a.exe.` → `null` / `null`; `a.gz` → `null` / `null`; `cleanFilename` (controle, barras, vazio, 300 caracteres); `cleanMimeType` (exemplos de §2).
- `http/fetch-client.test.ts`: PUT com `Uint8Array` (§3).
- `google/client.test.ts`: `startResumableUpload` devolve `location` e falha sem ele; `uploadChunk` com 308 e 200; `getRange` com 206 e `content-range`, com 200 e com `content-range` sem total; `postMultipartRelated` envia o corpo exato de §4.2; 401 e 429 em `uploadChunk` seguem a regra de `send`.
- `google/chat.test.ts`: `g4` tem `text === ''` e os três anexos guardados (pdf e png `uploaded`, xlsx `drive`); `chatPreviewText` (texto, um anexo, três anexos, vazio); a notificação de uma mensagem só com anexo diz "Anexo: <nome>"; `uploadChatAttachment` contra o mock com 20 MiB + 5 bytes chega em 3 blocos (`chatUploadChunks === 3`) e o mock guarda os bytes exatos; comprimento menor e maior que o declarado lança `AttachmentLengthMismatch`; `createChatMessage` com as três linhas da tabela de §5.5; `openChatMedia` de 20 MiB + 5 bytes entrega os bytes exatos em 3 faixas e de `foto.png` em 1.
- `google/mime.test.ts`: `buildRawMessage` sem anexo igual ao de hoje (os testes existentes continuam); anexo com nome `a"b;c\r\nX-Evil: 1.pdf` gera `name="a_b;c__X-Evil: 1.pdf"` sem CR/LF e com exatamente duas aspas por parâmetro; com dois anexos (um com nome acentuado) produz o multipart de §6.2, conferido por `parseSentRaw` do mock e por boundary/cabeçalhos; corpo vazio com anexo; `parseMessageBody` e `attachmentParts` com uma imagem `cid:` sem nome: aparece com `imagem-2.png` e `contentId`, na mesma posição nas duas funções.
- `google/gmail.test.ts`: `fetchAttachmentBytes` recusa acima de `GMAIL_MAX_DOWNLOAD_BYTES` (25 MiB); `sendMailWithAttachments` contra o mock grava `threadId` e o raw.
- `google/oauth.test.ts`, `describe('base64UrlDecode em fatias')`. O arquivo de teste define `naive(s)` com o corpo de hoje (`const b64 = s.replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), (ch) => ch.charCodeAt(0));`) e compara com ele:
  - Comprimentos 0 a 64: para cada `n`, a string `n` caracteres de `'AZaz09-_'.repeat(9)` (os `n` primeiros). Com `n % 4 !== 1`, `base64UrlDecode(t)` e `naive(t)` têm o mesmo `length` e os mesmos bytes (`Array.from` dos dois com `toEqual`). Com `n % 4 === 1`, os dois lançam, e os dois erros têm `name === 'InvalidCharacterError'`.
  - Os três restos de preenchimento: `Buffer.from(bytes).toString('base64')` (com `=`, trocando `+` por `-` e `/` por `_`) e `.toString('base64url')` (sem `=`) de `bytes` com 30, 31 e 32 bytes (`bytes[i] = (i * 37) % 256`), que dão resto 0, 2 e 3: `base64UrlDecode` devolve exatamente `bytes`, igual a `naive`.
  - Fronteira de fatia: `bytes` com `3_145_728 + k` bytes para `k` = 1 e 2, codificados em `base64url` (`4_194_304 + 2` e `4_194_304 + 3` caracteres), voltam iguais aos `bytes` (laço que conta divergências, esperado 0). A string de `4_194_304 + 1` caracteres (a de `k = 2` sem os dois últimos caracteres) lança `InvalidCharacterError`, como `naive`.
  - 30 MiB: `bytes = new Uint8Array(31_457_280)` com `bytes[i] = i % 251`, codificado com `Buffer.from(bytes).toString('base64url')`. `base64UrlDecode` devolve `length === 31_457_280` e zero divergências contra `i % 251`, contadas num laço (sem `toEqual` no array inteiro).
  - Os testes existentes de `base64UrlDecode` continuam sem alteração.
- `db/migrations.test.ts`: versão final 12 e coluna `attachments_json` com padrão `'[]'`.

### 11.2 Servidor

- `apps/server/src/routes/chat-routes.test.ts`: upload 201 e o ref volta; 409, 404, 411, 400 (zero, sem nome, nome inválido), 413 (só pelo `content-length`, sem mandar 200 MB: o teste monta um `Request` com `content-length: 209715201` e corpo pequeno e espera 413 antes de ler o corpo), 422 `blocked_file_type` para `virus.exe`, 422 `attachment_rejected` com o cenário `google-chat-upload-reject`, 403 sem `Origin`; o arquivo `routes/chat.ts` não contém `arrayBuffer(`, `.blob(`, `parseBody(`, `formData(` nem `bodyLimit` (leitura do arquivo no teste); envio com `attachment` e texto vazio cria a mensagem no mock com o anexo; envio vazio sem anexo 400; corpo antigo `{ text, clientId }` continua 201; download de `g4` índice 0 devolve os bytes, `application/octet-stream`, `content-disposition` com `rascunho.pdf`, `nosniff`, `no-store`, `content-length`; índice 2 (Drive) 404; índice 9 404; `GET /api/chat/spaces` mostra "Anexo: rascunho.pdf e mais 2" na prévia do grupo quando `g4` é a última mensagem; nada novo em `dataDir` depois de upload e download; o log capturado (`captureLogger`) depois de upload e download não contém o nome do arquivo.
- `apps/server/src/routes/chat-routes.test.ts` também: corpo de 5 bytes com `content-length: 10` e corpo de 15 bytes com `content-length: 10`, os dois montados como `new Request(url, { method: 'POST', headers, body: <ReadableStream>, duplex: 'half' })` e passados a `app.fetch`, respondem 400 `invalid_body` e o mock não tem upload concluído.
- `apps/server/src/routes/mail-send.test.ts`: multipart com dois arquivos envia pelo upload do mock, `parseSentRaw` mostra os dois anexos com `sha256` certo; resposta com anexo (`replyToId` da mensagem 1 do mock) grava `threadId` e `parseSentRaw` mostra `In-Reply-To` e `References` iguais aos da resposta sem anexo; corpo vazio com anexo 201; corpo vazio sem anexo 400; 21 arquivos 400 `too_many_attachments`; soma de 25 MiB + 1 byte 413 `attachments_too_large`; `programa.exe` 422; cenário `google-gmail-send-reject` 422 `attachment_rejected` e o mesmo `clientId` pode tentar de novo; JSON sem anexo continua igual (os testes existentes continuam); o log não contém nome de arquivo.
- `apps/server/src/routes/mail-routes.test.ts`: o teste sobrescreve `MOCK_ATTACHMENTS['anexo-docs-3']` com `new Uint8Array(26_214_400)` e depois com `new Uint8Array(26_214_401)`, restaurando o valor original num `finally`. O download de 25 MiB responde 200 com `content-length: 26214400`; o de 25 MiB + 1 byte responde 502 `google_unreachable`.
- `apps/server/src/app.test.ts`, no teste "escuta só em 127.0.0.1 e responde health pelo socket real" (`app.test.ts:398-411`), que já sobe `startServer`: `expect(running.requestTimeoutMs).toBe(3_600_000)`. No mesmo arquivo, o teste de `accessLog` de §14.5.

### 11.3 Web (unit)

- `apps/web/src/lib/attachments.test.ts` (novo): `previewKind` (png, svg, audio/ogg, video/mp4, pdf, zip), `autoLoadImage`, `mailAttachmentsUsage`, os cinco textos de §8.2, `referencedCids`, `replaceCids`, `visibleMailAttachments` (com e sem HTML, índice original preservado).
- `apps/web/src/lib/recorder.test.ts` (novo): `pickRecorderMime` com cada suporte e nenhum, `recordingExtension`, `recordingFileName` com data fixa, `formatDuration`; `RecorderSession` com o fake de §8.3 e `vi.useFakeTimers()`: `getUserMedia` rejeitado devolve `'denied'` sem criar gravador; `createRecorder` lançando devolve `'denied'` e para as trilhas; avançar 300 s chama `onTick(300)` e depois `onAutoStop` com um `File` cujo nome segue `recordingFileName` com o `now()` injetado; `stop` antes do primeiro tick devolve `null`; `cancel` chama `stop()` em todas as trilhas do stream falso.
- `apps/web/src/lib/attachments.test.ts` inclui `serialLane`: três chamadas feitas juntas, cada uma resolvendo depois de um `await` controlado pelo teste, começam na ordem 1, 2, 3 e a segunda só começa depois que a primeira terminou; uma chamada que rejeita entrega a rejeição a quem chamou e a seguinte começa e resolve.
- `apps/web/src/lib/attachments.test.ts` inclui `chatFileProblem` com 0 byte ("Arquivo vazio.") e `normalizeCid` (`<Logo@X>`, `logo%40x`, `%E0%A4%A` que não decodifica).

### 11.4 E2E (`apps/web/e2e`)

Arquivos de teste em `apps/web/e2e/fixtures/` (novos, versionados): `nota.txt` (texto fictício curto) e `pixel.png` (o mesmo PNG 1×1 do mock, criado com `node -e "require('fs').writeFileSync('apps/web/e2e/fixtures/pixel.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNgAAIAAAUAAen63NgAAAAASUVORK5CYII=', 'base64'))"` na raiz do repositório; o arquivo tem 68 bytes).

- `chat.spec.ts`: a asserção `toContain('[anexo]')` (`chat.spec.ts:105`) vira: o grupo mostra `rascunho.pdf` com "Baixar", a imagem `foto.png` carregada (`[data-attachment-kind="image"] img`) e "Abrir no Drive" com o link `https://drive.google.com/file/d/mock-drive-1/view`. Teste novo: anexar `nota.txt` pelo `[data-chat-file]` (helper `upload`), ver o chip, enviar sem texto, ver a mensagem com o anexo e `chatUploadChunks === 1` no `__state`. Teste novo: "Ouvir"/"Ver" não se aplica ao txt (só "Baixar").
- `mail.spec.ts`: o texto da linha 193 muda para o novo (§8.7); o resto do teste de download continua. Teste novo: na mensagem 3, "Ver" de `documentos.pdf` mostra `[data-attachment-preview] iframe` com `src` começando por `blob:`. Teste novo com o cenário `google-mail-inline-image` (§9.2): a mensagem 2 abre com o corpo em HTML, o `srcdoc` do iframe contém `data:image/png;base64,` no lugar de `cid:logo-mock`, e a lista de anexos não aparece.
- `mail-send.spec.ts`: teste novo: escrever e-mail, anexar `nota.txt` e `pixel.png`, ver os chips e a linha de uso, enviar; `gmailSent[0].attachments` tem os dois nomes. Teste novo com o cenário `google-gmail-send-reject`: enviar com `nota.txt` mostra "O Gmail recusou um dos anexos. Remova-o e tente de novo."; como o cenário vale uma vez, clicar "Enviar" de novo envia (`gmailSent` com 1 item).
- `chat.spec.ts` também: com o cenário `google-chat-upload-reject`, enviar `nota.txt` mostra "O Google recusou este arquivo." e `[data-chat-discard]` remove o balão pendente.

O gravador não tem E2E (o Chrome do agent-browser não tem microfone); é verificado à mão na task 9.3.

## 12. Documentação

- `docs/arquitetura.md` §5.6 (`docs/arquitetura.md:234-246`): a linha do Gmail (`:244`) passa a dizer que anexos recebidos são servidos como `application/octet-stream` com `nosniff` e `no-store` até 25 MB, que imagens `cid:` viram `data:` no front e que o envio com anexos usa o upload `multipart` até 25 MB somados (o teto de download continua 25 MB); a linha do Chat (`:245`) ganha: um anexo por mensagem até 200 MB, upload retomável em blocos de 8 MiB, download por faixas de 8 MiB, metadados em `chat_messages.attachments_json`, Drive como link, nada gravado em disco. Na tabela de §5.2, a célula de rotas da linha `mail.ts` (`:187`) ganha "envio com anexos (multipart)" e a da linha `chat.ts` (`:188`) ganha "upload e download de anexo"; uma frase nova, inserida imediatamente depois da linha `:189` (última linha da tabela) com uma linha em branco antes dela, cita o `requestTimeout` de 1 hora, as vagas `chatTransferSlots` (4) e `gmailAttachmentSlots` (1), o limite de uma transferência do Chat por aluno e a guarda de 60 s sem byte no corpo dos uploads. Edição localizada: só essas células, as duas linhas de §5.6 e a frase; nada mais do arquivo muda (a change `add-multi-course-curricula` acrescenta um parágrafo depois de `:339`).
- `docs/design-system.md` §7.2 (`docs/design-system.md:239-254`): acrescentar, como as duas últimas linhas da tabela (depois de `:252`), `AttachmentCard` e `RecorderBar` com uma linha cada, descrevendo o que fazem.
- `docs/guia-de-configuracao.md`: nenhuma mudança (sem escopo novo, sem variável nova).

## 13. Riscos e o que a verificação real prova

| Risco | Tratamento |
|---|---|
| A referência de `messages.create` diz que, com autenticação de usuário, a mensagem só pode ter texto; o guia de upload mostra texto e anexo juntos | A task 9.2 envia de verdade; se o Google recusar, o app mostra "O Google recusou este arquivo." e o operador decide o próximo passo fora desta change |
| `tailscale serve` pode limitar o corpo ou o tempo de requisição | A task 9.2 envia um arquivo de 150 MB pela VPS |
| O Google pode ignorar `Range` em arquivo grande e devolver 200 inteiro | `openChatMedia` aceita, ao custo de memória; a task 9.2 baixa o arquivo de 150 MB e o operador observa a memória do serviço |
| Mensagens antigas do Chat continuam com `[anexo]` | Aceito (Non-Goal) |
| O protocolo retomável (`uploadType=resumable` com PUT por `content-range`) do `media.upload` do Chat está no discovery da API (`mediaUpload.protocols` tem `simple`, em `/upload/v1/{+parent}/attachments:upload`, e `resumable`, em `/resumable/upload/v1/{+parent}/attachments:upload`; consultado em 2026-12-11), mas não tem guia próprio do Chat. O app usa o caminho `/upload/v1/...` com `uploadType=resumable` (§5.4), não o caminho `/resumable/upload/v1/...` do discovery | A task 9.2 envia arquivos reais; recusa ou erro do Google: parar e reportar, sem mudar código |
| Imagens do Chat carregam sozinhas sem saber o tamanho (a API não informa) | O servidor segue em faixas; no navegador o custo é aceito |
| Vários alunos transferindo ao mesmo tempo dividem os 700 MB | Vagas globais de §14.2: no máximo 4 transferências do Chat e 1 operação pesada do Gmail ao mesmo tempo, e no máximo 1 transferência do Chat por aluno. Cada transferência do Chat segura até 3 blocos de 8 MiB (o bloco em montagem ou recebido, a cópia em trânsito no `fetch` e a faixa seguinte já pedida pelo stream de `openChatMedia`), cerca de 25 MB; as 4 juntas, cerca de 100 MB fora do heap do V8 |
| Pico de memória de um download do Gmail de 25 MiB (26.214.400 bytes; em base64url, 34.952.534 caracteres, cerca de 35 MB). Durante o decode em fatias (§6.1), ficam vivos a string `data` do `JSON.parse` (`client.ts:157`, cerca de 35 MB de heap), uma fatia em três strings (o pedaço, as duas trocas de caractere, cerca de 4 MB cada, 12 MB) mais a string binária da fatia (cerca de 3 MB): cerca de 50 MB de heap. Fora do heap, o `Uint8Array` de saída (26 MB). Antes do decode, durante o `JSON.parse`, o texto da resposta (`res.text()`, cerca de 35 MB) e `data` coexistem, cerca de 70 MB de heap, com a resposta em bytes (`fetch-client.ts:61`, cerca de 35 MB) fora dele. Esse é o maior instante de heap do download, e esta change não o altera. O corpo de hoje do decode (`Uint8Array.from` sobre a string inteira) somaria cerca de 340 MB de heap | Uma operação do Gmail por vez no servidor (`gmailAttachmentSlots`). A task 9.2 mede o pico como confirmação. Pico acima de 500 MB em qualquer medição: o executor para, registra no PR e não muda código; o operador decide o próximo passo |
| Pico de memória de um envio do Gmail com 25 MiB de anexos. Alocado no total: corpo multipart lido pelo `parseBody` (cerca de 26 MB em pedaços e 26 MB juntos), os `File` (26 MB), `file.arrayBuffer()` (26 MB), a string binária de `bytesToBase64` (26 MB), o base64 (35 MB), as linhas de 76 (36 MB), o `raw` (36 MB), `TextEncoder.encode(raw)` (36 MB) e o corpo `multipart/related` (36 MB): cerca de 310 MB. Vivos no pior instante (montando o corpo `multipart/related`): os `File` e o `arrayBuffer` (52 MB fora do heap), o `raw` e a string de linhas que ele ainda referencia (cerca de 72 MB de heap), o `encode` e o corpo (72 MB fora do heap), cerca de 200 MB | Uma operação do Gmail por vez no servidor (`gmailAttachmentSlots`). A task 9.2 mede o pico com a mesma regra de parada de 500 MB |
| O limite de heap do V8 no processo não foi medido. O serviço não passa `--max-old-space-size` (`deploy/vps/faculdoug.service:11`) e roda sob `MemoryMax=700M` (`:23`). O Node costuma dimensionar o heap pela memória que o cgroup permite, e com a regra de um quarto dessa memória o limite ficaria perto de 175 MB (com 1 GB da VM, `docs/guia-de-configuracao.md:131`, seria perto de 256 MB). Com o decode em fatias, o download de 25 MiB segura no máximo cerca de 70 MB de heap (no `JSON.parse`) e cerca de 50 MB no decode, e o envio cerca de 72 MB, com folga abaixo de 175 MB | Não bloqueia: a folga vem do desenho, não da medição. A task 9.2 baixa um anexo recebido de cerca de 24 MB e confere o journal só como confirmação, com a mesma regra de parada: queda do serviço com `JavaScript heap out of memory` ou pico acima de 500 MB, parar e reportar no PR, sem mudar código |
| Com uma transferência do Chat por aluno e a fila única por aba (§8.1), um upload grande atrasa o carregamento das imagens da conversa até terminar, e um upload do aluno espera na fila atrás das imagens que ainda carregam (cada imagem do Chat carrega sozinha, sem tamanho conhecido) | Aceito: é o preço de um aluno não ocupar sozinho as 4 vagas globais. As transferências seguem na ordem em que pediram |
| Um download do Chat com o navegador conectado e parado (aba suspensa, rede móvel trocando) segura o contador do aluno até o stream terminar ou o prazo de 1 h de §14.4 vencer; nessa janela, as transferências do Chat do próprio aluno recebem 429 com `CHAT_TRANSFER_BUSY_TEXT` | Aceito: os outros alunos não são afetados, e o prazo de 1 h solta o contador e a vaga |

## 14. Multiusuário (fase M, change `add-multi-user-sessions`, em produção desde a release #67)

Esta seção vale para toda rota, função e teste desta change e prevalece sobre qualquer trecho anterior que pareça presumir um aluno só.

### 14.1 Quem é o aluno de cada requisição

- Toda rota nova desta change é registrada dentro de `chatRoutes(ctx)` (`apps/server/src/routes/chat.ts:26`) ou de `mailRoutes(ctx)` (`apps/server/src/routes/mail.ts:69`). Nenhuma rota nova é registrada no app raiz (`apps/server/src/app.ts:15-36`) nem em outro arquivo.
- Essas duas funções são montadas por `createStudentApp(ctx)` (`apps/server/src/student-app.ts:34-35`), um app Hono por aluno. O app raiz chega a ele por `studentDispatch` (`apps/server/src/dispatch.ts:36-52`): sem cookie `faculdoug_session` válido, responde `401 {"error":"not_authenticated"}`; com termos desatualizados, `403 {"error":"terms_required"}`; senão repassa `c.req.raw` inteiro (`dispatch.ts:48`), com o corpo ainda não lido, ao app daquele aluno. Por isso o upload em fluxo de §7.3 funciona atrás do despacho sem mudança nele.
- Dentro das rotas, o aluno é sempre o `ctx` recebido por `chatRoutes`/`mailRoutes`. As rotas novas não leem cookie, não acessam `server.registry` e não recebem `userId` de parâmetro, cabeçalho ou corpo.
- Base: só `ctx.db` (a base `users/<id>/faculdoug.db` daquele aluno, `apps/server/src/context.ts:198`). A mensagem do Chat de §7.5 e a do Gmail de §7.7 são procuradas só nela. Mensagem que não está na base do aluno responde 404, mesmo que exista na base de outro aluno.
- Token Google: só `ctx.google.apiClient()` (`apps/server/src/google/account.ts:127-131`), que monta o `GoogleClient` a partir do token do cofre daquele aluno (`users/<id>/vault/google-token.enc`). Nenhuma função desta change guarda um `GoogleClient` fora do `ctx`, em variável de módulo ou em mapa compartilhado.
- Estado em memória das rotas (o `sends` de `mail.ts:74` e o `issuedRefs` de §14.3) é criado dentro de `chatRoutes`/`mailRoutes`, portanto existe um por aluno e some quando o contexto do aluno é fechado (`Students.closeLocked`, design §6.4 da M).

### 14.2 Vagas de transferência

A M limita só a sincronização: `unipampaSlots` e `googleSlots`, dois semáforos FIFO de 2 vagas (`apps/server/src/server-context.ts:97-98`), usados por `performSync` (`context.ts:131`) e por `GoogleAccount.sync` (`account.ts:143`). As rotas interativas de hoje (ler e-mail, enviar mensagem) não tomam vaga.

Decisões:

- As rotas desta change **não** tomam `ctx.slots.google` nem `ctx.slots.unipampa`. Um upload de 1 hora não pode segurar a sincronização de todos os alunos.
- Como agora vários alunos dividem os 700 MB do serviço (`deploy/vps/faculdoug.service:23`), entram duas vagas novas, globais, com o mesmo `createSemaphore` (`apps/server/src/semaphore.ts:8`):
  - `chatTransferSlots = createSemaphore(4)`: cada upload (§7.3) e cada download (§7.5) do Chat segura uma vaga do começo ao fim da transferência. Memória por transferência: um bloco de 8 MiB mais a cópia em trânsito.
  - `gmailAttachmentSlots = createSemaphore(1)`: o envio de e-mail multipart (§7.6) e o download de anexo do Gmail (§7.7) seguram a vaga. Cada um pode chegar a cerca de 200 MB vivos, entre heap e fora dele (§13), então só um roda por vez no servidor inteiro.
- Onde ficam:
  - `ServerContext` (`server-context.ts:37-38`) ganha `chatTransferSlots: Semaphore` e `gmailAttachmentSlots: Semaphore`, criados logo depois de `googleSlots` (`server-context.ts:98`).
  - `AppContext.slots` (`context.ts:51`) passa a `{ unipampa: Semaphore; google: Semaphore; chatTransfer: Semaphore; gmailAttachment: Semaphore }`, e `openStudentContext` (`context.ts:196`) preenche os dois novos com `server.chatTransferSlots` e `server.gmailAttachmentSlots`.
- Uma transferência do Chat por aluno: `chatRoutes` guarda, junto do `issuedRefs` (§14.3), o contador `let chatTransfersInFlight = 0` e a função local que as duas rotas de transferência do Chat (§7.3 e §7.5) usam no lugar de `ctx.slots.chatTransfer.acquire`:

```ts
/** Vez do aluno e vaga global. 'busy': este aluno já tem uma transferência do Chat em andamento ou na fila; null: o navegador desistiu na fila. */
const enterChatTransfer = async (signal: AbortSignal): Promise<(() => void) | 'busy' | null> => {
  if (chatTransfersInFlight >= 1) return 'busy';
  chatTransfersInFlight += 1;
  const slot = await ctx.slots.chatTransfer.acquire(signal);
  if (slot === null) {
    chatTransfersInFlight -= 1;
    return null;
  }
  let done = false;
  return () => {
    if (done) return;
    done = true;
    chatTransfersInFlight -= 1;
    slot();
  };
};
```

  A segunda transferência do mesmo aluno recebe `429 {"error":"chat_transfer_busy"}` sem entrar na fila global. O contador conta também a espera na fila, então um aluno nunca ocupa mais de uma das 4 vagas nem mais de um lugar na fila. O e-mail não ganha contador próprio: `gmailAttachmentSlots` já tem uma vaga só.
- Espera: `acquire(c.req.raw.signal)`. A espera é na fila FIFO, sem prazo próprio; o `requestTimeout` de 1 h (§7.1) é o teto da espera, porque o corpo da requisição ainda não foi lido. `acquire` devolvendo `null` (o navegador desistiu na fila) responde exatamente `return new Response(null, { status: 499 })`, sem chamar o Google. Não usar `c.body(null, 499)`: o tipo `StatusCode` do Hono 4.13 não aceita 499 e o typecheck falha.
- Liberação: num `finally` que envolve todo o trabalho com o Google nos uploads e no envio de e-mail; nos dois downloads (Chat §7.5 e Gmail §7.7), a vaga é liberada quando o stream da resposta termina, falha, é cancelado ou estoura o prazo de 1 h de `releaseWhenSettled` (§14.4). Nos uploads, um corpo parado não segura a vaga por mais de 60 s sem byte: a guarda de §14.4 falha a leitura, a rota responde 400 `invalid_body` e o `finally` libera.
- Ordem dentro de cada rota: todas as validações que não leem o corpo vêm antes do `acquire`; o `acquire` vem antes de ler o corpo e antes de qualquer chamada ao Google.

### 14.3 Referência de upload presa ao aluno

- A URL da sessão retomável do Google (`location` de §4.2) só existe dentro da execução de `uploadChatAttachment`, numa variável local. Ela nunca vai para a resposta, para o log, para a base nem para outro aluno. Não existe rota que continue um upload interrompido (Non-Goal "Retomar upload interrompido"): um upload cortado é abandonado e expira no Google.
- A referência devolvida pelo upload (`ChatAttachmentRef`) só pode ser usada pelo mesmo aluno. Em `chatRoutes`, antes do `return new Hono()`:

```ts
/** Refs entregues por este aluno nesta execução do servidor: chave `refKey(ref)`, valor = expiração em ms. */
const issuedRefs = new Map<string, number>();
```

- `refKey(ref) = JSON.stringify([ref.resourceName ?? null, ref.attachmentUploadToken ?? null])`, função local de `routes/chat.ts`.
- Upload 201: antes de responder, apaga de `issuedRefs` as entradas com expiração `<= Date.now()`; se ainda houver 50 entradas, apaga a mais antiga (primeira na ordem de inserção do `Map`); grava `issuedRefs.set(refKey(ref), Date.now() + 3_600_000)`.
- Envio com `attachment !== null` (§7.4), depois da checagem de `clientId` já conhecido e antes de `apiClient()`: se `issuedRefs.get(refKey(attachment))` é `undefined` ou `<= Date.now()`, responde `409 {"error":"attachment_expired"}` sem chamar o Google. Envio aceito (201): `issuedRefs.delete(refKey(attachment))`. Falha no envio: a entrada fica, para a nova tentativa.
- Consequências, todas cobertas por teste (§14.6): o aluno B nunca usa a referência do aluno A, porque o `issuedRefs` de B não a tem; uma referência emitida antes de reiniciar o servidor responde 409; a resposta do upload tem só `{ ref }`.
- No front (§8.5), a falha `ApiError` com código `attachment_expired` zera `p.ref` do pendente e mostra o "Não enviada. Tentar de novo" de sempre; a nova tentativa sobe o arquivo de novo.

### 14.4 Streams com vaga e guarda de inatividade

Arquivo novo `apps/server/src/release-stream.ts`, importado por `routes/chat.ts` e `routes/mail.ts`:

```ts
/** Prazo total de um download com vaga: igual ao `requestTimeout` (§7.1). */
export const RELEASE_DEADLINE_MS = 3_600_000;
/** Repassa `stream` e chama `release` uma vez quando ele termina, falha, é cancelado ou passa de `deadlineMs`. */
export function releaseWhenSettled(stream: ReadableStream<Uint8Array>, release: () => void, deadlineMs: number = RELEASE_DEADLINE_MS): ReadableStream<Uint8Array>;
```

- Implementação: `const reader = stream.getReader()`; `let settled = false`; `settle = () => { if (!settled) { settled = true; clearTimeout(timer); release(); } }`; `const timer = setTimeout(() => { settle(); void reader.cancel('deadline').catch(() => undefined); controller.error(new Error('download_deadline')); }, deadlineMs)`, armado no `start(controller)` de um `new ReadableStream({ start, pull, cancel }, { highWaterMark: 0 })`, guardando o `controller`. O segundo argumento `{ highWaterMark: 0 }` é obrigatório: com ele, o `pull` só roda quando o consumidor pede o próximo pedaço. Com o padrão (1), o stream leria o fim da origem logo depois de entregar o último pedaço e liberaria a vaga antes de o Node escrever esse pedaço no socket. `pull` faz `reader.read()`: com `done`, `settle()` e `controller.close()`; com valor, `controller.enqueue(value)`; se `read()` rejeita, `settle()` e `controller.error(err)`. `cancel(reason)` chama `settle()` e devolve `reader.cancel(reason)`. Motivo do prazo: a resposta em fluxo não tem timeout do Node, e um navegador que para de ler (aba suspensa, rede móvel muda) seguraria a vaga para sempre. A função `release` do semáforo já ignora a segunda chamada (`semaphore.ts:17-24`); o `settled` garante uma chamada só mesmo com outra função `release`.
- Na rota de §7.5: o `enterChatTransfer` vem depois do passo 4 (`apiClient()`), e o `openChatMedia` do passo 6 roda com a vaga. Erro no `openChatMedia`: `release()` e a resposta de erro de hoje. Sucesso: o corpo da resposta é `releaseWhenSettled(media.stream, release)`.

Guarda de inatividade do corpo da requisição, no mesmo arquivo:

```ts
/** Tempo máximo sem byte do navegador enquanto a rota espera o próximo pedaço do corpo. */
export const BODY_IDLE_MS = 60_000;
/** Falha na leitura do corpo da requisição: erro do stream, conexão interrompida ou BODY_IDLE_MS sem byte. */
export class BodyReadError extends Error {
  constructor() {
    super('body_read_failed');
    this.name = 'BodyReadError';
  }
}
/** Repassa o corpo; uma leitura pendente que passa de `idleMs` sem pedaço, ou que rejeita, falha o stream devolvido com BodyReadError e cancela a origem. */
export function guardBodyIdle(stream: ReadableStream<Uint8Array>, idleMs: number = BODY_IDLE_MS): ReadableStream<Uint8Array>;
```

- Implementação: `const reader = stream.getReader()` e `new ReadableStream<Uint8Array>({ pull, cancel }, { highWaterMark: 0 })`. `pull(controller)`: `let timer: ReturnType<typeof setTimeout> | undefined`; `const idle = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new BodyReadError()), idleMs); })`; `try { const r = await Promise.race([reader.read(), idle]); if (r.done) controller.close(); else controller.enqueue(r.value); } catch { void reader.cancel('body_read_failed').catch(() => undefined); controller.error(new BodyReadError()); } finally { clearTimeout(timer); }`. `cancel(reason)` devolve `reader.cancel(reason)`.
- O relógio só corre enquanto a rota espera um pedaço (`highWaterMark: 0` e o timer armado dentro do `pull`). O tempo que a rota passa mandando um bloco de 8 MiB ao Google não conta: nesse tempo ela não está lendo.
- Toda falha vira `BodyReadError` com a mensagem fixa `'body_read_failed'`, sem nomes nem números (§14.5). As rotas a traduzem em 400 `invalid_body` (§7.2).

### 14.5 Logs sem dado pessoal

- Eventos novos desta change (os de §7.2): só os campos `event` e `error` (o `name` do erro). Nenhum log desta change tem nome de arquivo, conteúdo, texto, assunto, endereço de e-mail, id ou `name` de mensagem, id ou `name` de espaço, `resourceName`, token de upload, `userId` ou matrícula. Tamanho em bytes, tipo MIME e duração também não são registrados: nenhum evento desta change precisa deles.
- `mail_sent` (`mail.ts:171`) ganha só `attachments: <quantidade>` (§7.6).
- `AttachmentLengthMismatch` tem a mensagem fixa `'attachment_length_mismatch'`, sem números nem nomes.
- Log de acesso: `accessLog` (`apps/server/src/security.ts:77-84`) hoje grava o caminho com o id da mensagem do Gmail e o id do espaço do Chat. A substituição de `security.ts:81` passa a ser uma cadeia de `replace`, nesta ordem:
  1. `/^(\/api\/admin\/students\/)[^/]+/` por `'$1:id'` (a de hoje);
  2. `/^(\/api\/chat\/spaces\/)[^/]+/` por `'$1:id'`;
  3. `/^(\/api\/chat\/spaces\/:id\/messages\/)[^/]+/` por `'$1:msg'`;
  4. `/^(\/api\/mail\/messages\/)[^/]+/` por `'$1:id'`.
  Exemplos que o teste cobre: `/api/chat/spaces/grupo-es/messages/abc/attachments/0` vira `/api/chat/spaces/:id/messages/:msg/attachments/0`; `/api/chat/spaces/grupo-es/attachments` vira `/api/chat/spaces/:id/attachments`; `/api/mail/messages/m1/attachments/2` vira `/api/mail/messages/:id/attachments/2`; `/api/chat/spaces` fica igual.

### 14.6 Testes de isolamento obrigatórios

Todo upload feito por teste de rota manda `content-length: String(bytes.length)` explícito nos cabeçalhos (o `Request` montado por `app.request` não o acrescenta, e sem ele a rota responde 411). Todo teste de rota que manda corpo `ReadableStream` (casos 9 e 10 do Chat, caso 6 do e-mail e os testes de comprimento de §11.2) passa `duplex: 'half'` no `init` da requisição, exigido pelo `Request` do Node para corpo em stream. O envio multipart dos testes usa o helper local `multipartBody(form: FormData)`, que faz `const r = new Request('http://local/', { method: 'POST', body: form }); const body = new Uint8Array(await r.arrayBuffer());` e devolve `{ body, headers: { 'content-type': r.headers.get('content-type') ?? '', 'content-length': String(body.length) } }`. Os testes de rota usam o helper da M, `createTestApp` (`apps/server/src/test-support/context.ts:61`), e o segundo aluno vem de `t.addStudent('0000000001')` (`test-support/context.ts:89`), que devolve `{ ctx, cookie }`. Para falar como B, o teste usa `t.setCookie(b.cookie)` (o pote de cookie do helper) e volta para A com `t.setCookie(<cookie de A lido de t.cookie() antes da troca>)`. B conecta o Google pelo mesmo fluxo de `connect()` (`apps/server/src/routes/chat-routes.test.ts:47-54`; em `mail-routes.test.ts` e `mail-send.test.ts`, o `connect()` de cada arquivo), com o cookie de B no pote, esperando `b.ctx.google.scheduler.idle()` no lugar de `ctx.google.scheduler.idle()` e com o cenário `google-other-account` ligado antes, para receber a conta `OTHER_ACCOUNT` (`packages/mock-unipampa/src/google-data.ts:6`), com `sub` diferente do de A.

`apps/server/src/routes/chat-routes.test.ts`, `describe('anexos: isolamento entre alunos')`:

1. Sem cookie (`t.setCookie(null)`): `POST /api/chat/spaces/grupo-es/attachments`, `POST /api/chat/spaces/grupo-es/messages` com `attachment` e `GET /api/chat/spaces/grupo-es/messages/x/attachments/0` respondem `401 {"error":"not_authenticated"}`, e `mock.state.google.requests` não ganha nenhuma entrada.
2. A envia `nota.txt` com texto vazio no espaço `grupo-es` (upload e envio). Com o cookie de B (Google conectado como `OTHER_ACCOUNT` e sincronizado antes do envio de A), `GET` do anexo 0 da mensagem criada por A responde 404 e `counters.chatMediaCalls` não muda.
3. A sobe `nota.txt` e recebe `ref`. Com o cookie de B, `POST /api/chat/spaces/grupo-es/messages` com esse `ref` e texto vazio responde `409 {"error":"attachment_expired"}`, e `counters.chatCreateCalls` não muda. Com o cookie de A, o mesmo `ref` é aceito (201).
4. A sobe `nota.txt`; o teste fecha e reabre o app com o mesmo `dataDir` e a mesma chave (`await t.close(); t = await createTestApp({ <as mesmas opções do beforeEach de chat-routes.test.ts:66-70>, masterKey: t.masterKey }); ctx = t.ctx; app = t.app;`, regra de reinício do design §16.2 da M, reatribuindo as variáveis de módulo `ctx` e `app` de `chat-routes.test.ts:22-24` que o `req()` e o `afterEach` usam); o envio com o `ref` antigo responde 409 `attachment_expired`.
5. A resposta 201 do upload tem exatamente a chave `ref`, e o texto da resposta não contém `upload_id` nem `/upload/`.
6. A sessão de upload no mock guarda o `sub` de quem a abriu: depois de um upload de A e outro de B, `[...mock.state.google.chatUploadSessions.values()]` tem uma sessão com `sub === MOCK_ACCOUNT.sub` e outra com `sub === OTHER_ACCOUNT.sub`.
7. Vagas: com as 4 vagas de `t.server.chatTransferSlots` tomadas pelo teste, um upload de A fica pendente e `counters.chatUploadStarts` continua 0 depois de 200 ms; ao liberar uma vaga, o upload responde 201. Um download completo de `g4` índice 0 libera a vaga: depois dele, `t.server.chatTransferSlots.acquire()` com as outras 3 tomadas resolve na hora. Um download cancelado pelo leitor (`res.body.cancel()` depois do primeiro pedaço) também libera. Com as 4 vagas tomadas, um upload feito com `t.app.request(url, { ..., signal })`, em que `signal` vem de um `AbortController` abortado 100 ms depois do envio, responde status 499 com corpo vazio e `counters.chatUploadStarts` fica 0.
8. Em `apps/server/src/release-stream.test.ts` (novo):
   - `releaseWhenSettled` com um stream que termina, um que falha e um cancelado chama `release` exatamente uma vez em cada (espião).
   - `highWaterMark: 0`: origem com um pedaço e depois fim. O teste lê o primeiro pedaço, espera `await new Promise((r) => setTimeout(r, 0))` sem pedir o segundo e confere que `release` não foi chamado; a leitura seguinte devolve `done` e `release` foi chamado uma vez.
   - Com `vi.useFakeTimers()` e um stream que nunca entrega nada, avançar `RELEASE_DEADLINE_MS` chama `release` exatamente uma vez, a leitura do stream devolvido rejeita com `download_deadline` e o stream de origem recebe `cancel`.
   - `guardBodyIdle` com `vi.useFakeTimers()` e uma origem controlada pelo teste: (a) leitura pendente sem pedaço, `await vi.advanceTimersByTimeAsync(60_000)`: a leitura rejeita com `BodyReadError` e a origem recebe `cancel`; (b) um pedaço em 59 s e outro 59 s depois: as duas leituras resolvem, sem erro; (c) depois de ler o primeiro pedaço, avançar 120 s sem chamar `read()` e então ler: o segundo pedaço já disponível chega sem erro (o relógio não corre sem leitura pendente); (d) origem que rejeita a leitura: o stream devolvido rejeita com `BodyReadError`.
9. Uma transferência por aluno: A começa um upload com corpo `ReadableStream` controlado pelo teste (`content-length: 2`, um byte enviado, o segundo retido). Depois que `counters.chatUploadStarts` chega a 1, um segundo upload de A e um `GET` do anexo 0 de `g4` por A respondem `429 {"error":"chat_transfer_busy"}`, e `counters.chatUploadStarts` continua 1. Com o cookie de B (Google conectado), um upload de `nota.txt` responde 201 enquanto o de A segue pendente. O teste solta o segundo byte e fecha o corpo: o upload de A responde 201, e um novo upload de A responde 201.
10. Corpo interrompido: um upload de A com corpo `ReadableStream` que entrega 3 bytes e depois chama `controller.error(new Error('rede'))`, com `content-length: 10`, responde `400 {"error":"invalid_body"}`, não 500. Depois dele, as 4 vagas de `t.server.chatTransferSlots` são tomadas na hora pelo teste (liberadas em seguida) e um novo upload de A responde 201.

`apps/server/src/routes/mail-routes.test.ts`, `describe('anexos: isolamento entre alunos')`:

1. Sem cookie: `GET /api/mail/messages/<id da mensagem 3 do mock>/attachments/0` responde 401 `not_authenticated` sem chamada ao Gmail.
2. A e B conectados e sincronizados. O teste apaga a mensagem 3 só da base de B (`DELETE FROM mail_messages WHERE id = ?` em `b.ctx.db`). Com o cookie de B, o download responde 404 e `counters.gmailAttachmentCalls` não muda; com o cookie de A, responde 200 com os bytes.
3. Vaga: com a única vaga de `t.server.gmailAttachmentSlots` tomada, o download fica pendente e `counters.gmailAttachmentCalls` não muda em 200 ms; ao liberar, responde 200.
4. A vaga do download do Gmail só volta depois do corpo: com a resposta 200 recebida e o corpo ainda não lido, `t.server.gmailAttachmentSlots.acquire()` continua pendente por 200 ms; depois de `await res.arrayBuffer()`, ele resolve; o `content-length` da resposta é igual ao tamanho dos bytes lidos.

`apps/server/src/routes/mail-send.test.ts`, `describe('anexos: isolamento entre alunos')`:

1. Sem cookie: o envio multipart responde 401 `not_authenticated` e `counters.gmailSendCalls` não muda.
2. A envia com anexo pelo upload do mock e B envia com anexo; o mock registra o `sub` de cada envio (`state.google.sent[i].sub`, §9.2) e eles são `MOCK_ACCOUNT.sub` e `OTHER_ACCOUNT.sub`, nessa ordem.
3. Vaga: com a vaga de `gmailAttachmentSlots` tomada, o envio multipart fica pendente e `gmailSendCalls` não muda em 200 ms; ao liberar, responde 201.
4. O mesmo `clientId` enviado por A e depois por B: os dois respondem 201, porque o mapa `sends` é de cada aluno (`mail.ts:74`).
5. Envio multipart sem `content-length`: corpo `new ReadableStream({ pull }, { highWaterMark: 0 })` (com o padrão, 1, o stream chamaria `pull` logo depois de criado, sem leitor), com `pull` espionado que entregaria os bytes de `multipartBody`, cabeçalho `content-type` de `multipartBody`, sem `content-length` e com `duplex: 'half'`. Responde `411 {"error":"length_required"}`, o espião de `pull` nunca é chamado (prova de que o corpo não foi lido, nem pelo `bodyLimit`), `gmailSendCalls` não muda e `t.server.gmailAttachmentSlots.acquire()` resolve na hora.
6. Corpo interrompido: um envio multipart com corpo `ReadableStream` que entrega os primeiros 100 bytes de `multipartBody` e depois chama `controller.error(new Error('rede'))`, com o `content-length` do corpo inteiro, responde `400 {"error":"invalid_body"}`, não 500; `gmailSendCalls` não muda e `t.server.gmailAttachmentSlots.acquire()` resolve na hora.

`packages/mock-unipampa/src/google-mock.test.ts`, `describe('anexos do Chat: contas separadas')`:

1. Um upload aberto com o token da conta `MOCK_ACCOUNT` e continuado (PUT) com um token da `OTHER_ACCOUNT` responde 404 `NOT_FOUND`, e os bytes recebidos da sessão não mudam; o PUT seguinte com o token certo continua do mesmo ponto.
2. `messages.create` com um `attachmentDataRef` cujo upload foi de outra conta responde 400 e `chatCreateCalls` só conta a chamada, sem mensagem criada.

`apps/server/src/app.test.ts`: um teste de `accessLog` com o logger de captura mostra os quatro exemplos de §14.5.
