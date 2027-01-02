/**
 * What the three payment-proof routes share (Remittance Agent M4b): who is asking, the origin
 * check, the limit per account (fails closed) and the answers. An order or upload that is not the
 * caller's is the same 404 as one that does not exist, and each route reports it (OBJECT_ROUTES).
 *
 * @module lib/remittance/proof-route
 */

import 'server-only';

import { getServerSession } from 'next-auth';
import { NextRequest, NextResponse } from 'next/server';

import { authOptions } from '@/lib/auth/auth-options';
import { csrfErrorResponse, validateOrigin } from '@/lib/csrf';
import {
  callMoneyServiceWithToken,
  MoneyServiceError,
} from '@/lib/money-service/client';
import { getMoneyServiceToken } from '@/lib/money-service/routes';
import { checkRateLimit, type RateLimitConfig } from '@/lib/rate-limit';
import { reportRateRefusal } from '@/lib/security/user-ban/rate-refusal';

import { PROOF_TICKET_HEADER, type ProofPurpose } from './proof-contract';
import {
  commitProof,
  createUploadIntent,
  ProofError,
  type AttachResult,
} from './proof';
import { remittanceError, remittanceJson } from './proxy';

/** The shape money-service makes; nothing else is ever put into its address. */
const REFERENCE = /^RMT-[A-Z]{2}-\d{8}-[A-Z0-9]{4,16}$/;

const UPLOAD_LIMIT: RateLimitConfig = {
  limit: 10,
  windowSeconds: 60 * 60,
  prefix: 'ratelimit:remittance-proof-upload',
};
const COMMIT_LIMIT: RateLimitConfig = {
  limit: 15,
  windowSeconds: 60 * 60,
  prefix: 'ratelimit:remittance-proof-commit',
};

export interface Caller {
  id: string;
  role: string | null | undefined;
}

/** Called once a 404 is decided: the route says which object was refused to whom. */
export type Report = (caller: Caller) => void;

async function limited(
  userId: string,
  config: RateLimitConfig
): Promise<NextResponse | null> {
  try {
    const result = await checkRateLimit(userId, config);
    if (result.success) return null;
    await reportRateRefusal(userId);
    return remittanceJson(
      {
        error: 'Too many uploads. Please try again later.',
        code: 'REMITTANCE_PROOF_RATE_LIMITED',
      },
      429
    );
  } catch (error) {
    console.error('[remittance] proof rate limit unavailable', {
      error: error instanceof Error ? error.message : String(error),
    });
    return remittanceJson(
      {
        error: 'Proof upload is not available right now.',
        code: 'RATE_LIMIT_UNAVAILABLE',
      },
      503
    );
  }
}

async function handle(
  request: NextRequest,
  reference: string,
  report: Report,
  limit: RateLimitConfig,
  work: (caller: Caller, body: unknown) => Promise<NextResponse>
): Promise<Response> {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return remittanceJson(
        { error: 'Unauthorized', code: 'UNAUTHORIZED' },
        401
      );
    }
    if (!(await validateOrigin(request))) return csrfErrorResponse();

    const caller = { id: session.user.id, role: session.user.role };
    if (!REFERENCE.test(reference)) {
      report(caller);
      return remittanceJson(
        { error: 'Order not found', code: 'REMITTANCE_ORDER_NOT_FOUND' },
        404
      );
    }

    const tooMany = await limited(caller.id, limit);
    if (tooMany) return tooMany;

    const body: unknown = await request.json().catch(() => null);
    try {
      return await work(caller, body);
    } catch (error) {
      if (error instanceof ProofError) {
        if (error.status === 404) report(caller);
        return remittanceJson(
          { error: error.message, code: error.code },
          error.status
        );
      }
      throw error;
    }
  } catch (error) {
    return remittanceError(error, `POST ${request.nextUrl.pathname}`);
  }
}

export function handleUploadUrl(
  request: NextRequest,
  reference: string,
  report: Report
): Promise<Response> {
  return handle(
    request,
    reference,
    report,
    UPLOAD_LIMIT,
    async (caller, body) =>
      remittanceJson(
        await createUploadIntent({ userId: caller.id, reference, body }),
        201
      )
  );
}

export function handleProofCommit(
  request: NextRequest,
  reference: string,
  report: Report,
  purpose: ProofPurpose
): Promise<Response> {
  return handle(
    request,
    reference,
    report,
    COMMIT_LIMIT,
    async (caller, body) => {
      const token = await getMoneyServiceToken();
      if (!token) {
        throw new MoneyServiceError(401, { error: 'Unauthorized' });
      }
      return remittanceJson(
        await commitProof({
          userId: caller.id,
          reference,
          purpose,
          body,
          attach: (ticket) =>
            callMoneyServiceWithToken<AttachResult>(
              `/v1/remittance/orders/${reference}/proof-attached`,
              token,
              { method: 'POST', headers: { [PROOF_TICKET_HEADER]: ticket } }
            ),
        })
      );
    }
  );
}
