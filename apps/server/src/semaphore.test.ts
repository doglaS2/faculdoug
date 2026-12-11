import { describe, expect, it } from 'vitest';
import { createSemaphore } from './semaphore';

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('createSemaphore', () => {
  it('com max = 2, a terceira espera até uma liberação', async () => {
    const s = createSemaphore(2);
    const a = await s.acquire();
    const b = await s.acquire();
    let third: (() => void) | null = null;
    void s.acquire().then((r) => (third = r));
    await tick();
    expect(third).toBeNull();
    a!();
    await tick();
    expect(third).toBeTypeOf('function');
    // liberar duas vezes não abre vaga a mais
    a!();
    let fourth: (() => void) | null = null;
    void s.acquire().then((r) => (fourth = r));
    await tick();
    expect(fourth).toBeNull();
    b!();
    await tick();
    expect(fourth).toBeTypeOf('function');
  });

  it('a ordem é FIFO', async () => {
    const s = createSemaphore(1);
    const first = await s.acquire();
    const order: number[] = [];
    const waits = [1, 2, 3].map((n) => s.acquire().then((r) => (order.push(n), r)));
    first!();
    for (const w of waits) (await w)!();
    expect(order).toEqual([1, 2, 3]);
  });

  it('abortar na fila resolve null e não consome vaga', async () => {
    const s = createSemaphore(1);
    const first = await s.acquire();
    const controller = new AbortController();
    const aborted = s.acquire(controller.signal);
    const next = s.acquire();
    controller.abort();
    expect(await aborted).toBeNull();
    first!();
    expect(await next).toBeTypeOf('function');
    const pre = new AbortController();
    pre.abort();
    expect(await s.acquire(pre.signal)).toBeNull();
  });
});
