// MIME do Gmail (design §7.2, §7.2.1 e §11 da change add-google-workspace-integration): cabeçalhos com
// RFC 2047, endereços, corpo de `format=full` (texto, HTML, charset e anexos) e, na G3, a montagem do envio.
// Sem Buffer nem node:*: bytes com TextEncoder/TextDecoder e base64 com btoa/atob.
import { formatTz } from '../domain/time';
import { cleanFilename, cleanMimeType } from './attachments';
import { GoogleParseError } from './errors';
import { base64UrlDecode } from './oauth';

/** Parte MIME como a API do Gmail devolve em `payload` (`format=full`). */
export interface GmailPart {
  mimeType?: string;
  filename?: string;
  headers?: { name?: string; value?: string }[];
  body?: { size?: number; data?: string; attachmentId?: string };
  parts?: GmailPart[];
}

export interface ParsedBody {
  text: string | null;
  html: string | null;
  attachments: { filename: string; size: number; mimeType: string; contentId: string | null }[];
}

/** Decodifica bytes no charset pedido; charset que o runtime não conhece cai para UTF-8. */
function decodeBytes(bytes: Uint8Array, charset: string): string {
  try {
    return new TextDecoder(charset.trim().toLowerCase() || 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

function bytesOfLatin(s: string): number[] {
  return Array.from(s, (ch) => ch.charCodeAt(0) & 0xff);
}

const ENCODED_WORD = /=\?([^?\s]+)\?([BbQq])\?([^?\s]*)\?=/g;

/** Bytes de uma encoded-word, ou `null` se o conteúdo não decodifica. */
function wordBytes(encoding: string, text: string): number[] | null {
  if (encoding.toUpperCase() === 'B') {
    try {
      return bytesOfLatin(atob(text));
    } catch {
      return null;
    }
  }
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '_') out.push(0x20);
    else if (ch === '=' && /^[0-9A-Fa-f]{2}$/.test(text.slice(i + 1, i + 3))) {
      out.push(parseInt(text.slice(i + 1, i + 3), 16));
      i += 2;
    } else out.push(ch.charCodeAt(0) & 0xff);
  }
  return out;
}

/**
 * Decodifica encoded-words RFC 2047 (`=?charset?B|Q?...?=`). O espaço entre duas encoded-words vizinhas
 * some, e palavras vizinhas do mesmo charset são juntadas em bytes antes de decodificar (um caractere
 * UTF-8 partido entre duas palavras volta inteiro).
 */
export function decodeMimeHeader(value: string): string {
  let out = '';
  let last = 0;
  let pending: { charset: string; bytes: number[] } | null = null;
  const flush = () => {
    if (pending) out += decodeBytes(Uint8Array.from(pending.bytes), pending.charset);
    pending = null;
  };
  for (const m of value.matchAll(ENCODED_WORD)) {
    const between = value.slice(last, m.index);
    const bytes = wordBytes(m[2]!, m[3]!);
    if (bytes === null) {
      flush();
      out += between + m[0];
      last = m.index + m[0].length;
      continue;
    }
    const charset = m[1]!.split('*')[0]!.toLowerCase();
    const adjacent = pending !== null && /^\s*$/.test(between);
    if (adjacent && pending!.charset === charset) pending!.bytes.push(...bytes);
    else {
      flush();
      if (!adjacent) out += between;
      pending = { charset, bytes };
    }
    last = m.index + m[0].length;
  }
  flush();
  return out + value.slice(last);
}

/** Divide por vírgula fora de aspas e de `<...>`. */
function splitAddresses(value: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  let angle = false;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i]!;
    if (ch === '\\' && quoted) {
      cur += ch + (value[i + 1] ?? '');
      i++;
      continue;
    }
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch === '<') angle = true;
    else if (!quoted && ch === '>') angle = false;
    if (ch === ',' && !quoted && !angle) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter((s) => s !== '');
}

const unquote = (s: string) => {
  const t = s.trim();
  return t.length >= 2 && t.startsWith('"') && t.endsWith('"') ? t.slice(1, -1).replace(/\\(.)/g, '$1') : t;
};

/** `"Nome" <e-mail>`, `Nome <e-mail>` ou `e-mail`; nome vazio vira o e-mail (design §7.2 passo 3). */
export function parseFrom(value: string): { name: string; email: string } {
  const v = decodeMimeHeader(value).trim();
  const open = v.lastIndexOf('<');
  if (open >= 0 && v.endsWith('>')) {
    const email = v.slice(open + 1, -1).trim();
    const name = unquote(v.slice(0, open));
    return { name: name === '' ? email : name, email };
  }
  return { name: v, email: v };
}

/** E-mails de um cabeçalho `To`/`Cc`; entradas sem `@` (grupos vazios) são ignoradas. */
export function parseAddressList(value: string): string[] {
  return splitAddresses(decodeMimeHeader(value))
    .map((a) => parseFrom(a).email)
    .filter((e) => e.includes('@'));
}

const headerOf = (p: GmailPart, name: string): string | null =>
  p.headers?.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value ?? null;

function charsetOf(p: GmailPart): string {
  const ct = headerOf(p, 'Content-Type') ?? '';
  const m = /charset\s*=\s*"?([^";\s]+)"?/i.exec(ct);
  return m ? m[1]! : 'utf-8';
}

/** Texto da parte; `data` que não é base64url vira `GoogleParseError('email')`. */
function partText(p: GmailPart): string {
  const data = p.body?.data;
  if (!data) return '';
  let bytes: Uint8Array;
  try {
    bytes = base64UrlDecode(data);
  } catch {
    throw new GoogleParseError('email');
  }
  return decodeBodyBytes(bytes, charsetOf(p));
}

/**
 * Corpo de `format=full`: a API do Gmail já entrega `body.data` convertido para UTF-8, mesmo quando o header da
 * parte ainda declara `iso-8859-1` (verificado na conta real). Por isso tenta UTF-8 estrito primeiro e só usa o
 * charset do header quando os bytes não são UTF-8 válido.
 */
function decodeBodyBytes(bytes: Uint8Array, charset: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return decodeBytes(bytes, charset);
  }
}

/** `Content-ID` sem `<`/`>` nas pontas e com `trim`, ou `null`. */
function contentIdOf(p: GmailPart): string | null {
  const id = (headerOf(p, 'Content-ID') ?? '')
    .trim()
    .replace(/^<|>$/g, '')
    .trim();
  return id === '' ? null : id;
}

/**
 * Parte de anexo (add-chat-mail-attachments §6.1): `filename` não vazio, ou imagem com `Content-ID` não vazio e
 * com `body.attachmentId` ou `body.data` (imagem embutida `cid:`). Usado por `parseMessageBody` e `attachmentParts`.
 */
export function isAttachmentPart(p: GmailPart): boolean {
  if (p.filename) return true;
  return (p.mimeType ?? '').toLowerCase().startsWith('image/') && (headerOf(p, 'Content-ID') ?? '').trim() !== '' && Boolean(p.body?.attachmentId || p.body?.data);
}

/**
 * Corpo de `format=full` (design §7.2.1): texto = partes `text/plain` fora de anexos, concatenadas;
 * HTML = a primeira `text/html` fora de anexos; anexos = partes de `isAttachmentPart`, na ordem do percurso.
 * Imagem embutida sem nome vira `imagem-<n>.<subtipo>`, com `n` = posição 1-based entre os anexos.
 */
export function parseMessageBody(payload: GmailPart): ParsedBody {
  const texts: string[] = [];
  let html: string | null = null;
  const attachments: ParsedBody['attachments'] = [];
  const walk = (p: GmailPart) => {
    if (isAttachmentPart(p)) {
      const mimeType = cleanMimeType(p.mimeType);
      const filename = p.filename || `imagem-${attachments.length + 1}.${mimeType.split('/')[1]!}`;
      attachments.push({ filename, size: typeof p.body?.size === 'number' ? p.body.size : 0, mimeType, contentId: contentIdOf(p) });
      return;
    }
    const type = (p.mimeType ?? '').toLowerCase();
    if (type.startsWith('multipart/')) for (const c of p.parts ?? []) walk(c);
    else if (type === 'text/plain') texts.push(partText(p));
    else if (type === 'text/html' && html === null) html = partText(p);
  };
  walk(payload);
  return { text: texts.length > 0 ? texts.join('\n') : null, html, attachments };
}

// ---------- Envio (G3, design §11) ----------

/**
 * E-mail aceito em Para/Cc, no compositor e no servidor (design §10): rejeita vírgula, `<>`, aspas e CR/LF.
 * Fonte única: o front e a rota importam daqui.
 */
export const EMAIL_RE = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;

const CRLF = '\r\n';

/** Bytes por bloco do `String.fromCharCode(...bloco)` em `bytesToBase64`. */
const BASE64_BLOCK_BYTES = 32768;

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += BASE64_BLOCK_BYTES) bin += String.fromCharCode(...bytes.subarray(i, i + BASE64_BLOCK_BYTES));
  return btoa(bin);
}

/** Cabeçalho vindo do Gmail sem CR/LF: impede injetar outro cabeçalho no envio. */
const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();

/** Bytes de base64 por encoded-word: 75 − `=?UTF-8?B?` − `?=` = 63 caracteres, ou seja 60 de base64 = 45 bytes. */
const WORD_BYTES = 45;

/**
 * Assunto sempre codificado em `=?UTF-8?B?...?=`, em encoded-words de no máximo 75 caracteres separadas por
 * CRLF + espaço, sem partir um caractere UTF-8 entre duas palavras.
 */
export function encodeSubject(subject: string): string {
  const enc = new TextEncoder();
  const words: string[] = [];
  let chunk: number[] = [];
  for (const ch of subject) {
    const b = enc.encode(ch);
    if (chunk.length + b.length > WORD_BYTES) {
      words.push(bytesToBase64(Uint8Array.from(chunk)));
      chunk = [];
    }
    chunk.push(...b);
  }
  if (chunk.length > 0 || words.length === 0) words.push(bytesToBase64(Uint8Array.from(chunk)));
  return words.map((w) => `=?UTF-8?B?${w}?=`).join(`${CRLF} `);
}

export interface OutgoingMail {
  /** `meta.google_email`, sem nome. */
  from: string;
  to: readonly string[];
  cc: readonly string[];
  subject: string;
  /** Texto simples; quebras de linha viram CRLF. */
  body: string;
  /** Message-ID da mensagem respondida (só em resposta). */
  inReplyTo?: string | null;
  /** References da mensagem respondida (só em resposta). */
  references?: string | null;
  /** Anexos (add-chat-mail-attachments §6.2): com pelo menos um, a mensagem vira `multipart/mixed`. */
  attachments?: readonly { filename: string; contentType: string; bytes: Uint8Array }[];
}

/** Base64 em linhas de 76 caracteres; vazio vira uma linha vazia. */
const base64Lines = (bytes: Uint8Array): string[] => bytesToBase64(bytes).match(/.{1,76}/g) ?? [''];

/**
 * Mensagem RFC 2822 com CRLF, na ordem de cabeçalhos de design §11, e o corpo em base64 com linhas de 76. Com
 * anexos (add-chat-mail-attachments §6.2): `multipart/mixed` com a parte de texto e uma parte por anexo, na ordem.
 */
export function buildRawMessage(m: OutgoingMail): string {
  const files = m.attachments ?? [];
  const boundary = files.length > 0 ? `faculdoug-${crypto.randomUUID()}` : null;
  const lines = [`From: ${oneLine(m.from)}`, `To: ${m.to.map(oneLine).join(', ')}`];
  if (m.cc.length > 0) lines.push(`Cc: ${m.cc.map(oneLine).join(', ')}`);
  lines.push(`Subject: ${encodeSubject(oneLine(m.subject))}`, 'MIME-Version: 1.0');
  if (boundary === null) lines.push('Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64');
  else lines.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);
  const inReplyTo = m.inReplyTo ? oneLine(m.inReplyTo) : '';
  if (inReplyTo !== '') {
    lines.push(`In-Reply-To: ${inReplyTo}`);
    const refs = m.references ? oneLine(m.references) : '';
    lines.push(`References: ${refs !== '' ? `${refs} ${inReplyTo}` : inReplyTo}`);
  }
  const bodyLines = base64Lines(new TextEncoder().encode(m.body.replace(/\r?\n/g, CRLF)));
  if (boundary === null) return [...lines, '', ...bodyLines, ''].join(CRLF);
  const parts = [`--${boundary}`, 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', ...bodyLines];
  for (const f of files) {
    const { ascii, encoded } = filenameParams(f.filename);
    parts.push(
      `--${boundary}`,
      `Content-Type: ${cleanMimeType(f.contentType)}; name="${ascii}"`,
      `Content-Disposition: attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`,
      'Content-Transfer-Encoding: base64',
      '',
      ...base64Lines(f.bytes),
    );
  }
  return [...lines, '', ...parts, `--${boundary}--`, ''].join(CRLF);
}

/** `raw` do `messages.send`: base64url sem padding. */
export function rawToBase64Url(raw: string): string {
  return bytesToBase64(new TextEncoder().encode(raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Assunto da resposta: "Re: " na frente quando ainda não começa com `re:` (sem diferença de maiúsculas). */
export const replySubject = (subject: string): string => (/^re:/i.test(subject.trim()) ? subject : `Re: ${subject}`);

/**
 * "Responder a todos": `Cc` = `to` + `cc` originais, sem o próprio e-mail e sem duplicatas (sem diferença de
 * maiúsculas). O remetente original vai em `To` e por isso também sai do `Cc`.
 */
export function replyAllCc(original: { to: readonly string[]; cc: readonly string[] }, self: string, originalFrom: string): string[] {
  const seen = new Set([self.toLowerCase(), originalFrom.toLowerCase()]);
  const out: string[] = [];
  for (const e of [...original.to, ...original.cc]) {
    const k = e.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(e);
  }
  return out;
}

const QUOTE_ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };

/**
 * Texto citado a partir do HTML (design §11): tira `<style>`/`<script>` com o conteúdo, troca `<br>`, `</p>` e
 * `</div>` por quebra de linha, tira as outras tags, decodifica as entidades básicas e colapsa mais de 2 linhas
 * vazias seguidas.
 */
export function htmlToQuoteText(html: string): string {
  return html
    .replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<br\s*\/?>|<\/p\s*>|<\/div\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (e) => QUOTE_ENTITIES[e]!)
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}

/** Máximo de linhas citadas na resposta. */
export const MAX_QUOTED_LINES = 200;

/**
 * Corpo pré-preenchido da resposta: duas linhas vazias, `Em {dd/mm/aaaa HH:mm}, {from_name} escreveu:` e o texto
 * original com `> ` em cada linha (no máximo 200). Sem `text`, o texto sai do `html`.
 */
export function replyQuote(original: { date: string; fromName: string; text: string | null; html: string | null }): string {
  const source = original.text ?? (original.html !== null ? htmlToQuoteText(original.html) : '');
  const quoted = source
    .replace(/\r\n/g, '\n')
    .split('\n')
    .slice(0, MAX_QUOTED_LINES)
    .map((l) => `> ${l}`);
  return `\n\nEm ${formatTz(new Date(original.date), 'dd/MM/yyyy HH:mm')}, ${original.fromName} escreveu:\n${quoted.join('\n')}`;
}

// ---------- Anexos (download, emenda da auditoria G2–G4) ----------

/**
 * Partes de anexo de `format=full`, na mesma ordem de `parseMessageBody(...).attachments`: o índice `n` da rota
 * de download aponta para a mesma parte que a tela lista.
 */
export function attachmentParts(payload: GmailPart): GmailPart[] {
  const out: GmailPart[] = [];
  const walk = (p: GmailPart) => {
    if (isAttachmentPart(p)) {
      out.push(p);
      return;
    }
    if ((p.mimeType ?? '').toLowerCase().startsWith('multipart/')) for (const c of p.parts ?? []) walk(c);
  };
  walk(payload);
  return out;
}

/**
 * `Content-Disposition` de download: o nome vem do e-mail (dado de terceiros), então saem caracteres de controle,
 * aspas, barras e `\`; o nome ASCII troca o resto por `_`, e `filename*` leva o nome completo em UTF-8.
 */
export function attachmentDisposition(filename: string): string {
  const { ascii, encoded } = filenameParams(filename);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/** Nome ASCII (o resto vira `_`) e nome UTF-8 codificado de `cleanFilename(filename)`, sem CR/LF nem aspas. */
function filenameParams(filename: string): { ascii: string; encoded: string } {
  const clean = cleanFilename(filename);
  const ascii = clean.replace(/[^\x20-\x7e]/g, '_');
  const encoded = encodeURIComponent(clean).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
  return { ascii, encoded };
}
