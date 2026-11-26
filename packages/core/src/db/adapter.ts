export interface RunResult {
  changes: number;
  lastInsertRowid: number;
}

export interface DbTx {
  all<T>(sql: string, params?: unknown[]): Promise<T[]>;
  get<T>(sql: string, params?: unknown[]): Promise<T | undefined>;
  run(sql: string, params?: unknown[]): Promise<RunResult>;
}

/**
 * Acesso ao SQLite. Toda implementação serializa as operações numa fila única por conexão.
 * `transaction(fn)` toma o lock até `fn` terminar; dentro de `fn` só se usa o `tx` recebido,
 * e `fn` não faz I/O de rede nem aguarda timer.
 */
export interface DbAdapter {
  all<T>(sql: string, params?: unknown[]): Promise<T[]>;
  get<T>(sql: string, params?: unknown[]): Promise<T | undefined>;
  run(sql: string, params?: unknown[]): Promise<RunResult>;
  transaction<T>(fn: (tx: DbTx) => Promise<T>): Promise<T>;
}

/** Mutex de promise: cada chamada espera a anterior terminar. */
export function createLock(): <T>(fn: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const run = tail.then(fn);
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
}

/**
 * Monta um `DbAdapter` serializado a partir de primitivas que executam direto.
 * `exec` roda BEGIN, COMMIT e ROLLBACK na conexão.
 */
export function createSerializedAdapter(
  direct: DbTx & { exec(sql: string): Promise<void> },
): DbAdapter & { exclusive: <T>(fn: () => Promise<T>) => Promise<T> } {
  const lock = createLock();
  return {
    /** Roda `fn` na vez da fila, depois de tudo que já estava enfileirado (ex.: fechar a conexão). */
    exclusive: (fn) => lock(fn),
    all: (sql, params) => lock(() => direct.all(sql, params)),
    get: (sql, params) => lock(() => direct.get(sql, params)),
    run: (sql, params) => lock(() => direct.run(sql, params)),
    transaction: (fn) =>
      lock(async () => {
        await direct.exec('BEGIN');
        try {
          const result = await fn({
            all: (sql, params) => direct.all(sql, params),
            get: (sql, params) => direct.get(sql, params),
            run: (sql, params) => direct.run(sql, params),
          });
          await direct.exec('COMMIT');
          return result;
        } catch (err) {
          await direct.exec('ROLLBACK');
          throw err;
        }
      }),
  };
}
