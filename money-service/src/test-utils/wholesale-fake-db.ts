/**
 * An in-memory stand-in for the five reseller tables the Stripe wholesale webhook touches, shared
 * by the monolith suite (`__tests__/lib/reseller/stripe-wholesale-parity.test.ts`) and
 * money-service's spec. THIS FILE AND `stripe-wholesale-scenarios.json` EXIST AS BYTE-IDENTICAL
 * COPIES in both trees (`money-service/src/test-utils/`); the parity suite compares their hashes,
 * so both implementations are proven against the same rules and the same scenarios.
 *
 * It reproduces what the Milestone 1 triggers enforce, so a handler that tries an illegal move
 * fails here the way it would in Postgres: the settlement status edges
 * (`reseller_settlement_guard`) and the code unlock needing a CONFIRMED settlement at the same
 * unit price (`reseller_code_guard`). `$transaction` snapshots the tables and restores them when
 * the callback throws, like a rollback.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

type Row = Record<string, any>;

export interface WholesaleScenario {
  name: string;
  initial: {
    settlement?: Row;
    contract?: Row;
    profile?: Row;
    codes?: Row[];
  };
  event: { type: 'checkout'; session: Row } | { type: 'reversal'; input: Row };
  expect: {
    outcome?: string;
    handled?: boolean;
    settlement: Row;
    codes: Row[];
    audit: Row[];
  };
}

export interface WholesaleScenarioFile {
  version: number;
  base: {
    settlement: Row;
    contract: Row;
    profile: Row;
    code: Row;
    session: Row;
  };
  scenarios: WholesaleScenario[];
}

const SETTLEMENT_EDGES: Record<string, string[]> = {
  PENDING_VERIFICATION: ['CONFIRMED', 'REJECTED', 'NEEDS_REVIEW'],
  NEEDS_REVIEW: ['CONFIRMED', 'REJECTED'],
  CONFIRMED: ['REFUNDED'],
};
const CODE_EDGES: Record<string, string[]> = {
  PENDING_PAYMENT: ['ACTIVE', 'REVOKED', 'EXPIRED'],
  ACTIVE: ['REDEEMED', 'REVOKED'],
};

function clone<T>(value: T): T {
  if (value instanceof Date) return new Date(value.getTime()) as unknown as T;
  if (Array.isArray(value)) return value.map(clone) as unknown as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Row).map(([k, v]) => [k, clone(v)])
    ) as T;
  }
  return value;
}

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, want]) => {
    const have = row[key] ?? null;
    if (want && typeof want === 'object' && 'in' in want) {
      return (want.in as unknown[]).includes(have);
    }
    return have === (want ?? null);
  });
}

export interface FakeState {
  settlements: Row[];
  codes: Row[];
  contracts: Row[];
  profiles: Row[];
  audit: Row[];
}

export function createWholesaleFakeDb(
  file: WholesaleScenarioFile,
  scenario: WholesaleScenario
) {
  const base = file.base;
  const state: FakeState = {
    settlements: [
      { ...base.settlement, ...(scenario.initial.settlement ?? {}) },
    ],
    contracts: [
      {
        ...base.contract,
        ...(scenario.initial.contract ?? {}),
        endDate: new Date(
          (scenario.initial.contract?.['endDate'] as string | undefined) ??
            (base.contract['endDate'] as string)
        ),
      },
    ],
    profiles: [{ ...base.profile, ...(scenario.initial.profile ?? {}) }],
    codes: (scenario.initial.codes ?? []).map((code) => ({
      ...base.code,
      ...code,
    })),
    audit: [],
  };
  let live: FakeState = state;

  const settlementTable = {
    findUnique: async ({ where }: { where: Row }) => {
      const found = live.settlements.find((row) => matches(row, where));
      return found ? clone(found) : null;
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      let count = 0;
      for (const row of live.settlements.filter((r) => matches(r, where))) {
        const next = data['status'] as string | undefined;
        if (
          next !== undefined &&
          next !== row['status'] &&
          !(SETTLEMENT_EDGES[row['status']] ?? []).includes(next)
        ) {
          throw new Error(
            `reseller_settlement_guard: invalid transition ${row['status']} -> ${next}`
          );
        }
        Object.assign(row, data);
        count += 1;
      }
      return { count };
    },
  };

  const codeTable = {
    count: async ({ where }: { where: Row }) =>
      live.codes.filter((row) => matches(row, where)).length,
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      let count = 0;
      for (const row of live.codes.filter((r) => matches(r, where))) {
        const next = data['status'] as string | undefined;
        if (next !== undefined && next !== row['status']) {
          if (!(CODE_EDGES[row['status']] ?? []).includes(next)) {
            throw new Error(
              `reseller_code_guard: invalid transition ${row['status']} -> ${next}`
            );
          }
          if (row['status'] === 'PENDING_PAYMENT' && next === 'ACTIVE') {
            const owner = live.settlements.find(
              (s) => s['id'] === row['settlementId']
            );
            if (
              !owner ||
              owner['status'] !== 'CONFIRMED' ||
              String(owner['unitWholesalePriceUsd']) !==
                String(data['settledWholesalePriceUsd'])
            ) {
              throw new Error(
                'reseller_code_guard: cannot unlock without a CONFIRMED matching settlement'
              );
            }
          }
        }
        Object.assign(row, data);
        count += 1;
      }
      return { count };
    },
  };

  const db = {
    resellerSettlement: settlementTable,
    resellerCode: codeTable,
    resellerContract: {
      findUnique: async ({ where }: { where: Row }) => {
        const found = live.contracts.find((row) => matches(row, where));
        return found ? clone(found) : null;
      },
    },
    resellerProfile: {
      findUnique: async ({ where }: { where: Row }) => {
        const found = live.profiles.find((row) => matches(row, where));
        return found ? clone(found) : null;
      },
    },
    resellerAuditLog: {
      create: async ({ data }: { data: Row }) => {
        live.audit.push(clone(data));
        return data;
      },
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      const snapshot = clone(live);
      try {
        return await fn(db);
      } catch (error) {
        live.settlements = snapshot.settlements;
        live.codes = snapshot.codes;
        live.contracts = snapshot.contracts;
        live.profiles = snapshot.profiles;
        live.audit = snapshot.audit;
        throw error;
      }
    },
  };
  // `live` is reassigned only through the arrays above; keep `state` pointing at the same object.
  live = state;
  return { db, state };
}

/** The session a scenario sends: the file's base session with the scenario's overrides on top. */
export function scenarioSession(
  file: WholesaleScenarioFile,
  overrides: Row
): Row {
  return { ...file.base.session, ...overrides };
}

/** Asserts a finished scenario: result, the settlement, every code in order, the audit actions in order. */
export function expectScenarioOutcome(
  scenario: WholesaleScenario,
  result: unknown,
  state: FakeState
): void {
  const want = scenario.expect;
  if (want.outcome !== undefined) expect(result).toBe(want.outcome);
  if (want.handled !== undefined) expect(result).toBe(want.handled);

  expect(state.settlements).toHaveLength(1);
  expect(state.settlements[0]).toMatchObject(want.settlement);

  expect(state.codes).toHaveLength(want.codes.length);
  want.codes.forEach((expected, index) => {
    expect(state.codes[index]).toMatchObject(expected);
  });

  expect(state.audit.map((row) => row['action'])).toEqual(
    want.audit.map((row) => row['action'])
  );
  want.audit.forEach((expected, index) => {
    expect(state.audit[index]).toMatchObject({
      entityType: 'ResellerSettlement',
      entityId: 'set_1',
      resellerId: 'rs_1',
      ...expected,
    });
  });
}
