/**
 * @jest-environment node
 */
/**
 * UB-6a: what the emitters and the engine agree on, the effective mode and the signal id.
 */

import {
  UB_SIGNAL_FIELD,
  UB_SIGNAL_GROUP,
  UB_SIGNAL_STREAM,
  UB_SIGNAL_STREAM_MAXLEN,
  UB_VERDICTS,
  effectiveUbMode,
  parseUbSignalEnvelope,
} from '@trading-alerts/types/user-ban';
import { newUbSignalId } from '@trading-alerts/types/user-ban-server';

describe('the signal stream', () => {
  it('has one name, one size limit and one group (design §14.2)', () => {
    expect(UB_SIGNAL_STREAM).toBe('ub:sig');
    expect(UB_SIGNAL_STREAM_MAXLEN).toBe(200_000);
    expect(UB_SIGNAL_FIELD).toBe('e');
    expect(UB_SIGNAL_GROUP).toBe('ub-engine');
    expect([...UB_VERDICTS]).toEqual(['none', 'watch', 'would_ban']);
  });
});

describe('effectiveUbMode', () => {
  it('is off whenever the global mode is off, whatever a family says', () => {
    expect(effectiveUbMode('off', 'inherit')).toBe('off');
    expect(effectiveUbMode('off', 'shadow')).toBe('off');
    expect(effectiveUbMode('off', 'enforce')).toBe('off');
  });

  it('follows the global mode for a family that inherits', () => {
    expect(effectiveUbMode('shadow', 'inherit')).toBe('shadow');
    expect(effectiveUbMode('enforce', 'inherit')).toBe('enforce');
  });

  it('lets a family override narrow or change a running mode', () => {
    expect(effectiveUbMode('shadow', 'off')).toBe('off');
    expect(effectiveUbMode('enforce', 'shadow')).toBe('shadow');
  });
});

describe('newUbSignalId', () => {
  const envelopeWith = (id: string) => ({
    v: 1,
    id,
    ts: new Date().toISOString(),
    src: 'web-api',
    ruleId: 'UB-AUTHZ-001',
    userId: 'u1',
    attributable: true,
    authKind: 'cookie',
    ctx: { method: 'GET', route: '/api/admin/users' },
    net: { ip: null, ipSource: null },
  });

  it('is a ULID the envelope accepts', () => {
    const id = newUbSignalId();
    expect(id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(parseUbSignalEnvelope(envelopeWith(id)).success).toBe(true);
  });

  it('sorts by time', () => {
    const earlier = newUbSignalId(1_700_000_000_000);
    const later = newUbSignalId(1_800_000_000_000);
    expect(earlier < later).toBe(true);
  });

  it('does not repeat within one millisecond', () => {
    const ids = new Set(
      Array.from({ length: 1_000 }, () => newUbSignalId(1_700_000_000_000))
    );
    expect(ids.size).toBe(1_000);
  });
});
