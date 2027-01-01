import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Optional,
} from '@nestjs/common';
import type { Request, Response } from 'express';

import { SecuritySignals } from '../../security-signals/security-signals';
import { getCorrelationId } from '../context/log-context';
import { rootPinoLogger } from '../logging/pino-instance';

interface ErrorResponseBody {
  statusCode: number;
  message: string | string[];
  error: string;
  timestamp: string;
  path: string;
  code?: string;
  correlationId?: string;
}

/** Global catch-all, registered as APP_FILTER in AppModule. No pre-existing route-scoped filters exist in this service (checked before writing this). */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(@Optional() private readonly signals?: SecuritySignals) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const { statusCode, message, error, code } = this.resolve(exception);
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
      ...(code ? { code } : {}),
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

    response.status(statusCode).json(body);
    if (statusCode === HttpStatus.TOO_MANY_REQUESTS) {
      this.signals?.refusedForRate(request);
    }
    this.signals?.requestRefused(request, statusCode, error);
  }

  private resolve(exception: unknown): {
    statusCode: number;
    message: string | string[];
    error: string;
    code?: string;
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
      // Machine-readable `code` (e.g. DISBURSEMENTS_PAUSED, DECISION-LOG
      // F83) is passed through so clients can branch on it; additive only.
      const code =
        typeof payloadObj['code'] === 'string' ? payloadObj['code'] : undefined;
      return { statusCode: status, message, error, code };
    }

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Internal server error',
      error: 'Internal Server Error',
    };
  }
}
