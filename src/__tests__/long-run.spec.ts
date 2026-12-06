import {
  ExecutionState,
  ILongRunTransport,
  MAX_POLL_FAILURES,
  POLL_DELAYS_MS,
  runLong
} from '../long-run';

class NetDown extends Error {}

function transport(
  states: (ExecutionState<string> | Error)[]
): ILongRunTransport<string> & { sleeps: number[]; started: number } {
  const calls = { sleeps: [] as number[], started: 0 };
  let i = 0;
  return Object.assign(calls, {
    start: async () => {
      calls.started++;
    },
    poll: async () => {
      const next = states[Math.min(i++, states.length - 1)];
      if (next instanceof Error) {
        throw next;
      }
      return next;
    },
    sleep: async (ms: number) => {
      calls.sleeps.push(ms);
    },
    toError: (e: { code: string; message: string; detail: string }) =>
      Object.assign(new Error(e.message), { code: e.code }),
    isNetworkError: (e: unknown) => e instanceof NetDown
  });
}

describe('exécution en arrière-plan (lot 18)', () => {
  it("CA-L18-09 : lance une fois, interroge jusqu'à la fin et rend le résultat", async () => {
    const t = transport([
      { status: 'running' },
      { status: 'running' },
      { status: 'done', result: 'ok' }
    ]);
    await expect(runLong(t)).resolves.toBe('ok');
    expect(t.started).toBe(1);
    expect(t.sleeps).toEqual(POLL_DELAYS_MS.slice(0, 3));
  });

  it("CA-L18-09 : l'attente grandit puis se stabilise (pas de requête trop fréquente)", async () => {
    const running: ExecutionState<string>[] = Array.from({ length: 9 }, () => ({
      status: 'running'
    }));
    const t = transport([...running, { status: 'done', result: 'x' }]);
    await runLong(t);
    const last = POLL_DELAYS_MS[POLL_DELAYS_MS.length - 1];
    expect(t.sleeps[t.sleeps.length - 1]).toBe(last);
    expect(Math.max(...t.sleeps)).toBe(last);
  });

  it("CA-L18-10 : l'erreur de l'exécution garde son code", async () => {
    const t = transport([
      {
        status: 'error',
        error: { code: 'CONFIRMATION_REQUIRED', message: 'm', detail: '' }
      }
    ]);
    await expect(runLong(t)).rejects.toMatchObject({
      code: 'CONFIRMATION_REQUIRED'
    });
  });

  it('CA-L18-11 : quelques échecs réseau sont tolérés, pas davantage', async () => {
    const tolerated = transport([
      ...Array.from({ length: MAX_POLL_FAILURES - 1 }, () => new NetDown('x')),
      { status: 'done', result: 'ok' }
    ]);
    await expect(runLong(tolerated)).resolves.toBe('ok');
    const lost = transport([new NetDown('x')]);
    await expect(runLong(lost)).rejects.toBeInstanceOf(NetDown);
  });

  it("CA-L18-11 : une réponse d'erreur du serveur n'est pas retentée", async () => {
    const t = transport([new Error('404')]);
    await expect(runLong(t)).rejects.toThrow('404');
    expect(t.sleeps).toHaveLength(1);
  });
});
