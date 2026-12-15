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
 * country codes sorted. The same terms always give the same hash, whatever
 * order the caller built the object in or whether a number arrived as a
 * `Decimal`, a string or a number.
 *
 * Pure module: no database, no environment, nothing from SystemConfig. The
 * figures come in as arguments.
 *
 * @module lib/reseller/agreement-template
 */

import { createHash } from 'node:crypto';

/**
 * Version of the parameterized Agreement template (EN and TH) that Schedule A
 * is rendered into. Bump it whenever the template wording or the set of
 * Schedule A fields changes; it is part of the hashed payload.
 */
export const AGREEMENT_TEMPLATE_VERSION = 'v3.1';

/** Schedule A field set version; a different field set can never hash equal. */
export const SCHEDULE_A_SCHEMA_VERSION = 1;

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

/** The terms in canonical, hash-ready form (every value a string or integer). */
export interface CanonicalScheduleA {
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
  return {
    schemaVersion: SCHEDULE_A_SCHEMA_VERSION,
    agreementTemplateVersion: canonicalText(
      'agreementTemplateVersion',
      terms.agreementTemplateVersion
    ),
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
    { label: 'Governing jurisdiction', value: c.governingJurisdiction },
    { label: 'Local court venue', value: c.localCourtVenue },
  ];
}
