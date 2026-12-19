// Trava de repetição da renovação no Meu Pergamum (harden-delta-review-findings, D-6): depois de renovar (ou de não
// saber se renovou), o mesmo item espera 30 s. Só memória; uma instância por aluno, montada nas rotas dele. A rota
// trava os itens já ao começar (um segundo pedido junto não renova de novo) e solta os que não foram renovados.
import type { PergamumLoanKey } from '@faculdoug/core';

export const RENEW_REPEAT_SECONDS = 30;

export interface RenewGuard {
  /** Algum dos itens está travado em `now` (segundos). Tira as entradas vencidas. */
  blocked(items: readonly PergamumLoanKey[], now: number): boolean;
  /** Trava os itens até `now + 30 s`. */
  hold(items: readonly PergamumLoanKey[], now: number): void;
  /** Solta os itens (pedido que não renovou). */
  release(items: readonly PergamumLoanKey[]): void;
  /** Entradas guardadas (testes). */
  size(): number;
}

const keyOf = (i: PergamumLoanKey) => `${i.codExemplar}\u0000${i.codBibliotecaExemplar}`;

export function createRenewGuard(): RenewGuard {
  const until = new Map<string, number>();
  return {
    blocked(items, now) {
      for (const [k, t] of until) if (t <= now) until.delete(k);
      return items.some((i) => until.has(keyOf(i)));
    },
    hold(items, now) {
      for (const i of items) until.set(keyOf(i), now + RENEW_REPEAT_SECONDS);
    },
    release(items) {
      for (const i of items) until.delete(keyOf(i));
    },
    size: () => until.size,
  };
}
