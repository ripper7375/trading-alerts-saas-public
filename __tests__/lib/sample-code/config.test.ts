/**
 * @jest-environment node
 */

/** Free sample settings (M1): approved defaults and bounds, sources, env kill switch, version. */

const mockFindMany = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    systemConfig: { findMany: (...a: unknown[]) => mockFindMany(...a) },
  },
}));

import {
  SAMPLE_CODE_SETTINGS_CATEGORY,
  SAMPLE_CODE_SETTING_DEFINITIONS,
  SAMPLE_CODE_SETTING_NAMES,
  computeSettingsVersion,
  getSampleCodeSettings,
  isSampleCodeProgramEnabled,
  isSampleLinkCheckCollecting,
  parseSampleCodeSettingValue,
  resolveSampleCodeSettings,
} from '@/lib/sample-code/config';

const ORIGINAL_ENV = process.env['SAMPLE_CODE_PROGRAM_ENABLED'];

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env['SAMPLE_CODE_PROGRAM_ENABLED'];
});

afterAll(() => {
  if (ORIGINAL_ENV === undefined) {
    delete process.env['SAMPLE_CODE_PROGRAM_ENABLED'];
  } else {
    process.env['SAMPLE_CODE_PROGRAM_ENABLED'] = ORIGINAL_ENV;
  }
});

describe('definitions', () => {
  it('holds the approved keys, defaults and bounds (blueprint §2.3, §6.1)', () => {
    expect(SAMPLE_CODE_SETTINGS_CATEGORY).toBe('sample_code');
    const table = SAMPLE_CODE_SETTING_NAMES.map((name) => {
      const d = SAMPLE_CODE_SETTING_DEFINITIONS[name];
      return d.valueType === 'number'
        ? [d.key, d.default, d.min, d.max]
        : [d.key, d.default];
    });
    expect(table).toEqual([
      ['sample_code_program_enabled', false],
      ['sample_code_trial_days', 7, 1, 30],
      ['sample_code_ttl_days', 60, 7, 365],
      ['sample_code_max_batch_size', 100, 1, 500],
      ['sample_code_max_outstanding_per_reseller', 50, 0, 1000],
      ['sample_code_max_redemptions_per_device', 1, 0, 10],
      ['sample_code_ip_alert_threshold_24h', 3, 0, 100],
      ['sample_code_ip_block_threshold_24h', 10, 0, 1000],
      ['sample_code_link_check_enabled', false],
      ['sample_code_link_check_enforce', false],
      ['sample_code_link_check_exempt_user_ids', ''],
      ['trial_abuse.mode', 'off'],
      ['trial_abuse.succession_days', 14, 0, 90],
      ['trial_abuse.max_cluster_size', 50, 2, 500],
      ['trial_abuse.min_ban_cluster_size', 3, 3, 500],
      ['trial_abuse.max_actions_per_day', 5, 1, 5],
    ]);
  });
});

describe('the free sample review settings (order T2a)', () => {
  const rows = (mode: string) => [{ key: 'trial_abuse.mode', value: mode }];

  it('is off when there is no row', () => {
    const resolved = resolveSampleCodeSettings([], undefined);
    expect(resolved.settings.trialAbuseMode).toEqual({
      key: 'trial_abuse.mode',
      value: 'off',
      source: 'default',
    });
  });

  it.each([
    ['shadow', 'shadow', 'database'],
    [' SHADOW ', 'shadow', 'database'],
    ['off', 'off', 'database'],
    ['enforce', 'enforce', 'database'],
    [' Enforce ', 'enforce', 'database'],
    ['on', 'off', 'invalid'],
    ['true', 'off', 'invalid'],
    ['', 'off', 'invalid'],
  ])('reads %j as %s', (raw, value, source) => {
    const setting = resolveSampleCodeSettings(rows(raw), undefined).settings
      .trialAbuseMode;
    expect(setting.value).toBe(value);
    expect(setting.source).toBe(source);
  });

  it('takes both numbers from the database when they are in bounds', () => {
    const resolved = resolveSampleCodeSettings(
      [
        { key: 'trial_abuse.succession_days', value: '21' },
        { key: 'trial_abuse.max_cluster_size', value: '12' },
      ],
      undefined
    );
    expect(resolved.settings.trialAbuseSuccessionDays.value).toBe(21);
    expect(resolved.settings.trialAbuseMaxClusterSize.value).toBe(12);
  });

  it.each([
    ['trialAbuseSuccessionDays', '91'],
    ['trialAbuseSuccessionDays', '-1'],
    ['trialAbuseSuccessionDays', '1.5'],
    ['trialAbuseMaxClusterSize', '1'],
    ['trialAbuseMaxClusterSize', '501'],
    ['trialAbuseMinBanClusterSize', '2'],
    ['trialAbuseMaxActionsPerDay', '0'],
    ['trialAbuseMaxActionsPerDay', '6'],
  ] as const)('refuses %s = %p', (name, raw) => {
    expect(parseSampleCodeSettingValue(name, raw)).toBeUndefined();
  });
});

describe('the exempt user list (a string setting)', () => {
  const parse = (raw: string) =>
    parseSampleCodeSettingValue('linkCheckExemptUserIds', raw);

  it('normalises commas, spaces and new lines, and drops repeats', () => {
    expect(parse(' cm1abc,\n cm2def  cm1abc,, ')).toBe('cm1abc,cm2def');
    expect(parse('')).toBe('');
    expect(parse('  \n ')).toBe('');
  });

  it('holds at most 50 ids', () => {
    const ids = Array.from({ length: 51 }, (_, i) => `user${i}`);
    expect(parse(ids.slice(0, 50).join(','))).toBe(ids.slice(0, 50).join(','));
    expect(parse(ids.join(','))).toBeUndefined();
  });

  it.each([
    ['an e-mail address', 'someone@example.com'],
    ['punctuation', 'cm1abc;drop'],
    ['an over-long id', 'a'.repeat(65)],
  ])('refuses %s', (_label, raw) => {
    expect(parse(raw)).toBeUndefined();
  });

  it('exempts nobody when the stored value is bad', () => {
    const resolved = resolveSampleCodeSettings(
      [
        {
          key: 'sample_code_link_check_exempt_user_ids',
          value: 'someone@example.com',
        },
      ],
      undefined
    );
    expect(resolved.settings.linkCheckExemptUserIds).toEqual({
      key: 'sample_code_link_check_exempt_user_ids',
      value: '',
      source: 'invalid',
      invalidStoredValue: 'someone@example.com',
    });
  });
});

describe('isSampleLinkCheckCollecting', () => {
  const rows = (program: string, collect: string) => [
    { key: 'sample_code_program_enabled', value: program },
    { key: 'sample_code_link_check_enabled', value: collect },
  ];

  it.each([
    ['true', 'true', true],
    ['true', 'false', false],
    ['false', 'true', false],
  ])('program %s, collect %s: %p', async (program, collect, expected) => {
    mockFindMany.mockResolvedValue(rows(program, collect));
    expect(await isSampleLinkCheckCollecting()).toBe(expected);
  });

  it('is off with no row at all', async () => {
    mockFindMany.mockResolvedValue([]);
    expect(await isSampleLinkCheckCollecting()).toBe(false);
  });

  it('follows the env kill switch of the program', async () => {
    mockFindMany.mockResolvedValue(rows('true', 'true'));
    process.env['SAMPLE_CODE_PROGRAM_ENABLED'] = 'false';
    expect(await isSampleLinkCheckCollecting()).toBe(false);
  });

  it('answers false when the settings cannot be read', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockFindMany.mockRejectedValue(new Error('db down'));
    expect(await isSampleLinkCheckCollecting()).toBe(false);
    error.mockRestore();
  });
});

describe('parseSampleCodeSettingValue', () => {
  it.each([
    ['trialDays', '1', 1],
    ['trialDays', '30', 30],
    ['maxOutstandingPerReseller', '0', 0],
    ['enabled', 'true', true],
    ['enabled', 'FALSE', false],
  ] as const)('accepts %s = %p', (name, raw, expected) => {
    expect(parseSampleCodeSettingValue(name, raw)).toBe(expected);
  });

  it.each([
    ['trialDays', '0'],
    ['trialDays', '31'],
    ['trialDays', '7.5'],
    ['trialDays', ''],
    ['ttlDays', '6'],
    ['maxBatchSize', '501'],
    ['maxBatchSize', 'ten'],
    ['enabled', 'yes'],
  ] as const)('refuses %s = %p', (name, raw) => {
    expect(parseSampleCodeSettingValue(name, raw)).toBeUndefined();
  });
});

describe('resolveSampleCodeSettings', () => {
  it('uses the code defaults when there is no row, with the program off', () => {
    const resolved = resolveSampleCodeSettings([], undefined);
    expect(resolved.settings.enabled).toEqual({
      key: 'sample_code_program_enabled',
      value: false,
      source: 'default',
    });
    expect(resolved.settings.trialDays.value).toBe(7);
    expect(resolved.settings.maxBatchSize.value).toBe(100);
    expect(resolved.effectiveEnabled).toBe(false);
  });

  it('tags a stored value as database and a bad one as invalid (default applies)', () => {
    const resolved = resolveSampleCodeSettings(
      [
        { key: 'sample_code_trial_days', value: '14' },
        { key: 'sample_code_ttl_days', value: '9999' },
      ],
      undefined
    );
    expect(resolved.settings.trialDays).toMatchObject({
      value: 14,
      source: 'database',
    });
    expect(resolved.settings.ttlDays).toEqual({
      key: 'sample_code_ttl_days',
      value: 60,
      source: 'invalid',
      invalidStoredValue: '9999',
    });
  });

  it('lets SAMPLE_CODE_PROGRAM_ENABLED=false override a switched-on row', () => {
    const rows = [{ key: 'sample_code_program_enabled', value: 'true' }];
    expect(resolveSampleCodeSettings(rows, undefined).effectiveEnabled).toBe(
      true
    );
    const killed = resolveSampleCodeSettings(rows, 'false');
    expect(killed.enabled).toBe(true);
    expect(killed.envKillSwitch).toBe(true);
    expect(killed.effectiveEnabled).toBe(false);
  });

  it('does not let the env var switch the program on', () => {
    expect(resolveSampleCodeSettings([], 'true').effectiveEnabled).toBe(false);
  });
});

describe('readers', () => {
  it('reads only the sample keys', async () => {
    mockFindMany.mockResolvedValue([]);
    await getSampleCodeSettings();
    const keys = mockFindMany.mock.calls[0][0].where.key.in as string[];
    expect(keys).toHaveLength(16);
    expect(keys.every((k) => /^(sample_code_|trial_abuse\.)/.test(k))).toBe(
      true
    );
  });

  it('honours the env kill switch from the process environment', async () => {
    mockFindMany.mockResolvedValue([
      { key: 'sample_code_program_enabled', value: 'true' },
    ]);
    expect(await isSampleCodeProgramEnabled()).toBe(true);
    process.env['SAMPLE_CODE_PROGRAM_ENABLED'] = 'false';
    expect(await isSampleCodeProgramEnabled()).toBe(false);
  });

  it('answers false, never on, when the settings cannot be read', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockFindMany.mockRejectedValue(new Error('db down'));
    expect(await isSampleCodeProgramEnabled()).toBe(false);
    error.mockRestore();
  });
});

describe('computeSettingsVersion', () => {
  it('is null without rows and the newest updatedAt otherwise', () => {
    expect(computeSettingsVersion([])).toBeNull();
    expect(
      computeSettingsVersion([
        { updatedAt: new Date('2026-12-01T00:00:00.000Z') },
        { updatedAt: new Date('2026-12-22T00:00:00.000Z') },
      ])
    ).toBe('2026-12-22T00:00:00.000Z');
  });
});
