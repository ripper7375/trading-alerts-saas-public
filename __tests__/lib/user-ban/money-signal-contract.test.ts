/**
 * @jest-environment node
 *
 * UB-6d1: money-service takes no dependency on `@trading-alerts/types`, so it keeps a copy of what
 * a security signal is. This test holds the copy to the shared definitions. It imports the one
 * file of the service that needs no installed service.
 */

import {
  UB_ENVELOPE_VERSION,
  UB_KILL_KEY,
  UB_MODES,
  UB_SIGNAL_FIELD,
  UB_SIGNAL_STREAM,
  UB_SIGNAL_STREAM_MAXLEN,
  effectiveUbMode,
  getUbRule,
  isUbConfigKey,
  parseUbSignalEnvelope,
  resolveUbConfig,
  type UbMode,
} from '@trading-alerts/types/user-ban';
import {
  isUbAllowlisted,
  newUbSignalId,
  type UbAllowlistEntry,
} from '@trading-alerts/types/user-ban-server';

import {
  KILL_KEY,
  SIGNAL_FIELD,
  SIGNAL_MODES,
  SIGNAL_RULES,
  SIGNAL_STREAM,
  SIGNAL_STREAM_MAXLEN,
  SIGNAL_VERSION,
  buildEnvelope,
  isAllowlisted,
  newSignalId,
  resolveSettings,
  settingKeys,
  type SignalRuleId,
} from '../../../money-service/src/security-signals/signal-contract';

const RULES = Object.keys(SIGNAL_RULES) as SignalRuleId[];
const NOW = Date.parse('2027-01-01T00:00:00.000Z');

describe('the stream and the switches', () => {
  it('are the shared ones', () => {
    expect({
      version: SIGNAL_VERSION,
      stream: SIGNAL_STREAM,
      maxlen: SIGNAL_STREAM_MAXLEN,
      field: SIGNAL_FIELD,
      kill: KILL_KEY,
      modes: [...SIGNAL_MODES],
    }).toEqual({
      version: UB_ENVELOPE_VERSION,
      stream: UB_SIGNAL_STREAM,
      maxlen: UB_SIGNAL_STREAM_MAXLEN,
      field: UB_SIGNAL_FIELD,
      kill: UB_KILL_KEY,
      modes: [...UB_MODES],
    });
  });

  it.each(RULES)('names the family and the settings of %s', (ruleId) => {
    expect(SIGNAL_RULES[ruleId]).toBe(getUbRule(ruleId).family);
    const keys = Object.values(settingKeys(ruleId));
    expect(keys.filter((key) => !isUbConfigKey(key))).toEqual([]);
  });
});

const entry = (over: Record<string, unknown> = {}) => ({
  kind: 'user',
  value: 'user-1',
  reason: 'testing',
  expiresAt: '2027-01-02T00:00:00.000Z',
  ...over,
});

const MODE_ROWS = [undefined, ...UB_MODES, 'inherit', 'loud', ''];
const ENABLED_ROWS = [undefined, 'true', 'false', 'no', ''];
const ALLOWLIST_ROWS = [
  undefined,
  '[]',
  'not json',
  '{}',
  JSON.stringify([entry()]),
  JSON.stringify([entry({ kind: 'device' }), entry({ kind: 'cidr' })]),
  JSON.stringify([entry({ note: 'one key too many' })]),
  JSON.stringify([entry(), entry({ expiresAt: 'soon' })]),
  JSON.stringify([entry({ reason: '' })]),
];

describe('a stored setting means what it means to the shared reader', () => {
  const rows = (values: Record<string, string | undefined>) =>
    new Map(
      Object.entries(values).filter(
        (pair): pair is [string, string] => pair[1] !== undefined
      )
    );

  it.each(RULES)('for the mode of %s', (ruleId) => {
    const keys = settingKeys(ruleId);
    for (const global of MODE_ROWS) {
      for (const family of MODE_ROWS) {
        const shared = effectiveUbMode(
          resolveUbConfig(keys.mode, global).value as UbMode,
          resolveUbConfig(keys.familyMode, family).value as UbMode | 'inherit'
        );
        const own = resolveSettings(
          ruleId,
          rows({ [keys.mode]: global, [keys.familyMode]: family })
        ).mode;
        expect([global, family, own]).toEqual([global, family, shared]);
      }
    }
  });

  it('for a rule switched on or off, and for the allow-list', () => {
    const ruleId = 'UB-AUTHZ-001';
    const keys = settingKeys(ruleId);
    for (const enabled of ENABLED_ROWS) {
      expect(
        resolveSettings(ruleId, rows({ [keys.enabled]: enabled })).enabled
      ).toBe(resolveUbConfig(keys.enabled, enabled).value);
    }
    for (const allowlist of ALLOWLIST_ROWS) {
      expect(
        resolveSettings(ruleId, rows({ [keys.allowlist]: allowlist })).allowlist
      ).toEqual(resolveUbConfig(keys.allowlist, allowlist).value);
    }
  });

  it('exempts the accounts the shared check exempts', () => {
    const lists = [
      [entry()],
      [entry({ value: 'user-2' })],
      [entry({ expiresAt: '2026-12-31T00:00:00.000Z' })],
      [entry({ expiresAt: new Date(NOW).toISOString() })],
      [entry({ kind: 'device' })],
      [entry({ kind: 'cidr', value: '0.0.0.0/0' })],
      [],
    ] as unknown as UbAllowlistEntry[][];
    const subject = { userId: 'user-1', deviceId: null, ip: null };
    for (const list of lists) {
      expect(isAllowlisted(list as never, 'user-1', NOW)).toBe(
        isUbAllowlisted(list, subject, NOW)
      );
    }
  });
});

describe('what money-service publishes', () => {
  it.each(RULES)('is a valid envelope for %s', (ruleId) => {
    const envelope = buildEnvelope(
      {
        ruleId,
        userId: 'clxxxxxxxxxxxxxxxxxxxxxxx',
        ctx: {
          method: 'POST',
          route: '/v1/reseller/settlements/:id/confirm',
          status: 403,
          requestId: 'r'.repeat(128),
        },
        evidence: { matchClass: 'replay.payout-approval' },
        peer: '203.0.113.7',
      },
      NOW
    );
    const parsed = parseUbSignalEnvelope(envelope);
    expect(parsed.success).toBe(true);
    expect(parsed.data).toEqual(envelope);
    expect(envelope.src).toBe('money-service');
    expect(JSON.stringify(envelope)).not.toContain('203.0.113.7');
  });

  it('is a valid envelope for a refused object', () => {
    const envelope = buildEnvelope(
      {
        ruleId: 'UB-AUTHZ-002',
        userId: 'clxxxxxxxxxxxxxxxxxxxxxxx',
        ctx: {
          method: 'POST',
          route: '/v1/wise/recipients/:id/revalidate',
          status: 404,
        },
        evidence: {
          field: 'payout-recipient',
          valueSha256: 'a'.repeat(64),
        },
      },
      NOW
    );
    const parsed = parseUbSignalEnvelope(envelope);
    expect(parsed.success).toBe(true);
    expect(parsed.data).toEqual(envelope);
  });

  it('has ids that sort by time, as the shared ones do', () => {
    expect(newSignalId(NOW)).toHaveLength(newUbSignalId(NOW).length);
    expect(newSignalId(NOW).slice(0, 10)).toBe(newUbSignalId(NOW).slice(0, 10));
    expect(newSignalId(NOW)).not.toBe(newSignalId(NOW));
  });
});
