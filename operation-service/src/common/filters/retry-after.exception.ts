import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * An HTTP error that also says when to come back: `AllExceptionsFilter` sends
 * `retryAfterSeconds` as the `Retry-After` header. The body shape is the filter's own.
 */
export class RetryAfterException extends HttpException {
  constructor(
    response: Record<string, unknown>,
    status: HttpStatus,
    public readonly retryAfterSeconds: number
  ) {
    super(response, status);
  }
}
