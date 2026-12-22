/**
 * Reseller Agreement — Schedule A canonical form and hash.
 *
 * Agreement v3 keeps every commercial figure in Schedule A and nowhere else
 * (design decision D3). A signed contract row snapshots those figures; the SHA-256
 * computed here is stored beside them as `ResellerContract.scheduleASha256`, so
 * the signed PDF, the template version it was generated from and the figures the
 * system enforces are bound together: change one and the hash no longer matches.
 *
 * The hash covers the canonical JSON of the Schedule A terms: keys sorted,
 * money as fixed two-decimal strings, dates as UTC ISO-8601 with milliseconds,
 * country and platform codes sorted. The same terms always give the same hash,
 * whatever order the caller built the object in or whether a number arrived as a
 * `Decimal`, a string or a number.
 *
 * The field set follows the contract's OWN template version, never the newest
 * one: a v3.1 row hashes today exactly as it did when it was signed. v3.1 and
 * v3.2 use field set 1; v3.3 (View Bonus v2) adds eight View Bonus terms.
 *
 * Pure module: no database, no environment, nothing from SystemConfig. The
 * figures come in as arguments.
 *
 * @module lib/reseller/agreement-template
 */

import { createHash } from 'node:crypto';

import { PRIMARY_PLATFORMS } from './application-constants';
import {
  BONUS_EVIDENCE_MODES,
  BONUS_GEO_MODES,
  BONUS_PAYOUT_TERMS,
} from './bonus-terms';

/**
 * The template version new contract drafts are created on. It stays `v3.1`
 * until the screen-recording upload of View Bonus v2 (M2) is live: v3.3 wording
 * requires a recording the product cannot accept yet.
 */
export const DEFAULT_NEW_CONTRACT_TEMPLATE_VERSION: AgreementTemplateVersion =
  'v3.1';

/**
 * Every version a contract row may carry. `v3.2` is reserved for the legal
 * entity wording change: it hashes like `v3.1` but has no bundled template yet.
 */
export const AGREEMENT_TEMPLATE_VERSIONS = ['v3.1', 'v3.2', 'v3.3'] as const;
export type AgreementTemplateVersion =
  (typeof AGREEMENT_TEMPLATE_VERSIONS)[number];

/**
 * The Schedule A field set of a template version; a different field set can
 * never hash equal. Throws on a version this build does not know.
 */
export function scheduleASchemaVersionOf(templateVersion: string): 1 | 2 {
  switch (templateVersion) {
    case 'v3.1':
    case 'v3.2':
      return 1;
    case 'v3.3':
      return 2;
    default:
      throw new Error(
        `Schedule A agreementTemplateVersion is unknown: ${templateVersion}`
      );
  }
}

export const AGREEMENT_LANGUAGES = ['EN', 'TH'] as const;
export type AgreementLanguage = (typeof AGREEMENT_LANGUAGES)[number];

/** A money amount as the caller holds it: number, decimal string or a Decimal. */
export type ScheduleAAmount =
  | number
  | string
  | { toFixed(digits: number): string };

/** A date as the caller holds it. */
export type ScheduleADate = Date | string;

export interface ScheduleATerms {
  agreementTemplateVersion: string;
  agreementLanguage: AgreementLanguage;
  pricingMode: 'CONTRACT_LOCKED';
  startDate: ScheduleADate;
  endDate: ScheduleADate;
  wholesalePriceUsd: ScheduleAAmount;
  retailPriceUsd: ScheduleAAmount;
  codeDurationDays: number;
  initialBatchSize: number;
  maxUnpaidCodes: number;
  pendingCodeTtlDays: number;
  remittanceSlaHours: number;
  viewBonusRatePer1kUsd: ScheduleAAmount;
  viewBonusCapUsd: ScheduleAAmount;
  viewBonusWindowDays: number;
  minGeoSharePct: ScheduleAAmount;
  eligibleCountries: readonly string[];
  governingJurisdiction: string;
  localCourtVenue: string;
  // View Bonus v2 terms: required from v3.3, ignored for v3.1 / v3.2
  allowedPlatforms?: readonly string[];
  bonusGeoMode?: string;
  bonusGeoPlatforms?: readonly string[];
  viewBonusGraceDays?: number | null;
  maxBonusVideosPerContract?: number | null;
  bonusPayoutTerms?: string;
  bonusEvidenceMode?: string;
  bonusMinPayoutUsd?: ScheduleAAmount;
}

const TWO_DECIMALS = /^\d+(\.\d{1,2})?$/;
const COUNTRY_CODE = /^[A-Z]{2}$/;

/** `8` | `'8.5'` | Decimal(8.5) -> `'8.00'` | `'8.50'`; refuses anything else. */
function canonicalAmount(label: string, value: ScheduleAAmount): string {
  let text: string;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(`Schedule A ${label} is not a valid amount`);
    }
    text = value.toFixed(2);
    if (Math.abs(Number(text) - value) > 1e-9) {
      throw new Error(`Schedule A ${label} has more than 2 decimal places`);
    }
  } else if (typeof value === 'string') {
    text = value.trim();
  } else {
    text = value.toFixed(2);
  }
  if (!TWO_DECIMALS.test(text)) {
    throw new Error(`Schedule A ${label} is not a valid amount`);
  }
  const [whole, fraction = ''] = text.split('.');
  return `${String(Number(whole))}.${fraction.padEnd(2, '0')}`;
}

function canonicalDate(label: string, value: ScheduleADate): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Schedule A ${label} is not a valid date`);
  }
  return date.toISOString();
}

function canonicalInteger(label: string, value: number): number {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`Schedule A ${label} is not a whole number`);
  }
  return value;
}

function canonicalText(label: string, value: string): string {
  const text = value.trim();
  if (text === '') throw new Error(`Schedule A ${label} is empty`);
  return text;
}

function canonicalCountries(value: readonly string[]): string[] {
  if (value.length === 0) {
    throw new Error('Schedule A eligibleCountries is empty');
  }
  const codes = value.map((c) => c.trim().toUpperCase());
  if (!codes.every((c) => COUNTRY_CODE.test(c))) {
    throw new Error('Schedule A eligibleCountries holds an invalid code');
  }
  return [...new Set(codes)].sort();
}

function canonicalPlatforms(
  label: string,
  value: readonly string[] | undefined
): string[] {
  if (value === undefined || value.length === 0) {
    throw new Error(`Schedule A ${label} is empty`);
  }
  const known = PRIMARY_PLATFORMS as readonly string[];
  if (!value.every((p) => known.includes(p))) {
    throw new Error(`Schedule A ${label} holds an unknown platform`);
  }
  return [...new Set(value)].sort();
}

function canonicalChoice<T extends string>(
  label: string,
  value: string | undefined,
  options: readonly T[]
): T {
  if (value === undefined || !(options as readonly string[]).includes(value)) {
    throw new Error(`Schedule A ${label} is not a known value`);
  }
  return value as T;
}

/** `null` ("no limit") is a term of its own; a missing value is an error. */
function canonicalLimit(
  label: string,
  value: number | null | undefined
): number | null {
  if (value === null) return null;
  if (value === undefined) throw new Error(`Schedule A ${label} is missing`);
  return canonicalInteger(label, value);
}

/** The View Bonus v2 terms of field set 2, in canonical form. */
export interface CanonicalBonusTerms {
  allowedPlatforms: string[];
  bonusGeoMode: (typeof BONUS_GEO_MODES)[number];
  bonusGeoPlatforms: string[];
  viewBonusGraceDays: number | null;
  maxBonusVideosPerContract: number | null;
  bonusPayoutTerms: (typeof BONUS_PAYOUT_TERMS)[number];
  bonusEvidenceMode: (typeof BONUS_EVIDENCE_MODES)[number];
  bonusMinPayoutUsd: string;
}

function canonicalBonusTerms(terms: ScheduleATerms): CanonicalBonusTerms {
  if (terms.bonusMinPayoutUsd === undefined) {
    throw new Error('Schedule A bonusMinPayoutUsd is missing');
  }
  return {
    allowedPlatforms: canonicalPlatforms(
      'allowedPlatforms',
      terms.allowedPlatforms
    ),
    bonusGeoMode: canonicalChoice(
      'bonusGeoMode',
      terms.bonusGeoMode,
      BONUS_GEO_MODES
    ),
    bonusGeoPlatforms: canonicalPlatforms(
      'bonusGeoPlatforms',
      terms.bonusGeoPlatforms
    ),
    viewBonusGraceDays: canonicalLimit(
      'viewBonusGraceDays',
      terms.viewBonusGraceDays
    ),
    maxBonusVideosPerContract: canonicalLimit(
      'maxBonusVideosPerContract',
      terms.maxBonusVideosPerContract
    ),
    bonusPayoutTerms: canonicalChoice(
      'bonusPayoutTerms',
      terms.bonusPayoutTerms,
      BONUS_PAYOUT_TERMS
    ),
    bonusEvidenceMode: canonicalChoice(
      'bonusEvidenceMode',
      terms.bonusEvidenceMode,
      BONUS_EVIDENCE_MODES
    ),
    bonusMinPayoutUsd: canonicalAmount(
      'bonusMinPayoutUsd',
      terms.bonusMinPayoutUsd
    ),
  };
}

/** The terms in canonical, hash-ready form (every value a string or integer). */
export interface CanonicalScheduleA extends Partial<CanonicalBonusTerms> {
  schemaVersion: number;
  agreementTemplateVersion: string;
  agreementLanguage: AgreementLanguage;
  pricingMode: 'CONTRACT_LOCKED';
  startDate: string;
  endDate: string;
  wholesalePriceUsd: string;
  retailPriceUsd: string;
  codeDurationDays: number;
  initialBatchSize: number;
  maxUnpaidCodes: number;
  pendingCodeTtlDays: number;
  remittanceSlaHours: number;
  viewBonusRatePer1kUsd: string;
  viewBonusCapUsd: string;
  viewBonusWindowDays: number;
  minGeoSharePct: string;
  eligibleCountries: string[];
  governingJurisdiction: string;
  localCourtVenue: string;
}

/**
 * Normalize Schedule A terms. Throws on a value that cannot be a Schedule A
 * figure (so a hash is never computed over garbage).
 */
export function canonicalizeScheduleA(
  terms: ScheduleATerms
): CanonicalScheduleA {
  if (
    !(AGREEMENT_LANGUAGES as readonly string[]).includes(
      terms.agreementLanguage
    )
  ) {
    throw new Error('Schedule A agreementLanguage must be EN or TH');
  }
  if (terms.pricingMode !== 'CONTRACT_LOCKED') {
    throw new Error('Schedule A pricingMode must be CONTRACT_LOCKED');
  }
  const startDate = canonicalDate('startDate', terms.startDate);
  const endDate = canonicalDate('endDate', terms.endDate);
  if (!(endDate > startDate)) {
    throw new Error('Schedule A endDate must be after startDate');
  }
  const templateVersion = canonicalText(
    'agreementTemplateVersion',
    terms.agreementTemplateVersion
  );
  const schemaVersion = scheduleASchemaVersionOf(templateVersion);
  return {
    ...(schemaVersion === 2 ? canonicalBonusTerms(terms) : {}),
    schemaVersion,
    agreementTemplateVersion: templateVersion,
    agreementLanguage: terms.agreementLanguage,
    pricingMode: terms.pricingMode,
    startDate,
    endDate,
    wholesalePriceUsd: canonicalAmount(
      'wholesalePriceUsd',
      terms.wholesalePriceUsd
    ),
    retailPriceUsd: canonicalAmount('retailPriceUsd', terms.retailPriceUsd),
    codeDurationDays: canonicalInteger(
      'codeDurationDays',
      terms.codeDurationDays
    ),
    initialBatchSize: canonicalInteger(
      'initialBatchSize',
      terms.initialBatchSize
    ),
    maxUnpaidCodes: canonicalInteger('maxUnpaidCodes', terms.maxUnpaidCodes),
    pendingCodeTtlDays: canonicalInteger(
      'pendingCodeTtlDays',
      terms.pendingCodeTtlDays
    ),
    remittanceSlaHours: canonicalInteger(
      'remittanceSlaHours',
      terms.remittanceSlaHours
    ),
    viewBonusRatePer1kUsd: canonicalAmount(
      'viewBonusRatePer1kUsd',
      terms.viewBonusRatePer1kUsd
    ),
    viewBonusCapUsd: canonicalAmount('viewBonusCapUsd', terms.viewBonusCapUsd),
    viewBonusWindowDays: canonicalInteger(
      'viewBonusWindowDays',
      terms.viewBonusWindowDays
    ),
    minGeoSharePct: canonicalAmount('minGeoSharePct', terms.minGeoSharePct),
    eligibleCountries: canonicalCountries(terms.eligibleCountries),
    governingJurisdiction: canonicalText(
      'governingJurisdiction',
      terms.governingJurisdiction
    ),
    localCourtVenue: canonicalText('localCourtVenue', terms.localCourtVenue),
  };
}

/** JSON with every object's keys sorted and no whitespace. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const body = Object.keys(record)
    .sort()
    .filter((key) => record[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
    .join(',');
  return `{${body}}`;
}

/**
 * Lower-case hex SHA-256 of the canonical Schedule A. Store it as
 * `ResellerContract.scheduleASha256` when the contract is signed.
 */
export function computeScheduleASha256(terms: ScheduleATerms): string {
  return createHash('sha256')
    .update(canonicalJson(canonicalizeScheduleA(terms)), 'utf8')
    .digest('hex');
}

export interface ScheduleASummaryLine {
  label: string;
  value: string;
}

/**
 * Plain-text Schedule A summary for the admin contract screen and the signing
 * checklist: what the signer is about to be bound to, in the order of the
 * Agreement. Amounts are printed as `USD 8.00` (a currency code, not a symbol),
 * dates as UTC `YYYY-MM-DD`.
 */
export function formatScheduleASummary(
  terms: ScheduleATerms
): ScheduleASummaryLine[] {
  const c = canonicalizeScheduleA(terms);
  const day = (iso: string): string => iso.slice(0, 10);
  const bonusLines: ScheduleASummaryLine[] =
    c.schemaVersion === 1
      ? []
      : [
          {
            label: 'Platforms covered',
            value: (c.allowedPlatforms ?? []).join(', '),
          },
          { label: 'View Bonus geo mode', value: String(c.bonusGeoMode) },
          {
            label: 'Platforms that need the country share',
            value: (c.bonusGeoPlatforms ?? []).join(', '),
          },
          {
            label: 'Claim grace period (days)',
            value:
              c.viewBonusGraceDays === null
                ? 'no deadline'
                : String(c.viewBonusGraceDays),
          },
          {
            label: 'Maximum bonus videos per contract',
            value:
              c.maxBonusVideosPerContract === null
                ? 'no limit'
                : String(c.maxBonusVideosPerContract),
          },
          {
            label: 'View Bonus payout terms',
            value: String(c.bonusPayoutTerms),
          },
          { label: 'View Bonus evidence', value: String(c.bonusEvidenceMode) },
          {
            label: 'Minimum monthly bonus payout',
            value: `USD ${c.bonusMinPayoutUsd}`,
          },
        ];
  return [
    {
      label: 'Template',
      value: `${c.agreementTemplateVersion} (${c.agreementLanguage})`,
    },
    { label: 'Term', value: `${day(c.startDate)} to ${day(c.endDate)} (UTC)` },
    { label: 'Pricing mode', value: c.pricingMode },
    { label: 'Wholesale price per code', value: `USD ${c.wholesalePriceUsd}` },
    { label: 'Retail MSRP floor', value: `USD ${c.retailPriceUsd}` },
    { label: 'PRO days per code', value: String(c.codeDurationDays) },
    { label: 'Initial batch size', value: String(c.initialBatchSize) },
    { label: 'Maximum unpaid codes', value: String(c.maxUnpaidCodes) },
    {
      label: 'Unfunded code expiry (days)',
      value: String(c.pendingCodeTtlDays),
    },
    { label: 'Remittance SLA (hours)', value: String(c.remittanceSlaHours) },
    {
      label: 'View Bonus per full 1,000 verified organic views',
      value: `USD ${c.viewBonusRatePer1kUsd}`,
    },
    { label: 'View Bonus cap per video', value: `USD ${c.viewBonusCapUsd}` },
    {
      label: 'View Bonus window (days after publication)',
      value: String(c.viewBonusWindowDays),
    },
    {
      label: 'Minimum share of viewers in eligible countries',
      value: `${c.minGeoSharePct}%`,
    },
    { label: 'Eligible countries', value: c.eligibleCountries.join(', ') },
    ...bonusLines,
    { label: 'Governing jurisdiction', value: c.governingJurisdiction },
    { label: 'Local court venue', value: c.localCourtVenue },
  ];
}
