/**
 * The only door of the appeal routes (design v1.2 §10.2, order UB-4 UB4-3).
 *
 * A suspended person has no session. The web app signs a 30-minute ticket at the moment sign-in
 * refuses them after a password or provider proof, and sends it in `X-Ban-Appeal-Ticket`. It is
 * signed with the key derived for the purpose `ticket` from `UB_KEYRING`, names the account
 * (`sub`) and the case (`case`), and is not a session: no other route reads it.
 *
 * Whatever is wrong with a ticket is the same 400 `APPEAL_INVALID`. A missing or bad key ring is a
 * 503: the appeal is closed, sign-in and everything else go on.
 */

import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { UB_ERROR_HTTP_STATUS } from '@trading-alerts/types/user-ban';
import {
  parseKeyring,
  UbKeyringError,
  type UbKeyring,
} from '@trading-alerts/types/user-ban-server';
import type { Request } from 'express';
import jwt, { type JwtPayload } from 'jsonwebtoken';

import type { AppealSubject } from './appeal.service';

export const APPEAL_TICKET_HEADER = 'x-ban-appeal-ticket';
export const APPEAL_TICKET_ISSUER = 'davintrade-web';
export const APPEAL_TICKET_AUDIENCE = 'davintrade:ban-appeal';
/** A ticket signed with a longer life is refused. */
export const APPEAL_TICKET_MAX_LIFETIME_SECONDS = 30 * 60;
const CLOCK_TOLERANCE_SECONDS = 10;

export interface AppealRequest extends Request {
  appeal: AppealSubject;
}

function refused(): HttpException {
  return new HttpException(
    {
      error: 'APPEAL_INVALID',
      message: 'This appeal link is no longer valid. Please sign in again.',
    },
    UB_ERROR_HTTP_STATUS.APPEAL_INVALID
  );
}

@Injectable()
export class AppealTicketGuard implements CanActivate {
  private readonly logger = new Logger(AppealTicketGuard.name);

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AppealRequest>();
    const header = request.headers[APPEAL_TICKET_HEADER];
    const token = typeof header === 'string' ? header.trim() : '';
    if (!token) throw refused();

    request.appeal = this.verify(token, this.keyring());
    return true;
  }

  private keyring(): UbKeyring {
    try {
      return parseKeyring(process.env);
    } catch (error) {
      // The message is fixed text and the code one word: neither holds any part of the key.
      this.logger.error('appeals are closed: the key ring cannot be read', {
        code: error instanceof UbKeyringError ? error.code : 'UNKNOWN',
      });
      throw new ServiceUnavailableException({
        error: 'APPEAL_UNAVAILABLE',
        message: 'Appeals are temporarily unavailable. Please try again later.',
      });
    }
  }

  private verify(token: string, keyring: UbKeyring): AppealSubject {
    let payload: JwtPayload;
    try {
      const kid = jwt.decode(token, { complete: true })?.header.kid;
      if (!kid) throw refused();
      payload = jwt.verify(token, keyring.derive('ticket', kid), {
        algorithms: ['HS256'],
        issuer: APPEAL_TICKET_ISSUER,
        audience: APPEAL_TICKET_AUDIENCE,
        clockTolerance: CLOCK_TOLERANCE_SECONDS,
      }) as JwtPayload;
    } catch {
      throw refused();
    }

    const { sub, exp, iat } = payload;
    const caseId: unknown = payload['case'];
    if (
      typeof sub !== 'string' ||
      sub === '' ||
      typeof caseId !== 'string' ||
      caseId === '' ||
      typeof exp !== 'number' ||
      typeof iat !== 'number' ||
      exp - iat > APPEAL_TICKET_MAX_LIFETIME_SECONDS
    ) {
      throw refused();
    }
    return { userId: sub, caseId };
  }
}
