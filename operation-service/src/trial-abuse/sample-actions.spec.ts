/**
 * Order T2c: what the free sample review may do by itself with one cluster. Pure decisions; the
 * writes are in `sample-action.executor.spec.ts`.
 */

import {
  END_SCENARIOS,
  type EndScenario,
} from '../../test/end-refusal-scenarios';

import {
  endRefusal,
  planSampleActions,
  type PlanInput,
  type SampleAccountState,
} from './sample-actions';
import {
  SAME_DEVICE,
  SAME_TRAITS_AND_NETWORK,
  type AccountLink,
} from './sample-clusters';

const DAY_MS = 86_400_000;
const NOW = new Date('2027-03-10T12:00:00Z');
const inDays = (n: number): Date => new Date(NOW.getTime() + n * DAY_MS);

const state = (over: Partial<SampleAccountState> = {}): SampleAccountState => ({
  role: 'USER',
  tier: 'PRO',
  trialStatus: 'ACTIVE',
  trialEndDate: inDays(3),
  sampleEndsAt: inDays(3),
  slipInReview: false,
  ...over,
});

/** The sample ran out and the expiry job has moved the account back. */
const over = (): SampleAccountState =>
  state({
    tier: 'FREE',
    trialStatus: 'EXPIRED',
    trialEndDate: inDays(-3),
    sampleEndsAt: inDays(-3),
  });

const link = (
  a: string,
  b: string,
  reason: string,
  strength: AccountLink['strength'] = 'strong'
): AccountLink => ({ userIds: [a, b], strength, reason });

const cookie = (a: string, b: string): AccountLink => link(a, b, SAME_DEVICE);
const traits = (a: string, b: string): AccountLink =>
  link(a, b, SAME_TRAITS_AND_NETWORK);
const oneAfterTheOther = (a: string, b: string): AccountLink =>
  link(
    a,
    b,
    'same device characteristics, one sample after the other',
    'medium'
  );

interface Case {
  members?: string[];
  links: AccountLink[];
  states?: Record<string, SampleAccountState>;
  exempt?: string[];
  decided?: string[];
  minBan?: number;
  left?: number;
}

function plan(given: Case) {
  const members = given.members ?? [
    ...new Set(given.links.flatMap((l) => l.userIds)),
  ];
  const input: PlanInput = {
    memberIds: members,
    links: given.links,
    exemptReasons: given.exempt ?? [],
    states: new Map(members.map((id) => [id, given.states?.[id] ?? state()])),
    decided: new Set(given.decided ?? []),
    minBanClusterSize: given.minBan ?? 3,
    actionsLeft: given.left ?? 5,
    now: NOW,
  };
  return planSampleActions(input);
}

const endOnly = (userId: string) => ({ userId, end: true, ban: false });
const endAndBan = (userId: string) => ({ userId, end: true, ban: true });
const banOnly = (userId: string) => ({ userId, end: false, ban: true });

const THREE_COOKIE = [
  cookie('u1', 'u2'),
  cookie('u1', 'u3'),
  cookie('u2', 'u3'),
];

describe('the refusals shared with the Admin button', () => {
  const of = (scenario: EndScenario) => {
    const grant =
      scenario.grant === null
        ? null
        : { path: 'sample_code', endsInDays: 3, ...scenario.grant };
    const trialEnds =
      scenario.trialEndsInDays === undefined ? 3 : scenario.trialEndsInDays;
    return endRefusal({
      first: scenario.first ?? false,
      exempt: scenario.exempt ?? false,
      state: state({
        role: scenario.role ?? 'USER',
        tier: scenario.tier ?? 'PRO',
        trialStatus: scenario.trialStatus ?? 'ACTIVE',
        trialEndDate: trialEnds === null ? null : inDays(trialEnds),
        sampleEndsAt:
          grant?.path === 'sample_code' ? inDays(grant.endsInDays) : null,
        slipInReview: scenario.slip ?? false,
      }),
      now: NOW,
    });
  };

  it.each(END_SCENARIOS.map((s) => [s.name, s] as const))(
    '%s',
    (_name, scenario) => {
      expect(of(scenario)).toBe(scenario.refusal);
    }
  );

  it('refuses an account nothing is known about', () => {
    expect(
      endRefusal({ first: false, exempt: false, state: undefined, now: NOW })
    ).toBe('STAFF_ACCOUNT');
  });
});

describe('the thresholds: same device', () => {
  it('2 accounts: ends the newer sample, bans nobody', () => {
    expect(plan({ links: [cookie('u1', 'u2')] })).toEqual({
      blocked: null,
      actions: [endOnly('u2')],
      overLimit: [],
    });
  });

  it('3 accounts: ends and bans accounts 2 to n, keeps the first', () => {
    expect(plan({ links: THREE_COOKIE }).actions).toEqual([
      endAndBan('u2'),
      endAndBan('u3'),
    ]);
  });

  it('bans an account whose own sample has already finished', () => {
    const result = plan({ links: THREE_COOKIE, states: { u2: over() } });

    expect(result.actions).toEqual([banOnly('u2'), endAndBan('u3')]);
  });

  it('takes the smallest ban size from the settings', () => {
    expect(plan({ links: THREE_COOKIE, minBan: 4 }).actions).toEqual([
      endOnly('u2'),
      endOnly('u3'),
    ]);
  });
});

describe('the thresholds: same characteristics and network', () => {
  it('2 accounts: ends the newer sample', () => {
    expect(plan({ links: [traits('u1', 'u2')] }).actions).toEqual([
      endOnly('u2'),
    ]);
  });

  it('3 accounts: ends the newer samples and leaves the ban to Admin', () => {
    const result = plan({
      links: [traits('u1', 'u2'), traits('u1', 'u3'), traits('u2', 'u3')],
    });

    expect(result.actions).toEqual([endOnly('u2'), endOnly('u3')]);
  });
});

describe('the thresholds: one sample after the other on another network', () => {
  it.each([
    ['2 accounts', [oneAfterTheOther('u1', 'u2')]],
    [
      '3 accounts',
      [oneAfterTheOther('u1', 'u2'), oneAfterTheOther('u2', 'u3')],
    ],
  ])('%s: nothing, Admin decides', (_label, links) => {
    expect(plan({ links }).actions).toEqual([]);
  });
});

describe('a mixed cluster', () => {
  it('counts only the accounts joined by the device alone for a ban', () => {
    const result = plan({ links: [...THREE_COOKIE, traits('u3', 'u4')] });

    expect(result.actions).toEqual([
      endAndBan('u2'),
      endAndBan('u3'),
      endOnly('u4'),
    ]);
  });

  it('does not add two device pairs together', () => {
    const result = plan({
      links: [cookie('u1', 'u2'), traits('u2', 'u3'), cookie('u3', 'u4')],
    });

    expect(result.actions).toEqual([
      endOnly('u2'),
      endOnly('u3'),
      endOnly('u4'),
    ]);
  });

  it('bans no one when two share the device and a third only the traits', () => {
    const result = plan({
      links: [cookie('u1', 'u2'), traits('u2', 'u3')],
    });

    expect(result.actions).toEqual([endOnly('u2'), endOnly('u3')]);
  });

  it('keeps the first of the device group when an older account is medium', () => {
    const result = plan({
      members: ['u1', 'u2', 'u3', 'u4'],
      links: [
        oneAfterTheOther('u1', 'u2'),
        cookie('u2', 'u3'),
        cookie('u2', 'u4'),
      ],
    });

    expect(result.actions).toEqual([endAndBan('u3'), endAndBan('u4')]);
  });

  it('does not ban an old device group because a later account is running', () => {
    const result = plan({
      members: ['u1', 'u2', 'u3', 'u4'],
      links: [...THREE_COOKIE, oneAfterTheOther('u3', 'u4')],
      states: { u1: over(), u2: over(), u3: over() },
    });

    expect(result.actions).toEqual([]);
  });
});

describe('who is left alone', () => {
  it('does nothing for a cluster with an exemption', () => {
    expect(plan({ links: THREE_COOKIE, exempt: ['paying account'] })).toEqual({
      blocked: 'exempt',
      actions: [],
      overLimit: [],
    });
  });

  it('does nothing for the cluster when any account has a slip in review', () => {
    expect(
      plan({
        links: THREE_COOKIE,
        states: { u1: state({ slipInReview: true }) },
      })
    ).toEqual({
      blocked: 'payment slip in review',
      actions: [],
      overLimit: [],
    });
  });

  it('acts only while the newest sample is running', () => {
    expect(plan({ links: THREE_COOKIE, states: { u3: over() } })).toEqual({
      blocked: 'newest sample not running',
      actions: [],
      overLimit: [],
    });
  });

  it('never touches an account an earlier decision covers', () => {
    const result = plan({ links: THREE_COOKIE, decided: ['u2'] });

    expect(result.actions).toEqual([endAndBan('u3')]);
  });

  it('does nothing when every account has been decided on', () => {
    expect(
      plan({ links: THREE_COOKIE, decided: ['u2', 'u3'] }).actions
    ).toEqual([]);
  });

  it('neither ends nor bans a staff account', () => {
    const result = plan({
      links: THREE_COOKIE,
      states: { u2: state({ role: 'SUPPORT' }) },
    });

    expect(result.actions).toEqual([endAndBan('u3')]);
  });
});

describe('the daily limit', () => {
  it('takes the older accounts first and names the rest', () => {
    const result = plan({ links: THREE_COOKIE, left: 1 });

    expect(result.actions).toEqual([endAndBan('u2')]);
    expect(result.overLimit).toEqual(['u3']);
  });

  it('acts on nobody once the limit is used up', () => {
    const result = plan({ links: THREE_COOKIE, left: 0 });

    expect(result.actions).toEqual([]);
    expect(result.overLimit).toEqual(['u2', 'u3']);
  });

  it('does not spend the limit on an account it would not touch', () => {
    const result = plan({ links: THREE_COOKIE, decided: ['u2'], left: 1 });

    expect(result.actions).toEqual([endAndBan('u3')]);
    expect(result.overLimit).toEqual([]);
  });
});
