/**
 * How operation-service words a refused password or one-time code of a signed-in account (rule
 * UB-AUTH-001, orders UB-6c1 and UB-6d2). The web app and the service both match on these words,
 * and a spec of the service checks that it really answers them.
 */

export interface UbSecretRefusal {
  readonly status: 400 | 401 | 429;
  /** `message` of the answer's body. */
  readonly message: string;
}

export const UB_SECRET_REFUSALS: readonly UbSecretRefusal[] = [
  { status: 401, message: 'Current password is incorrect' },
  { status: 401, message: 'Incorrect password' },
  { status: 400, message: 'Invalid verification code' },
  { status: 400, message: 'Invalid verification code. Please try again.' },
  { status: 429, message: 'Too many failed attempts. Please try again later.' },
];
