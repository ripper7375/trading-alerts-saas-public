/**
 * Cookie and tracking consent (order TA-T2, plan §6.4): the names, the policy version and the format
 * of the choice record. Pure: no React or Next runtime import, so the root layout, the route handler
 * and the client share one reading.
 *
 * One global opt-in. Marketing is allowed only by an `accept` of the CURRENT version; anything else
 * (no cookie, an unreadable one, an older version) means "not asked yet".
 */

/** The choice record, `<version>:<accept|reject>`. Holds no identifier; readable by the page. */
export const CONSENT_COOKIE_NAME = 'dt_consent';

/** The first-party visitor token. HttpOnly, set only after Accept, deleted on Reject/withdrawal. */
export const VISITOR_TOKEN_COOKIE_NAME = 'dt_vt';

/** Bumping this asks every visitor again. Shared with davintrade.com (same privacy policy). */
export const CONSENT_VERSION = 'v1';

/** One year. */
export const CONSENT_COOKIE_MAX_AGE_SECONDS = 31_536_000;

/** 13 months (390 days), the retention period named in the privacy policy. */
export const VISITOR_TOKEN_MAX_AGE_SECONDS = 33_696_000;

/** Where the banner and the settings dialog send the choice. */
export const CONSENT_ENDPOINT = '/api/tracking/consent';

export type ConsentChoice = 'accept' | 'reject';

export interface ConsentRecord {
  version: string;
  choice: ConsentChoice;
}

export function isConsentChoice(value: unknown): value is ConsentChoice {
  return value === 'accept' || value === 'reject';
}

export function serializeConsentCookie(record: ConsentRecord): string {
  return `${record.version}:${record.choice}`;
}

const MAX_RAW_LENGTH = 64;

/** The record in a `dt_consent` value, or `null` when it cannot be read. Any version is returned. */
export function parseConsentCookie(
  raw: string | null | undefined
): ConsentRecord | null {
  if (!raw || raw.length > MAX_RAW_LENGTH) return null;
  let value: string;
  try {
    value = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const match = /^(v\d{1,4}):(accept|reject)$/.exec(value);
  if (!match) return null;
  return { version: match[1]!, choice: match[2] as ConsentChoice };
}

type ConsentInput = ConsentRecord | string | null | undefined;

function toRecord(input: ConsentInput): ConsentRecord | null {
  return typeof input === 'string'
    ? parseConsentCookie(input)
    : (input ?? null);
}

/** Whether the visitor has already answered for the current policy version. */
export function hasCurrentConsentDecision(input: ConsentInput): boolean {
  return toRecord(input)?.version === CONSENT_VERSION;
}

/** Whether marketing and attribution may run. The only gate later tracking code should use. */
export function isMarketingConsented(input: ConsentInput): boolean {
  const record = toRecord(input);
  return record?.version === CONSENT_VERSION && record.choice === 'accept';
}

/** A `dt_vt` value worth keeping: 16 to 128 characters of the UUID/base64url alphabet. */
export function isValidVisitorToken(
  value: string | null | undefined
): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(value);
}
