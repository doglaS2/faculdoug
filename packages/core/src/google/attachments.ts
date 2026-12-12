// Limites e regras de arquivo dos anexos do Chat e do Gmail (change add-chat-mail-attachments, design §2).
// Sem dependências: o servidor e o front usam as mesmas regras.

export const CHAT_MAX_ATTACHMENT_BYTES = 209_715_200; // 200 MiB, limite do media.upload
export const GMAIL_MAX_ATTACHMENTS_BYTES = 26_214_400; // 25 MiB, soma dos anexos de um e-mail
export const GMAIL_MAX_ATTACHMENT_COUNT = 20;
export const GMAIL_MAX_DOWNLOAD_BYTES = 26_214_400; // 25 MiB, teto do app para baixar anexo do Gmail (o mesmo de hoje)
export const CHAT_CHUNK_BYTES = 8_388_608; // 8 MiB (múltiplo de 256 KiB), bloco de upload e de download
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

/** A extensão bloqueada encontrada (minúscula, sem ponto), ou `null`. `isBlockedFilename` é `blockedExtension(...) !== null`. */
export function blockedExtension(filename: string, service: 'chat' | 'gmail'): string | null {
  const list = service === 'chat' ? CHAT_BLOCKED_EXTENSIONS : GMAIL_BLOCKED_EXTENSIONS;
  // o que vem antes do primeiro ponto nunca conta: `.exe` dá ['exe'], `semponto` dá []
  const segs = filename.toLowerCase().split('.').slice(1);
  const last = segs.at(-1);
  if (last === undefined) return null;
  if (list.has(last)) return last;
  if (last === 'gz' || last === 'bz2') {
    const prev = segs.at(-2);
    if (prev !== undefined && list.has(prev)) return prev;
  }
  return null;
}

/**
 * `true` quando o nome termina numa extensão bloqueada, ou numa bloqueada seguida de `.gz` ou `.bz2`
 * (`setup.exe`, `setup.EXE.gz`). O conteúdo de `.zip`/`.tgz` não é inspecionado: quem recusa é o Google.
 */
export function isBlockedFilename(filename: string, service: 'chat' | 'gmail'): boolean {
  return blockedExtension(filename, service) !== null;
}

/**
 * Nome de arquivo seguro para cabeçalho e para o Google: troca cada U+0000–U+001F, U+007F, `"`, `/` e `\` por `_`,
 * faz `trim`, corta em `MAX_FILENAME_LENGTH` caracteres (code points) e devolve `'anexo'` se sobrar vazio.
 */
export function cleanFilename(name: string): string {
  const replaced = name.replace(/[\u0000-\u001f\u007f"\\/]/g, '_').trim();
  return Array.from(replaced).slice(0, MAX_FILENAME_LENGTH).join('') || 'anexo';
}

const MIME_RE = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i;

/** MIME no formato `tipo/subtipo`, em minúsculas e sem parâmetros; senão `'application/octet-stream'`. */
export function cleanMimeType(value: string | null | undefined): string {
  const base = (value ?? '').split(';')[0]!.trim();
  return MIME_RE.test(base) ? base.toLowerCase() : 'application/octet-stream';
}
