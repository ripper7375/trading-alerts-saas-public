/**
 * @jest-environment node
 *
 * UB-1b: the user-ban key ring (`@trading-alerts/types/user-ban-server`, design v1.2 §15.3).
 *
 * Every key below is a TEST FIXTURE built at run time from a counting byte pattern: not a secret,
 * never a value that exists anywhere else. The expected hashes were computed with an independent
 * HKDF and HMAC implementation (Python `hmac` and `hashlib`), so the known-answer tests do not
 * only agree with themselves.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  UbKeyringError,
  UB_KEYRING_ENV,
  parseKeyring,
} from '../../../packages/types/src/user-ban-server';

const FIXTURE_KEY_ONE = Buffer.from(
  Array.from({ length: 32 }, (_, i) => i)
).toString('base64');
const FIXTURE_KEY_TWO = Buffer.from(
  Array.from({ length: 32 }, (_, i) => 32 + i)
).toString('base64');
const FIXTURE_COOKIE_ID = 'AAAAAAAAAAAAAAAAAAAAAA';

function ring(doc: unknown): Record<string, string> {
  return { [UB_KEYRING_ENV]: JSON.stringify(doc) };
}

const ONE_KEY = ring({ active: 'k1', keys: { k1: FIXTURE_KEY_ONE } });
const TWO_KEYS_K1_ACTIVE = ring({
  active: 'k1',
  keys: { k1: FIXTURE_KEY_ONE, k2: FIXTURE_KEY_TWO },
});
const TWO_KEYS_K2_ACTIVE = ring({
  active: 'k2',
  keys: { k1: FIXTURE_KEY_ONE, k2: FIXTURE_KEY_TWO },
});

function captureError(fn: () => unknown): UbKeyringError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(UbKeyringError);
    return error as UbKeyringError;
  }
  throw new Error('expected the call to throw');
}

describe('parseKeyring: known answers', () => {
  it('derives the three purpose keys with HKDF-SHA-256 and the documented info strings', () => {
    const keyring = parseKeyring(TWO_KEYS_K1_ACTIVE);
    expect(keyring.derive('id', 'k1').toString('hex')).toBe(
      '5cea204454495cc5f6a0a49fc56e45f2f6bc79f4d1406d4765eeb18004a24d0c'
    );
    expect(keyring.derive('ticket', 'k1').toString('hex')).toBe(
      'e532b995f3eb839c0f42f973ba5322e67987df6292add51555cd1b06668edcfb'
    );
    expect(keyring.derive('cookie', 'k1').toString('hex')).toBe(
      'b7683a12467e97ee90076b71b3070f4f6c54211e89d56c4223dbe5e06936d86b'
    );
    expect(keyring.derive('id', 'k2').toString('hex')).toBe(
      '6075629e9c26e78c1770884f7a9b08936f173fd9b5b1d0ed8c032ef6298dfc96'
    );
  });

  it('derives from the active key when no key id is given', () => {
    const keyring = parseKeyring(TWO_KEYS_K2_ACTIVE);
    expect(keyring.derive('cookie').toString('hex')).toBe(
      '5ae53f72951f1ab66357d2d5ae9626e279719f74816c53c7422573c3ea92eabf'
    );
  });

  it('hashes an identifier under the active key and reports its key id', () => {
    expect(
      parseKeyring(ONE_KEY).hmacIdentifier('email:person@example.test')
    ).toEqual({
      kid: 'k1',
      hash: '4f7ab66aea560ed2a25d688879be797985c3b6c5ce86ee53ce1c51e0584112f9',
    });
    expect(
      parseKeyring(TWO_KEYS_K2_ACTIVE).hmacIdentifier(
        'email:person@example.test'
      )
    ).toEqual({
      kid: 'k2',
      hash: 'c26e771c047eff23457ba416f8b950fd601fcbeb651e3dda92be3a12a1ca1f15',
    });
  });

  it('signs a device cookie as <id>.<kid>.<mac>', () => {
    expect(parseKeyring(ONE_KEY).signCookieValue(FIXTURE_COOKIE_ID)).toBe(
      `${FIXTURE_COOKIE_ID}.k1.mSeo519LDVnILtA4cQm9shV0boqSS7vXME2hfB2F8xw`
    );
    expect(
      parseKeyring(TWO_KEYS_K2_ACTIVE).signCookieValue(FIXTURE_COOKIE_ID)
    ).toBe(
      `${FIXTURE_COOKIE_ID}.k2.9aDgJipivsEuKULtMDWn1-XctRqh6n_w-3EP7_94nDw`
    );
  });

  it('gives different keys for different purposes and key ids', () => {
    const keyring = parseKeyring(TWO_KEYS_K1_ACTIVE);
    const seen = new Set<string>();
    for (const purpose of ['id', 'ticket', 'cookie'] as const) {
      for (const kid of ['k1', 'k2']) {
        seen.add(keyring.derive(purpose, kid).toString('hex'));
      }
    }
    expect(seen.size).toBe(6);
  });

  it('returns copies, so a caller cannot change the cached key', () => {
    const keyring = parseKeyring(ONE_KEY);
    const first = keyring.derive('id');
    first.fill(0);
    expect(keyring.derive('id').toString('hex')).toBe(
      '5cea204454495cc5f6a0a49fc56e45f2f6bc79f4d1406d4765eeb18004a24d0c'
    );
  });
});

describe('parseKeyring: rotation', () => {
  it('still finds a value hashed under k1 after k2 becomes active', () => {
    const before = parseKeyring(ONE_KEY);
    const stored = before.hmacIdentifier('ip:203.0.113.7');
    expect(stored.kid).toBe('k1');

    const after = parseKeyring(TWO_KEYS_K2_ACTIVE);
    const fresh = after.hmacIdentifier('ip:203.0.113.7');
    expect(fresh.kid).toBe('k2');
    expect(fresh.hash).not.toBe(stored.hash);

    const candidates = after.hmacCandidates('ip:203.0.113.7');
    expect(candidates.map((c) => c.kid)).toEqual(['k2', 'k1']);
    expect(candidates).toContainEqual(stored);
  });

  it('lists the active key id first in kids and candidates', () => {
    const keyring = parseKeyring(TWO_KEYS_K2_ACTIVE);
    expect(keyring.kids).toEqual(['k2', 'k1']);
    expect(keyring.activeKid).toBe('k2');
  });

  it('verifies a cookie signed under k1 after k2 becomes active', () => {
    const cookie = parseKeyring(ONE_KEY).signCookieValue(FIXTURE_COOKIE_ID);
    expect(parseKeyring(TWO_KEYS_K2_ACTIVE).verifyCookieValue(cookie)).toEqual({
      ok: true,
      id: FIXTURE_COOKIE_ID,
      kid: 'k1',
    });
  });

  it('reports an unknown key id instead of failing silently', () => {
    const cookie =
      parseKeyring(TWO_KEYS_K2_ACTIVE).signCookieValue(FIXTURE_COOKIE_ID);
    expect(parseKeyring(ONE_KEY).verifyCookieValue(cookie)).toEqual({
      ok: false,
      reason: 'unknown_kid',
    });
  });
});

describe('verifyCookieValue: tampering', () => {
  const keyring = parseKeyring(ONE_KEY);
  const good = keyring.signCookieValue(FIXTURE_COOKIE_ID);

  it('accepts the genuine value', () => {
    expect(keyring.verifyCookieValue(good)).toEqual({
      ok: true,
      id: FIXTURE_COOKIE_ID,
      kid: 'k1',
    });
  });

  it('rejects a changed id', () => {
    const forged = good.replace(FIXTURE_COOKIE_ID, 'AAAAAAAAAAAAAAAAAAAAAB');
    expect(keyring.verifyCookieValue(forged)).toEqual({
      ok: false,
      reason: 'bad_mac',
    });
  });

  it('rejects a changed mac, one character at a time', () => {
    const mac = good.split('.')[2] as string;
    for (let i = 0; i < mac.length; i += 1) {
      const flipped = `${mac.slice(0, i)}${mac[i] === 'A' ? 'B' : 'A'}${mac.slice(i + 1)}`;
      const forged = `${FIXTURE_COOKIE_ID}.k1.${flipped}`;
      expect(keyring.verifyCookieValue(forged).ok).toBe(false);
    }
  });

  it('rejects a truncated or extended mac', () => {
    expect(keyring.verifyCookieValue(good.slice(0, -1))).toEqual({
      ok: false,
      reason: 'bad_mac',
    });
    expect(keyring.verifyCookieValue(`${good}A`)).toEqual({
      ok: false,
      reason: 'bad_mac',
    });
  });

  it('rejects a mac made for another key id', () => {
    const k2 = parseKeyring(TWO_KEYS_K2_ACTIVE);
    const mac = k2.signCookieValue(FIXTURE_COOKIE_ID).split('.')[2];
    const twoKeyRing = parseKeyring(TWO_KEYS_K1_ACTIVE);
    expect(
      twoKeyRing.verifyCookieValue(`${FIXTURE_COOKIE_ID}.k1.${mac}`)
    ).toEqual({
      ok: false,
      reason: 'bad_mac',
    });
  });

  it.each([
    ['empty', ''],
    ['one part', 'abc'],
    ['two parts', `${FIXTURE_COOKIE_ID}.k1`],
    ['four parts', `${good}.extra`],
    ['empty mac', `${FIXTURE_COOKIE_ID}.k1.`],
    ['short id', 'abc.k1.xyz'],
    ['bad id characters', `${FIXTURE_COOKIE_ID.slice(0, -1)}!.k1.xyz`],
    ['too long', 'A'.repeat(300)],
  ])('rejects a malformed value: %s', (_label, value) => {
    expect(keyring.verifyCookieValue(value)).toEqual({
      ok: false,
      reason: 'malformed',
    });
  });

  it('rejects non-string input without throwing', () => {
    expect(keyring.verifyCookieValue(undefined)).toEqual({
      ok: false,
      reason: 'malformed',
    });
    expect(keyring.verifyCookieValue(42)).toEqual({
      ok: false,
      reason: 'malformed',
    });
    expect(keyring.verifyCookieValue(null)).toEqual({
      ok: false,
      reason: 'malformed',
    });
  });

  it('refuses to sign an id that is not a base64url id', () => {
    expect(captureError(() => keyring.signCookieValue('short')).code).toBe(
      'INVALID_INPUT'
    );
    expect(
      captureError(() => keyring.signCookieValue('has.dots.in.it.xxxxxxxx'))
        .code
    ).toBe('INVALID_INPUT');
  });
});

describe('derive: refusals', () => {
  const keyring = parseKeyring(ONE_KEY);

  it('refuses an unknown purpose', () => {
    expect(
      captureError(() => keyring.derive('session' as unknown as 'id')).code
    ).toBe('UNKNOWN_PURPOSE');
  });

  it('refuses an unknown key id', () => {
    expect(captureError(() => keyring.derive('id', 'k9')).code).toBe(
      'UNKNOWN_KID'
    );
  });
});

describe('parseKeyring: fail closed', () => {
  const cases: Array<[string, Record<string, string | undefined>, string]> = [
    ['variable missing', {}, 'MISSING'],
    ['variable undefined', { [UB_KEYRING_ENV]: undefined }, 'MISSING'],
    ['variable empty', { [UB_KEYRING_ENV]: '' }, 'MISSING'],
    ['variable blank', { [UB_KEYRING_ENV]: '   ' }, 'MISSING'],
    ['not JSON', { [UB_KEYRING_ENV]: 'not json at all' }, 'MALFORMED'],
    ['JSON array', { [UB_KEYRING_ENV]: '[]' }, 'MALFORMED'],
    ['JSON string', { [UB_KEYRING_ENV]: '"k1"' }, 'MALFORMED'],
    ['no active', ring({ keys: { k1: FIXTURE_KEY_ONE } }), 'MALFORMED'],
    ['no keys', ring({ active: 'k1' }), 'MALFORMED'],
    ['empty keys', ring({ active: 'k1', keys: {} }), 'MALFORMED'],
    [
      'keys is an array',
      ring({ active: 'k1', keys: [FIXTURE_KEY_ONE] }),
      'MALFORMED',
    ],
    [
      'active not in keys',
      ring({ active: 'k2', keys: { k1: FIXTURE_KEY_ONE } }),
      'MALFORMED',
    ],
    [
      'kid with a dot',
      ring({ active: 'k.1', keys: { 'k.1': FIXTURE_KEY_ONE } }),
      'MALFORMED',
    ],
    [
      'kid too long',
      ring({
        active: 'k'.repeat(40),
        keys: { ['k'.repeat(40)]: FIXTURE_KEY_ONE },
      }),
      'MALFORMED',
    ],
    [
      'key too short',
      ring({
        active: 'k1',
        keys: { k1: Buffer.alloc(16, 7).toString('base64') },
      }),
      'INVALID_KEY',
    ],
    [
      'key too long',
      ring({
        active: 'k1',
        keys: { k1: Buffer.alloc(33, 7).toString('base64') },
      }),
      'INVALID_KEY',
    ],
    [
      'key not base64',
      ring({ active: 'k1', keys: { k1: '!!!not base64!!!' } }),
      'INVALID_KEY',
    ],
    [
      'key not a string',
      ring({ active: 'k1', keys: { k1: 12345 } }),
      'INVALID_KEY',
    ],
    ['key empty', ring({ active: 'k1', keys: { k1: '' } }), 'INVALID_KEY'],
    [
      'one good key and one bad',
      ring({ active: 'k1', keys: { k1: FIXTURE_KEY_ONE, k2: 'AAAA' } }),
      'INVALID_KEY',
    ],
  ];

  it.each(cases)('throws UbKeyringError for: %s', (_label, env, code) => {
    const error = captureError(() => parseKeyring(env));
    expect(error.code).toBe(code);
  });

  it('never puts key material, a fragment of it, or the input in an error message', () => {
    const material = [
      FIXTURE_KEY_ONE,
      FIXTURE_KEY_TWO,
      Buffer.alloc(16, 7).toString('base64'),
    ];
    const secretLike = 'SUPER-SECRET-VALUE-0123456789';
    const envs: Array<Record<string, string | undefined>> = [
      ...cases.map(([, env]) => env),
      {
        [UB_KEYRING_ENV]: `{"active":"k1","keys":{"k1":"${secretLike}"}} trailing`,
      },
      { [UB_KEYRING_ENV]: secretLike },
      ring({ active: 'k1', keys: { k1: `${FIXTURE_KEY_ONE}${secretLike}` } }),
    ];
    for (const env of envs) {
      const error = captureError(() => parseKeyring(env));
      const text = `${error.message} ${error.name} ${String(error.stack).split('\n')[0]}`;
      for (const piece of [...material, secretLike]) {
        expect(text).not.toContain(piece);
        expect(text).not.toContain(piece.slice(0, 8));
      }
      expect(error.cause).toBeUndefined();
    }
  });

  it('gives each failure a fixed message', () => {
    const messages = new Set(
      cases.map(([, env]) => captureError(() => parseKeyring(env)).message)
    );
    expect(messages.size).toBeLessThanOrEqual(3);
  });

  it('does not serialise or print its keys', () => {
    const keyring = parseKeyring(TWO_KEYS_K1_ACTIVE);
    const json = JSON.stringify(keyring);
    expect(json).toBe('{"activeKid":"k1","kids":["k1","k2"]}');
    for (const piece of [FIXTURE_KEY_ONE, FIXTURE_KEY_TWO]) {
      expect(json).not.toContain(piece);
      expect(JSON.stringify(Object.getOwnPropertyNames(keyring))).not.toContain(
        piece
      );
    }
  });
});

describe('parseKeyring: environment handling', () => {
  it('reads only the object it is given, never process.env', () => {
    const previous = process.env[UB_KEYRING_ENV];
    process.env[UB_KEYRING_ENV] = JSON.stringify({
      active: 'k1',
      keys: { k1: FIXTURE_KEY_ONE },
    });
    try {
      expect(captureError(() => parseKeyring({})).code).toBe('MISSING');
    } finally {
      if (previous === undefined) {
        delete process.env[UB_KEYRING_ENV];
      } else {
        process.env[UB_KEYRING_ENV] = previous;
      }
    }
  });

  it('keeps the source files free of any environment read', () => {
    const folder = join(
      __dirname,
      '..',
      '..',
      '..',
      'packages',
      'types',
      'src',
      'user-ban-server'
    );
    for (const file of ['keyring.ts', 'client-ip.ts', 'index.ts']) {
      const source = readFileSync(join(folder, file), 'utf8');
      const code = source
        .split('\n')
        .filter((line) => !/^\s*(\*|\/\*|\/\/)/.test(line))
        .join('\n');
      expect(code).not.toMatch(/process\.env/);
      expect(code).not.toMatch(/process\[['"]env/);
    }
  });
});
