/**
 * @jest-environment node
 */

/**
 * WP-B1: only a keyed HMAC of an external identity is stored. Without the key
 * the hash cannot be recomputed from a LINE user id, so a copy of the table is
 * not a list of LINE accounts.
 */

import { createHmac } from 'crypto';

import { hashIdentity } from '@/lib/trial/identity-hash';

const KEY = 'k'.repeat(40);

describe('hashIdentity', () => {
  it('is an HMAC-SHA256 hex over provider and subject', () => {
    const expected = createHmac('sha256', KEY)
      .update('LINE:U123')
      .digest('hex');
    expect(hashIdentity('LINE', 'U123', KEY)).toBe(expected);
  });

  it('is stable', () => {
    expect(hashIdentity('LINE', 'U123', KEY)).toBe(
      hashIdentity('LINE', 'U123', KEY)
    );
  });

  it('differs per subject and per key', () => {
    const base = hashIdentity('LINE', 'U123', KEY);
    expect(hashIdentity('LINE', 'U124', KEY)).not.toBe(base);
    expect(hashIdentity('LINE', 'U123', 'z'.repeat(40))).not.toBe(base);
  });

  it('does not contain the subject', () => {
    expect(hashIdentity('LINE', 'U123456789', KEY)).not.toContain('U123456789');
  });

  it.each(['', '   '])('refuses an empty subject (%p)', (subject) => {
    expect(() => hashIdentity('LINE', subject, KEY)).toThrow(/subject/i);
  });

  it.each([undefined, '', 'short'])(
    'refuses a missing or short key (%p)',
    (key) => {
      expect(() => hashIdentity('LINE', 'U123', key)).toThrow(/key/i);
    }
  );
});
