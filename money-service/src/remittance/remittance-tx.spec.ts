import {
  isRetryableTransactionError,
  isUniqueViolation,
  REMITTANCE_TX_OPTIONS,
  runRemittanceTx,
  withRemittanceRetry,
} from './remittance-tx';

const coded = (code: string) => Object.assign(new Error(code), { code });
const noSleep = async () => undefined;

describe('retrying a money transaction', () => {
  it.each([
    ['a Prisma write conflict', coded('P2034')],
    ['a PostgreSQL deadlock', coded('40P01')],
    ['a serialization failure', coded('40001')],
    [
      'a raw query deadlock',
      Object.assign(coded('P2010'), { meta: { code: '40P01' } }),
    ],
    [
      'the driver adapter shape',
      Object.assign(new Error('x'), {
        meta: { driverAdapterError: { cause: { originalCode: '40P01' } } },
      }),
    ],
    ['a message alone', new Error('ERROR: deadlock detected')],
  ])('retries %s', (_name, error) => {
    expect(isRetryableTransactionError(error)).toBe(true);
  });

  it('does not retry anything else', () => {
    for (const error of [
      coded('P2002'),
      coded('P2025'),
      new Error('no'),
      null,
    ]) {
      expect(isRetryableTransactionError(error)).toBe(false);
    }
    expect(isUniqueViolation(coded('P2002'))).toBe(true);
    expect(isUniqueViolation(coded('23505'))).toBe(true);
    expect(isUniqueViolation(coded('P2034'))).toBe(false);
  });

  it('gives up after the third try, waiting a little longer each time', async () => {
    const waits: number[] = [];
    const run = jest.fn().mockRejectedValue(coded('P2034'));

    await expect(
      withRemittanceRetry(run, {
        sleep: async (ms) => {
          waits.push(ms);
        },
      })
    ).rejects.toThrow('P2034');

    expect(run).toHaveBeenCalledTimes(3);
    expect(waits).toHaveLength(2);
    expect(waits[0]).toBeGreaterThanOrEqual(50);
    expect(waits[1]).toBeGreaterThanOrEqual(100);
    expect(waits[1]).toBeLessThan(200);
  });

  it('restarts on a unique violation only when asked to', async () => {
    const once = () =>
      jest.fn().mockRejectedValueOnce(coded('P2002')).mockResolvedValue('done');

    const kept = once();
    await expect(withRemittanceRetry(kept, { sleep: noSleep })).rejects.toThrow(
      'P2002'
    );
    expect(kept).toHaveBeenCalledTimes(1);

    const restarted = once();
    await expect(
      withRemittanceRetry(restarted, { sleep: noSleep, restartOnUnique: true })
    ).resolves.toBe('done');
    expect(restarted).toHaveBeenCalledTimes(2);
  });

  it('always passes the time limits of a money transaction', async () => {
    const $transaction = jest.fn(
      async (work: (tx: never) => Promise<unknown>) => work(undefined as never)
    );

    await runRemittanceTx(
      { $transaction: $transaction as never },
      async () => 'ok'
    );

    expect($transaction).toHaveBeenCalledWith(
      expect.any(Function),
      REMITTANCE_TX_OPTIONS
    );
    expect(REMITTANCE_TX_OPTIONS).toEqual({ maxWait: 5000, timeout: 20000 });
  });
});
