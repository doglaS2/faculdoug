// `Loopback.deliver` (design §6 da change add-vps-hosting): o callback colado usa a mesma trava e o mesmo `onCallback`
// do listener HTTP, e só resolve depois que o `onCallback` termina.
import { afterEach, describe, expect, it } from 'vitest';
import { startLoopback, type CallbackParams, type Loopback } from './loopback';

const PARAMS: CallbackParams = { code: 'codigo-ficticio', state: 'estado', error: null };

let listener: Loopback | undefined;
afterEach(async () => {
  await listener?.close();
  listener = undefined;
});

/** Listener com relógio manual e um `onCallback` que só termina quando o teste manda. */
async function open() {
  const calls: CallbackParams[] = [];
  const timeouts: (() => void)[] = [];
  let finish!: () => void;
  const finished = new Promise<void>((r) => (finish = r));
  let timedOut = 0;
  listener = await startLoopback({
    onCallback: async (params) => {
      calls.push(params);
      await finished;
      return '<p>ok</p>';
    },
    onTimeout: () => {
      timedOut++;
    },
    schedule: (fn) => {
      timeouts.push(fn);
      return () => undefined;
    },
  });
  return { listener, calls, finish, timeouts, timedOut: () => timedOut };
}

const isClosed = async (l: Loopback) =>
  fetch(`${l.redirectUri}/?state=x`).then(
    () => false,
    () => true,
  );

describe('Loopback.deliver', () => {
  it('antes do callback HTTP: chama onCallback uma vez, fecha o listener e devolve ok', async () => {
    const { listener: l, calls, finish } = await open();
    const delivered = l.deliver(PARAMS);
    finish();
    expect(await delivered).toBe('ok');
    expect(calls).toEqual([PARAMS]);
    expect(await isClosed(l)).toBe(true);
  });

  it('só resolve depois que onCallback termina', async () => {
    const { listener: l, calls, finish } = await open();
    let settled = false;
    const delivered = l.deliver(PARAMS).then((r) => {
      settled = true;
      return r;
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(calls).toHaveLength(1);
    expect(settled).toBe(false);
    finish();
    expect(await delivered).toBe('ok');
    expect(settled).toBe(true);
  });

  it('depois do callback HTTP: devolve consumed sem chamar onCallback de novo', async () => {
    const { listener: l, calls, finish } = await open();
    const page = fetch(`${l.redirectUri}/?code=c&state=estado`).then((r) => r.text());
    await new Promise((r) => setTimeout(r, 50));
    expect(calls).toHaveLength(1);
    expect(await l.deliver(PARAMS)).toBe('consumed');
    expect(calls).toHaveLength(1);
    finish();
    expect(await page).toBe('<p>ok</p>');
  });

  it('depois de um deliver, o callback HTTP e outro deliver não consomem de novo', async () => {
    const { listener: l, calls, finish } = await open();
    const first = l.deliver(PARAMS);
    expect(await l.deliver(PARAMS)).toBe('consumed');
    finish();
    expect(await first).toBe('ok');
    expect(await l.deliver(PARAMS)).toBe('consumed');
    expect(calls).toHaveLength(1);
  });

  it('depois do timeout: devolve consumed sem chamar nada', async () => {
    const { listener: l, calls, timeouts, timedOut } = await open();
    timeouts[0]!();
    await l.closed;
    // onTimeout roda logo depois de `closed` resolver.
    await new Promise((r) => setTimeout(r, 10));
    expect(timedOut()).toBe(1);
    expect(await l.deliver(PARAMS)).toBe('consumed');
    expect(calls).toEqual([]);
  });

  it('depois de close(): devolve consumed sem chamar nada', async () => {
    const { listener: l, calls } = await open();
    await l.close();
    expect(await l.deliver(PARAMS)).toBe('consumed');
    expect(calls).toEqual([]);
  });

  it('o timeout que dispara depois do deliver não chama onTimeout', async () => {
    const { listener: l, finish, timeouts, timedOut } = await open();
    const delivered = l.deliver(PARAMS);
    timeouts[0]!();
    finish();
    expect(await delivered).toBe('ok');
    expect(timedOut()).toBe(0);
  });

  it('onCallback que lança: fecha o listener e devolve ok mesmo assim', async () => {
    listener = await startLoopback({
      onCallback: () => Promise.reject(new Error('falhou')),
      onTimeout: () => undefined,
    });
    expect(await listener.deliver(PARAMS)).toBe('ok');
    expect(await isClosed(listener)).toBe(true);
    expect(await listener.deliver(PARAMS)).toBe('consumed');
  });
});
