/**
 * In-memory stand-ins for the specs of the security signals: the Redis commands the emitter and
 * the step-up guard use, and the `SystemConfig` and account rows they read.
 */

export class FakeSignalRedis {
  /** The arguments of every `xadd`. */
  readonly added: Array<Array<string | number>> = [];
  readonly counters = new Map<string, number>();
  readonly keys = new Set<string>();
  /** Every command rejects, as with no server. */
  down = false;
  /** Commands never answer. */
  hanging = false;

  run<T>(value: () => T): Promise<T> {
    if (this.hanging) return new Promise<T>(() => undefined);
    if (this.down) return Promise.reject(new Error('connect ECONNREFUSED'));
    return Promise.resolve(value());
  }

  pipeline(): FakePipeline {
    return new FakePipeline(this);
  }

  xadd(...args: Array<string | number>): Promise<string> {
    return this.run(() => {
      this.added.push(args);
      return `${this.added.length}-0`;
    });
  }

  /** `SET key value EX seconds NX`, as the step-up guard spends a token. */
  set(key: string): Promise<'OK' | null> {
    return this.run(() => {
      if (this.keys.has(key)) return null;
      this.keys.add(key);
      return 'OK';
    });
  }

  /** The envelopes published so far. */
  signals(): Array<Record<string, unknown>> {
    return this.added.map((args) => JSON.parse(String(args[args.length - 1])));
  }
}

export class FakePipeline {
  private readonly queue: Array<() => unknown> = [];

  constructor(private readonly redis: FakeSignalRedis) {}

  exists(key: string): this {
    this.queue.push(() => (this.redis.keys.has(key) ? 1 : 0));
    return this;
  }

  incr(key: string): this {
    this.queue.push(() => {
      const next = (this.redis.counters.get(key) ?? 0) + 1;
      this.redis.counters.set(key, next);
      return next;
    });
    return this;
  }

  expire(): this {
    this.queue.push(() => 1);
    return this;
  }

  exec(): Promise<Array<[Error | null, unknown]>> {
    return this.redis.run(() =>
      this.queue.map((run): [null, unknown] => [null, run()])
    );
  }
}

export interface FakeAccount {
  role: string;
  isActive?: boolean;
  sessionVersion?: number;
  twoFactorEnabled?: boolean;
}

export function createSignalDb(config: Record<string, string> = {}) {
  const settings = new Map(Object.entries(config));
  const accounts = new Map<string, FakeAccount>();
  const state = { down: false, settingsReads: 0 };
  const gone = (): void => {
    if (state.down) throw new Error('database is down');
  };
  const db = {
    systemConfig: {
      findMany: async ({ where }: { where: { key: { in: string[] } } }) => {
        gone();
        state.settingsReads += 1;
        return where.key.in
          .filter((key) => settings.has(key))
          .map((key) => ({ key, value: settings.get(key)! }));
      },
    },
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        gone();
        const account = accounts.get(where.id);
        if (!account) return null;
        return {
          isActive: true,
          deletedAt: null,
          sessionVersion: 0,
          tier: 'FREE',
          twoFactorEnabled: false,
          accountStatus: 'ACTIVE',
          ...account,
        };
      },
    },
  };
  return { db, settings, accounts, state };
}
