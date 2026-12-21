/**
 * @jest-environment node
 *
 * UB-1b: the hardened client-IP resolver (`@trading-alerts/types/user-ban-server`, UB-F1).
 * Addresses are from the documentation ranges (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24,
 * 2001:db8::/32), which the resolver deliberately treats as public so tests can use them.
 */

import {
  CLIENT_IP_PROFILES,
  CLIENT_IP_PROFILE_RAILWAY,
  CLIENT_IP_PROFILE_UNTRUSTED,
  CLIENT_IP_PROFILE_VERCEL,
  ipPrefix,
  ipv4Prefix24,
  ipv6Prefix48,
  isPublicIp,
  normalizeIp,
  resolveClientIp,
  type ClientIpProfile,
} from '../../../packages/types/src/user-ban-server';

function h(record: Record<string, string>): Headers {
  return new Headers(record);
}

describe('resolveClientIp: the vercel profile', () => {
  const profile = CLIENT_IP_PROFILE_VERCEL;

  it('takes the single overwritten value Vercel sets', () => {
    expect(
      resolveClientIp(
        h({ 'x-forwarded-for': '203.0.113.7', 'x-real-ip': '203.0.113.7' }),
        profile
      )
    ).toEqual({
      ip: '203.0.113.7',
      source: 'x-forwarded-for',
      trusted: true,
      reason: 'ok',
    });
  });

  it('prefers x-vercel-forwarded-for and reports it as the source', () => {
    expect(
      resolveClientIp(
        h({
          'x-vercel-forwarded-for': '203.0.113.7',
          'x-forwarded-for': '203.0.113.7',
        }),
        profile
      )
    ).toEqual({
      ip: '203.0.113.7',
      source: 'x-vercel-forwarded-for',
      trusted: true,
      reason: 'ok',
    });
  });

  it('uses the rightmost hop, so an appended spoof on the left is ignored', () => {
    expect(
      resolveClientIp(
        h({ 'x-forwarded-for': '198.51.100.99, 203.0.113.7' }),
        profile
      )
    ).toMatchObject({ ip: '203.0.113.7', trusted: true });
    expect(
      resolveClientIp(
        h({ 'x-forwarded-for': '198.51.100.1, 198.51.100.2, 203.0.113.7' }),
        profile
      )
    ).toMatchObject({ ip: '203.0.113.7', trusted: true });
  });

  it('does not fall back to an entry on the left when the rightmost one is garbage', () => {
    const result = resolveClientIp(
      h({ 'x-forwarded-for': '203.0.113.7, unknown' }),
      profile
    );
    expect(result).toEqual({
      ip: null,
      source: null,
      trusted: false,
      reason: 'invalid',
    });
  });

  it('reports headers that disagree as untrusted', () => {
    const result = resolveClientIp(
      h({
        'x-vercel-forwarded-for': '203.0.113.7',
        'x-forwarded-for': '198.51.100.9',
      }),
      profile
    );
    expect(result).toEqual({
      ip: '203.0.113.7',
      source: 'x-vercel-forwarded-for',
      trusted: false,
      reason: 'conflict',
    });
  });

  it('ignores a header the profile does not name', () => {
    expect(
      resolveClientIp(
        h({
          'cf-connecting-ip': '203.0.113.7',
          'x-client-ip': '203.0.113.8',
          'true-client-ip': '203.0.113.9',
        }),
        profile
      )
    ).toEqual({ ip: null, source: null, trusted: false, reason: 'no_header' });
  });

  it('reports no header, a null source, and an empty header as no_header', () => {
    expect(resolveClientIp(h({}), profile).reason).toBe('no_header');
    expect(resolveClientIp(null, profile).reason).toBe('no_header');
    expect(resolveClientIp(undefined, profile).reason).toBe('no_header');
    expect(resolveClientIp({ 'x-forwarded-for': '   ' }, profile).reason).toBe(
      'no_header'
    );
  });

  it.each([
    ['unknown', 'unknown'],
    ['a word', 'null'],
    ['an octet over 255', '256.1.1.1'],
    ['too few octets', '203.0.113'],
    ['a leading zero', '203.0.113.07'],
    ['a name', 'example.test'],
    ['an injection', "203.0.113.7'; DROP TABLE x"],
    ['spaces inside', '203.0.113. 7'],
    ['a zone id', 'fe80::1%eth0'],
    ['too many colons', '2001:db8:::1'],
    ['two compressions', '2001::db8::1'],
    ['nine groups', '1:2:3:4:5:6:7:8:9'],
    ['unicode', '203.0.113.７'],
  ])('reports garbage as invalid and untrusted: %s', (_label, value) => {
    const result = resolveClientIp({ 'x-forwarded-for': value }, profile);
    expect(result.ip).toBeNull();
    expect(result.trusted).toBe(false);
    expect(result.reason).toBe('invalid');
  });

  it('refuses a header longer than 4096 characters', () => {
    const long = `${'198.51.100.1, '.repeat(400)}203.0.113.7`;
    expect(resolveClientIp({ 'x-forwarded-for': long }, profile).reason).toBe(
      'invalid'
    );
  });

  it.each([
    ['loopback', '127.0.0.1'],
    ['private 10/8', '10.1.2.3'],
    ['private 172.16/12', '172.20.0.1'],
    ['private 192.168/16', '192.168.1.1'],
    ['shared address space', '100.64.0.9'],
    ['link-local', '169.254.10.10'],
    ['unspecified', '0.0.0.0'],
    ['multicast', '224.0.0.1'],
    ['reserved', '240.0.0.1'],
    ['benchmarking', '198.18.0.1'],
    ['IPv6 loopback', '::1'],
    ['IPv6 unspecified', '::'],
    ['IPv6 unique local', 'fd12:3456::1'],
    ['IPv6 link-local', 'fe80::1'],
    ['IPv6 multicast', 'ff02::1'],
    ['IPv4-mapped private', '::ffff:10.0.0.1'],
  ])('returns a non-public address but not as trusted: %s', (_label, value) => {
    const result = resolveClientIp({ 'x-forwarded-for': value }, profile);
    expect(result.ip).not.toBeNull();
    expect(result.trusted).toBe(false);
    expect(result.reason).toBe('non_public');
  });

  it('treats a chain whose rightmost entry is private as untrusted, even with a public one on the left', () => {
    const result = resolveClientIp(
      { 'x-forwarded-for': '203.0.113.7, 10.0.0.2' },
      profile
    );
    expect(result).toMatchObject({
      ip: '10.0.0.2',
      trusted: false,
      reason: 'non_public',
    });
  });

  it('accepts IPv6, strips brackets and ports, and canonicalises', () => {
    expect(
      resolveClientIp({ 'x-forwarded-for': '2001:DB8:0:0:0:0:0:1' }, profile).ip
    ).toBe('2001:db8::1');
    expect(
      resolveClientIp({ 'x-forwarded-for': '[2001:db8::1]:443' }, profile).ip
    ).toBe('2001:db8::1');
    expect(
      resolveClientIp({ 'x-forwarded-for': '203.0.113.7:51234' }, profile).ip
    ).toBe('203.0.113.7');
    expect(
      resolveClientIp({ 'x-forwarded-for': '"203.0.113.7"' }, profile).ip
    ).toBe('203.0.113.7');
  });

  it('turns IPv4-mapped IPv6 into IPv4 in both spellings', () => {
    expect(
      resolveClientIp({ 'x-forwarded-for': '::ffff:203.0.113.7' }, profile).ip
    ).toBe('203.0.113.7');
    expect(
      resolveClientIp({ 'x-forwarded-for': '::ffff:cb00:7107' }, profile).ip
    ).toBe('203.0.113.7');
    expect(
      resolveClientIp(
        { 'x-forwarded-for': '0:0:0:0:0:ffff:cb00:7107' },
        profile
      ).ip
    ).toBe('203.0.113.7');
  });

  it('gives one address one spelling, so one address has one hash', () => {
    const spellings = [
      '2001:db8:0:0:0:0:0:1',
      '2001:0db8::0001',
      '2001:DB8::1',
      '[2001:db8::1]',
      '2001:db8:0::0:1',
    ];
    const results = new Set(spellings.map((s) => normalizeIp(s)));
    expect(results).toEqual(new Set(['2001:db8::1']));
  });

  it('compresses the longest zero run and the first of equal runs (RFC 5952)', () => {
    expect(normalizeIp('2001:db8:0:0:1:0:0:1')).toBe('2001:db8::1:0:0:1');
    expect(normalizeIp('2001:0:0:1:0:0:0:1')).toBe('2001:0:0:1::1');
    expect(normalizeIp('2001:db8:0:1:1:1:1:1')).toBe('2001:db8:0:1:1:1:1:1');
  });

  it('reads a plain object (Node and NextAuth headers), case-insensitively and with arrays', () => {
    expect(
      resolveClientIp({ 'X-Forwarded-For': '203.0.113.7' }, profile).ip
    ).toBe('203.0.113.7');
    expect(
      resolveClientIp(
        { 'x-forwarded-for': ['198.51.100.1', '203.0.113.7'] },
        profile
      ).ip
    ).toBe('203.0.113.7');
    expect(
      resolveClientIp({ 'x-forwarded-for': undefined }, profile).reason
    ).toBe('no_header');
  });

  it('treats repeated header lines as one chain (the Headers class joins them)', () => {
    const headers = new Headers();
    headers.append('x-forwarded-for', '198.51.100.1');
    headers.append('x-forwarded-for', '203.0.113.7');
    expect(resolveClientIp(headers, profile)).toMatchObject({
      ip: '203.0.113.7',
      trusted: true,
    });
  });
});

describe('resolveClientIp: the railway profile', () => {
  const profile = CLIENT_IP_PROFILE_RAILWAY;

  it('reads x-real-ip only', () => {
    expect(
      resolveClientIp(
        h({ 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '198.51.100.1' }),
        profile
      )
    ).toEqual({
      ip: '203.0.113.7',
      source: 'x-real-ip',
      trusted: true,
      reason: 'ok',
    });
    expect(
      resolveClientIp(h({ 'x-forwarded-for': '203.0.113.7' }), profile).reason
    ).toBe('no_header');
  });
});

describe('resolveClientIp: the untrusted profile', () => {
  const profile = CLIENT_IP_PROFILE_UNTRUSTED;

  it('returns the address and its source but never trusts it', () => {
    expect(resolveClientIp(h({ 'x-real-ip': '203.0.113.7' }), profile)).toEqual(
      {
        ip: '203.0.113.7',
        source: 'x-real-ip',
        trusted: false,
        reason: 'untrusted_profile',
      }
    );
    expect(
      resolveClientIp(
        h({ 'x-forwarded-for': '198.51.100.1, 203.0.113.7' }),
        profile
      )
    ).toEqual({
      ip: '203.0.113.7',
      source: 'x-forwarded-for',
      trusted: false,
      reason: 'untrusted_profile',
    });
  });

  it('reports nothing for garbage', () => {
    expect(
      resolveClientIp(h({ 'x-real-ip': 'unknown' }), profile)
    ).toMatchObject({
      ip: null,
      trusted: false,
    });
  });

  it('stays untrusted even for a public address with no disagreement', () => {
    const everything: ClientIpProfile = { ...CLIENT_IP_PROFILE_UNTRUSTED };
    expect(
      resolveClientIp(h({ 'x-real-ip': '203.0.113.7' }), everything).trusted
    ).toBe(false);
  });
});

describe('profile registry', () => {
  it('names every profile and keeps header names lower-case', () => {
    expect(Object.keys(CLIENT_IP_PROFILES).sort()).toEqual([
      'railway',
      'untrusted',
      'vercel',
    ]);
    for (const [name, profile] of Object.entries(CLIENT_IP_PROFILES)) {
      expect(profile.name).toBe(name);
      for (const header of profile.headers) {
        expect(header).toBe(header.toLowerCase());
      }
    }
  });

  it('never lets the untrusted profile trust headers', () => {
    expect(CLIENT_IP_PROFILES.untrusted.trustsHeaders).toBe(false);
  });
});

describe('prefix helpers', () => {
  it('returns the /24 of an IPv4 address and nothing for IPv6', () => {
    expect(ipv4Prefix24('203.0.113.77')).toBe('203.0.113.0/24');
    expect(ipv4Prefix24('2001:db8::1')).toBeNull();
    expect(ipv4Prefix24('garbage')).toBeNull();
  });

  it('counts an IPv4-mapped address as IPv4', () => {
    expect(ipv4Prefix24('::ffff:203.0.113.77')).toBe('203.0.113.0/24');
    expect(ipv6Prefix48('::ffff:203.0.113.77')).toBeNull();
  });

  it('returns the /48 of an IPv6 address and nothing for IPv4', () => {
    expect(ipv6Prefix48('2001:db8:abcd:1234:5678::9')).toBe(
      '2001:db8:abcd::/48'
    );
    expect(ipv6Prefix48('2001:db8:0:1::1')).toBe('2001:db8::/48');
    expect(ipv6Prefix48('203.0.113.7')).toBeNull();
    expect(ipv6Prefix48('')).toBeNull();
  });

  it('chooses the prefix by family', () => {
    expect(ipPrefix('203.0.113.7')).toBe('203.0.113.0/24');
    expect(ipPrefix('2001:db8:abcd::1')).toBe('2001:db8:abcd::/48');
    expect(ipPrefix('nope')).toBeNull();
  });

  it('puts two addresses of one network under one prefix', () => {
    expect(ipv4Prefix24('203.0.113.1')).toBe(ipv4Prefix24('203.0.113.254'));
    expect(ipv4Prefix24('203.0.113.1')).not.toBe(ipv4Prefix24('203.0.114.1'));
    expect(ipv6Prefix48('2001:db8:1::1')).toBe(
      ipv6Prefix48('2001:db8:1:ffff::2')
    );
    expect(ipv6Prefix48('2001:db8:1::1')).not.toBe(
      ipv6Prefix48('2001:db8:2::1')
    );
  });
});

describe('isPublicIp', () => {
  it('accepts ordinary public addresses', () => {
    expect(isPublicIp('203.0.113.7')).toBe(true);
    expect(isPublicIp('198.51.100.8')).toBe(true);
    expect(isPublicIp('2001:db8::1')).toBe(true);
    expect(isPublicIp('2001:db8:ffff::1')).toBe(true);
  });

  it('rejects garbage', () => {
    expect(isPublicIp('')).toBe(false);
    expect(isPublicIp('hello')).toBe(false);
  });
});

describe('normalizeIp: quotes around the value', () => {
  it('strips any number of surrounding double quotes and keeps the address', () => {
    expect(normalizeIp('"203.0.113.7"')).toBe('203.0.113.7');
    expect(normalizeIp('""203.0.113.7""')).toBe('203.0.113.7');
    expect(normalizeIp('  "2001:db8::1"  ')).toBe('2001:db8::1');
  });

  it('rejects an inner quote and a value made only of quotes', () => {
    expect(normalizeIp('203.0.113."7')).toBeNull();
    expect(normalizeIp('""')).toBeNull();
  });

  // Regression for CodeQL "polynomial regular expression on uncontrolled data": a header value that
  // is a long run of quotes must be rejected in linear time, not backtrack quadratically.
  it('rejects a very long run of quotes quickly', () => {
    // The old `/^"+|"+$/g` needed about 0.4 s for 20,000 quotes between two letters and grew with
    // the square of the length, so 200,000 would have taken tens of seconds.
    const hostile = `x${'"'.repeat(200_000)}x`;
    const started = Date.now();
    expect(normalizeIp(hostile)).toBeNull();
    expect(
      resolveClientIp(
        { 'x-forwarded-for': hostile } as never,
        CLIENT_IP_PROFILE_UNTRUSTED
      ).trusted
    ).toBe(false);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
