// Balde de requisições por aluno (design §5.2 da change harden-pentest-findings).
import { describe, expect, it } from 'vitest';
import { createRequestLimiter, STUDENT_REQUEST_CAPACITY, STUDENT_REQUEST_REFILL_PER_SECOND } from './request-limit';

const limiter = () => createRequestLimiter({ capacity: STUDENT_REQUEST_CAPACITY, refillPerSecond: STUDENT_REQUEST_REFILL_PER_SECOND });

describe('createRequestLimiter', () => {
  it('balde cheio permite 300; a 301ª devolve 1; 1 s depois, mais 5', () => {
    const l = limiter();
    for (let i = 0; i < 300; i++) expect(l.take('a', 0), `requisição ${i + 1}`).toBeNull();
    expect(l.take('a', 0)).toBe(1);
    for (let i = 0; i < 5; i++) expect(l.take('a', 1000)).toBeNull();
    expect(l.take('a', 1000)).toBe(1);
  });

  it('chaves diferentes não se afetam', () => {
    const l = limiter();
    for (let i = 0; i < 300; i++) l.take('a', 0);
    expect(l.take('a', 0)).toBe(1);
    expect(l.take('b', 0)).toBeNull();
  });

  it('acima de 5000 chaves, as cheias são removidas', () => {
    const l = limiter();
    for (let i = 0; i < 300; i++) l.take('gasta', 0);
    for (let i = 0; i < 5001; i++) l.take(`k${i}`, 0);
    // 1 h depois, toda chave está cheia de novo: a próxima entrada acima de 5000 limpa o mapa.
    for (let i = 0; i < 5001; i++) l.take(`n${i}`, 3_600_000);
    // A chave gasta foi removida e voltou cheia: permite 300 seguidas no mesmo instante.
    for (let i = 0; i < 300; i++) expect(l.take('gasta', 3_600_000)).toBeNull();
    expect(l.take('gasta', 3_600_000)).toBe(1);
  });
});
