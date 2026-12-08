import { PergamumStatusError, type PergamumLibraryGroup, type PergamumRecord } from '@faculdoug/core';
import { describe, expect, it } from 'vitest';
import { LibraryService, type LibraryClient } from './library';

const BASE = 'https://pergamum.test/';

function rec(id: string, title = `Obra ${id}`): PergamumRecord {
  return { cod_acervo: id, obra: title, autor: 'AUTOR TESTE', ano_publicacao: '2020', desc_tipo_obra: '( Livros )' };
}

function groups(): PergamumLibraryGroup[] {
  return [
    {
      descLibrary: 'Alegrete',
      copies: [{ volume: null, desc_situacao: 'Normal', desc_local_exemplar: 'Disponível no acervo', data_dev_prevista_web: null }],
    },
  ];
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeFakeClient(overrides: Partial<LibraryClient> = {}) {
  const calls = { search: 0, copies: 0, bibliography: [] as string[], clearCookies: 0 };
  const client: LibraryClient = {
    http: {
      clearCookies: () => {
        calls.clearCookies++;
        return Promise.resolve();
      },
    },
    search: (q) => {
      calls.search++;
      return Promise.resolve({ total: 1, records: [rec('900001', `Obra ${q}`)] });
    },
    copies: () => {
      calls.copies++;
      return Promise.resolve(groups());
    },
    courseBibliography: (code) => {
      calls.bibliography.push(code);
      return Promise.resolve(code === 'AL9001' ? [rec('900001')] : []);
    },
    ...overrides,
  };
  return { client, calls };
}

describe('LibraryService (design §4.1, §4.2, §8)', () => {
  it('respeita a validade de cada tipo de chave: busca 10 min, exemplares 3 min, disciplina 6 h (inclusive 409 vazio)', async () => {
    let nowMs = 1_000_000;
    const { client, calls } = makeFakeClient();
    const service = new LibraryService({ client, baseUrl: BASE, now: () => nowMs });

    await service.search('Dados', 1);
    await service.search('  dados  ', 1);
    expect(calls.search).toBe(1);
    nowMs += 10 * 60_000 - 1;
    await service.search('dados', 1);
    expect(calls.search).toBe(1);
    nowMs += 1;
    await service.search('dados', 1);
    expect(calls.search).toBe(2);

    await service.copies('900001');
    nowMs += 3 * 60_000 - 1;
    await service.copies('900001');
    expect(calls.copies).toBe(1);
    nowMs += 1;
    await service.copies('900001');
    expect(calls.copies).toBe(2);

    const bib = await service.bibliography([
      { code: 'al9001', name: 'Estruturas' },
      { code: 'AL9002', name: 'Cálculo' },
    ]);
    expect(bib.courses.map((c) => c.code)).toEqual(['AL9001']);
    expect(bib.missing.map((c) => c.code)).toEqual(['AL9002']);
    expect(calls.bibliography).toEqual(['AL9001', 'AL9002']);

    nowMs += 6 * 60 * 60_000 - 1;
    await service.bibliography([
      { code: 'AL9001', name: 'Estruturas' },
      { code: 'AL9002', name: 'Cálculo' },
    ]);
    expect(calls.bibliography).toEqual(['AL9001', 'AL9002']);

    nowMs += 1;
    await service.bibliography([
      { code: 'AL9001', name: 'Estruturas' },
      { code: 'AL9002', name: 'Cálculo' },
    ]);
    expect(calls.bibliography).toEqual(['AL9001', 'AL9002', 'AL9001', 'AL9002']);
  });

  it('remove a entrada mais antiga quando passa de 300 entradas', async () => {
    const { client, calls } = makeFakeClient();
    const service = new LibraryService({ client, baseUrl: BASE, now: () => 1_000 });

    for (let i = 1; i <= 300; i++) {
      await service.copies(String(i));
    }
    expect(calls.copies).toBe(300);
    // entrada 1 ainda está no cache
    await service.copies('1');
    expect(calls.copies).toBe(300);
    // 301ª entrada remove a mais antiga ('1')
    await service.copies('301');
    expect(calls.copies).toBe(301);
    // '2' continua em cache, '1' precisa consultar de novo
    await service.copies('2');
    expect(calls.copies).toBe(301);
    await service.copies('1');
    expect(calls.copies).toBe(302);
  });

  it('erro não entra no cache', async () => {
    let fail = true;
    const { client, calls } = makeFakeClient({
      search: () => {
        calls.search++;
        if (fail) return Promise.reject(new PergamumStatusError(503));
        return Promise.resolve({ total: 1, records: [rec('900001')] });
      },
    });
    const service = new LibraryService({ client, baseUrl: BASE });

    await expect(service.search('dados', 1)).rejects.toBeInstanceOf(PergamumStatusError);
    fail = false;
    const ok = await service.search('dados', 1);
    expect(ok.items).toHaveLength(1);
    expect(calls.search).toBe(2);
  });

  it('duas chamadas iguais em paralelo compartilham a mesma promessa', async () => {
    const gate = deferred<{ total: number; records: PergamumRecord[] }>();
    const { client, calls } = makeFakeClient({
      search: () => {
        calls.search++;
        return gate.promise;
      },
    });
    const service = new LibraryService({ client, baseUrl: BASE });

    const p1 = service.search('Dados', 1);
    const p2 = service.search('dados', 1);
    expect(calls.search).toBe(1);

    gate.resolve({ total: 1, records: [rec('900001')] });
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.items).toEqual(r2.items);
    expect(r1.query).toBe('Dados');
    expect(r2.query).toBe('dados');
    expect(calls.search).toBe(1);
  });

  it('forget() esvazia o cache, chama clearCookies e impede gravação de geração antiga', async () => {
    const gate = deferred<{ total: number; records: PergamumRecord[] }>();
    const { client, calls } = makeFakeClient({
      search: () => {
        calls.search++;
        if (calls.search === 1) return gate.promise;
        return Promise.resolve({ total: 1, records: [rec('900002')] });
      },
    });
    const service = new LibraryService({ client, baseUrl: BASE });

    await service.copies('900001');
    expect(calls.copies).toBe(1);

    const staleSearch = service.search('dados', 1);
    await service.forget();
    expect(calls.clearCookies).toBe(1);

    gate.resolve({ total: 1, records: [rec('900001')] });
    await staleSearch;

    // cache foi esvaziado e a busca antiga não gravou
    await service.copies('900001');
    expect(calls.copies).toBe(2);
    const fresh = await service.search('dados', 1);
    expect(fresh.items[0]?.id).toBe('900002');
    expect(calls.search).toBe(2);
  });

  it('bibliography(codes) consulta em sequência, para no meio quando a geração muda e devolve listas vazias sem gravar', async () => {
    const first = deferred<PergamumRecord[]>();
    const { client, calls } = makeFakeClient({
      courseBibliography: (code) => {
        calls.bibliography.push(code);
        if (code === 'AL9001') return first.promise;
        return Promise.resolve([rec('900005')]);
      },
    });
    const service = new LibraryService({ client, baseUrl: BASE });

    const pending = service.bibliography([
      { code: 'AL9001', name: 'Estruturas' },
      { code: 'AL9003', name: 'Engenharia' },
    ]);
    // consulta sequencial: só a primeira saiu
    expect(calls.bibliography).toEqual(['AL9001']);

    await service.forget();
    first.resolve([rec('900001')]);

    await expect(pending).resolves.toEqual({ courses: [], missing: [] });
    // parou no meio: nunca chamou a segunda disciplina
    expect(calls.bibliography).toEqual(['AL9001']);
    expect(service.cacheSize).toBe(0);
  });
});
