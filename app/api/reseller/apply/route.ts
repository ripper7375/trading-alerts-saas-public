/**
 * POST /api/reseller/apply  (Milestone 6c)
 *
 * Submits a reseller application. The three documents were uploaded before
 * (`./documents`); the body refers to them by upload id. Order of checks: signed in, program on,
 * account active, e-mail verified, rate limit, body, Turnstile. `contactEmail` is the session
 * e-mail; whatever the body says about it, a score or a status is never read.
 */

import { NextRequest } from 'next/server';

import { AdminApiError } from '@/lib/reseller/admin-api';
import {
  requireApplicant,
  submitApplication,
} from '@/lib/reseller/application-ops';
import { submitApplicationSchema } from '@/lib/reseller/application-schemas';
import {
  clientIp,
  enforcePortalRateLimit,
  handlePortalError,
  parseJsonBody,
  portalJson,
} from '@/lib/reseller/portal-api';
import {
  TURNSTILE_FAILED_CODE,
  verifyTurnstile,
} from '@/lib/security/turnstile';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PER_USER = { prefix: 'reseller:apply', limit: 10, windowSeconds: 3600 };
const PER_IP = { prefix: 'reseller:apply-ip', limit: 20, windowSeconds: 3600 };

export async function POST(request: NextRequest) {
  try {
    const applicant = await requireApplicant();
    const ip = clientIp(request);
    await enforcePortalRateLimit(applicant.userId, PER_USER);
    if (ip) {
      await enforcePortalRateLimit(ip, PER_IP, applicant.userId);
    }

    const data = await parseJsonBody(request, submitApplicationSchema);
    const verdict = await verifyTurnstile(data.turnstileToken, ip);
    if (!verdict.ok) {
      throw new AdminApiError(
        400,
        TURNSTILE_FAILED_CODE,
        'Security check failed'
      );
    }

    const result = await submitApplication({
      applicant,
      data,
      ipAddress: ip,
    });
    return portalJson(result, 201);
  } catch (error) {
    return handlePortalError(error, 'POST /api/reseller/apply');
  }
}
