/**
 * GET   /api/admin/resellers/[id]  detail: profile (masked), contracts, settlements, codes, audit
 * PATCH /api/admin/resellers/[id]  suspend / reactivate / tax status / notes, or (multipart)
 *                                  a W-8BEN PDF upload to `reseller-tax-docs/`
 */

import { NextRequest } from 'next/server';
import { z } from 'zod';

import { requireAdmin } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import {
  AdminApiError,
  adminJson,
  clientIp,
  handleAdminError,
  isMultipart,
  parseJsonBody,
  parseMultipart,
} from '@/lib/reseller/admin-api';
import {
  patchResellerSchema,
  TAX_DOC_STATUSES,
} from '@/lib/reseller/admin-schemas';
import { getResellerSettings } from '@/lib/reseller/config';
import {
  loadResellerProfile,
  patchReseller,
  uploadTaxDocument,
} from '@/lib/reseller/profile-ops';
import {
  serializeResellerAudit,
  serializeResellerContract,
  serializeResellerSettlement,
} from '@/lib/reseller/serializers';
import { trustedEligibility } from '@/lib/reseller/trusted';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, { params }: RouteContext) {
  try {
    await requireAdmin();
    const { id } = await params;

    const profile = await loadResellerProfile(id);
    if (!profile)
      throw new AdminApiError(404, 'NOT_FOUND', 'Reseller not found');

    const [contracts, settlements, codeGroups, audit] = await Promise.all([
      prisma.resellerContract.findMany({
        where: { resellerId: id },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      prisma.resellerSettlement.findMany({
        where: { resellerId: id },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      prisma.resellerCode.groupBy({
        by: ['status'],
        where: { resellerId: id },
        _count: { _all: true },
      }),
      prisma.resellerAuditLog.findMany({
        where: { resellerId: id },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);
    const [trusted, { settings }] = await Promise.all([
      trustedEligibility(id),
      getResellerSettings(),
    ]);

    return adminJson({
      reseller: profile,
      contracts: contracts.map(serializeResellerContract),
      settlements: settlements.map(serializeResellerSettlement),
      codeCounts: Object.fromEntries(
        codeGroups.map((g) => [g.status, g._count._all])
      ),
      audit: audit.map(serializeResellerAudit),
      // what an admin reads before raising the unpaid-code ceiling
      trusted: {
        ...trusted,
        minOnTimePct: settings.trustedMinOnTimePct.value,
        minRating: settings.trustedMinRating.value,
        minReviews: settings.trustedMinReviews.value,
        capMax: settings.raisedUnpaidCapMax.value,
      },
    });
  } catch (error) {
    return handleAdminError(error, 'GET /api/admin/resellers/[id]');
  }
}

const taxUploadFields = z
  .object({ taxDocStatus: z.enum(TAX_DOC_STATUSES).optional() })
  .strict();

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { id } = await params;
    const adminId = session.user.id;
    const ip = clientIp(request);

    if (isMultipart(request)) {
      const form = await parseMultipart(request);
      const fields = taxUploadFields.parse({
        ...(form.fields['taxDocStatus']
          ? { taxDocStatus: form.fields['taxDocStatus'] }
          : {}),
      });
      if (!form.file) {
        throw new AdminApiError(400, 'INVALID_INPUT', 'Attach the W-8BEN PDF');
      }
      let reseller = await uploadTaxDocument(id, form.file.bytes, adminId, ip);
      if (fields.taxDocStatus) {
        reseller = await patchReseller(
          id,
          { action: 'set_tax_status', taxDocStatus: fields.taxDocStatus },
          adminId,
          ip
        );
      }
      return adminJson({ reseller });
    }

    const input = await parseJsonBody(request, patchResellerSchema);
    return adminJson({ reseller: await patchReseller(id, input, adminId, ip) });
  } catch (error) {
    return handleAdminError(error, 'PATCH /api/admin/resellers/[id]');
  }
}
