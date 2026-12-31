/**
 * User-ban error codes (design v1.2 §14.4). The string value equals the name, the way
 * `ACCOUNT_DEACTIVATED` is used next to them.
 *
 * The HTTP statuses are the defaults chosen in UB-1b: the design fixes only `CASE_VERSION_CONFLICT`
 * as 409. A later unit may refine the others when it wires the route that raises them.
 */

export const UB_ERROR_CODES = [
  'ACCOUNT_BANNED',
  'ACCOUNT_TERMINATED',
  'SIGNUP_BLOCKED',
  'APPEAL_INVALID',
  'APPEAL_ALREADY_FILED',
  'APPEAL_RATE_LIMITED',
  'STEP_UP_REQUIRED',
  'CASE_VERSION_CONFLICT',
] as const;

export type UbErrorCode = (typeof UB_ERROR_CODES)[number];

export const UB_ERROR_HTTP_STATUS: Readonly<Record<UbErrorCode, number>> = {
  ACCOUNT_BANNED: 403,
  ACCOUNT_TERMINATED: 403,
  // The status of an ordinary sign-up failure (design §12.4).
  SIGNUP_BLOCKED: 400,
  APPEAL_INVALID: 400,
  APPEAL_ALREADY_FILED: 409,
  APPEAL_RATE_LIMITED: 429,
  STEP_UP_REQUIRED: 401,
  CASE_VERSION_CONFLICT: 409,
};

export function isUbErrorCode(value: unknown): value is UbErrorCode {
  return (
    typeof value === 'string' &&
    (UB_ERROR_CODES as readonly string[]).includes(value)
  );
}

/** Reference prefix shown with `SIGNUP_BLOCKED` (design §14.4: "with `SB-` reference"). */
export const SIGNUP_BLOCK_REFERENCE_PREFIX = 'SB-';
