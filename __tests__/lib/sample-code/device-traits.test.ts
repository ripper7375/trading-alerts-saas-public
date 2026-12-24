/**
 * @jest-environment node
 */

/**
 * The server side of the sample link check: which trait digest is accepted, the
 * keyed hashes it is stored as, and the operating-system family read from the
 * user agent. Everything here reads untrusted input.
 *
 * @module __tests__/lib/sample-code/device-traits.test
 */

jest.mock('server-only', () => ({}));

import {
  osFamilyOf,
  readDeviceTraits,
  sampleFpHash,
  sampleIpPrefixHash,
} from '@/lib/sample-code/device-traits';

const KEY = 'k'.repeat(32);
const DIGEST = 'ab12'.repeat(16);

describe('readDeviceTraits', () => {
  it('accepts 64 hex characters, in one spelling', () => {
    expect(readDeviceTraits(DIGEST)).toBe(DIGEST);
    expect(readDeviceTraits(DIGEST.toUpperCase())).toBe(DIGEST);
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a number', 12345],
    ['an object', { toString: () => DIGEST }],
    ['an array', [DIGEST]],
    ['63 characters', DIGEST.slice(1)],
    ['65 characters', `${DIGEST}a`],
    ['a long string', 'a'.repeat(100_000)],
    ['a letter outside hex', `${DIGEST.slice(1)}g`],
    ['surrounding spaces', ` ${DIGEST.slice(2)} `],
    ['a trailing new line', `${DIGEST}\n`],
    ['raw traits', 'Asia/Bangkok|th-TH|1920x1080'],
  ])('refuses %s', (_label, value) => {
    expect(readDeviceTraits(value)).toBeNull();
  });
});

describe('keyed hashes', () => {
  it('stores a digest as a keyed HMAC that is not the digest', () => {
    const hash = sampleFpHash(DIGEST, KEY);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toBe(DIGEST);
    expect(sampleFpHash(DIGEST, KEY)).toBe(hash);
    expect(sampleFpHash(DIGEST, 'j'.repeat(32))).not.toBe(hash);
  });

  it('keys the prefix hash of an IPv4 address on its /24', () => {
    const one = sampleIpPrefixHash('203.0.113.9', KEY);
    expect(one).toMatch(/^[0-9a-f]{64}$/);
    expect(sampleIpPrefixHash('203.0.113.200', KEY)).toBe(one);
    expect(sampleIpPrefixHash('203.0.114.9', KEY)).not.toBe(one);
  });

  it('uses the /48 of an IPv6 address', () => {
    const one = sampleIpPrefixHash('2001:db8:aaaa:1::1', KEY);
    expect(sampleIpPrefixHash('2001:db8:aaaa:ffff::2', KEY)).toBe(one);
    expect(sampleIpPrefixHash('2001:db8:aaab:1::1', KEY)).not.toBe(one);
  });

  it('counts an IPv4-mapped address as IPv4', () => {
    expect(sampleIpPrefixHash('::ffff:203.0.113.9', KEY)).toBe(
      sampleIpPrefixHash('203.0.113.9', KEY)
    );
  });

  it.each([null, undefined, '', 'not-an-address'])('%p has no prefix', (ip) => {
    expect(sampleIpPrefixHash(ip, KEY)).toBeNull();
  });

  it('keeps the two kinds of hash apart', () => {
    // the same text hashed as traits and as a network never matches
    expect(sampleFpHash('203.0.113.0/24', KEY)).not.toBe(
      sampleIpPrefixHash('203.0.113.9', KEY)
    );
  });
});

describe('osFamilyOf', () => {
  it.each([
    [
      'windows',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    ],
    [
      'macos',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
    ],
    [
      'ios',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    ],
    [
      'ios',
      'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Line/14.0.0',
    ],
    [
      'android',
      'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
    ],
    [
      'chromeos',
      'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    ],
    [
      'linux',
      'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0',
    ],
    ['other', 'curl/8.4.0'],
    ['other', ''],
  ])('reads %s', (family, agent) => {
    expect(osFamilyOf(agent)).toBe(family);
  });

  it.each([null, undefined])('reads %p as other', (agent) => {
    expect(osFamilyOf(agent)).toBe('other');
  });

  it('looks only at the start of a huge user agent', () => {
    expect(osFamilyOf(`${'x'.repeat(100_000)} Windows`)).toBe('other');
  });
});
