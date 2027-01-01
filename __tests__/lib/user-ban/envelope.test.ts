/**
 * UB-1b: the signal envelope (`@trading-alerts/types/user-ban`, design v1.2 §8.1).
 */

import {
  UB_EXCERPT_MAX_CHARS,
  UB_SIGNAL_MAX_JSON_CHARS,
  UB_SIGNAL_SOURCES,
  parseUbSignalEnvelope,
  toUbExcerpt,
  ubSignalEnvelopeSchema,
  type UbSignalEnvelope,
} from '../../../packages/types/src/user-ban';

/** The §8.1 example, with a well-formed ULID in place of the abbreviated one. */
function example(): Record<string, unknown> {
  return {
    v: 1,
    id: '01J9Z3X5Q8V7M2K4N6P8R0T1WY',
    ts: '2026-12-21T10:00:00.000Z',
    src: 'web-api',
    ruleId: 'UB-INJ-001',
    userId: 'ckx1abcd0000qwertyuiopasd',
    attributable: true,
    authKind: 'cookie',
    ctx: {
      method: 'POST',
      route: '/api/alerts',
      status: 400,
      requestId: 'req_123',
      fetchSite: 'same-origin',
    },
    net: {
      ip: '203.0.113.7',
      ipSource: 'x-forwarded-for',
      asn: null,
      country: 'TH',
    },
    device: {
      did: 'AAAAAAAAAAAAAAAAAAAAAA',
      fp: 'abc123',
      os: 'Windows',
      osMajor: '10/11',
      browser: 'Chrome',
      uaHash: 'deadbeef',
    },
    evidence: {
      field: 'body.name',
      matchClass: 'sqli.union',
      excerpt: "x' UNION SELECT 1 FROM information_schema.tables --",
      valueSha256: 'a'.repeat(64),
    },
  };
}

function mutated(change: (doc: Record<string, any>) => void): unknown {
  const doc = example() as Record<string, any>;
  change(doc);
  return doc;
}

describe('signal envelope', () => {
  it('accepts the design example', () => {
    const result = parseUbSignalEnvelope(example());
    expect(result.success).toBe(true);
    if (result.success) {
      const typed: UbSignalEnvelope = result.data;
      expect(typed.ruleId).toBe('UB-INJ-001');
      expect(typed.v).toBe(1);
    }
  });

  it('accepts an anonymous signal with the smallest legal shape', () => {
    const result = parseUbSignalEnvelope({
      v: 1,
      id: '01J9Z3X5Q8V7M2K4N6P8R0T1WY',
      ts: '2026-12-21T10:00:00Z',
      src: 'proxy',
      ruleId: 'UB-REC-001',
      userId: null,
      attributable: false,
      authKind: 'none',
      ctx: { method: 'GET', route: '/api/nope' },
      net: { ip: null, ipSource: null },
    });
    expect(result.success).toBe(true);
  });

  it.each([2, 0, '1', null, undefined])(
    'rejects an unknown version: %p',
    (version) => {
      expect(
        parseUbSignalEnvelope(mutated((d) => (d['v'] = version))).success
      ).toBe(false);
    }
  );

  it('rejects a missing rule id and an unknown one', () => {
    expect(
      parseUbSignalEnvelope(mutated((d) => delete d['ruleId'])).success
    ).toBe(false);
    expect(
      parseUbSignalEnvelope(mutated((d) => (d['ruleId'] = 'UB-NOPE-001')))
        .success
    ).toBe(false);
    expect(
      parseUbSignalEnvelope(mutated((d) => (d['ruleId'] = 'UB-INJ-999')))
        .success
    ).toBe(false);
    expect(
      parseUbSignalEnvelope(mutated((d) => (d['ruleId'] = 42))).success
    ).toBe(false);
  });

  it('rejects an over-long excerpt and accepts one at the limit', () => {
    const atLimit = mutated(
      (d) => (d['evidence'].excerpt = 'x'.repeat(UB_EXCERPT_MAX_CHARS))
    );
    expect(parseUbSignalEnvelope(atLimit).success).toBe(true);
    const over = mutated(
      (d) => (d['evidence'].excerpt = 'x'.repeat(UB_EXCERPT_MAX_CHARS + 1))
    );
    expect(parseUbSignalEnvelope(over).success).toBe(false);
  });

  it.each([
    ['NUL', 'a\u0000b'],
    ['newline', 'a\nb'],
    ['DEL', 'a\u007fb'],
    ['C1 control', 'a\u0085b'],
    ['right-to-left override', 'a\u202eb'],
    ['isolate', 'a\u2066b'],
    ['zero-width space', 'a\u200bb'],
    ['byte order mark', 'a\ufeffb'],
    ['line separator', 'a\u2028b'],
  ])(
    'rejects control and bidirectional characters in the excerpt: %s',
    (_label, excerpt) => {
      expect(
        parseUbSignalEnvelope(mutated((d) => (d['evidence'].excerpt = excerpt)))
          .success
      ).toBe(false);
    }
  );

  it('rejects a signal larger than the 2 KB cap', () => {
    const big = mutated((d) => {
      d['ctx'].route = 'r'.repeat(512);
      d['ctx'].requestId = 'q'.repeat(128);
      d['net'].ipSource = 's'.repeat(64);
      d['device'] = {
        did: 'd'.repeat(128),
        fp: 'f'.repeat(128),
        os: 'o'.repeat(64),
        osMajor: 'm'.repeat(32),
        browser: 'b'.repeat(64),
        uaHash: 'u'.repeat(128),
      };
      d['evidence'].field = 'e'.repeat(128);
      d['evidence'].matchClass = 'c'.repeat(64);
      d['evidence'].excerpt = 'x'.repeat(UB_EXCERPT_MAX_CHARS);
    });
    expect(JSON.stringify(big).length).toBeGreaterThan(
      UB_SIGNAL_MAX_JSON_CHARS
    );
    expect(parseUbSignalEnvelope(big).success).toBe(false);
  });

  it('rejects unknown keys at every level', () => {
    expect(
      parseUbSignalEnvelope(mutated((d) => (d['extra'] = 1))).success
    ).toBe(false);
    expect(
      parseUbSignalEnvelope(mutated((d) => (d['ctx'].extra = 1))).success
    ).toBe(false);
    expect(
      parseUbSignalEnvelope(mutated((d) => (d['net'].extra = 1))).success
    ).toBe(false);
    expect(
      parseUbSignalEnvelope(mutated((d) => (d['device'].extra = 1))).success
    ).toBe(false);
    expect(
      parseUbSignalEnvelope(mutated((d) => (d['evidence'].extra = 1))).success
    ).toBe(false);
  });

  it('rejects an attributable signal that names nobody', () => {
    expect(
      parseUbSignalEnvelope(mutated((d) => (d['userId'] = null))).success
    ).toBe(false);
    expect(
      parseUbSignalEnvelope(
        mutated((d) => ((d['userId'] = null), (d['attributable'] = false)))
      ).success
    ).toBe(true);
  });

  it.each([
    ['id is not a ULID', (d: Record<string, any>) => (d['id'] = 'not-a-ulid')],
    [
      'id has a forbidden letter (I, L, O, U)',
      (d: Record<string, any>) => (d['id'] = '01J9Z3X5Q8V7M2K4N6P8R0T1WU'),
    ],
    [
      'ts is not a timestamp',
      (d: Record<string, any>) => (d['ts'] = 'yesterday'),
    ],
    ['src is unknown', (d: Record<string, any>) => (d['src'] = 'browser')],
    [
      'authKind is unknown',
      (d: Record<string, any>) => (d['authKind'] = 'magic'),
    ],
    [
      'method is lower case',
      (d: Record<string, any>) => (d['ctx'].method = 'post'),
    ],
    ['status out of range', (d: Record<string, any>) => (d['ctx'].status = 99)],
    [
      'fetchSite is unknown',
      (d: Record<string, any>) => (d['ctx'].fetchSite = 'elsewhere'),
    ],
    [
      'country is not alpha-2',
      (d: Record<string, any>) => (d['net'].country = 'THA'),
    ],
    [
      'valueSha256 is not a digest',
      (d: Record<string, any>) => (d['evidence'].valueSha256 = 'xyz'),
    ],
    [
      'valueSha256 is upper case',
      (d: Record<string, any>) => (d['evidence'].valueSha256 = 'A'.repeat(64)),
    ],
    [
      'attributable is not a boolean',
      (d: Record<string, any>) => (d['attributable'] = 'yes'),
    ],
    ['route is empty', (d: Record<string, any>) => (d['ctx'].route = '')],
  ])('rejects: %s', (_label, change) => {
    expect(parseUbSignalEnvelope(mutated(change)).success).toBe(false);
  });

  it('does not throw for non-object input', () => {
    for (const input of [null, undefined, 42, 'x', [], () => 1]) {
      expect(parseUbSignalEnvelope(input).success).toBe(false);
    }
  });

  it('lists the four emitting runtimes', () => {
    expect([...UB_SIGNAL_SOURCES].sort()).toEqual(
      ['money-service', 'operation-service', 'proxy', 'web-api'].sort()
    );
  });

  it('exposes the schema for emitters that compose it', () => {
    expect(ubSignalEnvelopeSchema.safeParse(example()).success).toBe(true);
  });
});

describe('toUbExcerpt', () => {
  const accepted = (excerpt: string): boolean =>
    parseUbSignalEnvelope({
      ...example(),
      evidence: { excerpt },
    }).success;

  it('keeps ordinary text, in any script', () => {
    const text = "' OR 1=1-- ราคาทอง 金 🚀";
    expect(toUbExcerpt(text)).toBe(text);
  });

  it('takes out control, direction and invisible characters', () => {
    const out = toUbExcerpt(
      'a\u0000b\nc\u007fd\u202ee\u200bf\u061cg\u2066h\ufeffi'
    );
    expect(out).toBe('abcdefghi');
    expect(accepted(out)).toBe(true);
  });

  it('is at most 200 characters and never splits a character', () => {
    const out = toUbExcerpt(`${'x'.repeat(199)}🚀 and more`);
    expect(out).toBe('x'.repeat(199));
    expect(toUbExcerpt('y'.repeat(500))).toHaveLength(UB_EXCERPT_MAX_CHARS);
  });

  it('takes out half a character pair', () => {
    expect(toUbExcerpt('a\ud800b\udc00c')).toBe('abc');
  });
});
