// MIME do Gmail (design §7.2, §7.2.1 e §11 da change add-google-workspace-integration): cabeçalhos com
// RFC 2047, endereços, corpo de `format=full` (texto, HTML, charset e anexos) e, na G3, a montagem do envio.
// Sem Buffer nem node:*: bytes com TextEncoder/TextDecoder e base64 com btoa/atob.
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
  attachments: { filename: string; size: number }[];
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
  return decodeBytes(bytes, charsetOf(p));
}

/**
 * Corpo de `format=full` (design §7.2.1): texto = partes `text/plain` fora de anexos, concatenadas;
 * HTML = a primeira `text/html` fora de anexos; anexos = partes com `filename` não vazio.
 */
export function parseMessageBody(payload: GmailPart): ParsedBody {
  const texts: string[] = [];
  let html: string | null = null;
  const attachments: ParsedBody['attachments'] = [];
  const walk = (p: GmailPart) => {
    if (p.filename) {
      attachments.push({ filename: p.filename, size: typeof p.body?.size === 'number' ? p.body.size : 0 });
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
