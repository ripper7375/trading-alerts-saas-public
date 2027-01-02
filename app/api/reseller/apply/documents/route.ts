/**
 * POST /api/reseller/apply/documents  (Milestone 6c)
 *
 * One KYC file per request: multipart `document` = `id` | `bank` | `poa`, `file` = a JPEG, PNG,
 * WebP or PDF of at most 4 MB. Answers only an upload id; the storage key never leaves the server.
 */

import { NextRequest } from 'next/server';

import { AdminApiError } from '@/lib/reseller/admin-api';
import {
  requireApplicant,
  uploadKycDocument,
} from '@/lib/reseller/application-ops';
import { DOCUMENT_KINDS } from '@/lib/reseller/application-schemas';
import {
  enforcePortalRateLimit,
  handlePortalError,
  isMultipart,
  parseMultipart,
  portalJson,
} from '@/lib/reseller/portal-api';
import { reportRateRefusal } from '@/lib/security/user-ban/rate-refusal';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const BUDGET = {
  prefix: 'reseller:kyc-upload',
  limit: 15,
  windowSeconds: 3600,
};

export async function POST(request: NextRequest) {
  try {
    const applicant = await requireApplicant();
    await enforcePortalRateLimit(applicant.userId, BUDGET);

    if (!isMultipart(request)) {
      throw new AdminApiError(400, 'INVALID_INPUT', 'Send a form with a file');
    }
    const { fields, file } = await parseMultipart(request);
    const document = DOCUMENT_KINDS.find((k) => k === fields['document']);
    if (!document || !file) {
      throw new AdminApiError(400, 'INVALID_INPUT', 'Send a form with a file');
    }
    const result = await uploadKycDocument({
      userId: applicant.userId,
      document,
      bytes: file.bytes,
    }).catch(async (error: unknown) => {
      // The cap on waiting uploads is answered 429 too.
      if (error instanceof AdminApiError && error.status === 429) {
        await reportRateRefusal(applicant.userId);
      }
      throw error;
    });
    return portalJson(result, 201);
  } catch (error) {
    return handlePortalError(error, 'POST /api/reseller/apply/documents');
  }
}
