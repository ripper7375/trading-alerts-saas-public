/**
 * An in-memory stand-in for the tables and the Redis keys the user-ban write path touches.
 *
 * It applies writes, honours `where` (equality, `in`, `not`), and really rolls a transaction back,
 * so a test reads the rows and keys after a call instead of reading the calls. Row locks and
 * concurrency are not modelled: `user-ban.pg.spec.ts` covers those on a real PostgreSQL.
 */

export type Row = Record<string, unknown>;
type Where = Record<string, unknown>;

function clone<T>(value: T): T {
  if (value instanceof Date) return new Date(value) as T;
  if (Array.isArray(value)) return value.map(clone) as T;
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, clone(entry)])
    ) as T;
  }
  return value;
}

function isOperator(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' && value !== null && !(value instanceof Date)
  );
}

/** Text compares as text, numbers and dates as numbers. */
function order(a: unknown, b: unknown): number {
  if (typeof a === 'string' && typeof b === 'string') {
    return a < b ? -1 : a > b ? 1 : 0;
  }
  return Number(a) - Number(b);
}

const RANGES: Record<string, (comparison: number) => boolean> = {
  lt: (comparison) => comparison < 0,
  lte: (comparison) => comparison <= 0,
  gt: (comparison) => comparison > 0,
  gte: (comparison) => comparison >= 0,
};

/** `startsWith` and `endsWith`, as Prisma reads them with `mode: 'insensitive'`. */
function textMatches(value: unknown, condition: Where): boolean {
  if (typeof value !== 'string') return false;
  const fold = (text: string): string =>
    condition['mode'] === 'insensitive' ? text.toLowerCase() : text;
  const start = condition['startsWith'] as string | undefined;
  const end = condition['endsWith'] as string | undefined;
  return (
    (start === undefined || fold(value).startsWith(fold(start))) &&
    (end === undefined || fold(value).endsWith(fold(end)))
  );
}

function matches(row: Row, where: Where = {}): boolean {
  return Object.entries(where).every(([key, condition]) => {
    if (key === 'OR') {
      return (condition as Where[]).some((part) => matches(row, part));
    }
    const value = row[key] ?? null;
    if (!isOperator(condition)) {
      return condition instanceof Date
        ? value instanceof Date && value.getTime() === condition.getTime()
        : value === condition;
    }
    if ('in' in condition) {
      return (condition['in'] as unknown[]).includes(value);
    }
    if ('notIn' in condition) {
      return !(condition['notIn'] as unknown[]).includes(value);
    }
    if ('not' in condition) return value !== condition['not'];
    if ('startsWith' in condition || 'endsWith' in condition) {
      return textMatches(value, condition);
    }
    const bounds = Object.keys(condition);
    if (bounds.length > 0 && bounds.every((op) => op in RANGES)) {
      return (
        value !== null &&
        bounds.every((op) => RANGES[op]!(order(value, condition[op])))
      );
    }
    if ('path' in condition) {
      const found = (condition['path'] as string[]).reduce<unknown>(
        (node, step) => (node as Row | null)?.[step] ?? null,
        value
      );
      return found === condition['equals'];
    }
    throw new Error(`user-ban-db-fake: unsupported condition on ${key}`);
  });
}

function apply(row: Row, data: Row): void {
  for (const [column, value] of Object.entries(data)) {
    if (value === undefined) continue;
    row[column] =
      isOperator(value) && 'increment' in value
        ? Number(row[column] ?? 0) + Number(value['increment'])
        : clone(value);
  }
}

function project(row: Row, select?: Record<string, boolean>): Row {
  if (!select) return clone(row);
  return Object.fromEntries(
    Object.keys(select)
      .filter((column) => select[column])
      .map((column) => [column, clone(row[column] ?? null)])
  );
}

export const FAKE_TABLES = [
  'user',
  'session',
  'refreshToken',
  'userSession',
  'subscription',
  'affiliateProfile',
  // no model in this service: reached through createFakeResellerStore, rolled back like the rest
  'resellerProfile',
  'userBanCase',
  'userBanAuditLog',
  'userBanAppeal',
  'securitySignal',
  'outboxEvent',
  'accountDeletionRequest',
  'systemConfig',
  'notification',
  // order T2a: the free sample review
  'sampleCode',
  'trialGrant',
  'payment',
  'fraudAlert',
  // order T2c: what an automatic action reads and writes
  'transferOrder',
  'userPreferences',
  // order UB-5b: what the block list is made from, and the list
  'account',
  'deviceRecord',
  'deviceUserLink',
  'blockedIdentity',
  'signupBlockEvent',
  // order UB-5c
  'signupAllowance',
] as const;

export type FakeTable = (typeof FAKE_TABLES)[number];

/** The column defaults of `schema.prisma` that the service reads back. */
const SCHEMA_DEFAULTS: Partial<Record<FakeTable, () => Row>> = {
  userBanCase: () => ({ version: 0 }),
  userBanAppeal: () => ({
    status: 'PENDING',
    addendum: null,
    submittedAt: new Date(),
  }),
  fraudAlert: () => ({ status: 'PENDING' }),
  blockedIdentity: () => ({ revokedAt: null, revokedBy: null }),
  signupBlockEvent: () => ({ status: 'OPEN', userId: null }),
};

interface Args {
  where?: Where;
  data?: Row;
  create?: Row;
  update?: Row;
  select?: Record<string, boolean>;
  orderBy?: Record<string, 'asc' | 'desc'>;
  take?: number;
}

export interface FakeDelegate {
  findUnique: (args: Args) => Promise<Row | null>;
  findFirst: (args: Args) => Promise<Row | null>;
  findMany: (args?: Args) => Promise<Row[]>;
  create: (args: Args) => Promise<Row>;
  update: (args: Args) => Promise<Row>;
  updateMany: (args: Args) => Promise<{ count: number }>;
  deleteMany: (args: Args) => Promise<{ count: number }>;
  upsert: (args: Args) => Promise<Row>;
}

export type FakeClient = Record<FakeTable, FakeDelegate> & {
  $queryRaw: (strings: TemplateStringsArray, ...values: unknown[]) => unknown;
};

export interface UserBanDbFake {
  /** Hand this to a service in place of `PrismaService`. */
  prisma: FakeClient & {
    $transaction: <T>(work: (tx: FakeClient) => Promise<T>) => Promise<T>;
  };
  rows: (table: FakeTable) => Row[];
  /** The next write of this kind (for example `outboxEvent.create`) throws once. */
  failNext: (operation: string) => void;
  /** Runs once, just before the next statement of this kind: a change behind the reader. */
  beforeNext: (operation: string, work: () => void) => void;
  /** Every statement in order; statements inside a transaction start with `tx:`. */
  log: string[];
}

export function createUserBanDbFake(
  initial: Partial<Record<FakeTable, Row[]>> = {}
): UserBanDbFake {
  let state = Object.fromEntries(
    FAKE_TABLES.map((table) => [table, (initial[table] ?? []).map(clone)])
  ) as Record<FakeTable, Row[]>;
  const log: string[] = [];
  const failures = new Set<string>();
  let depth = 0;
  let nextId = 1;

  const hooks = new Map<string, () => void>();

  function step(operation: string): void {
    log.push(depth > 0 ? `tx:${operation}` : operation);
    const hook = hooks.get(operation);
    if (hook) {
      hooks.delete(operation);
      hook();
    }
    if (failures.delete(operation)) {
      throw new Error(`user-ban-db-fake: forced failure of ${operation}`);
    }
  }

  function delegate(table: FakeTable): FakeDelegate {
    const found = (args: Args = {}): Row[] => {
      const rows = state[table].filter((row) => matches(row, args.where));
      const [sorting] = Object.entries(args.orderBy ?? {});
      if (sorting) {
        const [column, direction] = sorting;
        rows.sort(
          (a, b) =>
            order(a[column], b[column]) * (direction === 'desc' ? -1 : 1)
        );
      }
      return rows.slice(0, args.take);
    };
    return {
      findUnique: async (args) => {
        step(`${table}.findUnique`);
        const row = found(args)[0];
        return row ? project(row, args.select) : null;
      },
      findFirst: async (args) => {
        step(`${table}.findFirst`);
        const row = found(args)[0];
        return row ? project(row, args.select) : null;
      },
      findMany: async (args = {}) => {
        step(`${table}.findMany`);
        return found(args).map((row) => project(row, args.select));
      },
      create: async (args) => {
        step(`${table}.create`);
        const row: Row = {
          id: `${table}-${nextId++}`,
          createdAt: new Date(),
          ...SCHEMA_DEFAULTS[table]?.(),
        };
        apply(row, args.data ?? {});
        state[table].push(row);
        return project(row, args.select);
      },
      update: async (args) => {
        step(`${table}.update`);
        const row = found(args)[0];
        if (!row) {
          throw Object.assign(new Error('Record to update not found.'), {
            code: 'P2025',
          });
        }
        apply(row, args.data ?? {});
        return project(row, args.select);
      },
      updateMany: async (args) => {
        step(`${table}.updateMany`);
        const rows = found(args);
        for (const row of rows) apply(row, args.data ?? {});
        return { count: rows.length };
      },
      deleteMany: async (args) => {
        step(`${table}.deleteMany`);
        const before = state[table].length;
        state[table] = state[table].filter((row) => !matches(row, args.where));
        return { count: before - state[table].length };
      },
      upsert: async (args) => {
        step(`${table}.upsert`);
        // A compound unique key (`kind_valueHash_caseId`) names its columns in an object.
        const where = Object.assign(
          {},
          ...Object.entries(args.where ?? {}).map(([key, value]) =>
            key.includes('_') && isOperator(value) ? value : { [key]: value }
          )
        ) as Where;
        const existing = state[table].find((row) => matches(row, where));
        if (existing) {
          apply(existing, args.update ?? {});
          return project(existing, args.select);
        }
        const row: Row = {
          id: `${table}-${nextId++}`,
          createdAt: new Date(),
          ...SCHEMA_DEFAULTS[table]?.(),
        };
        apply(row, args.create ?? {});
        state[table].push(row);
        return project(row, args.select);
      },
    };
  }

  const client = Object.fromEntries(
    FAKE_TABLES.map((table) => [table, delegate(table)])
  ) as Record<FakeTable, FakeDelegate> as FakeClient;
  client.$queryRaw = (strings, ...values) => {
    const sql = strings.join('?');
    step(`queryRaw:${sql}`);
    // `Account` has no model in this service: its rows are read by hand.
    return Promise.resolve(
      sql.includes('FROM "Account"')
        ? clone(state.account.filter((row) => row['userId'] === values[0]))
        : []
    );
  };

  return {
    prisma: {
      ...client,
      $transaction: async <T>(
        work: (tx: FakeClient) => Promise<T>
      ): Promise<T> => {
        const snapshot = clone(state);
        depth += 1;
        try {
          return await work(client);
        } catch (error) {
          state = snapshot;
          throw error;
        } finally {
          depth -= 1;
        }
      },
    },
    rows: (table) => state[table],
    failNext: (operation) => failures.add(operation),
    beforeNext: (operation, work) => hooks.set(operation, work),
    log,
  };
}

/**
 * Stands in for `ResellerProfileStore`, whose statements are raw SQL: the same two methods over the
 * fake's `resellerProfile` rows.
 */
export function createFakeResellerStore(db: UserBanDbFake) {
  const find = (userId: string): Row | undefined =>
    db.rows('resellerProfile').find((row) => row['userId'] === userId);
  return {
    read: async (_tx: unknown, userId: string) => {
      const row = find(userId);
      if (!row) return null;
      return {
        status: row['status'] as string,
        suspendedAt: (row['suspendedAt'] as Date | null) ?? null,
        suspensionReason: (row['suspensionReason'] as string | null) ?? null,
      };
    },
    write: async (_tx: unknown, userId: string, next: Row) => {
      Object.assign(find(userId) as Row, next);
    },
  };
}

export interface FakeRedisClient {
  status: string;
  keys: Map<string, string>;
  published: { channel: string; message: unknown }[];
  set: (
    key: string,
    value: string,
    ...options: unknown[]
  ) => Promise<'OK' | null>;
  del: (...keys: string[]) => Promise<number>;
  exists: (...keys: string[]) => Promise<number>;
  publish: (channel: string, message: string) => Promise<number>;
  /** `SCAN cursor MATCH prefix*`, two keys a page whatever `COUNT` says, so a caller must page. */
  scan: (
    cursor: string,
    match: 'MATCH',
    pattern: string,
    ...options: unknown[]
  ) => Promise<[string, string[]]>;
  /** The three commands of an attempt counter. `ttl` is -1 until `expire` was called. */
  incr: (key: string) => Promise<number>;
  ttl: (key: string) => Promise<number>;
  expire: (key: string, seconds: number) => Promise<number>;
}

export function createFakeRedis(): {
  client: FakeRedisClient;
  service: { getClient: () => FakeRedisClient };
} {
  const keys = new Map<string, string>();
  const published: { channel: string; message: unknown }[] = [];
  const expiries = new Map<string, number>();
  const client: FakeRedisClient = {
    status: 'ready',
    keys,
    published,
    set: async (key, value, ...options) => {
      if (options.includes('NX') && keys.has(key)) return null;
      keys.set(key, value);
      return 'OK';
    },
    del: async (...names) =>
      names.filter((name) => {
        expiries.delete(name);
        return keys.delete(name);
      }).length,
    incr: async (key) => {
      const next = Number(keys.get(key) ?? 0) + 1;
      keys.set(key, String(next));
      return next;
    },
    ttl: async (key) => expiries.get(key) ?? -1,
    expire: async (key, seconds) => {
      expiries.set(key, seconds);
      return 1;
    },
    exists: async (...names) => names.filter((name) => keys.has(name)).length,
    publish: async (channel, message) => {
      published.push({ channel, message: JSON.parse(message) });
      return 1;
    },
    // The cursor is the last key already walked, so a key removed meanwhile hides no other one.
    scan: async (cursor, _match, pattern) => {
      const rest = [...keys.keys()]
        .sort()
        .filter((key) => cursor === '0' || key > cursor);
      const page = rest.slice(0, 2);
      const next = rest.length > page.length ? page[page.length - 1]! : '0';
      const prefix = pattern.replace(/\*$/, '');
      return [next, page.filter((key) => key.startsWith(prefix))];
    },
  };
  return { client, service: { getClient: () => client } };
}
