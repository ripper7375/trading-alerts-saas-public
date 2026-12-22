/**
 * GET /api/admin/resellers/[id]/contracts/[contractId]/draft-docx  (pre-merge polish)
 *
 * The Reseller Agreement Draft for this contract: the bundled EN / TH Word template of the
 * contract's own template version, filled from the stored Schedule A row
 * (`lib/reseller/agreement-docx.ts`). The
 * Schedule A hash printed in the document is recomputed from those figures and must equal the one
 * stored on the contract (the one the admin types at activation), otherwise the download is refused.
 * The contract is looked up scoped to the reseller in the path (404 on mismatch). Every download is
 * audited; the answer is never cached.
 */

import { NextRequest, NextResponse } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import { generateDraftAgreement } from '@/lib/reseller/agreement-docx';
import {
  AdminApiError,
  NO_STORE,
  clientIp,
  handleAdminError,
} from '@/lib/reseller/admin-api';
import { computeScheduleASha256 } from '@/lib/reseller/agreement-template';
import {
  RESELLER_ADMIN_ACTION,
  writeResellerAudit,
} from '@/lib/reseller/audit';
import { scheduleATermsOf } from '@/lib/reseller/contract-ops';

interface RouteContext {
  params: Promise<{ id: string; contractId: string }>;
}

const DOCX_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { id, contractId } = await params;

    const contract = await prisma.resellerContract.findUnique({
      where: { id: contractId },
    });
    if (!contract || contract.resellerId !== id) {
      throw new AdminApiError(404, 'NOT_FOUND', 'Contract not found');
    }

    const terms = scheduleATermsOf(contract);
    if (computeScheduleASha256(terms) !== contract.scheduleASha256) {
      throw new AdminApiError(
        409,
        'SCHEDULE_A_MISMATCH',
        'The stored Schedule A hash does not match the contract figures'
      );
    }

    let draft;
    try {
      draft = generateDraftAgreement({
        contractNumber: contract.contractNumber,
        terms,
      });
    } catch (error) {
      console.error('[draft-docx] could not fill the template:', error);
      throw new AdminApiError(
        500,
        'TEMPLATE_FAILED',
        'The agreement could not be generated'
      );
    }

    await writeResellerAudit(prisma, {
      resellerId: id,
      actorId: session.user.id,
      action: RESELLER_ADMIN_ACTION.CONTRACT_DRAFT_DOWNLOADED,
      entityType: 'ResellerContract',
      entityId: contractId,
      metadata: {
        language: contract.agreementLanguage,
        templateVersion: contract.agreementTemplateVersion,
        scheduleASha256: contract.scheduleASha256,
      },
      ipAddress: clientIp(request),
    });

    return new NextResponse(new Uint8Array(draft.buffer), {
      status: 200,
      headers: {
        ...NO_STORE,
        'Content-Type': DOCX_TYPE,
        'Content-Disposition': `attachment; filename="${draft.filename}"`,
        'Content-Length': String(draft.buffer.length),
      },
    });
  } catch (error) {
    return handleAdminError(
      error,
      'GET /api/admin/resellers/[id]/contracts/[contractId]/draft-docx'
    );
  }
}
