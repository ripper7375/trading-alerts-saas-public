/**
 * A tiny in-memory stand-in for the Prisma calls of the reseller application (Milestone 6c): only
 * the filters those modules use (equality, `in`, `not`, `gt`, `lte`, `OR`), plus the partial unique
 * index "one open application per user". The same code runs against a real PostgreSQL in
 * `application.pg.spec.ts`.
 */

type Row = Record<string, any>;

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (key === 'OR') return (expected as Row[]).some((w) => matches(row, w));
    const actual = row[key];
    if (expected instanceof Date) {
      return actual instanceof Date && actual.getTime() === expected.getTime();
    }
    if (expected !== null && typeof expected === 'object') {
      if ('in' in expected) return expected.in.includes(actual);
      if ('not' in expected) return actual !== expected.not;
      if ('gt' in expected) return actual > expected.gt;
      if ('lte' in expected)
        return (
          actual !== null && actual !== undefined && actual <= expected.lte
        );
      throw new Error(`unsupported filter on ${key}`);
    }
    return actual === expected;
  });
}

// Not structuredClone: under Jest it hands back Dates of another realm (instanceof fails).
function clone<T>(value: T): T {
  if (value instanceof Date) return new Date(value.getTime()) as T;
  if (Array.isArray(value)) return value.map((v) => clone(v)) as T;
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, clone(v)])
    ) as T;
  }
  return value;
}

export function createDb() {
  let sequence = 0;
  // Start at the real "now": the code under test compares row timestamps with `new Date()` (the
  // 24 h upload TTL, the 90 day retention cutoff), and `application-flow.test.ts` builds its own
  // dates from `Date.now()`. A fixed past instant made every upload "expired" 24 h later.
  let clock = Date.now();
  const tables: Record<string, Row[]> = {
    user: [],
    resellerProfile: [],
    resellerApplication: [],
    resellerApplicationUpload: [],
    resellerAuditLog: [],
    resellerSettlement: [],
    resellerViewBonusClaim: [],
  };

  const defaults: Record<string, () => Row> = {
    resellerApplication: () => ({
      phoneVerifiedAt: null,
      phoneVerifiedBy: null,
      phoneVerificationMethod: null,
      phoneVerificationNote: null,
      reviewedBy: null,
      reviewedAt: null,
      decisionNote: null,
      rejectionReason: null,
      linkedResellerId: null,
      piiPurgedAt: null,
      createdAt: new Date(clock),
    }),
    resellerApplicationUpload: () => ({ createdAt: new Date(clock) }),
    resellerAuditLog: () => ({ createdAt: new Date(clock) }),
  };

  const model = (name: string) => {
    const rows = () => tables[name]!;
    return {
      findUnique: async ({ where }: any) => {
        const row = rows().find((r) => matches(r, where));
        return row ? clone(row) : null;
      },
      findFirst: async ({ where }: any = {}) => {
        const row = rows().find((r) => matches(r, where));
        return row ? clone(row) : null;
      },
      findMany: async ({ where, skip = 0, take }: any = {}) => {
        const found = rows().filter((r) => matches(r, where));
        return clone(found.slice(skip, take ? skip + take : undefined));
      },
      count: async ({ where }: any = {}) =>
        rows().filter((r) => matches(r, where)).length,
      create: async ({ data }: any) => {
        const open = ['SUBMITTED', 'UNDER_REVIEW'];
        if (
          name === 'resellerApplication' &&
          rows().some(
            (r) => r['userId'] === data.userId && open.includes(r['status'])
          )
        ) {
          throw Object.assign(new Error('unique'), { code: 'P2002' });
        }
        sequence += 1;
        const row = {
          id: `${name}-${sequence}`,
          ...(defaults[name]?.() ?? {}),
          ...clone(data),
        };
        row['updatedAt'] = new Date((clock += 1));
        rows().push(row);
        return clone(row);
      },
      update: async ({ where, data }: any) => {
        const row = rows().find((r) => matches(r, where));
        if (!row) throw Object.assign(new Error('missing'), { code: 'P2025' });
        Object.assign(row, clone(data), { updatedAt: new Date((clock += 1)) });
        return clone(row);
      },
      updateMany: async ({ where, data }: any) => {
        const found = rows().filter((r) => matches(r, where));
        for (const row of found) {
          Object.assign(row, clone(data), {
            updatedAt: new Date((clock += 1)),
          });
        }
        return { count: found.length };
      },
      delete: async ({ where }: any) => {
        const index = rows().findIndex((r) => matches(r, where));
        return rows().splice(index, 1)[0];
      },
      deleteMany: async ({ where }: any) => {
        const keep = rows().filter((r) => !matches(r, where));
        const count = rows().length - keep.length;
        tables[name] = keep;
        return { count };
      },
    };
  };

  const prisma: Record<string, any> = Object.fromEntries(
    Object.keys(tables).map((name) => [name, model(name)])
  );
  prisma['$transaction'] = async (run: (tx: unknown) => Promise<unknown>) => {
    const snapshot = clone(tables);
    try {
      return await run(prisma);
    } catch (error) {
      for (const key of Object.keys(tables)) tables[key] = snapshot[key]!;
      throw error;
    }
  };

  return {
    prisma,
    tables,
    reset(): void {
      for (const key of Object.keys(tables)) tables[key] = [];
    },
  };
}
