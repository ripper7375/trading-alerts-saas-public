/**
 * @jest-environment node
 *
 * UB-5b: the sign-up guard that both sign-up paths run, with the real key ring and an in-memory
 * store. `off` must do nothing, and no failure may refuse a sign-up.
 */

import { randomBytes } from 'crypto';

import {
  canonicalEmail,
  identityValue,
  socialSubject,
  type SignupEntry,
} from '../../../packages/types/src/user-ban';
import {
  checkSignup,
  parseKeyring,
  readDeviceIdCookie,
  readDigestCookieValue,
  type SignupAttempt,
  type SignupBlockRecord,
  type SignupGuardStore,
  type UbKeyring,
} from '../../../packages/types/src/user-ban-server';
import { canonicalSampleEmail } from '@/lib/sample-code/redeem';

jest.mock('@/lib/db/prisma', () => ({ prisma: {} }));
jest.mock('@/lib/redis/client', () => ({ getRedisClient: jest.fn() }));

const NOW = new Date('2026-12-31T00:00:00.000Z');
const K1 = randomBytes(32).toString('base64');
const K2 = randomBytes(32).toString('base64');
const ringOf = (active: string, keys: Record<string, string>): UbKeyring =>
  parseKeyring({ UB_KEYRING: JSON.stringify({ active, keys }) });
const ring = ringOf('k1', { k1: K1 });

const DEVICE_ID = 'AbCdEfGhIjKlMnOpQrStUv';
const DIGEST = 'a'.repeat(64);

const hashUnder = (keyring: UbKeyring, value: string): string =>
  keyring.hmacIdentifier(value).hash;

const entry = (
  kind: SignupEntry['kind'],
  value: string,
  extra: Partial<SignupEntry> = {}
): SignupEntry => ({
  caseId: 'case-1',
  kind,
  valueHash: hashUnder(ring, value),
  shared: false,
  createdAt: new Date(NOW.getTime() - 86_400_000),
  expiresAt: null,
  revokedAt: null,
  ...extra,
});

const BLOCKED_EMAIL = entry('EMAIL', identityValue('email', 'jane@gmail.com'));

interface Fake extends SignupGuardStore {
  events: SignupBlockRecord[];
  asked: string[][];
  /** E-mail hashes an admin allowed. */
  allowed: string[];
}

function storeWith(
  rows: SignupEntry[],
  config: Record<string, string> = { 'user_ban.signup_guard': 'enforce' },
  overrides: Partial<SignupGuardStore> = {}
): Fake {
  const events: SignupBlockRecord[] = [];
  const asked: string[][] = [];
  const allowed: string[] = [];
  return {
    events,
    asked,
    allowed,
    configValues: async () => new Map(Object.entries(config)),
    liveRows: async (hashes) => {
      asked.push([...hashes]);
      return rows.filter((row) => hashes.includes(row.valueHash));
    },
    hasAllowance: async (emailHashes) =>
      emailHashes.some((hash) => allowed.includes(hash)),
    recordEvent: async (record) => {
      events.push(record);
    },
    refusalsStopped: async () => false,
    ...overrides,
  };
}

const attempt: SignupAttempt = {
  provider: 'credentials',
  email: 'J.ane+x@googlemail.com',
};

const onError = jest.fn();
const run = (
  store: SignupGuardStore,
  input: SignupAttempt = attempt,
  keyring: () => UbKeyring = () => ring
) => checkSignup(store, keyring, input, onError, NOW);

beforeEach(() => onError.mockClear());

describe('sign-up guard: switched off', () => {
  it.each([
    ['no row', {}],
    ['off', { 'user_ban.signup_guard': 'off' }],
    ['a word it does not know', { 'user_ban.signup_guard': 'on' }],
  ])('does nothing for %s: no key, no list, no event', async (_name, cfg) => {
    const store = storeWith([BLOCKED_EMAIL], cfg);
    const keyring = jest.fn(() => ring);

    expect(await run(store, attempt, keyring)).toEqual({ refused: false });
    expect(keyring).not.toHaveBeenCalled();
    expect(store.asked).toEqual([]);
    expect(store.events).toEqual([]);
    expect(onError).not.toHaveBeenCalled();
  });
});

describe('sign-up guard: enforce and shadow', () => {
  it('refuses a match and records what matched, not who', async () => {
    const store = storeWith([BLOCKED_EMAIL]);

    const verdict = await run(store);

    expect(verdict.refused).toBe(true);
    const [event] = store.events;
    expect(verdict).toEqual({ refused: true, ref: event!.ref });
    expect(event!.ref).toMatch(/^SB-[0-9A-HJKMNP-TV-Z]{6}$/);
    expect(event).toEqual({
      ref: event!.ref,
      decision: 'BLOCK',
      score: 100,
      caseIds: ['case-1'],
      provider: 'credentials',
      emailHash: BLOCKED_EMAIL.valueHash,
      didHash: null,
      ipHash: null,
      kid: 'k1',
    });
    expect(JSON.stringify(store.events)).not.toContain('gmail');
  });

  it('records the same event in shadow and lets the person through', async () => {
    const store = storeWith([BLOCKED_EMAIL], {
      'user_ban.signup_guard': 'shadow',
    });

    expect(await run(store)).toEqual({
      refused: false,
      eventRef: store.events[0]!.ref,
    });
    expect(store.events[0]!.decision).toBe('BLOCK');
  });

  it('lets a review through and records it', async () => {
    const store = storeWith([
      entry('DEVICE_FP', identityValue('fp', DIGEST), {
        osFamily: 'windows',
      }),
    ]);

    const verdict = await run(store, {
      provider: 'credentials',
      email: 'new@example.com',
      digestCookie: ring.signCookieValue(DIGEST),
      osFamily: 'windows',
      browser: 'chrome',
      ip: '203.0.113.9',
    });

    expect(verdict).toEqual({
      refused: false,
      eventRef: store.events[0]!.ref,
    });
    expect(store.events[0]).toMatchObject({
      decision: 'REVIEW',
      score: 85,
      ipHash: hashUnder(ring, identityValue('ip', '203.0.113.9')),
    });
  });

  it('writes nothing for a sign-up that matches nothing', async () => {
    const store = storeWith([BLOCKED_EMAIL]);

    expect(
      await run(store, { provider: 'credentials', email: 'a@example.com' })
    ).toEqual({ refused: false });
    expect(store.events).toEqual([]);
  });

  it('refuses a signed device cookie of a terminated account', async () => {
    const store = storeWith([
      entry('DEVICE_ID', identityValue('did', DEVICE_ID)),
    ]);

    const verdict = await run(store, {
      provider: 'credentials',
      email: 'new@example.com',
      deviceCookie: ring.signCookieValue(DEVICE_ID),
    });

    expect(verdict.refused).toBe(true);
    expect(store.events[0]!.didHash).toBe(
      hashUnder(ring, identityValue('did', DEVICE_ID))
    );
  });

  it('ignores a device cookie this server did not sign', async () => {
    const store = storeWith([
      entry('DEVICE_ID', identityValue('did', DEVICE_ID)),
    ]);

    const verdict = await run(store, {
      provider: 'credentials',
      email: 'new@example.com',
      deviceCookie: `${DEVICE_ID}.k1.forged`,
    });

    expect(verdict).toEqual({ refused: false });
    expect(store.events).toEqual([]);
  });

  it('matches a social account by the id its provider gave it', async () => {
    const store = storeWith([
      entry(
        'OAUTH_SUBJECT',
        identityValue('social', socialSubject('google', '1001'))
      ),
    ]);

    const verdict = await run(store, {
      provider: 'google',
      email: 'changed@example.com',
      providerAccountId: '1001',
    });

    expect(verdict.refused).toBe(true);
    expect(store.events[0]!.provider).toBe('google');
  });

  it('still matches an entry made before the key was rotated', async () => {
    const store = storeWith([BLOCKED_EMAIL]);
    const rotated = ringOf('k2', { k1: K1, k2: K2 });

    expect((await run(store, attempt, () => rotated)).refused).toBe(true);
    expect(store.events[0]!.kid).toBe('k2');
  });

  it('uses the stored weights and thresholds', async () => {
    const store = storeWith([BLOCKED_EMAIL], {
      'user_ban.signup_guard': 'enforce',
      'user_ban.signup.block_score': '101',
    });

    expect((await run(store)).refused).toBe(false);
    expect(store.events[0]!.decision).toBe('REVIEW');
  });
});

describe('sign-up guard: an address an admin allowed (UB-5c)', () => {
  const EMAIL_HASH = BLOCKED_EMAIL.valueHash;

  it('lets it through and still records it, marked as allowed', async () => {
    const store = storeWith([BLOCKED_EMAIL]);
    store.allowed.push(EMAIL_HASH);

    const verdict = await run(store);

    expect(verdict).toEqual({
      refused: false,
      eventRef: store.events[0]!.ref,
    });
    expect(store.events).toEqual([
      expect.objectContaining({ decision: 'BLOCK', status: 'ALLOWED' }),
    ]);
  });

  it('does not open for the device alone', async () => {
    const store = storeWith([
      entry('DEVICE_ID', identityValue('did', DEVICE_ID)),
    ]);
    // Another address was allowed; this one signs up from the same blocked device.
    store.allowed.push(hashUnder(ring, identityValue('email', 'a@b.co')));

    const verdict = await run(store, {
      provider: 'credentials',
      email: 'other@example.com',
      deviceCookie: ring.signCookieValue(DEVICE_ID),
    });

    expect(verdict.refused).toBe(true);
    expect(store.events[0]).not.toHaveProperty('status');
  });

  it('asks about the e-mail only, under every known key', async () => {
    const rotated = ringOf('k2', { k1: K1, k2: K2 });
    const hasAllowance = jest.fn(async (hashes: readonly string[]) =>
      hashes.includes(EMAIL_HASH)
    );
    const store = storeWith([BLOCKED_EMAIL], undefined, { hasAllowance });

    const verdict = await run(
      store,
      { ...attempt, deviceCookie: ring.signCookieValue(DEVICE_ID) },
      () => rotated
    );

    expect(verdict.refused).toBe(false);
    expect(hasAllowance).toHaveBeenCalledWith(
      rotated
        .hmacCandidates(identityValue('email', 'jane@gmail.com'))
        .map((candidate) => candidate.hash),
      NOW
    );
  });

  it('asks only when a sign-up would be refused', async () => {
    const hasAllowance = jest.fn(async () => true);
    const review = storeWith([BLOCKED_EMAIL], {
      'user_ban.signup_guard': 'enforce',
      'user_ban.signup.block_score': '101',
    });
    review.hasAllowance = hasAllowance;

    await run(review);

    expect(hasAllowance).not.toHaveBeenCalled();
    expect(review.events[0]).not.toHaveProperty('status');
  });
});

describe('sign-up guard: it never stops a sign-up by failing', () => {
  it('does not refuse while the kill switch is set, and still records', async () => {
    const store = storeWith([BLOCKED_EMAIL], undefined, {
      refusalsStopped: async () => true,
    });

    expect(await run(store)).toEqual({
      refused: false,
      eventRef: store.events[0]!.ref,
    });
  });

  const boom = async (): Promise<never> => {
    throw new Error('down');
  };

  it.each([
    ['the settings', { configValues: boom }],
    ['the list', { liveRows: boom }],
    ['the allowances', { hasAllowance: boom }],
    ['the event write', { recordEvent: boom }],
    ['the kill switch', { refusalsStopped: boom }],
  ] as const)(
    'lets the sign-up on when %s cannot be reached',
    async (_n, o) => {
      const store = storeWith([BLOCKED_EMAIL], undefined, o);

      expect((await run(store)).refused).toBe(false);
      expect(onError).toHaveBeenCalledTimes(1);
    }
  );

  it('lets the sign-up on when there is no key ring', async () => {
    const store = storeWith([BLOCKED_EMAIL]);

    const verdict = await run(store, attempt, () => parseKeyring({}));

    expect(verdict).toEqual({ refused: false });
    expect(onError).toHaveBeenCalledTimes(1);
  });
});

describe('the values the two cookies carry', () => {
  it('reads each only as what it is', () => {
    const deviceCookie = ring.signCookieValue(DEVICE_ID);
    const digestCookie = ring.signCookieValue(DIGEST);

    expect(readDeviceIdCookie(ring, deviceCookie)).toBe(DEVICE_ID);
    expect(readDigestCookieValue(ring, digestCookie)).toBe(DIGEST);
    expect(readDeviceIdCookie(ring, digestCookie)).toBeNull();
    expect(readDigestCookieValue(ring, deviceCookie)).toBeNull();
    expect(readDeviceIdCookie(ring, undefined)).toBeNull();
  });
});

describe('one form of an e-mail address', () => {
  it.each([
    'Jane@Example.COM',
    ' j.ane+x@googlemail.com ',
    'j.a.n.e+1@example.co.th',
    '+only@example.com',
    'not-an-address',
  ])('agrees with the free sample rule for %j', (raw) => {
    expect(canonicalEmail(raw)).toBe(canonicalSampleEmail(raw));
  });
});
