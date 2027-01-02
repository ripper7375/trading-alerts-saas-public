import { Prisma } from '@prisma/client';

import {
  compareForTurn,
  planAssignment,
  rebaseOnReturn,
  type DrrCandidate,
} from './remittance-drr';
import {
  ineligibilityOf,
  pickRailAccount,
  type AgentState,
} from './remittance-queue';
import { parseQueueShareSnapshot, reversedDeficit } from './remittance-release';

const d = (value: number | string) => new Prisma.Decimal(value);

const agents = (deficits: number[]): DrrCandidate[] =>
  deficits.map((deficit, i) => ({
    agentId: ['A', 'B', 'C'][i]!,
    weight: d(1),
    deficit: d(deficit),
    lastAssignedAt: null,
  }));

describe('planAssignment (design section 4.2)', () => {
  it('follows the worked example, fee changes included', () => {
    let state = agents([0, 0, 0]);
    const steps: Array<[debit: number, winner: string, after: number[]]> = [
      [17, 'A', [-11.33, 5.67, 5.67]],
      [17, 'B', [-5.66, -5.66, 11.34]],
      [17, 'C', [0.01, 0.01, 0.01]],
      [16, 'A', [-10.66, 5.34, 5.34]],
      [16, 'B', [-5.33, -5.33, 10.67]],
    ];

    steps.forEach(([debit, winner, after], i) => {
      const plan = planAssignment(state, d(debit), d(1000));
      expect(plan.winnerId).toBe(winner);
      expect(plan.changes.map((c) => c.newDeficit.toNumber())).toEqual(after);
      state = state.map((agent, j) => ({
        ...agent,
        deficit: plan.changes[j]!.newDeficit,
        lastAssignedAt:
          agent.agentId === winner
            ? new Date(2027, 0, 1, i)
            : agent.lastAssignedAt,
      }));
    });
  });

  it('weights the shares', () => {
    const [a, b] = agents([0, 0]);
    const plan = planAssignment([{ ...a!, weight: d(3) }, b!], d(16), d(1000));

    // A is credited 12 of 16 and charged 16; B is credited 4.
    expect(plan.changes.map((c) => c.newDeficit.toNumber())).toEqual([-4, 4]);
  });

  it('records what was applied after the cap, so the reversal is exact', () => {
    const state = agents([0, 0, 0]);
    const plan = planAssignment(state, d(17), d(5));

    expect(plan.snapshot).toEqual({
      capUsed: '5',
      deltas: [
        { agentId: 'A', appliedDeltaUsd: '-5' },
        { agentId: 'B', appliedDeltaUsd: '5' },
        { agentId: 'C', appliedDeltaUsd: '5' },
      ],
    });
    const back = plan.changes.map((change, i) =>
      reversedDeficit(
        change.newDeficit,
        d(parseQueueShareSnapshot(plan.snapshot).deltas[i]!.appliedDeltaUsd),
        d(5)
      ).toNumber()
    );
    expect(back).toEqual([0, 0, 0]);
  });

  it('prefers an existing payee unless it fell below the cap', () => {
    const state = agents([8, -3, 0]);

    expect(planAssignment(state, d(17), d(100), 'B').winnerId).toBe('B');
    expect(planAssignment(state, d(17), d(2), 'B').winnerId).toBe('A');
    expect(planAssignment(state, d(17), d(100), 'gone').winnerId).toBe('A');
  });

  it('breaks a tie by the longest wait, never assigned first, then the id', () => {
    const [a, b, c] = agents([1, 1, 1]);
    const order = [
      { ...a!, lastAssignedAt: new Date('2027-01-02') },
      { ...b!, lastAssignedAt: new Date('2027-01-01') },
      c!,
    ].sort(compareForTurn);

    expect(order.map((agent) => agent.agentId)).toEqual(['C', 'B', 'A']);
    expect([c!, a!].sort(compareForTurn).map((x) => x.agentId)).toEqual([
      'A',
      'C',
    ]);
  });

  it('drops a saved-up turn on return, and keeps a debt', () => {
    expect(rebaseOnReturn(d(9)).toNumber()).toBe(0);
    expect(rebaseOnReturn(d(-4)).toNumber()).toBe(-4);
  });

  it('refuses an unreadable snapshot instead of guessing', () => {
    for (const value of [
      null,
      {},
      { capUsed: '1', deltas: [{ agentId: 'A' }] },
      { capUsed: 1, deltas: [] },
    ]) {
      expect(() => parseQueueShareSnapshot(value)).toThrow('cannot be read');
    }
  });
});

describe('eligibility and accounts', () => {
  const fit: AgentState = {
    userActive: true,
    isCustomer: false,
    isOnline: true,
    slaPaused: false,
    adminPaused: false,
    acceptsOffHours: false,
    withinHours: true,
    availableFloatUsdt: d(17),
    pendingReservedUsdt: d(0),
    hardCapPendingUsdt: d(17),
    openHeldTickets: 0,
    maxConcurrentTickets: 1,
    hasRailAccount: true,
    fairnessWeight: d(1),
  };

  it('passes an agent at the exact edges', () => {
    expect(ineligibilityOf(fit, d(17))).toEqual([]);
    expect(
      ineligibilityOf(
        { ...fit, withinHours: false, acceptsOffHours: true },
        d(17)
      )
    ).toEqual([]);
  });

  it.each([
    [{ userActive: false }, 'ACCOUNT_INACTIVE'],
    [{ isCustomer: true }, 'OWN_ACCOUNT'],
    [{ isOnline: false }, 'OFFLINE'],
    [{ slaPaused: true }, 'PAUSED'],
    [{ adminPaused: true }, 'PAUSED'],
    [{ withinHours: false }, 'OUTSIDE_HOURS'],
    [{ availableFloatUsdt: d('16.999999') }, 'LOW_FLOAT'],
    [{ pendingReservedUsdt: d('0.000001') }, 'PENDING_CAP'],
    [{ openHeldTickets: 1 }, 'OPEN_TICKETS'],
    [{ hasRailAccount: false }, 'NO_RAIL_ACCOUNT'],
    [{ fairnessWeight: d(0) }, 'NO_WEIGHT'],
  ])('refuses %j as %s', (change, reason) => {
    expect(ineligibilityOf({ ...fit, ...change }, d(17))).toEqual([reason]);
  });

  it('takes the account with room that has waited longest', () => {
    const account = (id: string, change: object = {}) => ({
      id,
      dailyReceiveLimitLocal: null,
      monthlyReceiveLimitLocal: null,
      lastUsedAt: new Date('2027-01-01'),
      usedTodayLocal: d(0),
      usedMonthLocal: d(0),
      ...change,
    });
    const full = account('full', {
      lastUsedAt: null,
      dailyReceiveLimitLocal: d(100),
      usedTodayLocal: d(1),
    });
    const monthFull = account('month', {
      lastUsedAt: null,
      monthlyReceiveLimitLocal: d(99),
    });
    const fresh = account('fresh', { lastUsedAt: null });

    expect(pickRailAccount([account('used'), fresh], d(100))?.id).toBe('fresh');
    expect(
      pickRailAccount([full, monthFull, account('used')], d(100))?.id
    ).toBe('used');
    expect(pickRailAccount([full], d(100))).toBeNull();
  });
});
