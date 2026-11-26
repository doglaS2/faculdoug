// Saída do smoke:live: só chaves de uma allowlist e valores number | boolean | 'ok' | 'fail'.
// Nunca imprime HTML, nome, matrícula, cookie ou mensagem de erro do servidor.

export const SMOKE_KEYS = ['moodle.login', 'guri.login'] as const;
export type SmokeKey = (typeof SMOKE_KEYS)[number];
export type SmokeValue = number | boolean | 'ok' | 'fail';

export function formatSmokeLine(key: string, value: unknown): string {
  if (!(SMOKE_KEYS as readonly string[]).includes(key)) throw new Error(`chave fora da allowlist: ${key}`);
  const valid =
    (typeof value === 'number' && Number.isFinite(value)) ||
    typeof value === 'boolean' ||
    value === 'ok' ||
    value === 'fail';
  if (!valid) throw new Error(`valor não permitido para ${key}`);
  return `${key}=${String(value)}`;
}
