/**
 * @jest-environment node
 */
/**
 * lib/reseller/config.ts — the display reader, the fail-closed pricing reader and
 * the pure resolution rules (Reseller Milestone 1, design 3.2 / H-03).
 */

import {
  RESELLER_MONEY_SETTING_NAMES,
  RESELLER_SETTING_DEFINITIONS,
  RESELLER_SETTING_KEY_LIST,
  RESELLER_SETTING_NAMES,
  RESELLER_SETTINGS_CATEGORY,
  ResellerPricingUnsetError,
  getResellerSettings,
  isResellerReviewsEnabled,
  parseResellerSettingValue,
  requireResellerPricing,
  resellerPricingUnsetBody,
  resolveResellerSettings,
  serializeResellerSettingValue,
  validateResellerMergedState,
} from '@/lib/reseller/config';

jest.mock('@/lib/db/prisma', () => ({
  prisma: { systemConfig: { findMany: jest.fn() } },
}));

const MONEY_ROWS = [
  { key: 'reseller_wholesale_price_usd', value: '8.00' },
  { key: 'reseller_retail_price_usd', value: '20.00' },
  { key: 'reseller_view_bonus_rate_per_1k_usd', value: '1.50' },
  { key: 'reseller_view_bonus_cap_usd', value: '30.00' },
];

function client(
  rows: Array<{ key: string; value: string }> | Error
): NonNullable<Parameters<typeof getResellerSettings>[0]> & {
  systemConfig: { findMany: jest.Mock };
} {
  return {
    systemConfig: {
      findMany: jest.fn(async () => {
        if (rows instanceof Error) throw rows;
        return rows;
      }),
    },
  } as never;
}

describe('reseller settings catalog', () => {
  it('defines exactly 27 keys, all reseller_*, unique', () => {
    expect(RESELLER_SETTING_NAMES).toHaveLength(27);
    expect(RESELLER_SETTING_KEY_LIST).toHaveLength(27);
    expect(new Set(RESELLER_SETTING_KEY_LIST).size).toBe(27);
    expect(
      RESELLER_SETTING_KEY_LIST.every((k) => k.startsWith('reseller_'))
    ).toBe(true);
    expect(RESELLER_SETTINGS_CATEGORY).toBe('reseller');
  });

  it('gives the four money keys NO code default and every other key one (a cap may default to "no limit")', () => {
    expect(RESELLER_MONEY_SETTING_NAMES).toHaveLength(4);
    for (const name of RESELLER_SETTING_NAMES) {
      const definition = RESELLER_SETTING_DEFINITIONS[name];
      if (RESELLER_MONEY_SETTING_NAMES.includes(name as never)) {
        expect(definition.default).toBeNull();
      } else if (name === 'maxBonusVideosPerContract') {
        expect(definition).toMatchObject({ default: null, nullable: true });
      } else {
        expect(definition.default).not.toBeNull();
      }
    }
  });

  it('is off by default (opt-in go-live)', () => {
    expect(RESELLER_SETTING_DEFINITIONS.enabled.default).toBe(false);
  });

  it('holds the claim and trusted-reseller keys, bounds and defaults', () => {
    const d = RESELLER_SETTING_DEFINITIONS;
    expect(d.claimEnabled).toMatchObject({
      key: 'reseller_claim_enabled',
      valueType: 'boolean',
      default: false,
    });
    expect(d.buyerMaxWaitingClaims).toMatchObject({
      key: 'reseller_buyer_max_waiting_claims',
      default: 3,
      min: 1,
      max: 50,
      integer: true,
      money: false,
    });
    expect(d.raisedUnpaidCapMax).toMatchObject({
      key: 'reseller_raised_unpaid_cap_max',
      default: 50,
      min: 5,
      max: 500,
      integer: true,
      money: false,
    });
    expect(d.trustedMinOnTimePct).toMatchObject({
      key: 'reseller_trusted_min_on_time_pct',
      default: 90,
      min: 0,
      max: 100,
      money: false,
    });
    const resolved = resolveResellerSettings([], undefined);
    expect(resolved.settings.claimEnabled.value).toBe(false);
    expect(resolved.settings.buyerMaxWaitingClaims.value).toBe(3);
  });

  it('holds the review keys, bounds and defaults', () => {
    const d = RESELLER_SETTING_DEFINITIONS;
    expect(d.reviewsEnabled).toMatchObject({
      key: 'reseller_reviews_enabled',
      valueType: 'boolean',
      default: false,
    });
    expect(d.trustedMinRating).toMatchObject({
      key: 'reseller_trusted_min_rating',
      default: 4,
      min: 1,
      max: 5,
      integer: false,
      money: false,
    });
    expect(d.trustedMinReviews).toMatchObject({
      key: 'reseller_trusted_min_reviews',
      default: 10,
      min: 1,
      max: 500,
      integer: true,
      money: false,
    });
    const resolved = resolveResellerSettings([], undefined);
    expect(resolved.settings.reviewsEnabled.value).toBe(false);
    expect(resolved.settings.trustedMinRating.value).toBe(4);
    expect(resolved.settings.trustedMinReviews.value).toBe(10);
  });

  it('holds the View Bonus v2 keys, bounds and defaults', () => {
    const d = RESELLER_SETTING_DEFINITIONS;
    expect(d.viewBonusWindowDays).toMatchObject({
      min: 1,
      max: 90,
      default: 30,
    });
    expect(d.viewBonusGraceDays).toMatchObject({
      key: 'reseller_view_bonus_grace_days',
      min: 1,
      max: 60,
      default: 7,
    });
    expect(d.bonusGeoMode).toMatchObject({
      key: 'reseller_view_bonus_geo_mode',
      options: ['VIEWS_ONLY', 'VIEWS_AND_GEO'],
      default: 'VIEWS_AND_GEO',
    });
    expect(d.bonusGeoPlatforms).toMatchObject({
      key: 'reseller_view_bonus_geo_platforms',
      default: ['TIKTOK', 'INSTAGRAM_REELS', 'YOUTUBE_SHORTS'],
    });
    expect(d.allowedPlatforms).toMatchObject({
      key: 'reseller_allowed_platforms',
      default: [
        'TIKTOK',
        'INSTAGRAM_REELS',
        'FACEBOOK_REELS',
        'YOUTUBE_SHORTS',
        'X',
      ],
    });
    expect(d.maxBonusVideosPerContract).toMatchObject({
      key: 'reseller_max_bonus_videos_per_contract',
      min: 1,
      max: 1000,
      default: null,
    });
    expect(d.bonusMinPayoutUsd).toMatchObject({
      key: 'reseller_bonus_min_payout_usd',
      min: 0,
      max: 500,
      default: 15,
      money: false,
    });
  });
});

describe('View Bonus v2 values', () => {
  it('reads the geo mode, the platform lists and the nullable cap; refuses junk', () => {
    expect(parseResellerSettingValue('bonusGeoMode', 'VIEWS_ONLY')).toBe(
      'VIEWS_ONLY'
    );
    expect(parseResellerSettingValue('bonusGeoMode', 'BOTH')).toBeUndefined();
    expect(
      parseResellerSettingValue('allowedPlatforms', '["X","TIKTOK"]')
    ).toEqual(['X', 'TIKTOK']);
    for (const bad of ['[]', '["SNAP"]', '["X","X"]', '["TH"]', 'X']) {
      expect(
        parseResellerSettingValue('allowedPlatforms', bad)
      ).toBeUndefined();
    }
    expect(parseResellerSettingValue('maxBonusVideosPerContract', 'null')).toBe(
      null
    );
    expect(parseResellerSettingValue('maxBonusVideosPerContract', '12')).toBe(
      12
    );
    for (const bad of ['0', '1001', '2.5', '']) {
      expect(
        parseResellerSettingValue('maxBonusVideosPerContract', bad)
      ).toBeUndefined();
    }
    // only the nullable setting reads the text "null"
    expect(
      parseResellerSettingValue('viewBonusGraceDays', 'null')
    ).toBeUndefined();
    expect(
      serializeResellerSettingValue('maxBonusVideosPerContract', null)
    ).toBe('null');
    expect(serializeResellerSettingValue('bonusMinPayoutUsd', 15)).toBe(
      '15.00'
    );
    expect(serializeResellerSettingValue('bonusGeoMode', 'VIEWS_ONLY')).toBe(
      'VIEWS_ONLY'
    );
  });

  it('treats a missing cap row as the default "no limit", never as unset money', () => {
    const resolved = resolveResellerSettings(MONEY_ROWS, undefined);
    expect(resolved.settings.maxBonusVideosPerContract).toMatchObject({
      value: null,
      source: 'default',
    });
    expect(resolved.moneyUnset).toEqual([]);
  });
});

describe('parseResellerSettingValue', () => {
  it('enforces the documented bounds', () => {
    expect(
      parseResellerSettingValue('wholesalePriceUsd', '0.49')
    ).toBeUndefined();
    expect(parseResellerSettingValue('wholesalePriceUsd', '0.50')).toBe(0.5);
    expect(
      parseResellerSettingValue('wholesalePriceUsd', '500.01')
    ).toBeUndefined();
    expect(parseResellerSettingValue('retailPriceUsd', '0.99')).toBeUndefined();
    expect(parseResellerSettingValue('retailPriceUsd', '1000')).toBe(1000);
    expect(parseResellerSettingValue('viewBonusRatePer1kUsd', '0')).toBe(0);
    expect(
      parseResellerSettingValue('viewBonusRatePer1kUsd', '50.01')
    ).toBeUndefined();
    expect(parseResellerSettingValue('viewBonusCapUsd', '500')).toBe(500);
    expect(parseResellerSettingValue('codeDurationDays', '29')).toBeUndefined();
    expect(parseResellerSettingValue('codeDurationDays', '30')).toBe(30);
    expect(parseResellerSettingValue('defaultBatchSize', '4')).toBeUndefined();
    expect(parseResellerSettingValue('defaultBatchSize', '11')).toBeUndefined();
    expect(parseResellerSettingValue('maxUnpaidCodes', '51')).toBeUndefined();
    expect(
      parseResellerSettingValue('pendingCodeTtlDays', '13')
    ).toBeUndefined();
    expect(
      parseResellerSettingValue('remittanceSlaHours', '169')
    ).toBeUndefined();
    expect(
      parseResellerSettingValue('minGeoSharePct', '49.99')
    ).toBeUndefined();
    expect(parseResellerSettingValue('minGeoSharePct', '50.01')).toBe(50.01);
  });

  it('rejects more than two decimals, fractions on integers, blanks and junk', () => {
    expect(
      parseResellerSettingValue('wholesalePriceUsd', '8.005')
    ).toBeUndefined();
    expect(
      parseResellerSettingValue('defaultBatchSize', '7.5')
    ).toBeUndefined();
    expect(parseResellerSettingValue('wholesalePriceUsd', '')).toBeUndefined();
    expect(
      parseResellerSettingValue('wholesalePriceUsd', 'abc')
    ).toBeUndefined();
    expect(parseResellerSettingValue('enabled', 'yes')).toBeUndefined();
    expect(parseResellerSettingValue('enabled', 'TRUE')).toBe(true);
  });

  it('accepts only a non-empty, unique, upper-case alpha-2 country array', () => {
    expect(
      parseResellerSettingValue('eligibleCountries', '["TH","MY"]')
    ).toEqual(['TH', 'MY']);
    for (const bad of [
      '[]',
      '["th"]',
      '["THA"]',
      '["TH","TH"]',
      '"TH"',
      '{',
      '',
    ]) {
      expect(
        parseResellerSettingValue('eligibleCountries', bad)
      ).toBeUndefined();
    }
  });

  it('serializes money with two decimals and countries as JSON', () => {
    expect(serializeResellerSettingValue('wholesalePriceUsd', 8)).toBe('8.00');
    expect(serializeResellerSettingValue('minGeoSharePct', 50.01)).toBe(
      '50.01'
    );
    expect(serializeResellerSettingValue('defaultBatchSize', 10)).toBe('10');
    expect(serializeResellerSettingValue('enabled', false)).toBe('false');
    expect(
      serializeResellerSettingValue('eligibleCountries', ['TH', 'BR'])
    ).toBe('["TH","BR"]');
  });
});

describe('resolveResellerSettings sources', () => {
  it('with no rows: money keys are unset/null, the rest default, program off', () => {
    const resolved = resolveResellerSettings([], undefined);
    for (const name of RESELLER_MONEY_SETTING_NAMES) {
      expect(resolved.settings[name]).toMatchObject({
        value: null,
        source: 'unset',
      });
    }
    expect(resolved.settings.defaultBatchSize).toMatchObject({
      value: 10,
      source: 'default',
    });
    expect(resolved.settings.eligibleCountries.value).toEqual([
      'TH',
      'MY',
      'VN',
      'ID',
      'BR',
    ]);
    expect(resolved.enabled).toBe(false);
    expect(resolved.effectiveEnabled).toBe(false);
    expect(resolved.moneyUnset).toEqual(RESELLER_MONEY_SETTING_NAMES);
  });

  it('reads valid rows as database and tags a bad stored value invalid', () => {
    const resolved = resolveResellerSettings(
      [
        ...MONEY_ROWS.slice(1),
        { key: 'reseller_wholesale_price_usd', value: 'banana' },
        { key: 'reseller_default_batch_size', value: '99' },
      ],
      undefined
    );
    expect(resolved.settings.retailPriceUsd).toMatchObject({
      value: 20,
      source: 'database',
    });
    // a money key never invents a number: invalid -> null
    expect(resolved.settings.wholesalePriceUsd).toMatchObject({
      value: null,
      source: 'invalid',
      invalidStoredValue: 'banana',
    });
    // a non-money key shows its default, flagged invalid
    expect(resolved.settings.defaultBatchSize).toMatchObject({
      value: 10,
      source: 'invalid',
      invalidStoredValue: '99',
    });
    expect(resolved.moneyUnset).toEqual(['wholesalePriceUsd']);
  });

  it('env RESELLER_PROGRAM_ENABLED=false forces the program off over the DB switch', () => {
    const rows = [
      ...MONEY_ROWS,
      { key: 'reseller_program_enabled', value: 'true' },
    ];
    expect(resolveResellerSettings(rows, undefined).effectiveEnabled).toBe(
      true
    );
    const killed = resolveResellerSettings(rows, 'false');
    expect(killed.enabled).toBe(true);
    expect(killed.envKillSwitch).toBe(true);
    expect(killed.effectiveEnabled).toBe(false);
  });

  it('validateResellerMergedState flags wholesale > retail and batch > max unpaid', () => {
    const bad = resolveResellerSettings(
      [
        { key: 'reseller_wholesale_price_usd', value: '25.00' },
        { key: 'reseller_retail_price_usd', value: '20.00' },
        { key: 'reseller_default_batch_size', value: '10' },
        { key: 'reseller_max_unpaid_codes', value: '5' },
      ],
      undefined
    );
    expect(
      validateResellerMergedState(bad)
        .map((i) => i.code)
        .sort()
    ).toEqual(['BATCH_ABOVE_MAX_UNPAID', 'WHOLESALE_ABOVE_RETAIL']);
    expect(
      validateResellerMergedState(
        resolveResellerSettings(MONEY_ROWS, undefined)
      )
    ).toEqual([]);
  });
});

describe('getResellerSettings (display reader)', () => {
  it('reads SystemConfig once, uncached, for exactly the 20 keys', async () => {
    const c = client(MONEY_ROWS);
    const first = await getResellerSettings(c);
    await getResellerSettings(c);
    expect(c.systemConfig.findMany).toHaveBeenCalledTimes(2);
    expect(c.systemConfig.findMany).toHaveBeenCalledWith({
      where: { key: { in: RESELLER_SETTING_KEY_LIST } },
      select: { key: true, value: true },
    });
    expect(first.settings.wholesalePriceUsd.value).toBe(8);
  });

  it('lets a failed read propagate instead of inventing settings', async () => {
    await expect(
      getResellerSettings(client(new Error('db down')))
    ).rejects.toThrow('db down');
  });
});

describe('requireResellerPricing (fail-closed reader)', () => {
  it('returns the four money values when all are valid', async () => {
    await expect(requireResellerPricing(client(MONEY_ROWS))).resolves.toEqual({
      wholesalePriceUsd: 8,
      retailPriceUsd: 20,
      viewBonusRatePer1kUsd: 1.5,
      viewBonusCapUsd: 30,
    });
  });

  it('accepts a zero bonus rate and cap (both bounds start at 0)', async () => {
    const rows = [
      MONEY_ROWS[0]!,
      MONEY_ROWS[1]!,
      { key: 'reseller_view_bonus_rate_per_1k_usd', value: '0' },
      { key: 'reseller_view_bonus_cap_usd', value: '0' },
    ];
    await expect(requireResellerPricing(client(rows))).resolves.toMatchObject({
      viewBonusRatePer1kUsd: 0,
      viewBonusCapUsd: 0,
    });
  });

  it('throws RESELLER_PRICING_UNSET naming every missing money key', async () => {
    const error = await requireResellerPricing(client([])).catch((e) => e);
    expect(error).toBeInstanceOf(ResellerPricingUnsetError);
    expect(error.status).toBe(503);
    expect(error.code).toBe('RESELLER_PRICING_UNSET');
    expect(error.unsetKeys).toEqual([
      'reseller_wholesale_price_usd',
      'reseller_retail_price_usd',
      'reseller_view_bonus_rate_per_1k_usd',
      'reseller_view_bonus_cap_usd',
    ]);
    expect(resellerPricingUnsetBody(error)).toEqual({
      error: 'Reseller pricing is not configured',
      code: 'RESELLER_PRICING_UNSET',
      unsetKeys: error.unsetKeys,
    });
  });

  it.each([
    ['one key missing', MONEY_ROWS.slice(1)],
    [
      'an unparseable value',
      [
        { key: 'reseller_wholesale_price_usd', value: 'n/a' },
        ...MONEY_ROWS.slice(1),
      ],
    ],
    [
      'an out-of-bounds value',
      [
        { key: 'reseller_wholesale_price_usd', value: '0.10' },
        ...MONEY_ROWS.slice(1),
      ],
    ],
    [
      'wholesale above retail',
      [
        { key: 'reseller_wholesale_price_usd', value: '30.00' },
        ...MONEY_ROWS.slice(1),
      ],
    ],
  ])('refuses %s', async (_label, rows) => {
    await expect(requireResellerPricing(client(rows))).rejects.toBeInstanceOf(
      ResellerPricingUnsetError
    );
  });

  it('never falls back to a number when the database read fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(
      requireResellerPricing(client(new Error('connection reset')))
    ).rejects.toBeInstanceOf(ResellerPricingUnsetError);
  });
});

describe('isResellerReviewsEnabled', () => {
  const on = { key: 'reseller_program_enabled', value: 'true' };
  const reviews = { key: 'reseller_reviews_enabled', value: 'true' };

  it('needs the program and the reviews switch', async () => {
    await expect(isResellerReviewsEnabled(client([on, reviews]))).resolves.toBe(
      true
    );
    await expect(isResellerReviewsEnabled(client([on]))).resolves.toBe(false);
    await expect(isResellerReviewsEnabled(client([reviews]))).resolves.toBe(
      false
    );
  });

  it('answers false when the settings cannot be read', async () => {
    await expect(
      isResellerReviewsEnabled(client(new Error('db down')))
    ).resolves.toBe(false);
  });
});
