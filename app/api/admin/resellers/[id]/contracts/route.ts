/**
 * POST /api/admin/resellers/[id]/contracts
 *
 *  - JSON body  -> create a DRAFT contract (every Schedule A figure snapshotted from SystemConfig;
 *                  `503 RESELLER_PRICING_UNSET` while a money key is unset).
 *  - multipart  -> activate a signed DRAFT: fields `contractId`, `signedAt`, `signerName`,
 *                  `signerEmail`, `agreementTemplateVersion`, `scheduleASha256` and the signed PDF
 *                  as `file` (stored under `reseller-contracts/`). Provisions the creator's
 *                  complimentary PRO plan (`409 CREATOR_HAS_LIVE_STRIPE_SUB` guard) and hands a
 *                  renewal over atomically (L12).
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  handleAdminError,
  isMultipart,
  parseJsonBody,
  parseMultipart,
} from '@/lib/reseller/admin-api';
import {
  activateContractSchema,
  createDraftContractSchema,
} from '@/lib/reseller/admin-schemas';
import {
  activateContract,
  createDraftContract,
} from '@/lib/reseller/contract-ops';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { id } = await params;
    const adminId = session.user.id;
    const ip = clientIp(request);

    if (isMultipart(request)) {
      const form = await parseMultipart(request);
      const input = activateContractSchema.parse(form.fields);
      const result = await activateContract(
        id,
        input,
        form.file?.bytes ?? null,
        adminId,
        ip
      );
      return adminJson(result);
    }

    const input = await parseJsonBody(request, createDraftContractSchema);
    const contract = await createDraftContract(id, input, adminId, ip);
    return adminJson({ contract }, 201);
  } catch (error) {
    return handleAdminError(error, 'POST /api/admin/resellers/[id]/contracts');
  }
}
