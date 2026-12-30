/**
 * Order T2a: which free-sample accounts belong together, who is left to Admin, and what each rule
 * would do. The scenario ids (A6, A7, A8, A10) are the order's.
 */

import {
  findSampleClusters,
  type AccountFacts,
  type SampleRedemption,
} from './sample-clusters';

const DAY_MS = 86_400_000;
const START = Date.parse('2027-01-01T00:00:00Z');
const day = (n: number): Date => new Date(START + n * DAY_MS);

/** A redemption that shares nothing with any other unless a value says so. */
function sample(
  userId: string,
  redeemedOnDay: number,
  values: Partial<SampleRedemption> = {}
): SampleRedemption {
  return {
    userId,
    redeemedAt: day(redeemedOnDay),
    endsAt: day(redeemedOnDay + 7),
    deviceHash: `device-${userId}`,
    traitHash: `traits-${userId}`,
    osFamily: 'windows',
    ipHash: `ip-${userId}`,
    ipPrefixHash: `net-${userId}`,
    ...values,
  };
}

const NOBODY: AccountFacts = {
  admin: false,
  affiliate: false,
  reseller: false,
  paying: false,
  listed: false,
};

function factsFor(
  redemptions: SampleRedemption[],
  special: Record<string, Partial<AccountFacts>> = {}
): Map<string, AccountFacts> {
  return new Map(
    redemptions.map((row) => [
      row.userId,
      { ...NOBODY, ...special[row.userId] },
    ])
  );
}

const OPTIONS = {
  successionDays: 14,
  maxClusterSize: 50,
  minBanClusterSize: 3,
};

const find = (
  redemptions: SampleRedemption[],
  special: Record<string, Partial<AccountFacts>> = {},
  options = OPTIONS
) => findSampleClusters(redemptions, factsFor(redemptions, special), options);

/** Two accounts on what looks like one computer and network. */
const twins = (): SampleRedemption[] => [
  sample('u1', 1, { traitHash: 't', ipHash: 'ip', ipPrefixHash: 'net' }),
  sample('u2', 3, { traitHash: 't', ipHash: 'ip', ipPrefixHash: 'net' }),
];

describe('free sample clusters: who belongs together', () => {
  it('finds nothing between accounts with nothing in common', () => {
    expect(find([sample('u1', 1), sample('u2', 2)])).toEqual([]);
  });

  it('A7: leaves eight people on one Wi-Fi alone', () => {
    const seminar = Array.from({ length: 8 }, (_, i) =>
      sample(`u${i}`, 1, { ipHash: 'hall', ipPrefixHash: 'hall-net' })
    );

    expect(find(seminar)).toEqual([]);
  });

  it('A8: joins two like accounts on one network', () => {
    expect(find(twins())).toEqual([
      {
        memberIds: ['u1', 'u2'],
        links: [
          {
            userIds: ['u1', 'u2'],
            strength: 'strong',
            reason: 'same device characteristics and network',
          },
        ],
        notCounted: [],
        rule: 'UB-TRIAL-002',
        wouldDo: 'end the newer sample (account u2)',
        exemptReasons: [],
      },
    ]);
  });

  it('A8 variant: the other network value', () => {
    const redemptions = [
      sample('u1', 1, { traitHash: 't', ipPrefixHash: 'net' }),
      sample('u2', 3, { traitHash: 't', ipPrefixHash: 'net' }),
    ];

    expect(find(redemptions)).toHaveLength(1);
  });

  it('case: one device, 79 days apart', () => {
    const redemptions = [
      sample('u1', 1, { deviceHash: 'd', traitHash: null, osFamily: null }),
      sample('u2', 80, { deviceHash: 'd', traitHash: null, osFamily: null }),
    ];

    expect(find(redemptions)[0]!.links).toEqual([
      { userIds: ['u1', 'u2'], strength: 'strong', reason: 'same device' },
    ]);
  });

  it('case: another operating system', () => {
    const redemptions = [
      sample('u1', 1, { traitHash: 't', ipHash: 'ip' }),
      sample('u2', 3, { traitHash: 't', ipHash: 'ip', osFamily: 'ios' }),
    ];

    expect(find(redemptions)).toEqual([]);
  });

  it('never treats two missing values as equal', () => {
    const blank = (userId: string) =>
      sample(userId, 1, {
        deviceHash: null,
        traitHash: null,
        osFamily: null,
        ipHash: null,
        ipPrefixHash: null,
      });

    expect(find([blank('u1'), blank('u2')])).toEqual([]);
  });

  it('A6: makes one cluster of a chain, oldest first', () => {
    const redemptions = [
      sample('u3', 20, { traitHash: 't', ipHash: 'ip' }),
      sample('u1', 1, { deviceHash: 'd' }),
      sample('u2', 10, { deviceHash: 'd', traitHash: 't', ipHash: 'ip' }),
    ];

    const [cluster] = find(redemptions);

    expect(cluster!.memberIds).toEqual(['u1', 'u2', 'u3']);
    // too few under the stricter rule: no ban
    expect(cluster!.rule).toBeNull();
    expect(cluster!.wouldDo).toBe(
      'end the newer samples (accounts u2, u3); Admin decides a ban'
    );
  });

  it('would ban accounts 2 to n of three or more on one device', () => {
    const three = ['u1', 'u2', 'u3'].map((id, i) =>
      sample(id, i, { deviceHash: 'd' })
    );

    expect(find(three)[0]).toMatchObject({
      rule: 'UB-TRIAL-003',
      wouldDo: 'end the samples of and ban accounts u2, u3',
    });
    expect(
      find(three, {}, { ...OPTIONS, minBanClusterSize: 4 })[0]!.rule
    ).toBeNull();
  });

  it('would leave a cluster of the follow-on rule alone to Admin', () => {
    const pair = [
      sample('u1', 1, { traitHash: 't' }),
      sample('u2', 10, { traitHash: 't' }),
    ];

    expect(find(pair)[0]).toMatchObject({
      rule: null,
      wouldDo: 'nothing: Admin decides',
    });
  });

  it('keeps separate groups apart, the older one first', () => {
    const redemptions = [
      sample('u4', 8, { deviceHash: 'e' }),
      sample('u3', 7, { deviceHash: 'e' }),
      sample('u2', 2, { deviceHash: 'd' }),
      sample('u1', 1, { deviceHash: 'd' }),
    ];

    expect(find(redemptions).map((cluster) => cluster.memberIds)).toEqual([
      ['u1', 'u2'],
      ['u3', 'u4'],
    ]);
  });
});

describe('free sample clusters: medium link cases', () => {
  // u1's sample ran from day 1 to day 8
  const pair = (secondDay: number, first: Partial<SampleRedemption> = {}) => [
    sample('u1', 1, { traitHash: 't', ...first }),
    sample('u2', secondDay, { traitHash: 't' }),
  ];

  it.each([8, 15, 22])('next sample on day %i: joined', (n) => {
    const [cluster] = find(pair(n));

    expect(cluster!.links).toEqual([
      {
        userIds: ['u1', 'u2'],
        strength: 'medium',
        reason: 'same device characteristics, one sample after the other',
      },
    ]);
  });

  it.each([1, 7, 23, 60])('next sample on day %i: apart', (n) => {
    expect(find(pair(n))).toEqual([]);
  });

  it('no end date on the older sample: apart', () => {
    expect(find(pair(10, { endsAt: null }))).toEqual([]);
  });

  it('takes the window from the settings', () => {
    expect(find(pair(10), {}, { ...OPTIONS, successionDays: 1 })).toEqual([]);
    expect(find(pair(40), {}, { ...OPTIONS, successionDays: 32 })).toHaveLength(
      1
    );
  });
});

describe('free sample clusters: what is only shown', () => {
  it('lists a weak link beside the cluster without joining it', () => {
    const redemptions = [...twins(), sample('u9', 4, { ipHash: 'ip' })];

    const [cluster] = find(redemptions);

    expect(cluster!.memberIds).toEqual(['u1', 'u2']);
    expect(cluster!.notCounted).toEqual([
      {
        userIds: ['u1', 'u9'],
        strength: 'weak',
        reason: 'same IP address and operating system',
      },
      {
        userIds: ['u2', 'u9'],
        strength: 'weak',
        reason: 'same IP address and operating system',
      },
    ]);
  });

  it('lists a medium link that did not count', () => {
    const redemptions = [...twins(), sample('u9', 70, { traitHash: 't' })];

    const [cluster] = find(redemptions);

    expect(cluster!.memberIds).toEqual(['u1', 'u2']);
    expect(cluster!.notCounted.map((link) => link.strength)).toEqual([
      'medium',
      'medium',
    ]);
  });
});

describe('free sample clusters: left to Admin', () => {
  it.each<[keyof AccountFacts, string]>([
    ['paying', 'paying account'],
    ['admin', 'admin account'],
    ['affiliate', 'affiliate account'],
    ['reseller', 'reseller account'],
    ['listed', 'on an exempt list'],
  ])('A10: one %s member exempts the whole cluster', (fact, reason) => {
    const [cluster] = find(twins(), { u1: { [fact]: true } });

    expect(cluster!.exemptReasons).toEqual([reason]);
    expect(cluster!.wouldDo).toBe('nothing: Admin review only');
  });

  it('names every reason once', () => {
    const [cluster] = find(twins(), {
      u1: { paying: true, admin: true },
      u2: { paying: true },
    });

    expect(cluster!.exemptReasons).toEqual(['paying account', 'admin account']);
  });

  it('exempts a cluster above the limit, not one at it', () => {
    const three = ['u1', 'u2', 'u3'].map((id, i) =>
      sample(id, i, { deviceHash: 'd' })
    );

    expect(
      find(three, {}, { ...OPTIONS, maxClusterSize: 2 })[0]!.exemptReasons
    ).toEqual(['more accounts than the limit']);
    expect(
      find(three, {}, { ...OPTIONS, maxClusterSize: 3 })[0]!.exemptReasons
    ).toEqual([]);
  });

  it('exempts a cluster holding an account it knows nothing about', () => {
    const redemptions = twins();
    const facts = factsFor(redemptions);
    facts.delete('u2');

    const [cluster] = findSampleClusters(redemptions, facts, OPTIONS);

    expect(cluster!.exemptReasons).toEqual(['account not found']);
  });
});
