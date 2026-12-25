/**
 * The fresh identity check in front of terminate and its undo (design v1.2 §15.2, order UB3-7),
 * after money-service's `auth/step-up.guard.ts`.
 *
 * The monolith mints the token after a current authenticator code. It lives 120 seconds, names the
 * administrator as its subject and opens ONE call: this guard spends its `jti` in Redis. It travels
 * in `X-UserBan-Step-Up`, signed with `NEXTAUTH_SECRET`. Put it after the admin guards.
 *
 * Whatever is wrong with a token is the same 401 `STEP_UP_REQUIRED`. Redis down is a 503: the call
 * does not go ahead.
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
import { jwtVerify } from 'jose';

import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { RedisService } from '../redis/redis.service';

export const USER_BAN_STEP_UP_PURPOSE = 'user_ban_stepup';
export const USER_BAN_STEP_UP_ISSUER = 'davintrade-2fa';
export const USER_BAN_STEP_UP_AUDIENCE = 'operation-service:user-ban';
export const USER_BAN_STEP_UP_HEADER = 'x-userban-step-up';
/** A token minted with a longer life is refused. */
export const USER_BAN_STEP_UP_MAX_LIFETIME_SECONDS = 120;
/** A spent token stays marked past its own lifetime and any clock skew. */
const USED_TTL_SECONDS = 300;
const CLOCK_TOLERANCE_SECONDS = 10;
/** The longest the call waits for Redis. */
const REDIS_TIMEOUT_MS = 1_000;

export const userBanStepUpKeys = {
  used: (jti: string): string => `userban-stepup:used:${jti}`,
} as const;

function refused(): HttpException {
  return new HttpException(
    {
      error: 'STEP_UP_REQUIRED',
      message: 'A fresh identity check is required for this action',
    },
    UB_ERROR_HTTP_STATUS.STEP_UP_REQUIRED
  );
}

function unavailable(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    error: 'STEP_UP_UNAVAILABLE',
    message: 'The identity check is temporarily unavailable. Please try again.',
  });
}

@Injectable()
export class UserBanStepUpGuard implements CanActivate {
  private readonly logger = new Logger(UserBanStepUpGuard.name);

  // RedisModule is @Global, so every module that uses this guard resolves it.
  constructor(private readonly redis: RedisService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const callerId = request.user?.id;
    const header = request.headers[USER_BAN_STEP_UP_HEADER];
    const token = typeof header === 'string' ? header.trim() : '';
    if (!callerId || !token) throw refused();

    const jti = await this.verify(token, callerId);
    if (!(await this.spend(jti))) throw refused();
    return true;
  }

  /** The `jti` of a token that is this administrator's, still alive and meant for this. */
  private async verify(token: string, callerId: string): Promise<string> {
    const secret = process.env['NEXTAUTH_SECRET'];
    if (!secret) throw unavailable();

    let payload: Awaited<ReturnType<typeof jwtVerify>>['payload'];
    try {
      ({ payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
        algorithms: ['HS256'],
        issuer: USER_BAN_STEP_UP_ISSUER,
        audience: USER_BAN_STEP_UP_AUDIENCE,
        clockTolerance: CLOCK_TOLERANCE_SECONDS,
      }));
    } catch {
      throw refused();
    }

    const { sub, jti, exp, iat } = payload;
    if (
      payload['purpose'] !== USER_BAN_STEP_UP_PURPOSE ||
      sub !== callerId ||
      typeof jti !== 'string' ||
      jti === '' ||
      typeof exp !== 'number' ||
      typeof iat !== 'number' ||
      exp - iat > USER_BAN_STEP_UP_MAX_LIFETIME_SECONDS
    ) {
      throw refused();
    }
    return jti;
  }

  /** False when the token was used before. */
  private async spend(jti: string): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const client = this.redis.getClient();
      // A client that lost its server would hold the command until it is back: do not wait.
      const { status } = client;
      if (status === 'close' || status === 'reconnecting' || status === 'end') {
        throw new Error('not connected');
      }
      const answer = await Promise.race([
        client.set(
          userBanStepUpKeys.used(jti),
          '1',
          'EX',
          USED_TTL_SECONDS,
          'NX'
        ),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error('no answer in time')),
            REDIS_TIMEOUT_MS
          );
        }),
      ]);
      return answer === 'OK';
    } catch (error) {
      this.logger.error('step-up check unavailable', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      throw unavailable();
    } finally {
      clearTimeout(timer);
    }
  }
}
