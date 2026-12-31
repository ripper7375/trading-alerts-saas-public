/**
 * @jest-environment node
 *
 * UB-5b: the one scoring function of the sign-up guard (design §12.3). The table below is the
 * design's scenarios, by their ids. The hashes here are stand-ins (`h(...)`): the function only compares
 * them, and the guard's own test uses the real key ring.
 */

import {
  DEFAULT_SIGNUP_WEIGHTS,
  canonicalEmail,
  identityValue,
  scoreSignup,
  type SignupEntry,
  type SignupSignals,
} from '../../../packages/types/src/user-ban';

const NOW = new Date('2026-12-31T00:00:00.000Z');
const DAY_MS = 86_400_000;

const h = (value: string): string => `hash(${value})`;
const did = (id: string) => h(identityValue('did', id));
const fp = (digest: string) => h(identityValue('fp', digest));
const ip = (address: string) => h(identityValue('ip', address));
const email = (address: string) =>
  h(identityValue('email', canonicalEmail(address)));
const social = (subject: string) => h(identityValue('social', subject));

const entry = (
  kind: SignupEntry['kind'],
  valueHash: string,
  extra: Partial<SignupEntry> = {}
): SignupEntry => ({
  caseId: 'case-1',
  kind,
  valueHash,
  shared: false,
  createdAt: NOW,
  expiresAt:
    kind === 'IP' || kind === 'IP_PREFIX' || kind === 'ASN'
      ? new Date(NOW.getTime() + 365 * DAY_MS)
      : null,
  revokedAt: null,
  ...extra,
});

/** What a terminate records by default: the address prefix and the network number are not ticked. */
const BUNDLE: SignupEntry[] = [
  entry('DEVICE_ID', did('cookie-1')),
  entry('DEVICE_FP', fp('digest-1'), { osFamily: 'windows' }),
  entry('EMAIL', email('jane.doe@gmail.com')),
  entry('OAUTH_SUBJECT', social('google:1001')),
  entry('IP', ip('203.0.113.7'), { osFamily: 'windows', browser: 'chrome' }),
];

const NETWORK_ONLY: SignupEntry[] = [
  ...BUNDLE,
  entry('IP_PREFIX', h('ipp:203.0.113.0/24')),
  entry('ASN', h('asn:64500')),
];

const rules = {
  weights: DEFAULT_SIGNUP_WEIGHTS,
  blockScore: 90,
  reviewScore: 50,
  now: NOW,
};

interface Scenario {
  id: string;
  signals: SignupSignals;
  bundle?: SignupEntry[];
  score: number;
  decision: 'BLOCK' | 'REVIEW' | 'ALLOW';
}

const SCENARIOS: Scenario[] = [
  {
    id: 'S-1',
    signals: {
      fingerprintHashes: [fp('digest-1')],
      ipHashes: [ip('203.0.113.7')],
      emailHashes: [email('new@example.com')],
      osFamily: 'windows',
      browser: 'chrome',
    },
    score: 125,
    decision: 'BLOCK',
  },
  {
    id: 'S-2',
    signals: {
      fingerprintHashes: [fp('digest-1')],
      ipHashes: [ip('198.51.100.20')],
      emailHashes: [email('new@example.com')],
      osFamily: 'windows',
      browser: 'chrome',
    },
    score: 85,
    decision: 'REVIEW',
  },
  {
    id: 'S-3',
    signals: {
      deviceIdHashes: [did('cookie-1')],
      emailHashes: [email('new@example.com')],
    },
    score: 100,
    decision: 'BLOCK',
  },
  {
    id: 'S-4',
    signals: {
      emailHashes: [email('J.ane.Doe+other@GoogleMail.com')],
      ipHashes: [ip('198.51.100.20')],
      osFamily: 'macos',
      browser: 'safari',
    },
    score: 100,
    decision: 'BLOCK',
  },
  {
    id: 'S-5',
    signals: {
      oauthHashes: [social('google:1001')],
      emailHashes: [email('changed@example.com')],
    },
    score: 100,
    decision: 'BLOCK',
  },
  {
    id: 'S-6',
    signals: {
      fingerprintHashes: [fp('digest-of-another-machine')],
      ipHashes: [ip('203.0.113.7')],
      emailHashes: [email('colleague@example.com')],
      osFamily: 'windows',
      browser: 'chrome',
    },
    score: 40,
    decision: 'ALLOW',
  },
  {
    id: 'S-7',
    signals: {
      ipHashes: [ip('203.0.113.200')],
      ipPrefixHashes: [h('ipp:203.0.113.0/24')],
      asnHashes: [h('asn:64500')],
      emailHashes: [email('neighbour@example.com')],
      osFamily: 'android',
      browser: 'chrome',
    },
    bundle: NETWORK_ONLY,
    score: 10,
    decision: 'ALLOW',
  },
  {
    id: 'S-8',
    signals: {
      deviceIdHashes: [did('cookie-new')],
      fingerprintHashes: [fp('digest-new')],
      ipHashes: [ip('198.51.100.20')],
      emailHashes: [email('new@example.com')],
      osFamily: 'linux',
      browser: 'firefox',
    },
    score: 0,
    decision: 'ALLOW',
  },
];

describe('sign-up scoring: the design scenarios', () => {
  it.each(SCENARIOS)(
    '$id scores $score: $decision',
    ({ signals, bundle, score, decision }) => {
      expect(scoreSignup(signals, bundle ?? BUNDLE, rules)).toEqual({
        score,
        decision,
        caseIds: decision === 'ALLOW' ? [] : ['case-1'],
      });
    }
  );
});

describe('sign-up scoring: how matches combine', () => {
  const sameFpOtherOs: SignupSignals = {
    fingerprintHashes: [fp('digest-1')],
    osFamily: 'linux',
  };

  it('counts a fingerprint on another OS as the weaker factor only', () => {
    expect(scoreSignup(sameFpOtherOs, BUNDLE, rules).score).toBe(50);
  });

  it('does not take two unknown operating systems for the same one', () => {
    const unknown = [entry('DEVICE_FP', fp('digest-1'), { osFamily: 'other' })];
    const signals = { ...sameFpOtherOs, osFamily: 'other' };
    expect(scoreSignup(signals, unknown, rules).score).toBe(50);
  });

  it('counts one network factor once, the strongest one', () => {
    const signals: SignupSignals = {
      ipHashes: [ip('203.0.113.7')],
      ipPrefixHashes: [h('ipp:203.0.113.0/24')],
      osFamily: 'windows',
      browser: 'chrome',
    };
    expect(scoreSignup(signals, NETWORK_ONLY, rules).score).toBe(40);
  });

  it('counts the address alone when the browser differs', () => {
    const signals: SignupSignals = {
      ipHashes: [ip('203.0.113.7')],
      osFamily: 'windows',
      browser: 'firefox',
    };
    expect(scoreSignup(signals, BUNDLE, rules).score).toBe(20);
  });

  it('halves a shared entry', () => {
    const shared = [entry('DEVICE_ID', did('cookie-1'), { shared: true })];
    expect(
      scoreSignup({ deviceIdHashes: [did('cookie-1')] }, shared, rules)
    ).toEqual({ score: 50, decision: 'REVIEW', caseIds: ['case-1'] });
  });

  it('fades an address entry linearly over its life', () => {
    const halfway = [
      entry('IP', ip('203.0.113.7'), {
        createdAt: new Date(NOW.getTime() - 100 * DAY_MS),
        expiresAt: new Date(NOW.getTime() + 100 * DAY_MS),
      }),
    ];
    expect(
      scoreSignup({ ipHashes: [ip('203.0.113.7')] }, halfway, rules).score
    ).toBe(10);
  });

  it('does not fade an entry that has no end', () => {
    const old = [
      entry('EMAIL', email('jane.doe@gmail.com'), {
        createdAt: new Date(NOW.getTime() - 3_000 * DAY_MS),
      }),
    ];
    expect(
      scoreSignup({ emailHashes: [email('jane.doe@gmail.com')] }, old, rules)
        .score
    ).toBe(100);
  });

  it.each([
    ['revoked', { revokedAt: NOW }],
    ['expired', { expiresAt: new Date(NOW.getTime() - 1) }],
  ])('ignores a %s entry', (_name, extra) => {
    const gone = [entry('DEVICE_ID', did('cookie-1'), extra)];
    expect(
      scoreSignup({ deviceIdHashes: [did('cookie-1')] }, gone, rules)
    ).toEqual({ score: 0, decision: 'ALLOW', caseIds: [] });
  });

  it('matches a hash only against an entry of its own kind', () => {
    const asEmail = [entry('EMAIL', did('cookie-1'))];
    expect(
      scoreSignup({ deviceIdHashes: [did('cookie-1')] }, asEmail, rules).score
    ).toBe(0);
  });

  it('scores each case on its own and takes the highest', () => {
    const two = [
      entry('DEVICE_FP', fp('digest-1'), {
        caseId: 'case-a',
        osFamily: 'windows',
      }),
      entry('IP', ip('203.0.113.7'), { caseId: 'case-b' }),
    ];
    const signals: SignupSignals = {
      fingerprintHashes: [fp('digest-1')],
      ipHashes: [ip('203.0.113.7')],
      osFamily: 'windows',
    };
    // 85 and 20 from two different people never add up to a block.
    expect(scoreSignup(signals, two, rules)).toEqual({
      score: 85,
      decision: 'REVIEW',
      caseIds: ['case-a'],
    });
  });

  it('names every case that reached review, strongest first', () => {
    const two = [
      entry('DEVICE_FP', fp('digest-1'), {
        caseId: 'case-a',
        osFamily: 'windows',
      }),
      entry('EMAIL', email('jane.doe@gmail.com'), { caseId: 'case-b' }),
    ];
    const signals: SignupSignals = {
      fingerprintHashes: [fp('digest-1')],
      emailHashes: [email('jane.doe@gmail.com')],
      osFamily: 'windows',
    };
    expect(scoreSignup(signals, two, rules).caseIds).toEqual([
      'case-b',
      'case-a',
    ]);
  });
});

describe('canonicalEmail', () => {
  it.each([
    ['  Jane@Example.COM ', 'jane@example.com'],
    ['jane+news@example.com', 'jane@example.com'],
    ['j.a.n.e@example.com', 'j.a.n.e@example.com'],
    ['J.Ane+x@GoogleMail.com', 'jane@gmail.com'],
    ['+only@example.com', '+only@example.com'],
    ['not-an-address', 'not-an-address'],
  ])('reads %j as %j', (raw, canonical) => {
    expect(canonicalEmail(raw)).toBe(canonical);
  });
});
