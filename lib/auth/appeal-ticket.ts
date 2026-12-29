import 'server-only';

/**
 * The appeal ticket (design v1.2 §10.2, order UB-4 UB4-3 to UB4-5).
 *
 * A suspended person has no session. At the moment sign-in refuses them AFTER a proof that the
 * account is theirs (a right password, a completed 2FA code, an OAuth identity that is that
 * account's), the server sets a 30-minute ticket in an `HttpOnly` cookie that only the appeal
 * routes receive. It is not a session: nothing else reads it. Do not issue it where a running
 * session is cut off, or a stolen session would become a ticket.
 *
 * operation-service verifies it (`operation-service/src/user-ban/appeal-ticket.guard.ts`): HS256
 * with the key derived for the purpose `ticket` from `UB_KEYRING`.
 *
 * Every function here is best effort and never throws: sign-in refuses or succeeds exactly as
 * before whatever happens to the ticket. Failures log a fixed word, never an error message.
 */

import { randomUUID } from 'crypto';

import {
  UbKeyringError,
  parseKeyring,
} from '@trading-alerts/types/user-ban-server';
import jwt from 'jsonwebtoken';
import { cookies } from 'next/headers';

import { prisma } from '@/lib/db/prisma';

export const APPEAL_COOKIE_NAME = 'dt_appeal';
export const APPEAL_COOKIE_PATH = '/api/account/ban';
export const APPEAL_TICKET_HEADER = 'X-Ban-Appeal-Ticket';
export const APPEAL_TICKET_ISSUER = 'davintrade-web';
export const APPEAL_TICKET_AUDIENCE = 'davintrade:ban-appeal';
export const APPEAL_TICKET_TTL_SECONDS = 30 * 60;

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    path: APPEAL_COOKIE_PATH,
    maxAge,
  };
}

/** What went wrong, in one word: no message text, which could quote a key or a row. */
function reason(error: unknown): string {
  if (error instanceof UbKeyringError) return error.code;
  return error instanceof Error ? error.name : 'UNKNOWN';
}

/** Is the key ring readable? Without it no ticket exists and the appeal routes answer 503. */
export function appealsAvailable(): boolean {
  try {
    parseKeyring(process.env);
    return true;
  } catch {
    return false;
  }
}

/**
 * Sets the ticket for an account that has just proved itself and was refused. Call it only there.
 * Nothing is set when the account has no case to appeal against, or the ticket cannot be made.
 */
export async function issueAppealTicket(userId: string): Promise<void> {
  try {
    const banCase = await prisma.userBanCase.findFirst({
      where: { userId, status: { not: 'UNBANNED' } },
      orderBy: { bannedAt: 'desc' },
      select: { id: true },
    });
    if (!banCase) return;

    const keyring = parseKeyring(process.env);
    const ticket = jwt.sign({ case: banCase.id }, keyring.derive('ticket'), {
      algorithm: 'HS256',
      keyid: keyring.activeKid,
      issuer: APPEAL_TICKET_ISSUER,
      audience: APPEAL_TICKET_AUDIENCE,
      subject: userId,
      expiresIn: APPEAL_TICKET_TTL_SECONDS,
      jwtid: randomUUID(),
    });
    (await cookies()).set(
      APPEAL_COOKIE_NAME,
      ticket,
      cookieOptions(APPEAL_TICKET_TTL_SECONDS)
    );
  } catch (error) {
    console.error('[AppealTicket] No ticket issued:', reason(error));
  }
}

/**
 * Removes the ticket: after a successful sign-in, and when the service refuses it. The cookie's
 * path keeps it off the sign-in requests, so it cannot be looked for first.
 */
export async function clearAppealTicket(): Promise<void> {
  try {
    (await cookies()).set(APPEAL_COOKIE_NAME, '', cookieOptions(0));
  } catch {
    // Read-only cookies or no request at all: it expires within 30 minutes anyway.
  }
}
