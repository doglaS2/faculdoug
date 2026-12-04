// Tamanho em bytes para texto, em pt-BR (design §5 da change add-server-status). Saiu de apps/web/src/lib/submission.ts.

const KB = 1024;
const MB = 1024 * KB;
const GB = 1024 * MB;

/** Inteiro sem casa; senão uma casa, com vírgula. */
const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ','));
const rounded = (bytes: number, unit: number) => Math.round((bytes / unit) * 10) / 10;

/** "512 bytes", "200 KB", "1,5 MB" e, a partir de 1024 MB, "5,1 GB". */
export function formatBytes(bytes: number): string {
  if (bytes < KB) return `${bytes} bytes`;
  if (bytes < MB) return `${num(rounded(bytes, KB))} KB`;
  // Quase 1 GB arredonda para "1024 MB": vira "1 GB", sem mexer no resto da faixa de MB.
  if (bytes < GB && rounded(bytes, MB) < 1024) return `${num(rounded(bytes, MB))} MB`;
  return `${num(rounded(bytes, GB))} GB`;
}
