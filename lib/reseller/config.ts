/**
 * Reseller program settings — the single reader for the admin-editable
 * `reseller_*` SystemConfig keys (`/admin/settings/reseller`).
 *
 * Why this file is stricter than `lib/disbursement/settings.ts`: the four MONEY
 * keys (wholesale price, retail price, view-bonus rate, view-bonus cap) have NO
 * code default. An unset, unreadable or out-of-bounds money key never turns into
 * a number — a fallback price would leak into contracts and settlements as real
 * money. Two readers split the job:
 *
 *  - `getResellerSettings()`   display / admin UI. Tags every key with its
 *                              `source` (`database | default | unset | invalid`)
 *                              and returns `value: null` for a money key that is
 *                              unset or invalid. A failed read throws.
 *  - `requireResellerPricing()` financial mutations (contract create, settlement
 *                              create/unlock, Stripe session create). Throws
 *                              `ResellerPricingUnsetError` (HTTP 503
 *                              `RESELLER_PRICING_UNSET`) unless all four money
 *                              keys are present, valid and `wholesale <= retail`.
 *
 * Both read `SystemConfig` uncached, one `findMany` per call. Existing signed
 * contracts keep the figures snapshotted on the contract row; these keys only
 * feed NEW contracts (CONTRACT_LOCKED, Agreement 3.2 / 9.2).
 *
 * Confidentiality (Agreement 8.2): no `reseller_*` key may reach a public
 * endpoint or a `NEXT_PUBLIC_*` variable; `__tests__/lib/systemconfig-figures-guard.test.ts`
 * holds that.
 *
 * @module lib/reseller/config
 */

import 'server-only';

import type { PrismaClient } from '.prisma/non-market-client';

import { prisma } from '@/lib/db/prisma';

import { PRIMARY_PLATFORMS } from './application-constants';
import { BONUS_GEO_MODES, LEGACY_PLATFORMS } from './bonus-terms';

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// DEFINITIONS
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** SystemConfig.category of every reseller row. */
export const RESELLER_SETTINGS_CATEGORY = 'reseller';

/** `SystemConfigHistory.oldValue` is NOT NULL: written on the first write of a key. */
export const RESELLER_UNSET_OLD_VALUE = '(unset)';

export type ResellerMoneySettingName =
  | 'wholesalePriceUsd'
  | 'retailPriceUsd'
  | 'viewBonusRatePer1kUsd'
  | 'viewBonusCapUsd';

export type ResellerSettingName =
  | 'enabled'
  | 'stripeCheckoutEnabled'
  | ResellerMoneySettingName
  | 'codeDurationDays'
  | 'defaultBatchSize'
  | 'maxUnpaidCodes'
  | 'pendingCodeTtlDays'
  | 'remittanceSlaHours'
  | 'viewBonusWindowDays'
  | 'minGeoSharePct'
  | 'eligibleCountries'
  | 'viewBonusGraceDays'
  | 'bonusGeoMode'
  | 'bonusGeoPlatforms'
  | 'allowedPlatforms'
  | 'maxBonusVideosPerContract'
  | 'bonusMinPayoutUsd'
  | 'claimEnabled'
  | 'buyerMaxWaitingClaims'
  | 'raisedUnpaidCapMax'
  | 'trustedMinOnTimePct'
  | 'reviewsEnabled'
  | 'trustedMinRating'
  | 'trustedMinReviews';

export interface BooleanResellerSettingDefinition {
  key: string;
  valueType: 'boolean';
  default: boolean;
  description: string;
}

export interface NumberResellerSettingDefinition {
  key: string;
  valueType: 'number';
  /** `null` = NO code default (the four money keys). */
  default: number | null;
  min: number;
  max: number;
  /** true = whole numbers only; false = up to 2 decimal places */
  integer: boolean;
  /** true for the four money keys: unset means unset, never a fallback. */
  money: boolean;
  /** true = `null` ("no limit") is a valid value, stored as the text `null`. */
  nullable?: boolean;
  description: string;
}

export interface JsonResellerSettingDefinition {
  key: string;
  valueType: 'json';
  /** What the list holds: ISO country codes, or platform codes. */
  items: 'country' | 'platform';
  default: string[];
  description: string;
}

/** A text setting with a fixed set of values. */
export interface EnumResellerSettingDefinition {
  key: string;
  valueType: 'string';
  options: readonly string[];
  default: string;
  description: string;
}

export type ResellerSettingDefinition =
  | BooleanResellerSettingDefinition
  | NumberResellerSettingDefinition
  | JsonResellerSettingDefinition
  | EnumResellerSettingDefinition;

export const RESELLER_SETTING_DEFINITIONS: {
  enabled: BooleanResellerSettingDefinition;
  stripeCheckoutEnabled: BooleanResellerSettingDefinition;
  wholesalePriceUsd: NumberResellerSettingDefinition;
  retailPriceUsd: NumberResellerSettingDefinition;
  viewBonusRatePer1kUsd: NumberResellerSettingDefinition;
  viewBonusCapUsd: NumberResellerSettingDefinition;
  codeDurationDays: NumberResellerSettingDefinition;
  defaultBatchSize: NumberResellerSettingDefinition;
  maxUnpaidCodes: NumberResellerSettingDefinition;
  pendingCodeTtlDays: NumberResellerSettingDefinition;
  remittanceSlaHours: NumberResellerSettingDefinition;
  viewBonusWindowDays: NumberResellerSettingDefinition;
  minGeoSharePct: NumberResellerSettingDefinition;
  eligibleCountries: JsonResellerSettingDefinition;
  viewBonusGraceDays: NumberResellerSettingDefinition;
  bonusGeoMode: EnumResellerSettingDefinition;
  bonusGeoPlatforms: JsonResellerSettingDefinition;
  allowedPlatforms: JsonResellerSettingDefinition;
  maxBonusVideosPerContract: NumberResellerSettingDefinition;
  bonusMinPayoutUsd: NumberResellerSettingDefinition;
  claimEnabled: BooleanResellerSettingDefinition;
  buyerMaxWaitingClaims: NumberResellerSettingDefinition;
  raisedUnpaidCapMax: NumberResellerSettingDefinition;
  trustedMinOnTimePct: NumberResellerSettingDefinition;
  reviewsEnabled: BooleanResellerSettingDefinition;
  trustedMinRating: NumberResellerSettingDefinition;
  trustedMinReviews: NumberResellerSettingDefinition;
} = {
  enabled: {
    key: 'reseller_program_enabled',
    valueType: 'boolean',
    default: false,
    description:
      'Master switch for code redemption and new reseller contract/batch issuance (env RESELLER_PROGRAM_ENABLED=false overrides). Expiry crons ignore it.',
  },
  stripeCheckoutEnabled: {
    key: 'reseller_stripe_checkout_enabled',
    valueType: 'boolean',
    default: false,
    description:
      'Card (Stripe) checkout for reseller wholesale payments. Off by default; bank and USDT remittances are not affected. A payment already open at Stripe can still complete.',
  },
  wholesalePriceUsd: {
    key: 'reseller_wholesale_price_usd',
    valueType: 'number',
    default: null,
    min: 0.5,
    max: 500,
    integer: false,
    money: true,
    description:
      'Wholesale price per activation code (USD). No code default; copied into each new contract.',
  },
  retailPriceUsd: {
    key: 'reseller_retail_price_usd',
    valueType: 'number',
    default: null,
    min: 1,
    max: 1000,
    integer: false,
    money: true,
    description:
      'Standard retail MSRP floor (USD) used for the spread and the anti-dumping reference. No code default; at least the wholesale price.',
  },
  viewBonusRatePer1kUsd: {
    key: 'reseller_view_bonus_rate_per_1k_usd',
    valueType: 'number',
    default: null,
    min: 0,
    max: 50,
    integer: false,
    money: true,
    description:
      'View Bonus (USD) per full 1,000 verified organic views. No code default.',
  },
  viewBonusCapUsd: {
    key: 'reseller_view_bonus_cap_usd',
    valueType: 'number',
    default: null,
    min: 0,
    max: 500,
    integer: false,
    money: true,
    description:
      'Maximum View Bonus (USD) per pre-approved video. No code default.',
  },
  codeDurationDays: {
    key: 'reseller_code_duration_days',
    valueType: 'number',
    default: 30,
    min: 30,
    max: 30,
    integer: true,
    money: false,
    description: 'PRO days granted per code (fixed at 30 in the MVP).',
  },
  defaultBatchSize: {
    key: 'reseller_default_batch_size',
    valueType: 'number',
    default: 10,
    min: 5,
    max: 10,
    integer: true,
    money: false,
    description: 'Default number of PENDING_PAYMENT codes per batch.',
  },
  maxUnpaidCodes: {
    key: 'reseller_max_unpaid_codes',
    valueType: 'number',
    default: 10,
    min: 5,
    max: 50,
    integer: true,
    money: false,
    description:
      'Maximum concurrent PENDING_PAYMENT codes per reseller (at least the default batch size).',
  },
  pendingCodeTtlDays: {
    key: 'reseller_pending_code_ttl_days',
    valueType: 'number',
    default: 90,
    min: 14,
    max: 365,
    integer: true,
    money: false,
    description:
      'Days after which an unfunded PENDING_PAYMENT code is reclaimed. Funded ACTIVE codes never expire automatically.',
  },
  remittanceSlaHours: {
    key: 'reseller_remittance_sla_hours',
    valueType: 'number',
    default: 48,
    min: 1,
    max: 168,
    integer: true,
    money: false,
    description:
      'Hours from the reseller reporting a sale to a confirmed wholesale settlement.',
  },
  viewBonusWindowDays: {
    key: 'reseller_view_bonus_window_days',
    valueType: 'number',
    default: 30,
    min: 1,
    max: 90,
    integer: true,
    money: false,
    description:
      'Days after publication before a View Bonus claim is eligible; copied into each new contract.',
  },
  minGeoSharePct: {
    key: 'reseller_view_bonus_min_geo_share_pct',
    valueType: 'number',
    default: 50.01,
    min: 50,
    max: 100,
    integer: false,
    money: false,
    description:
      'Minimum share (%) of viewers in the eligible countries for a View Bonus (Agreement 5.3 "majority").',
  },
  eligibleCountries: {
    key: 'reseller_eligible_countries',
    valueType: 'json',
    items: 'country',
    default: ['TH', 'MY', 'VN', 'ID', 'BR'],
    description:
      'Eligible target jurisdictions (ISO-3166-1 alpha-2) for View Bonus geo verification.',
  },
  viewBonusGraceDays: {
    key: 'reseller_view_bonus_grace_days',
    valueType: 'number',
    default: 7,
    min: 1,
    max: 60,
    integer: true,
    money: false,
    description:
      'Days a claim stays open after the claim window ends (agreement v3.3 and later).',
  },
  bonusGeoMode: {
    key: 'reseller_view_bonus_geo_mode',
    valueType: 'string',
    options: BONUS_GEO_MODES,
    default: 'VIEWS_AND_GEO',
    description:
      'VIEWS_AND_GEO also requires the target-country share on the geo-checked platforms; VIEWS_ONLY never does (agreement v3.3 and later).',
  },
  bonusGeoPlatforms: {
    key: 'reseller_view_bonus_geo_platforms',
    valueType: 'json',
    items: 'platform',
    default: [...LEGACY_PLATFORMS],
    description:
      'Platforms whose claims need the target-country share under VIEWS_AND_GEO (agreement v3.3 and later).',
  },
  allowedPlatforms: {
    key: 'reseller_allowed_platforms',
    valueType: 'json',
    items: 'platform',
    default: [...PRIMARY_PLATFORMS],
    description:
      'Platforms a new contract may submit videos on (agreement v3.3 and later).',
  },
  maxBonusVideosPerContract: {
    key: 'reseller_max_bonus_videos_per_contract',
    valueType: 'number',
    default: null,
    min: 1,
    max: 1000,
    integer: true,
    money: false,
    nullable: true,
    description:
      'Most videos per contract that can earn a View Bonus; empty = no limit (agreement v3.3 and later).',
  },
  bonusMinPayoutUsd: {
    key: 'reseller_bonus_min_payout_usd',
    valueType: 'number',
    default: 15,
    min: 0,
    max: 500,
    integer: false,
    money: false,
    description:
      'Smallest monthly View Bonus payout (USD); less rolls over to the next month (agreement v3.3 and later).',
  },
  claimEnabled: {
    key: 'reseller_claim_enabled',
    valueType: 'boolean',
    default: false,
    description:
      'Buyers can register a code before it is funded; PRO starts when the payment is confirmed. Needs the v3.4 agreement. Already registered codes still activate when this is off.',
  },
  buyerMaxWaitingClaims: {
    key: 'reseller_buyer_max_waiting_claims',
    valueType: 'number',
    default: 3,
    min: 1,
    max: 50,
    integer: true,
    money: false,
    description:
      'How many registered codes one buyer account may have waiting for activation.',
  },
  raisedUnpaidCapMax: {
    key: 'reseller_raised_unpaid_cap_max',
    valueType: 'number',
    default: 50,
    min: 5,
    max: 500,
    integer: true,
    money: false,
    description:
      'Highest raised unpaid-code ceiling an admin may give a trusted reseller.',
  },
  trustedMinOnTimePct: {
    key: 'reseller_trusted_min_on_time_pct',
    valueType: 'number',
    default: 90,
    min: 0,
    max: 100,
    integer: true,
    money: false,
    description:
      'Share of registered codes a reseller must pay within the remittance window (last 90 days) to be shown as eligible for a raised ceiling.',
  },
  reviewsEnabled: {
    key: 'reseller_reviews_enabled',
    valueType: 'boolean',
    default: false,
    description:
      'Customers can rate their reseller, and the directory shows ratings and reviews. Needs the v3.4 agreement and the lawyer check. Moderation stays available when this is off.',
  },
  trustedMinRating: {
    key: 'reseller_trusted_min_rating',
    valueType: 'number',
    default: 4,
    min: 1,
    max: 5,
    integer: false,
    money: false,
    description:
      'Rating average a reseller needs to be shown as eligible for a raised ceiling.',
  },
  trustedMinReviews: {
    key: 'reseller_trusted_min_reviews',
    valueType: 'number',
    default: 10,
    min: 1,
    max: 500,
    integer: true,
    money: false,
    description:
      'Published reviews a reseller needs before the rating average counts.',
  },
};

export const RESELLER_SETTING_NAMES: ResellerSettingName[] = [
  'enabled',
  'stripeCheckoutEnabled',
  'wholesalePriceUsd',
  'retailPriceUsd',
  'viewBonusRatePer1kUsd',
  'viewBonusCapUsd',
  'codeDurationDays',
  'defaultBatchSize',
  'maxUnpaidCodes',
  'pendingCodeTtlDays',
  'remittanceSlaHours',
  'viewBonusWindowDays',
  'minGeoSharePct',
  'eligibleCountries',
  'viewBonusGraceDays',
  'bonusGeoMode',
  'bonusGeoPlatforms',
  'allowedPlatforms',
  'maxBonusVideosPerContract',
  'bonusMinPayoutUsd',
  'claimEnabled',
  'buyerMaxWaitingClaims',
  'raisedUnpaidCapMax',
  'trustedMinOnTimePct',
  'reviewsEnabled',
  'trustedMinRating',
  'trustedMinReviews',
];

export const RESELLER_MONEY_SETTING_NAMES: ResellerMoneySettingName[] = [
  'wholesalePriceUsd',
  'retailPriceUsd',
  'viewBonusRatePer1kUsd',
  'viewBonusCapUsd',
];

/** All SystemConfig keys, in RESELLER_SETTING_NAMES order. */
export const RESELLER_SETTING_KEY_LIST: string[] = RESELLER_SETTING_NAMES.map(
  (name) => RESELLER_SETTING_DEFINITIONS[name].key
);

/** Upper bound for the eligible-countries list (every ISO-3166-1 alpha-2 code). */
export const RESELLER_MAX_ELIGIBLE_COUNTRIES = 249;

const COUNTRY_CODE = /^[A-Z]{2}$/;

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TYPES
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** `null` only for a nullable setting saved as "no limit". */
export type ResellerSettingValue = boolean | number | string | string[] | null;

export type ResellerSettingSource =
  | 'database'
  | 'default'
  | 'unset'
  | 'invalid';

export interface ResellerSettingRow {
  key: string;
  value: string;
}

export interface ResolvedResellerSetting<T extends ResellerSettingValue> {
  key: string;
  /** `null` for a money key that is `unset` or `invalid`, or a nullable key with no limit. */
  value: T | null;
  source: ResellerSettingSource;
  /** The stored text when `source === 'invalid'`. */
  invalidStoredValue?: string;
}

export interface ResolvedResellerSettings {
  settings: {
    enabled: ResolvedResellerSetting<boolean>;
    stripeCheckoutEnabled: ResolvedResellerSetting<boolean>;
    wholesalePriceUsd: ResolvedResellerSetting<number>;
    retailPriceUsd: ResolvedResellerSetting<number>;
    viewBonusRatePer1kUsd: ResolvedResellerSetting<number>;
    viewBonusCapUsd: ResolvedResellerSetting<number>;
    codeDurationDays: ResolvedResellerSetting<number>;
    defaultBatchSize: ResolvedResellerSetting<number>;
    maxUnpaidCodes: ResolvedResellerSetting<number>;
    pendingCodeTtlDays: ResolvedResellerSetting<number>;
    remittanceSlaHours: ResolvedResellerSetting<number>;
    viewBonusWindowDays: ResolvedResellerSetting<number>;
    minGeoSharePct: ResolvedResellerSetting<number>;
    eligibleCountries: ResolvedResellerSetting<string[]>;
    viewBonusGraceDays: ResolvedResellerSetting<number>;
    bonusGeoMode: ResolvedResellerSetting<string>;
    bonusGeoPlatforms: ResolvedResellerSetting<string[]>;
    allowedPlatforms: ResolvedResellerSetting<string[]>;
    maxBonusVideosPerContract: ResolvedResellerSetting<number>;
    bonusMinPayoutUsd: ResolvedResellerSetting<number>;
    claimEnabled: ResolvedResellerSetting<boolean>;
    buyerMaxWaitingClaims: ResolvedResellerSetting<number>;
    raisedUnpaidCapMax: ResolvedResellerSetting<number>;
    trustedMinOnTimePct: ResolvedResellerSetting<number>;
    reviewsEnabled: ResolvedResellerSetting<boolean>;
    trustedMinRating: ResolvedResellerSetting<number>;
    trustedMinReviews: ResolvedResellerSetting<number>;
  };
  /** DB switch (default false). */
  enabled: boolean;
  /** true when env RESELLER_PROGRAM_ENABLED === 'false' in THIS deployment. */
  envKillSwitch: boolean;
  /** enabled && !envKillSwitch */
  effectiveEnabled: boolean;
  /** Money keys that are `unset` or `invalid` (they block go-live). */
  moneyUnset: ResellerMoneySettingName[];
}

export interface ResellerPricing {
  wholesalePriceUsd: number;
  retailPriceUsd: number;
  viewBonusRatePer1kUsd: number;
  viewBonusCapUsd: number;
}

/** Raised when pricing cannot be proven valid; maps to HTTP 503 RESELLER_PRICING_UNSET. */
export class ResellerPricingUnsetError extends Error {
  readonly code = 'RESELLER_PRICING_UNSET';
  readonly status = 503;
  readonly unsetKeys: string[];

  constructor(unsetKeys: string[], detail?: string) {
    super(
      detail ??
        `Reseller pricing is not configured (${unsetKeys.join(', ') || 'unreadable'})`
    );
    this.name = 'ResellerPricingUnsetError';
    this.unsetKeys = unsetKeys;
  }
}

/** Response body for every 503 raised while pricing is unset. */
export function resellerPricingUnsetBody(error: ResellerPricingUnsetError): {
  error: string;
  code: 'RESELLER_PRICING_UNSET';
  unsetKeys: string[];
} {
  return {
    error: 'Reseller pricing is not configured',
    code: error.code,
    unsetKeys: error.unsetKeys,
  };
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// PARSING / SERIALIZING
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function isTwoDecimalPlaces(value: number): boolean {
  const scaled = value * 100;
  return Math.abs(scaled - Math.round(scaled)) < 1e-6;
}

/** Country list as stored: a non-empty JSON array of unique upper-case alpha-2 codes. */
export function isValidCountryList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= RESELLER_MAX_ELIGIBLE_COUNTRIES &&
    value.every((c) => typeof c === 'string' && COUNTRY_CODE.test(c)) &&
    new Set(value).size === value.length
  );
}

/** Platform list as stored: a non-empty JSON array of unique, known platform codes. */
export function isValidPlatformList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (p) =>
        typeof p === 'string' &&
        (PRIMARY_PLATFORMS as readonly string[]).includes(p)
    ) &&
    new Set(value).size === value.length
  );
}

/**
 * Parse one stored value. Returns undefined when unparseable or out of
 * bounds; the caller decides what that means (default, or "invalid"). Never throws.
 */
export function parseResellerSettingValue(
  name: ResellerSettingName,
  raw: string
): ResellerSettingValue | undefined {
  const definition: ResellerSettingDefinition =
    RESELLER_SETTING_DEFINITIONS[name];
  const text = String(raw).trim();
  if (definition.valueType === 'boolean') {
    const lowered = text.toLowerCase();
    if (lowered === 'true') return true;
    if (lowered === 'false') return false;
    return undefined;
  }
  if (definition.valueType === 'json') {
    const isValid =
      definition.items === 'platform'
        ? isValidPlatformList
        : isValidCountryList;
    try {
      const parsed: unknown = JSON.parse(text);
      return isValid(parsed) ? parsed : undefined;
    } catch {
      return undefined;
    }
  }
  if (definition.valueType === 'string') {
    return definition.options.includes(text) ? text : undefined;
  }
  if (definition.nullable && text === 'null') return null;
  if (text === '') return undefined;
  const value = Number(text);
  if (!Number.isFinite(value)) return undefined;
  if (value < definition.min || value > definition.max) return undefined;
  if (definition.integer && !Number.isInteger(value)) return undefined;
  if (!definition.integer && !isTwoDecimalPlaces(value)) return undefined;
  return value;
}

/** Serialize a value the way it is stored in SystemConfig.value. */
export function serializeResellerSettingValue(
  name: ResellerSettingName,
  value: ResellerSettingValue
): string {
  const definition: ResellerSettingDefinition =
    RESELLER_SETTING_DEFINITIONS[name];
  if (value === null) return 'null';
  if (definition.valueType === 'number' && !definition.integer) {
    return (value as number).toFixed(2);
  }
  if (definition.valueType === 'json') return JSON.stringify(value);
  return String(value);
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// RESOLUTION (pure)
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Resolve every key from the SystemConfig rows. A missing row takes the code
 * default for the sixteen non-money keys (`source: 'default'`) and is `unset` for a
 * money key. A present but unparseable / out-of-bounds row is `invalid`: a
 * non-money key shows its default, a money key shows `null`.
 */
export function resolveResellerSettings(
  rows: ResellerSettingRow[],
  envProgramEnabled: string | undefined
): ResolvedResellerSettings {
  const byKey = new Map<string, string>();
  for (const row of rows) byKey.set(row.key, row.value);

  const resolve = (
    name: ResellerSettingName
  ): ResolvedResellerSetting<ResellerSettingValue> => {
    const definition: ResellerSettingDefinition =
      RESELLER_SETTING_DEFINITIONS[name];
    const raw = byKey.get(definition.key);
    const fallback: ResellerSettingValue | null = definition.default;
    if (raw === undefined) {
      // a nullable key's missing row is its default ("no limit"), not "unset"
      const unset =
        fallback === null &&
        !(definition.valueType === 'number' && definition.nullable);
      return unset
        ? { key: definition.key, value: null, source: 'unset' }
        : { key: definition.key, value: fallback, source: 'default' };
    }
    const parsed = parseResellerSettingValue(name, raw);
    if (parsed === undefined) {
      return {
        key: definition.key,
        value: fallback,
        source: 'invalid',
        invalidStoredValue: raw,
      };
    }
    return { key: definition.key, value: parsed, source: 'database' };
  };

  const settings = Object.fromEntries(
    RESELLER_SETTING_NAMES.map((name) => [name, resolve(name)])
  ) as unknown as ResolvedResellerSettings['settings'];

  const enabled = settings.enabled.value === true;
  const envKillSwitch = envProgramEnabled === 'false';
  const moneyUnset = RESELLER_MONEY_SETTING_NAMES.filter(
    (name) => settings[name].value === null
  );

  return {
    settings,
    enabled,
    envKillSwitch,
    effectiveEnabled: enabled && !envKillSwitch,
    moneyUnset,
  };
}

/** A merged-state rule the settings route enforces before it writes. */
export interface ResellerMergedStateIssue {
  code: 'WHOLESALE_ABOVE_RETAIL' | 'BATCH_ABOVE_MAX_UNPAID';
  message: string;
}

/**
 * Cross-field rules over the effective values (current rows + the proposed
 * change): `wholesale <= retail` and `defaultBatchSize <= maxUnpaidCodes`.
 */
export function validateResellerMergedState(
  resolved: ResolvedResellerSettings
): ResellerMergedStateIssue[] {
  const issues: ResellerMergedStateIssue[] = [];
  const { settings } = resolved;
  const wholesale = settings.wholesalePriceUsd.value;
  const retail = settings.retailPriceUsd.value;
  if (wholesale !== null && retail !== null && wholesale > retail) {
    issues.push({
      code: 'WHOLESALE_ABOVE_RETAIL',
      message: 'The wholesale price must not exceed the retail MSRP floor',
    });
  }
  const batch = settings.defaultBatchSize.value;
  const maxUnpaid = settings.maxUnpaidCodes.value;
  if (batch !== null && maxUnpaid !== null && batch > maxUnpaid) {
    issues.push({
      code: 'BATCH_ABOVE_MAX_UNPAID',
      message:
        'The default batch size must not exceed the maximum unpaid codes',
    });
  }
  return issues;
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// READERS (DB)
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

type SystemConfigReader = Pick<PrismaClient, 'systemConfig'>;

/**
 * Display reader (admin UI, GET route). Uncached. Never invents a money value.
 * A failed database read propagates: the caller shows an error, not made-up settings.
 */
export async function getResellerSettings(
  client: SystemConfigReader = prisma
): Promise<ResolvedResellerSettings> {
  const rows = await client.systemConfig.findMany({
    where: { key: { in: RESELLER_SETTING_KEY_LIST } },
    select: { key: true, value: true },
  });
  return resolveResellerSettings(rows, process.env['RESELLER_PROGRAM_ENABLED']);
}

/**
 * Fail-closed reader for every financial mutation. Resolves the four money keys
 * from SystemConfig (uncached) or throws `ResellerPricingUnsetError`: a key that
 * is missing, unparseable or out of bounds, `wholesale > retail`, or a database
 * read that fails. There is no fallback value.
 */
export async function requireResellerPricing(
  client: SystemConfigReader = prisma
): Promise<ResellerPricing> {
  let rows: ResellerSettingRow[];
  try {
    rows = await client.systemConfig.findMany({
      where: { key: { in: RESELLER_SETTING_KEY_LIST } },
      select: { key: true, value: true },
    });
  } catch (error) {
    console.error('[reseller-config] SystemConfig read failed', {
      error: error instanceof Error ? error.message : String(error),
    });
    throw new ResellerPricingUnsetError(
      [],
      'Reseller pricing could not be read'
    );
  }

  const resolved = resolveResellerSettings(
    rows,
    process.env['RESELLER_PROGRAM_ENABLED']
  );
  if (resolved.moneyUnset.length > 0) {
    throw new ResellerPricingUnsetError(
      resolved.moneyUnset.map((name) => RESELLER_SETTING_DEFINITIONS[name].key)
    );
  }
  if (
    validateResellerMergedState(resolved).some(
      (issue) => issue.code === 'WHOLESALE_ABOVE_RETAIL'
    )
  ) {
    throw new ResellerPricingUnsetError(
      [
        RESELLER_SETTING_DEFINITIONS.wholesalePriceUsd.key,
        RESELLER_SETTING_DEFINITIONS.retailPriceUsd.key,
      ],
      'Reseller wholesale price exceeds the retail MSRP floor'
    );
  }

  const { settings } = resolved;
  return {
    wholesalePriceUsd: settings.wholesalePriceUsd.value as number,
    retailPriceUsd: settings.retailPriceUsd.value as number,
    viewBonusRatePer1kUsd: settings.viewBonusRatePer1kUsd.value as number,
    viewBonusCapUsd: settings.viewBonusCapUsd.value as number,
  };
}

/**
 * Fail-closed program switch (Milestone 5): `reseller_program_enabled` AND no env kill switch.
 * A database failure answers `false`, never "on".
 */
export async function isResellerProgramEnabled(
  client: SystemConfigReader = prisma
): Promise<boolean> {
  try {
    return (await getResellerSettings(client)).effectiveEnabled;
  } catch (error) {
    console.error('[reseller-config] program switch unreadable', {
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

/**
 * Ratings and reviews: the program is on AND `reseller_reviews_enabled` says so. A database failure
 * answers `false`.
 */
export async function isResellerReviewsEnabled(
  client: SystemConfigReader = prisma
): Promise<boolean> {
  try {
    const resolved = await getResellerSettings(client);
    return (
      resolved.effectiveEnabled &&
      resolved.settings.reviewsEnabled.value === true
    );
  } catch (error) {
    console.error('[reseller-config] reviews switch unreadable', {
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

/**
 * Claim on redeem: the program is on AND `reseller_claim_enabled` says so. A database failure
 * answers `false`.
 */
export async function isResellerClaimEnabled(
  client: SystemConfigReader = prisma
): Promise<boolean> {
  try {
    const resolved = await getResellerSettings(client);
    return (
      resolved.effectiveEnabled && resolved.settings.claimEnabled.value === true
    );
  } catch (error) {
    console.error('[reseller-config] claim switch unreadable', {
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

/**
 * Card checkout switch (Milestone 6a): `reseller_stripe_checkout_enabled`, off unless the row says
 * `true`. A database failure answers `false`. money-service reads the same row itself.
 */
export async function isResellerStripeCheckoutEnabled(
  client: SystemConfigReader = prisma
): Promise<boolean> {
  try {
    const resolved = await getResellerSettings(client);
    return resolved.settings.stripeCheckoutEnabled.value === true;
  } catch (error) {
    console.error('[reseller-config] card checkout switch unreadable', {
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}
