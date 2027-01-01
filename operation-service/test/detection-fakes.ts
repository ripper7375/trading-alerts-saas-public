/**
 * In-memory stand-ins for the detection engine's specs: the sorted-set and stream commands it uses,
 * and the `SystemConfig` and `SecuritySignal` rows it reads and writes. They follow Redis and
 * Prisma only as far as the engine relies on them.
 */

type Bound = number | string;

function inRange(score: number, min: Bound, max: Bound): boolean {
  const edge = (value: Bound): { at: number; open: boolean } => {
    if (value === '-inf') return { at: -Infinity, open: false };
    if (value === '+inf') return { at: Infinity, open: false };
    const text = String(value);
    return text.startsWith('(')
      ? { at: Number(text.slice(1)), open: true }
      : { at: Number(text), open: false };
  };
  const low = edge(min);
  const high = edge(max);
  return (
    (low.open ? score > low.at : score >= low.at) &&
    (high.open ? score < high.at : score <= high.at)
  );
}

export interface StreamEntry {
  id: string;
  fields: string[];
  /** Times it was handed to a consumer. */
  deliveries: number;
  pending: boolean;
  acked: boolean;
}

export class FakeDetectionRedis {
  readonly sets = new Map<string, Map<string, number>>();
  readonly keys = new Set<string>();
  readonly stream: StreamEntry[] = [];
  readonly calls: string[] = [];
  groupExists = false;
  readonly removed: string[] = [];
  readonly listened: string[] = [];
  status = 'ready';

  private sorted(key: string): Array<[string, number]> {
    return [...(this.sets.get(key) ?? new Map<string, number>())].sort(
      (a, b) => a[1] - b[1] || a[0].localeCompare(b[0])
    );
  }

  on(event: string): this {
    this.listened.push(event);
    return this;
  }

  async xdel(_key: string, entryId: string): Promise<number> {
    this.removed.push(entryId);
    return 1;
  }

  /** The consumer's own connection is this one. */
  duplicate(): this {
    return this;
  }

  disconnect(): void {
    this.status = 'end';
  }

  async exists(key: string): Promise<number> {
    return this.keys.has(key) ? 1 : 0;
  }

  multi(): FakeMulti {
    return new FakeMulti(this);
  }

  zadd(key: string, ...args: Array<string | number>): number {
    const gt = args[0] === 'GT';
    const [score, member] = (gt ? args.slice(1) : args) as [number, string];
    const set = this.sets.get(key) ?? new Map<string, number>();
    this.sets.set(key, set);
    const before = set.get(member);
    if (before === undefined || !gt || Number(score) > before) {
      set.set(member, Number(score));
    }
    return before === undefined ? 1 : 0;
  }

  zremrangebyscore(key: string, min: Bound, max: Bound): number {
    let removed = 0;
    for (const [member, score] of this.sorted(key)) {
      if (inRange(score, min, max)) {
        this.sets.get(key)!.delete(member);
        removed += 1;
      }
    }
    return removed;
  }

  zcount(key: string, min: Bound, max: Bound): number {
    return this.sorted(key).filter(([, score]) => inRange(score, min, max))
      .length;
  }

  zrange(key: string): string[] {
    return this.sorted(key).flatMap(([member, score]) => [
      member,
      String(score),
    ]);
  }

  // ---- streams

  async xadd(entryId: string, fields: string[]): Promise<void> {
    this.stream.push({
      id: entryId,
      fields,
      deliveries: 0,
      pending: false,
      acked: false,
    });
  }

  async xgroup(...args: Array<string | number>): Promise<'OK'> {
    this.calls.push(`xgroup ${args.join(' ')}`);
    if (this.groupExists) {
      throw new Error('BUSYGROUP Consumer Group name already exists');
    }
    this.groupExists = true;
    return 'OK';
  }

  private deliver(entries: StreamEntry[]): Array<[string, string[]]> {
    return entries.map((entry) => {
      entry.deliveries += 1;
      entry.pending = true;
      return [entry.id, entry.fields];
    });
  }

  async xreadgroup(
    ...args: Array<string | number>
  ): Promise<Array<[string, Array<[string, string[]]>]> | null> {
    this.calls.push(`xreadgroup ${args.join(' ')}`);
    const fresh = this.stream.filter((e) => !e.pending && !e.acked);
    return fresh.length ? [['ub:sig', this.deliver(fresh)]] : null;
  }

  async xautoclaim(
    ...args: Array<string | number>
  ): Promise<[string, Array<[string, string[]]>]> {
    this.calls.push(`xautoclaim ${args.join(' ')}`);
    return ['0-0', this.deliver(this.stream.filter((e) => e.pending))];
  }

  async xack(_key: string, _group: string, entryId: string): Promise<number> {
    const entry = this.stream.find((e) => e.id === entryId);
    if (!entry || !entry.pending) return 0;
    entry.pending = false;
    entry.acked = true;
    return 1;
  }
}

export class FakeMulti {
  private readonly queue: Array<() => unknown> = [];

  constructor(private readonly redis: FakeDetectionRedis) {}

  zadd(key: string, ...args: Array<string | number>): this {
    this.queue.push(() => this.redis.zadd(key, ...args));
    return this;
  }

  zremrangebyscore(key: string, min: Bound, max: Bound): this {
    this.queue.push(() => this.redis.zremrangebyscore(key, min, max));
    return this;
  }

  zcount(key: string, min: Bound, max: Bound): this {
    this.queue.push(() => this.redis.zcount(key, min, max));
    return this;
  }

  zrange(key: string, _start: number, _stop: number, _with: string): this {
    this.queue.push(() => this.redis.zrange(key));
    return this;
  }

  pexpire(_key: string, _ms: number): this {
    this.queue.push(() => 1);
    return this;
  }

  async exec(): Promise<Array<[Error | null, unknown]>> {
    return this.queue.map((run) => [null, run()]);
  }
}

export interface SignalRow {
  id: string;
  userId: string | null;
  createdAt: Date;
  ip: string | null;
  ipHash: string;
  didHash: string | null;
  fpHash: string | null;
  kid: string;
  ruleId: string;
  severity: string;
  points: number;
  mode: string;
  attributable: boolean;
  route: string | null;
  evidence: {
    verdict: string;
    score: number;
    distinctRoutes?: number;
    attempts?: number;
  };
  retainUntil: Date;
  [key: string]: unknown;
}

export function createDetectionDb(config: Record<string, string> = {}) {
  const rows: SignalRow[] = [];
  const settings = new Map(Object.entries(config));
  const db = {
    systemConfig: {
      findMany: async ({ where }: { where: { key: { in: string[] } } }) =>
        where.key.in
          .filter((key) => settings.has(key))
          .map((key) => ({ key, value: settings.get(key)! })),
    },
    securitySignal: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        rows.find((row) => row.id === where.id) ?? null,
      findFirst: async ({
        where,
      }: {
        where: {
          userId: string;
          ruleId: string;
          severity: { in: string[] };
          createdAt: { gt: Date };
          /** The one JSON filter the engine uses. */
          evidence?: { path: string[]; equals: string };
        };
      }) =>
        rows.find(
          (row) =>
            row.userId === where.userId &&
            row.ruleId === where.ruleId &&
            where.severity.in.includes(row.severity) &&
            row.createdAt > where.createdAt.gt &&
            (!where.evidence ||
              (row.evidence as unknown as Record<string, unknown>)[
                where.evidence.path[0]!
              ] === where.evidence.equals)
        ) ?? null,
      create: async ({ data }: { data: SignalRow }) => {
        if (rows.some((row) => row.id === data.id)) {
          throw Object.assign(new Error('unique'), { code: 'P2002' });
        }
        rows.push(data);
        return data;
      },
    },
  };
  return { db, rows, settings };
}
