import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Why a 2FA sign-in code was refused with a 429: the challenge ran out of attempts (a new sign-in
 * works at once), or the user used up the budget of wrong codes (it works again after
 * `retryAfterSeconds`). The monolith's route answers with the same fields.
 */
export type TwoFactorLockout =
  | { reason: 'CHALLENGE_EXPIRED' }
  | { reason: 'USER_COOLDOWN'; retryAfterSeconds: number };

/**
 * `AllExceptionsFilter` builds every error body itself; it adds `lockout` to the body of this
 * exception only, and sends `retryAfterSeconds` as `Retry-After`.
 */
export class TwoFactorLockoutException extends HttpException {
  constructor(public readonly lockout: TwoFactorLockout) {
    super(
      {
        error: 'Too many attempts. Please log in again.',
        message: 'Too many attempts. Please log in again.',
        ...lockout,
      },
      HttpStatus.TOO_MANY_REQUESTS
    );
  }
}
