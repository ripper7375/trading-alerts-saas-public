/**
 * UB-1b: the `user_ban.*` SystemConfig registry (`@trading-alerts/types/user-ban`, design v1.2
 * §14.3). Nothing is seeded: a missing row is the default, and `mode` defaults to `off`.
 */

import {
  DEFAULT_SIGNUP_WEIGHTS,
  UB_ALLOWLIST_MAX_DAYS,
  UB_CONFIG_CATEGORY,
  UB_CONFIG_PREFIX,
  UB_CONFIG_REGISTRY,
  UB_FAMILIES,
  UB_RULES,
  allowlistExpiryProblems,
  getUbConfigEntry,
  isUbConfigKey,
  resolveUbConfig,
  serializeUbConfigValue,
  validateUbConfigValue,
} from '../../../packages/types/src/user-ban';

describe('registry shape', () => {
  it('has no key outside the user_ban category and prefix', () => {
    expect(UB_CONFIG_CATEGORY).toBe('user_ban');
    for (const entry of UB_CONFIG_REGISTRY) {
      expect(entry.category).toBe('user_ban');
      expect(entry.key.startsWith(UB_CONFIG_PREFIX)).toBe(true);
      expect(entry.key.length).toBeGreaterThan(UB_CONFIG_PREFIX.length);
    }
  });

  it('has unique keys', () => {
    const keys = UB_CONFIG_REGISTRY.map((e) => e.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('covers every key family of design §14.3', () => {
    const keys = new Set(UB_CONFIG_REGISTRY.map((e) => e.key));
    const required = [
      'mode',
      'thresholds.ban',
      'thresholds.watch',
      'half_life_hours',
      'family_diversity_min',
      'storm.max_bans',
      'storm.window_minutes',
      'allowlist',
      'decoy_paths',
      'signup.block_score',
      'signup.review_score',
      'signup.weights',
      'sla.appeal_hours',
      'money.billing_on_ban',
      'money.billing_on_terminate',
      'money.renewal_alert_hours',
      'money.extend_on_false_positive',
      'money.commissions_on_ban',
      'money.commissions_on_terminate',
      'terminate.required_approvals',
      'terminate.allowed_admin_ids',
      'terminate.undo_hours',
    ];
    for (const key of required) {
      expect(keys.has(`${UB_CONFIG_PREFIX}${key}`)).toBe(true);
    }
    for (const family of UB_FAMILIES) {
      expect(keys.has(`${UB_CONFIG_PREFIX}mode.family.${family}`)).toBe(true);
    }
    for (const rule of UB_RULES) {
      for (const field of ['enabled', 'points', 'params']) {
        expect(keys.has(`${UB_CONFIG_PREFIX}rule.${rule.id}.${field}`)).toBe(
          true
        );
      }
    }
    expect(
      [...keys].some((key) => key.startsWith(`${UB_CONFIG_PREFIX}retention.`))
    ).toBe(true);
  });

  it('knows its own keys and nothing else', () => {
    expect(isUbConfigKey('user_ban.mode')).toBe(true);
    expect(isUbConfigKey('user_ban.rule.UB-INJ-001.points')).toBe(true);
    expect(isUbConfigKey('user_ban.rule.UB-INJ-999.points')).toBe(false);
    expect(isUbConfigKey('mode')).toBe(false);
    expect(isUbConfigKey('affiliate_discount_percent')).toBe(false);
  });

  it('counts 33 fixed keys, 8 family overrides and 75 rule keys', () => {
    const rule = UB_CONFIG_REGISTRY.filter((e) => e.key.includes('.rule.'));
    const family = UB_CONFIG_REGISTRY.filter((e) =>
      e.key.includes('.mode.family.')
    );
    expect(rule).toHaveLength(75);
    expect(family).toHaveLength(8);
    expect(UB_CONFIG_REGISTRY).toHaveLength(34 + 8 + 75);
  });

  it('ships the sign-up guard switched off and takes only its three words', () => {
    expect(resolveUbConfig('user_ban.signup_guard', undefined)).toEqual({
      value: 'off',
      source: 'default',
    });
    for (const word of ['off', 'shadow', 'enforce']) {
      expect(resolveUbConfig('user_ban.signup_guard', word).value).toBe(word);
    }
    expect(resolveUbConfig('user_ban.signup_guard', 'on')).toEqual({
      value: 'off',
      source: 'invalid',
    });
  });

  it('ships the sign-in record switched off', () => {
    expect(resolveUbConfig('user_ban.identity_capture', undefined)).toEqual({
      value: false,
      source: 'default',
    });
    expect(resolveUbConfig('user_ban.identity_capture', 'true').value).toBe(
      true
    );
    expect(resolveUbConfig('user_ban.identity_capture', 'on')).toEqual({
      value: false,
      source: 'invalid',
    });
  });
});

describe('every default', () => {
  it.each(UB_CONFIG_REGISTRY.map((e) => [e.key, e] as const))(
    '%s: the default passes its own validator and round-trips through storage',
    (_key, entry) => {
      expect(entry.schema.safeParse(entry.default).success).toBe(true);
      const stored = serializeUbConfigValue(entry.valueType, entry.default);
      const checked = validateUbConfigValue(entry.key, stored);
      expect(checked).toEqual({ ok: true, value: entry.default });
      expect(resolveUbConfig(entry.key, stored)).toEqual({
        value: entry.default,
        source: 'stored',
      });
    }
  );

  it('matches the design values', () => {
    const def = (key: string) =>
      getUbConfigEntry(`${UB_CONFIG_PREFIX}${key}`)?.default;
    expect(def('mode')).toBe('off');
    expect(def('thresholds.ban')).toBe(100);
    expect(def('thresholds.watch')).toBe(50);
    expect(def('half_life_hours')).toBe(6);
    expect(def('family_diversity_min')).toBe(2);
    expect(def('storm.max_bans')).toBe(5);
    expect(def('storm.window_minutes')).toBe(10);
    expect(def('signup.block_score')).toBe(90);
    expect(def('signup.review_score')).toBe(50);
    expect(def('sla.appeal_hours')).toBe(72);
    expect(def('money.billing_on_ban')).toBe('flag_only');
    expect(def('money.billing_on_terminate')).toBe('cancel_after_undo_window');
    expect(def('money.renewal_alert_hours')).toBe(72);
    expect(def('money.extend_on_false_positive')).toBe(true);
    expect(def('money.commissions_on_ban')).toBe('hold');
    expect(def('money.commissions_on_terminate')).toBe('hold_for_review');
    expect(def('terminate.required_approvals')).toBe(1);
    expect(def('terminate.allowed_admin_ids')).toEqual([]);
    expect(def('terminate.undo_hours')).toBe(24);
    expect(def('allowlist')).toEqual([]);
    expect(def('decoy_paths')).toEqual([]);
    expect(def('signup.weights')).toEqual(DEFAULT_SIGNUP_WEIGHTS);
    expect(def('retention.raw_ip_days')).toBe(90);
    expect(def('retention.signals_terminated_months')).toBe(36);
    expect(def('retention.device_months')).toBe(13);
  });

  it('takes each rule default from the catalog', () => {
    for (const rule of UB_RULES) {
      expect(
        getUbConfigEntry(`${UB_CONFIG_PREFIX}rule.${rule.id}.points`)?.default
      ).toBe(rule.points);
      expect(
        getUbConfigEntry(`${UB_CONFIG_PREFIX}rule.${rule.id}.enabled`)?.default
      ).toBe(true);
    }
  });

  it('defaults every family override to inherit', () => {
    for (const family of UB_FAMILIES) {
      expect(
        getUbConfigEntry(`${UB_CONFIG_PREFIX}mode.family.${family}`)?.default
      ).toBe('inherit');
    }
  });
});

describe('absence means the default; mode is off', () => {
  it('returns the default for a missing row', () => {
    expect(resolveUbConfig('user_ban.mode', undefined)).toEqual({
      value: 'off',
      source: 'default',
    });
    expect(resolveUbConfig('user_ban.mode', null)).toEqual({
      value: 'off',
      source: 'default',
    });
    expect(resolveUbConfig('user_ban.thresholds.ban', undefined)).toEqual({
      value: 100,
      source: 'default',
    });
  });

  it('reads a stored value', () => {
    expect(resolveUbConfig('user_ban.mode', 'shadow')).toEqual({
      value: 'shadow',
      source: 'stored',
    });
    expect(resolveUbConfig('user_ban.thresholds.ban', '120')).toEqual({
      value: 120,
      source: 'stored',
    });
    expect(
      resolveUbConfig('user_ban.money.extend_on_false_positive', 'false')
    ).toEqual({
      value: false,
      source: 'stored',
    });
  });

  it('falls back to the default, not to a looser value, when a stored row is invalid', () => {
    expect(resolveUbConfig('user_ban.mode', 'enforce_everything')).toEqual({
      value: 'off',
      source: 'invalid',
    });
    expect(resolveUbConfig('user_ban.mode', '')).toEqual({
      value: 'off',
      source: 'invalid',
    });
    expect(resolveUbConfig('user_ban.thresholds.ban', 'abc')).toEqual({
      value: 100,
      source: 'invalid',
    });
  });

  it('throws for a key that is not in the registry (a programming error)', () => {
    expect(() => resolveUbConfig('user_ban.nope', undefined)).toThrow(
      'unknown user_ban key'
    );
    expect(() => resolveUbConfig('mode', undefined)).toThrow();
  });
});

describe('validators reject bad values', () => {
  const bad: Array<[string, string]> = [
    ['user_ban.mode', 'ENFORCE'],
    ['user_ban.mode', 'enforce_all'],
    ['user_ban.mode.family.INJ', 'sometimes'],
    ['user_ban.mode.family.XYZ', 'off'],
    ['user_ban.thresholds.ban', '0'],
    ['user_ban.thresholds.ban', '-5'],
    ['user_ban.thresholds.ban', '12.5'],
    ['user_ban.thresholds.ban', 'NaN'],
    ['user_ban.thresholds.ban', ''],
    ['user_ban.thresholds.ban', '99999999'],
    ['user_ban.half_life_hours', '0'],
    ['user_ban.family_diversity_min', '9'],
    ['user_ban.storm.max_bans', '0'],
    ['user_ban.signup.block_score', '0'],
    ['user_ban.sla.appeal_hours', '0'],
    ['user_ban.money.billing_on_ban', 'delete_subscription'],
    ['user_ban.money.billing_on_terminate', 'refund'],
    ['user_ban.money.commissions_on_ban', 'forfeit'],
    ['user_ban.money.commissions_on_terminate', 'forfeit'],
    ['user_ban.money.extend_on_false_positive', 'yes'],
    ['user_ban.money.extend_on_false_positive', '1'],
    ['user_ban.terminate.required_approvals', '0'],
    ['user_ban.terminate.required_approvals', '3'],
    ['user_ban.terminate.undo_hours', '0'],
    ['user_ban.terminate.allowed_admin_ids', '"admin"'],
    ['user_ban.terminate.allowed_admin_ids', '[1]'],
    ['user_ban.allowlist', 'not json'],
    ['user_ban.allowlist', '{}'],
    ['user_ban.allowlist', '[{"kind":"user","value":"u1","reason":"qa"}]'],
    [
      'user_ban.allowlist',
      '[{"kind":"ip","value":"u1","reason":"qa","expiresAt":"2026-12-22T00:00:00Z"}]',
    ],
    [
      'user_ban.allowlist',
      '[{"kind":"user","value":"u1","reason":"","expiresAt":"2026-12-22T00:00:00Z"}]',
    ],
    ['user_ban.decoy_paths', '["/admin/x"]'],
    ['user_ban.decoy_paths', '[1]'],
    ['user_ban.decoy_paths', '"/api/x"'],
    ['user_ban.signup.weights', '{}'],
    ['user_ban.signup.weights', '{"deviceCookie":100}'],
    ['user_ban.rule.UB-INJ-001.enabled', 'maybe'],
    ['user_ban.rule.UB-INJ-001.points', '-1'],
    ['user_ban.rule.UB-INJ-001.points', '5000'],
    ['user_ban.rule.UB-INJ-001.params', '[]'],
    ['user_ban.rule.UB-INJ-001.params', '"x"'],
    ['user_ban.retention.raw_ip_days', '0'],
    ['user_ban.nope', '1'],
  ];

  it.each(bad)('%s rejects %j', (key, raw) => {
    const result = validateUbConfigValue(key, raw);
    expect(result.ok).toBe(false);
  });

  it('accepts good values of each type', () => {
    expect(validateUbConfigValue('user_ban.mode', 'enforce_critical')).toEqual({
      ok: true,
      value: 'enforce_critical',
    });
    expect(
      validateUbConfigValue('user_ban.mode.family.INJ', 'inherit')
    ).toEqual({
      ok: true,
      value: 'inherit',
    });
    expect(validateUbConfigValue('user_ban.half_life_hours', '4.5')).toEqual({
      ok: true,
      value: 4.5,
    });
    expect(
      validateUbConfigValue('user_ban.terminate.required_approvals', '2')
    ).toEqual({
      ok: true,
      value: 2,
    });
    expect(
      validateUbConfigValue('user_ban.rule.UB-INJ-001.params', '{"window":10}')
    ).toEqual({
      ok: true,
      value: { window: 10 },
    });
    expect(
      validateUbConfigValue('user_ban.decoy_paths', '["/api/internal/export"]')
    ).toEqual({
      ok: true,
      value: ['/api/internal/export'],
    });
  });

  it('does not echo the rejected value in the error', () => {
    const secretLike = 'SENSITIVE-LOOKING-0123';
    for (const key of [
      'user_ban.mode',
      'user_ban.thresholds.ban',
      'user_ban.allowlist',
    ]) {
      const result = validateUbConfigValue(key, secretLike);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).not.toContain(secretLike);
      }
    }
  });
});

describe('allow-list expiry (design §8.6)', () => {
  const now = new Date('2026-12-21T10:00:00.000Z');
  const day = 86_400_000;

  it('accepts entries that expire within 30 days', () => {
    const entries = [
      { expiresAt: new Date(now.getTime() + day).toISOString() },
      {
        expiresAt: new Date(
          now.getTime() + UB_ALLOWLIST_MAX_DAYS * day
        ).toISOString(),
      },
    ];
    expect(allowlistExpiryProblems(entries, now)).toEqual([]);
  });

  it('flags entries that are expired, too far away, or not dates', () => {
    const entries = [
      { expiresAt: new Date(now.getTime() - day).toISOString() },
      { expiresAt: new Date(now.getTime() + 31 * day).toISOString() },
      { expiresAt: 'soon' },
      { expiresAt: new Date(now.getTime() + 2 * day).toISOString() },
    ];
    expect(allowlistExpiryProblems(entries, now)).toEqual([0, 1, 2]);
  });
});
