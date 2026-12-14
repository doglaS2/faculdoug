// Limite de requisições por aluno nas rotas despachadas (design §5.2 da change harden-pentest-findings).

/** Balde por aluno nas rotas despachadas (design §5.2): 300 fichas, repostas a 5 por segundo. */
export const STUDENT_REQUEST_CAPACITY = 300;
export const STUDENT_REQUEST_REFILL_PER_SECOND = 5;

export interface RequestLimiter {
  /** `null` quando a requisição passa; senão, os segundos até haver uma ficha (para o `Retry-After`). */
  take(key: string, nowMs: number): number | null;
}

export function createRequestLimiter(o: { capacity: number; refillPerSecond: number }): RequestLimiter {
  const buckets = new Map<string, { tokens: number; at: number }>();
  const refill = (b: { tokens: number; at: number }, nowMs: number) => {
    b.tokens = Math.min(o.capacity, b.tokens + ((nowMs - b.at) / 1000) * o.refillPerSecond);
    b.at = nowMs;
  };
  return {
    take(key, nowMs) {
      const b = buckets.get(key) ?? { tokens: o.capacity, at: nowMs };
      refill(b, nowMs);
      buckets.set(key, b);
      if (b.tokens < 1) return Math.ceil((1 - b.tokens) / o.refillPerSecond);
      b.tokens -= 1;
      if (buckets.size > 5000) {
        for (const [k, v] of buckets) {
          refill(v, nowMs);
          if (v.tokens >= o.capacity) buckets.delete(k);
        }
      }
      return null;
    },
  };
}
