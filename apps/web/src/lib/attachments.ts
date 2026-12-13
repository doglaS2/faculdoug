// Regras puras dos anexos no front (change add-chat-mail-attachments, design §8.2): prévia, recusas antes de enviar,
// imagens `cid:` do e-mail e a fila de transferências de cada aba.
import { blockedExtension, CHAT_MAX_ATTACHMENT_BYTES, GMAIL_MAX_ATTACHMENT_COUNT, GMAIL_MAX_ATTACHMENTS_BYTES } from '@faculdoug/core';
import { formatSize } from './mail';

export type PreviewKind = 'image' | 'audio' | 'video' | 'pdf' | 'none';

const PREVIEW_IMAGES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp', 'image/avif']);
/** Imagem do Gmail acima disto não carrega sozinha. */
const MAIL_AUTOLOAD_MAX_BYTES = 10_485_760;

/** image: png, jpeg, gif, webp, bmp, avif; audio/*; video/*; application/pdf; o resto none. SVG é none. */
export function previewKind(mimeType: string): PreviewKind {
  const type = mimeType.toLowerCase();
  if (PREVIEW_IMAGES.has(type)) return 'image';
  if (type.startsWith('audio/')) return 'audio';
  if (type.startsWith('video/')) return 'video';
  if (type === 'application/pdf') return 'pdf';
  return 'none';
}

/**
 * Imagem carrega sozinha no Chat sempre (`size` nulo: a API não informa); no Gmail só com size <= 10_485_760. Quantas
 * ao mesmo tempo: uma por vez em toda a aba, pela fila de `serialLane` (`chatLane` no Chat, `mailLane` no Gmail).
 */
export function autoLoadImage(kind: PreviewKind, size: number | null): boolean {
  return kind === 'image' && (size === null || size <= MAIL_AUTOLOAD_MAX_BYTES);
}

/** Texto para a recusa 429 `chat_transfer_busy` (§14.2). */
export const CHAT_TRANSFER_BUSY_TEXT = 'Outro anexo ainda está sendo transferido. Tente de novo quando ele terminar.';

/** "12,3 MB de 25 MB" para o compositor de e-mail. */
export function mailAttachmentsUsage(totalBytes: number): string {
  return `${formatSize(totalBytes)} de 25 MB`;
}

/** Recusa antes de enviar no Chat, ou null: vazio, tamanho e tipo bloqueado, nesta ordem. */
export function chatFileProblem(file: { name: string; size: number }): string | null {
  if (file.size === 0) return 'Arquivo vazio.';
  if (file.size > CHAT_MAX_ATTACHMENT_BYTES) return 'Arquivo maior que 200 MB, o limite do Google Chat.';
  const ext = blockedExtension(file.name, 'chat');
  if (ext !== null) return `O Google Chat não aceita arquivos .${ext}.`;
  return null;
}

/** Recusa antes de enviar no e-mail, ou null: quantidade, soma e o primeiro tipo bloqueado, nesta ordem. */
export function mailFilesProblem(files: readonly { name: string; size: number }[]): string | null {
  if (files.length > GMAIL_MAX_ATTACHMENT_COUNT) return 'Até 20 arquivos por e-mail.';
  if (files.reduce((n, f) => n + f.size, 0) > GMAIL_MAX_ATTACHMENTS_BYTES) return 'Os anexos passam de 25 MB, o limite do Gmail.';
  for (const f of files) {
    const ext = blockedExtension(f.name, 'gmail');
    if (ext !== null) return `O Gmail não aceita arquivos .${ext}.`;
  }
  return null;
}

/** `decodeURIComponent` (se lançar, o texto como veio), sem `<`/`>` nas pontas, `trim`, minúsculas. */
export function normalizeCid(id: string): string {
  let text = id;
  try {
    text = decodeURIComponent(id);
  } catch {
    // fica como veio
  }
  return text.replace(/^</, '').replace(/>$/, '').trim().toLowerCase();
}

/** Referências `cid:` com a regex fixa; nenhum id vira regex. */
const CID_RE = /cid:([^"'\s)>]+)/gi;

/** ids citados no HTML como `cid:<id>`, normalizados por `normalizeCid`. */
export function referencedCids(html: string): Set<string> {
  const out = new Set<string>();
  for (const m of html.matchAll(CID_RE)) out.add(normalizeCid(m[1]!));
  return out;
}

/** Troca cada `cid:<id>` cujo id normalizado está no mapa (chaves já normalizadas) pela data URL; os outros ficam. */
export function replaceCids(html: string, dataUrls: ReadonlyMap<string, string>): string {
  return html.replace(CID_RE, (whole, id: string) => dataUrls.get(normalizeCid(id)) ?? whole);
}

/** Anexos que a lista mostra, com o índice original: tira os que têm `contentId` citado em `html` (html nulo: todos). */
export function visibleMailAttachments<T extends { contentId: string | null }>(attachments: readonly T[], html: string | null): { item: T; index: number }[] {
  const cited = html === null ? new Set<string>() : referencedCids(html);
  return attachments.map((item, index) => ({ item, index })).filter(({ item }) => item.contentId === null || !cited.has(normalizeCid(item.contentId)));
}

/** Executa as chamadas uma de cada vez, na ordem de chegada; a falha de uma não trava as seguintes. */
export function serialLane(): <T>(run: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return <T,>(run: () => Promise<T>) => {
    const next = tail.then(run);
    tail = next.catch(() => undefined);
    return next;
  };
}
