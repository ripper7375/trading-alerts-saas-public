import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Optional,
} from '@nestjs/common';
import type { Request, Response } from 'express';

import { SecuritySignals } from '../../user-ban/signals/security-signals';
import { getCorrelationId } from '../context/log-context';
import { rootPinoLogger } from '../logging/pino-instance';
import { RetryAfterException } from './retry-after.exception';
import { TwoFactorLockoutException } from './two-factor-lockout.exception';

interface ErrorResponseBody {
  statusCode: number;
  message: string | string[];
  error: string;
  timestamp: string;
  path: string;
  correlationId?: string;
}

/**
 * Global catch-all — registered as APP_FILTER in AppModule. Coexists with
 * operation-service's existing route-scoped AuthErrorFilter
 * (@UseFilters(AuthErrorFilter) on AuthController, @Catch(AuthError)):
 * Nest resolves the most specific matching filter per exception, so
 * AuthError thrown inside AuthController still goes through
 * AuthErrorFilter; everything else (including non-AuthError exceptions
 * inside AuthController) falls through to this one.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(@Optional() private readonly signals?: SecuritySignals) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const { statusCode, message, error } = this.resolve(exception);
    const correlationId =
      getCorrelationId() ??
      (response.getHeader('x-correlation-id') as string | undefined);
    const path = request.originalUrl ?? request.url;

    const body: ErrorResponseBody = {
      statusCode,
      message,
      error,
      timestamp: new Date().toISOString(),
      path,
      ...(correlationId ? { correlationId } : {}),
    };

    const logPayload = {
      correlationId,
      statusCode,
      path,
      ...(statusCode >= 500 && exception instanceof Error
        ? { stack: exception.stack }
        : {}),
    };
    const logMessage =
      typeof message === 'string' ? message : message.join('; ');

    if (statusCode >= 500) {
      rootPinoLogger.error(logPayload, logMessage);
    } else {
      rootPinoLogger.warn(logPayload, logMessage);
    }

    if (exception instanceof RetryAfterException) {
      response.setHeader('Retry-After', String(exception.retryAfterSeconds));
    }
    // The one exception whose own fields reach the client; every other body stays as above.
    const lockout =
      exception instanceof TwoFactorLockoutException
        ? exception.lockout
        : undefined;
    if (lockout?.reason === 'USER_COOLDOWN') {
      response.setHeader('Retry-After', String(lockout.retryAfterSeconds));
    }
    response.status(statusCode).json({ ...body, ...lockout });
    if (statusCode === HttpStatus.TOO_MANY_REQUESTS) {
      this.signals?.refusedForRate(request);
    }
    this.signals?.requestRefused(request, {
      status: statusCode,
      message,
      error,
    });
  }

  private resolve(exception: unknown): {
    statusCode: number;
    message: string | string[];
    error: string;
  } {
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const payload = exception.getResponse();

      if (typeof payload === 'string') {
        return {
          statusCode: status,
          message: payload,
          error: exception.name,
        };
      }

      const payloadObj = payload as Record<string, unknown>;
      const message = (payloadObj['message'] ?? exception.message) as
        | string
        | string[];
      const error =
        (payloadObj['error'] as string | undefined) ?? exception.name;
      return { statusCode: status, message, error };
    }

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Internal server error',
      error: 'Internal Server Error',
    };
  }
}
